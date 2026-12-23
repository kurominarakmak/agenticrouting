"""Owner-curated fix lessons and bounded, scope-aware retrieval."""
import json
from pathlib import Path
import re
import subprocess
import time

import services
from pr_delivery import SECRET

FIELDS = ('symptom', 'cause', 'fix', 'check')
STOP_WORDS = frozenset(
    "about after all also and any around been before being both can change could did does doing done "
    "end error even failing failure find fix for from had happens has have here how instead into issue "
    "its just keep last let make may more most new now old once only our over own please problem project "
    "report reproduce same set should still task test than that the their them then there these they this "
    "those through too under until use used using very was were what when where which while who why will "
    "with would you your".split()
)


def init(conn):
    conn.execute("""
        CREATE TABLE IF NOT EXISTS paw_verified_fixes (
            task_id TEXT NOT NULL, revision INTEGER NOT NULL, repo TEXT NOT NULL,
            repo_path TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('project','global')),
            share_frontier INTEGER NOT NULL, lesson TEXT NOT NULL, evidence TEXT NOT NULL,
            updated REAL NOT NULL, PRIMARY KEY(task_id, revision)
        )
    """)


def save(data):
    app = services.A
    task_id, conversation, revision = (data.get(key) for key in ('task_id', 'conversation', 'revision'))
    if not isinstance(task_id, str) or not isinstance(conversation, str) or type(revision) is not int:
        raise ValueError('Select the completed task and its current revision')
    scope, share_frontier = data.get('scope', 'project'), data.get('share_frontier', False)
    if scope not in ('project', 'global') or type(share_frontier) is not bool:
        raise ValueError('Choose Project or Global and a valid sharing preference')
    lesson = {}
    for field in FIELDS:
        value = data.get(field)
        if not isinstance(value, str) or not 1 <= len(value.strip()) <= 600:
            raise ValueError(f'{field.capitalize()} must contain 1–600 characters')
        if SECRET.search(value):
            raise ValueError('Remove credential-like values before saving memory')
        lesson[field] = value.strip()
    with app.gate(), app.db() as conn:
        job = conn.execute(
            'SELECT repo,revision,cancel,paused,kind FROM paw_jobs WHERE task_id=? AND conversation=?',
            (task_id, conversation),
        ).fetchone()
        if not job or job['revision'] != revision or job['cancel'] or job['paused'] or job['kind'] != 'execute':
            raise ValueError('This task revision cannot be saved as a verified fix')
        repo = job['repo']
        repo_config = app.CONFIG['repositories'].get(repo)
        if not repo_config:
            raise ValueError('The source project must still be allowlisted')
        worktree = app.STATE / 'worktrees' / task_id
        git_dir = ['git', 'rev-parse', '--path-format=absolute', '--git-common-dir']
        try:
            same_repository = app.command(git_dir, worktree) == app.command(git_dir, repo_config['path'])
        except (OSError, subprocess.SubprocessError):
            same_repository = False
        if not same_repository:
            raise ValueError('The verified worktree must belong to the current source repository')
        facts = app._verified_report_context(task_id, conversation, repo)
        if not facts.get('verified') or facts.get('task_status') != 'done':
            raise ValueError('A completed task with a current passing verification receipt is required')
        evidence = {key: facts[key] for key in ('verified_at', 'verifier_exit_code', 'case_count')}
        evidence['changed_files'] = facts['changed_files'][:8]
        conn.execute("""
            INSERT INTO paw_verified_fixes
                (task_id,revision,repo,repo_path,scope,share_frontier,lesson,evidence,updated)
            VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT(task_id,revision) DO UPDATE SET scope=excluded.scope,
                share_frontier=excluded.share_frontier,lesson=excluded.lesson,
                evidence=excluded.evidence,updated=excluded.updated
        """, (task_id, revision, repo, str(Path(repo_config['path']).resolve()),
              scope, int(share_frontier), json.dumps(lesson), json.dumps(evidence), time.time()))
    return {'task_id': task_id, 'revision': revision, 'scope': scope}


def list_saved():
    with services.A.db() as conn:
        rows = conn.execute("""
            SELECT task_id, revision, repo, scope, share_frontier, lesson
            FROM paw_verified_fixes ORDER BY updated DESC LIMIT 100
        """).fetchall()
    return [
        {'task_id': row['task_id'], 'revision': row['revision'], 'repo': row['repo'],
         'scope': row['scope'], 'share_frontier': bool(row['share_frontier']),
         **json.loads(row['lesson'])}
        for row in rows
    ]


def terms(text):
    words = set(re.findall(r'[^\W_]{3,}', text.casefold())) - STOP_WORDS
    return {
        word[:-1] if len(word) > 4 and word.endswith('s') and not word.endswith(('ss', 'us', 'is', 'ous'))
        else word
        for word in words
    } - STOP_WORDS


def recall(query, repo, *, frontier=False, exclude=None):
    query_terms = terms(query)
    if len(query_terms) < 2:
        return []
    app = services.A
    repo_path = str(Path(app.CONFIG['repositories'][repo]['path']).resolve())
    with app.db() as conn:
        rows = conn.execute("""
            SELECT * FROM paw_verified_fixes
            WHERE (scope='global' OR (repo=? AND repo_path=?))
            AND (?=0 OR share_frontier=1) AND task_id<>?
            ORDER BY updated DESC LIMIT 200
        """, (repo, repo_path, int(frontier), exclude or '')).fetchall()
    ranked = []
    for row in rows:
        lesson = json.loads(row['lesson'])
        symptom_terms = terms(lesson['symptom'])
        symptom_matches = query_terms & symptom_terms
        cause_matches = query_terms & (terms(lesson['cause']) - symptom_terms)
        # A shared phrase alone is weak evidence unless it covers much of the symptom.
        if len(symptom_matches) < 2 or (2 * len(symptom_matches) < len(symptom_terms) and not cause_matches):
            continue
        score = 2 * len(symptom_matches) + len(cause_matches)
        ranked.append((score, row['repo'] == repo, row, lesson))
    ranked.sort(key=lambda match: (match[0], match[1], match[2]['updated']), reverse=True)
    return [
        {'task_id': row['task_id'], 'revision': row['revision'], 'project': row['repo'],
         'scope': row['scope'], **lesson, 'evidence': json.loads(row['evidence'])}
        for _, _, row, lesson in ranked[:3]
    ]
