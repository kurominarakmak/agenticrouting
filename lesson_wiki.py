"""Export owner-saved lessons in the upstream Karpathy wiki format."""
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import NamedTemporaryFile, TemporaryDirectory

from engineering_policy import PROJECT_SKILLS


CHECKER = PROJECT_SKILLS / 'karpathy-llm-wiki' / 'scripts' / 'check_evidence.py'
SUMMARY = re.compile(r'^(\d+) fidelity suspect\(s\), (\d+) evidence error\(s\), '
                     r'(\d+) unreferenced raw file\(s\)$', re.MULTILINE)


def write_page(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            file.write(content)
            file.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def prepare(task_id, revision, repo, lesson, evidence, updated):
    stem = f'{task_id}-r{revision}'
    article = f'wiki/verified-fixes/{stem}.md'
    today = datetime.fromtimestamp(updated, timezone.utc).date().isoformat()
    facts = json.dumps({'task_id': task_id, 'revision': revision, 'repository': repo, **evidence},
                       indent=2, ensure_ascii=False)
    source = f'raw/verified-fixes/{stem}-{sha256(facts.encode()).hexdigest()}.md'
    raw_text = f'# Syntropic verification receipt\n\n```json\n{facts}\n```\n'
    parts = '\n\n'.join(f'## {title}\n\n{escape(lesson[key])}' for key, title in (
        ('symptom', 'Symptom'), ('cause', 'Root cause'), ('fix', 'Fix'), ('check', 'How to verify'),
    ))
    article_text = (f'# Verified fix {stem}\n\n> Sources: Syntropic independent verification receipt\n'
                    f'> Raw: [{source}](../../{source})\n'
                    f'> Updated: {today}\n\n'
                    f'Verifier exit code: {evidence["verifier_exit_code"]}\n\n'
                    '## Owner-supplied lesson\n\n'
                    'Reproduce the current issue and confirm the cause before applying this lesson.\n\n'
                    f'{parts}\n')
    files = {source: raw_text, article: article_text}
    with TemporaryDirectory(prefix='syntropic-wiki-') as staging:
        for path, content in files.items():
            write_page(Path(staging) / path, content)
        result = subprocess.run([sys.executable, str(CHECKER), staging], capture_output=True,
                                text=True, timeout=10, check=True)
        report = SUMMARY.search(result.stdout)
        if not report or int(report[2]) or int(report[3]):
            raise ValueError('Wiki checker could not validate the lesson evidence link')
    return files, {'page': article, 'source': source, 'fidelity_suspects': int(report[1])}


def publish(root, files, rows):
    for path, content in files.items():
        target = root / path
        if path.startswith('raw/') and target.exists():
            if target.read_text(encoding='utf-8') != content:
                raise ValueError('Existing raw wiki evidence does not match its recorded content')
            continue
        write_page(target, content)
    entries = []
    for row in rows:
        evidence = json.loads(row['evidence'])
        if wiki := evidence.get('wiki'):
            day = datetime.fromtimestamp(row['updated'], timezone.utc).date().isoformat()
            page = Path(wiki['page']).relative_to('wiki')
            entries.append(f'| [{page.stem}]({page}) | {day} |')
    write_page(root / 'wiki/index.md',
               '# Knowledge Base Index\n\n## Verified fixes\n\n| Lesson | Updated |\n'
               '| --- | --- |\n' + '\n'.join(entries) + '\n')


def project_vault(app, repo_name, spec):
    repo_path = str(Path(spec['path']).resolve())
    slug = re.sub(r'[^a-zA-Z0-9_-]', '-', repo_name)[:60]
    return app.STATE / 'llm-wiki/projects' / (slug + '-' + sha256(repo_path.encode()).hexdigest()[:12])


def write_project_record(root, repo_name, group, stem, facts, summary):
    body = json.dumps(facts, indent=2, ensure_ascii=False)
    raw = f'raw/{group}/{stem}-{sha256(body.encode()).hexdigest()}.md'
    page = root / 'wiki' / group / f'{stem}.md'
    if not (root / raw).exists():
        write_page(root / raw, '# Syntropic evidence\n\n```json\n' + body + '\n```\n')
    write_page(page, '\n'.join([
        '# Repository work\n', '> Sources: Syntropic execution and delivery records',
        f'> Raw: [{raw}](../../{raw})\n', *summary,
    ]) + '\n')
    pages = sorted((root / 'wiki').glob('*/*.md'), key=lambda item: item.stat().st_mtime, reverse=True)
    write_page(root / 'wiki/index.md', f'# Work log for {escape(repo_name)}\n\n'
               + ''.join(f'- [{item.stem}]({item.relative_to(root / "wiki").as_posix()})\n' for item in pages))


def record_delivery(app, task_id):
    with app.gate(), app.db() as conn:
        row = conn.execute('''SELECT j.repo, j.approval, d.revision, d.patch_sha256, d.branch,
            d.commit_sha, d.commit_actor, d.commit_at
            FROM paw_jobs j JOIN paw_pr_delivery d ON d.task_id=j.task_id AND d.revision=j.revision
            WHERE j.task_id=? AND d.commit_sha IS NOT NULL''', (task_id,)).fetchone()
        if not row:
            return
        facts = dict(row) | {'task_id': task_id}
        approval = 'Approved by owner' if row['approval'] == 'graph-approved' else row['approval']
        write_project_record(project_vault(app, row['repo'], app.CONFIG['repositories'][row['repo']]),
                             row['repo'], 'delivery', f'{task_id}-r{row["revision"]}-commit', facts, [
            '## Local commit\n', f'- Patch review: {approval}',
            f'- Commit: `{row["commit_sha"]}`', f'- Branch: `{row["branch"]}`',
            f'- Actor: {row["commit_actor"]}', f'- Patch SHA-256: `{row["patch_sha256"]}`',
        ])


def record_work(app, task, job, worktree):
    """Project an execution from recorded events, Git changes and the verifier receipt."""
    from pr_delivery import PRIVATE_PATH, SECRET

    revision = job['revision']
    with app.gate(), app.db() as conn:
        live = conn.execute('SELECT repo, revision, stage, approval FROM paw_jobs WHERE task_id=?',
                            (task.id,)).fetchone()
        repo = app.CONFIG['repositories'].get(job['repo'])
        if not repo or live['revision'] != revision or live['repo'] != job['repo']:
            return
        route = json.loads(job['route'])
        selection = route.get('assignments', {}).get('worker', {})
        events = conn.execute("""SELECT event_type, payload FROM paw_agent_events
            WHERE task_id=? AND revision=? AND execution_id=?
            AND event_type IN ('tool.requested','tool.completed','verification.result','memory.recalled',
                               'native.turn.started','native.turn.completed','native.turn.failed')
            ORDER BY cursor DESC LIMIT 1000""", (task.id, revision, str(task.current_run_id))).fetchall()
        checks = []
        recalled = []
        for event in reversed(events):
            payload = json.loads(event['payload'])
            if event['event_type'] == 'verification.result':
                checks.append({key: payload.get(key) for key in ('iteration', 'exit_code')})
            elif event['event_type'] == 'memory.recalled':
                recalled.append(payload.get('activity', ''))
        receipt_file = app.STATE / 'artifacts' / task.id / f'receipt-{revision}.json'
        receipt = app.read_receipt(task.id, revision) if checks and receipt_file.is_file() else {}
        paths = app.workspace_hashes(worktree) if worktree.is_dir() else {}
        changed = [name for name in paths if not PRIVATE_PATH.search(name) and not SECRET.search(name)]
        observed = Counter(row['event_type'] for row in events)
        tool_kinds = Counter(
            json.loads(row['payload']).get('tool', 'native.tool')
            for row in events if row['event_type'] == 'tool.requested'
        )
        context_file = app.STATE / 'artifacts' / task.id / f'chat-context-{revision}.json'
        context = {}
        if job['approval'] != 'graph-approved' and context_file.is_file():
            context = json.loads(context_file.read_text())
        facts = {
            'task_id': task.id, 'revision': revision, 'execution': task.current_run_id,
            'repository': job['repo'], 'status': live['stage'], 'approval': live['approval'],
            'harness': receipt.get('runtime') or selection.get('runtime') or route.get('runtime'),
            'model': receipt.get('model') or selection.get('model') or route.get('model'),
            'changed_files': changed, 'verifier_attempts': checks,
            'observed_tool_completions': observed['tool.completed'],
            'observed_tools': dict(tool_kinds),
            'observed_native_turns': {phase: observed['native.turn.' + phase]
                                      for phase in ('started', 'completed', 'failed')},
            'chat_context': {key: context[key] for key in (
                'repository_scopes', 'verbatim_messages', 'compacted_messages', 'fix_recall_enabled',
            ) if key in context},
            'recalled_lessons': recalled,
            'verification_log': receipt.get('verification_log'),
            'receipt_sha256': sha256(receipt_file.read_bytes()).hexdigest() if receipt else None,
        }
        stem = f'{task.id}-r{revision}-run-{task.current_run_id}'
        summary = [
            f'## {escape(SECRET.sub("[redacted]", task.title))}\n',
            f'- Status: {live["stage"]}',
            f'- Harness: {facts["harness"] or "unavailable"}',
            f'- Changed files: {", ".join(escape(path) for path in changed) or "none observed"}',
            f'- Verifier exit codes: {", ".join(str(check["exit_code"]) for check in checks) or "not run"}',
        ]
        if recalled:
            summary.extend(f'- {entry}' for entry in recalled if entry)
        if live['approval'] == 'graph-approved':
            summary.append('- Patch review: Approved by owner')
        write_project_record(project_vault(app, job['repo'], repo), job['repo'], 'runs', stem, facts, summary)


def project_runs(app, repo_name, offset=0):
    """Read one allowlisted repo's generated run pages and join live review evidence."""
    from pr_delivery import SECRET

    repo = app.CONFIG['repositories'].get(repo_name)
    if not repo:
        raise ValueError('Repository is not allowlisted')
    vault = project_vault(app, repo_name, repo)
    directory = vault / 'wiki/runs'
    if not directory.is_dir():
        return {'runs': [], 'has_more': False, 'unavailable': 0}

    page_size = 25
    paths = sorted((path for path in directory.glob('*.md') if not path.is_symlink()),
                   key=lambda path: (path.stat().st_mtime_ns, path.name), reverse=True)
    runs, unavailable = [], 0
    with app.db() as conn:
        for page in paths[offset:offset + page_size]:
            match = re.fullmatch(r'([A-Za-z0-9_-]+)-r(\d+)-run-(\d+)', page.stem)
            if not match:
                continue
            task_id, revision, execution = match[1], int(match[2]), int(match[3])
            try:
                if page.resolve() != page or page.stat().st_size > 16_384:
                    raise ValueError
                source = re.search(r'^> Raw: \[raw/runs/' + re.escape(page.stem)
                                   + r'-([a-f0-9]{64})\.md\]', page.read_text(encoding='utf-8'), re.M)
                if not source:
                    raise ValueError
                raw = vault / 'raw/runs' / f'{page.stem}-{source[1]}.md'
                if raw.resolve() != raw or raw.stat().st_size > 262_144:
                    raise ValueError
                _, fence, body = raw.read_text(encoding='utf-8').partition('\n```json\n')
                body, end, tail = body.rpartition('\n```\n')
                if not fence or not end or tail or sha256(body.encode()).hexdigest() != source[1]:
                    raise ValueError
                facts = json.loads(body)
                if (facts['task_id'], facts['revision'], facts['execution'], facts['repository']) != (
                    task_id, revision, execution, repo_name
                ):
                    raise ValueError
            except (OSError, ValueError, KeyError, TypeError):
                unavailable += 1
                continue

            current = conn.execute('''SELECT t.title, t.status, j.approval, j.revision,
                d.patch_sha256, d.patch_path, d.commit_sha
                FROM paw_jobs j JOIN tasks t ON t.id=j.task_id
                LEFT JOIN paw_pr_delivery d ON d.task_id=j.task_id AND d.revision=j.revision
                WHERE j.task_id=? AND j.repo=?''', (task_id, repo_name)).fetchone()
            if not current:
                continue
            same_revision = current['revision'] == revision
            patch = None
            if same_revision and current['patch_sha256'] and current['patch_path']:
                artifact = app.STATE / current['patch_path']
                if (artifact.resolve().is_relative_to(app.STATE / 'artifacts' / task_id)
                        and artifact.is_file()):
                    patch = {'sha256': current['patch_sha256']}
            revision_exit_code = None
            if patch and not facts.get('verifier_attempts'):
                try:
                    receipt = app.read_receipt(task_id, revision)
                    if receipt.get('revision') == revision and type(receipt.get('exit_code')) is int:
                        revision_exit_code = receipt['exit_code']
                except ValueError:
                    pass
            runs.append({
                **{key: facts.get(key) for key in (
                    'status', 'harness', 'model', 'changed_files', 'verifier_attempts',
                    'observed_tool_completions', 'observed_tools', 'observed_native_turns',
                    'chat_context', 'recalled_lessons', 'approval',
                )},
                'task_id': task_id, 'revision': revision, 'execution': execution,
                'title': SECRET.sub('[redacted]', current['title']),
                'review_status': current['status'] if same_revision else None,
                'review_approval': current['approval'] if same_revision else None,
                'commit': current['commit_sha'] if same_revision else None,
                'patch': patch, 'revision_exit_code': revision_exit_code,
            })
    return {'runs': runs, 'has_more': len(paths) > offset + page_size, 'unavailable': unavailable}
