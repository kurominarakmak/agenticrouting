"""Exercise wiki publishing and recall through HTTP, native harness adapters and real Git worktrees."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

import app
import harnesses
import lesson_wiki
import test_app


class LessonWikiTests(unittest.TestCase):
    def test_upstream_zero_exit_with_missing_evidence_is_rejected(self):
        summary = '0 fidelity suspect(s), 1 evidence error(s), 0 unreferenced raw file(s)'
        report = subprocess.CompletedProcess([], 0, summary)
        with patch.object(lesson_wiki.subprocess, 'run', return_value=report):
            with self.assertRaisesRegex(ValueError, 'could not validate'):
                lesson_wiki.prepare('task', 1, 'demo', dict.fromkeys(app.fix_memory.FIELDS, 'example'),
                                    {'receipt_sha256': 'hash', 'verifier_exit_code': 0}, 0)

    def test_claude_proxy_diagnostic_does_not_hide_completed_json(self):
        warning = '[claude-code:unrecognized_model] {"model":"configured-model"}\n'
        result = json.dumps({'type': 'result', 'subtype': 'success', 'result': 'completed'})
        self.assertEqual(harnesses.response({'profile': 'claude-compatible'}, 'test', warning + result),
                         'completed')
        with self.assertRaisesRegex(ValueError, 'reported an execution error'):
            harnesses.claude_result(warning + json.dumps({'is_error': True, 'result': 'failed'}))

    def test_verified_lesson_reaches_two_harnesses_in_one_chat(self):
        fixture = test_app.PilotTests()
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        proxy = fixture.root / 'claude-proxy-fixture'
        proxy.write_text(f'#!{sys.executable}\n' + """
import json
import os
from pathlib import Path
import sys
assert os.environ['ANTHROPIC_BASE_URL'] == 'https://provider.example'
assert os.environ['ANTHROPIC_AUTH_TOKEN'] == 'fixture-proxy-credential'
assert sys.argv[sys.argv.index('--model') + 1] == 'fixture-proxy-model'
prompt = sys.stdin.read()
Path('greeting.py').write_text("def greet(name): return 'Hello, '+(name or 'friend')+'!'\\n")
print('[claude-code:unrecognized_model] {"model":"fixture-proxy-model"}', file=sys.stderr)
print(json.dumps({'type': 'result', 'subtype': 'success', 'result': 'Fixture completed.'}))
""")
        proxy.chmod(0o700)
        secret = fixture.state / 'secrets' / 'proxy-fixture.json'
        secret.parent.mkdir(mode=0o700, exist_ok=True)
        secret.write_text(json.dumps({'API_KEY': 'fixture-proxy-credential'}))
        secret.chmod(0o600)
        app.CONFIG['external_harnesses'] = {'claude-proxy': {
            'enabled': True, 'profile': 'claude-compatible', 'executable': str(proxy),
            'models': ['fixture-proxy-model'], 'base_url': 'https://provider.example',
            'secret_file': secret.name,
        }}
        other = fixture.root / 'frontend'
        app.command(['git', 'init', '-q', str(other)])
        repos = {'demo': fixture.repo, 'frontend': other}
        for name, repo in repos.items():
            (repo / 'greeting.py').write_text("def greet(name): return 'Hello, '+str(name)+'!'\n")
            app.command(['git', 'add', '.'], repo)
            app.command(['git', '-c', 'user.name=Test', '-c', 'user.email=test@localhost',
                         'commit', '-qm', 'Broken greeting baseline'], repo)
            case = "''" if name == 'demo' else 'None'
            verify = [sys.executable, '-B', '-c', f"from greeting import greet\n"
                      f"assert greet({case}) == 'Hello, friend!'\n"
                      "assert greet('Ada') == 'Hello, Ada!'\n"
                      "print('2 independent greeting cases passed')"]
            app.CONFIG['repositories'][name] = {'path': str(repo), 'verify': verify}
            baseline = subprocess.run(verify, cwd=repo, capture_output=True, text=True, timeout=10)
            self.assertEqual(baseline.returncode, 1)
            self.assertIn('AssertionError', baseline.stderr)
        fixture.config.write_text(json.dumps(app.CONFIG))

        def submit(**payload):
            code, body = fixture.request('POST', '/api/chat', payload)
            self.assertEqual(code, 200, body)
            return body

        def tasks(conversation):
            return {task['id']: task for task in app.snapshot(conversation)['tasks']}

        def worker():
            self.assertEqual(fixture.start_worker().wait(timeout=30), 0)

        seed = submit(text='Implement greeting fallback for blank names', workflow='single',
                      override='codex-chatgpt', repo='demo')
        conversation = seed['conversation']
        worker()
        self.assertEqual(tasks(conversation)[seed['task_id']]['status'], 'done')
        lesson = dict(task_id=seed['task_id'], revision=1, conversation=conversation,
                      scope='global', share_frontier=True, symptom='Greeting fallback for blank names',
                      cause='Blank input reaches formatting without a default',
                      fix='Use friend for an absent name',
                      check='Run the greeting tests for Ada and an absent name')
        code, saved = fixture.request('POST', '/api/memory/verified-fix', lesson)
        self.assertEqual(code, 200, saved)
        wiki = saved['evidence']['wiki']
        root = fixture.state / 'llm-wiki'
        page, raw = (root / wiki[key] for key in ('page', 'source'))
        self.assertIn('../../' + wiki['source'], page.read_text())
        self.assertIn(page.stem, (root / 'wiki/index.md').read_text())
        raw_before = raw.read_bytes()
        receipt_path = fixture.state / 'artifacts' / seed['task_id'] / 'receipt-1.json'
        self.assertIn(hashlib.sha256(receipt_path.read_bytes()).hexdigest().encode(), raw_before)
        self.assertIn(b'"case_count": 2', raw_before)
        self.assertIn(b'"verifier_exit_code": 0', raw_before)
        code, revised = fixture.request('POST', '/api/memory/verified-fix', lesson)
        self.assertEqual(code, 200, revised)
        self.assertEqual(revised['evidence']['wiki'], wiki)
        self.assertEqual(raw.read_bytes(), raw_before)
        self.assertEqual(list(raw.parent.glob('*.md')), [raw])
        code, rows = fixture.request('GET', '/api/memory/verified-fix')
        self.assertEqual(code, 200, rows)
        self.assertEqual(rows[0]['evidence']['wiki'], wiki)

        # Record what each CLI actually accepted over stdin, without using live providers.
        for binary in (fixture.fake, proxy):
            source = binary.read_text()
            binary.write_text(source.replace('prompt=sys.stdin.read()' if binary == fixture.fake else
                                             'prompt = sys.stdin.read()',
                f"prompt = sys.stdin.read()\nPath({str(binary) + '.prompt'!r}).write_text(prompt)", 1))

        app.services.update_settings({'orchestration': {'pr_policy': {
            name: {'require_owner_review_before_done': True} for name in repos
        }}})
        patches = []
        for name, harness, binary in (
            ('demo', 'claude-proxy', proxy),
            ('frontend', 'codex-chatgpt', fixture.fake),
        ):
            result = submit(text=f'Repair greeting fallback for blank names in {name}',
                            workflow='single', conversation=conversation, repo=name,
                            override=harness + ('|fixture-proxy-model' if harness == 'claude-proxy' else ''))
            self.assertEqual(result['conversation'], conversation)
            worker()
            task_id = result['task_id']
            task = tasks(conversation)[task_id]
            self.assertEqual(task['status'], 'review', [task.get('error'), *[
                path.read_text(errors='replace')[-2500:]
                for path in (fixture.state / 'artifacts' / task_id).glob('agent-*.jsonl')
            ]])
            self.assertEqual(task['approval'], 'none')
            self.assertFalse(task['delivery']['commit_sha'])
            receipt = app.read_receipt(task_id, 1)
            self.assertEqual(receipt['runtime'], harness)
            self.assertEqual(receipt['exit_code'], 0)
            self.assertIn('2 independent greeting cases passed',
                          (fixture.state / receipt['verification_log']).read_text())
            patch = (fixture.state / task['delivery']['patch_path']).read_text()
            self.assertIn('greeting.py', patch)
            self.assertIn("or 'friend'", patch)
            self.assertEqual(app.command(['git', 'status', '--porcelain'], repos[name]), '')
            prompt = Path(str(binary) + '.prompt').read_text()
            self.assertIn('Past verified fixes', prompt)
            self.assertIn('Use friend for an absent name', prompt)
            self.assertIn(wiki['page'], prompt)
            code, _ = fixture.request('POST', '/api/memory/verified-fix', lesson | {'task_id': task_id})
            self.assertEqual(code, 400)
            patches.append(task_id)

        project_wikis = fixture.state / 'llm-wiki/projects'
        for name, harness, task_id in zip(repos, ('claude-proxy', 'codex-chatgpt'), patches):
            root, = project_wikis.glob(f'{name}-*')
            index = (root / 'wiki/index.md').read_text()
            page, = (root / 'wiki/runs').glob(f'{task_id}-*.md')
            article = page.read_text()
            self.assertIn(page.name, index)
            self.assertNotIn(next(other for other in patches if other != task_id), index)
            self.assertIn('Status: review', article)
            self.assertIn(f'Harness: {harness}', article)
            self.assertIn('Changed files: greeting.py', article)
            self.assertIn('Verifier exit codes: 0', article)
            self.assertIn(seed['task_id'], article)
            raw, = (root / 'raw/runs').glob(f'{task_id}-*.md')
            self.assertIn('verification_log', raw.read_text())
            self.assertIn(raw.name, article)

        self.assertEqual(len(set(patches)), 2)
        self.assertTrue(all(tasks(conversation)[task_id]['status'] == 'review' for task_id in patches))

        def review_action(task_id, action):
            task = tasks(conversation)[task_id]
            code, body = fixture.request('POST', '/api/task/action', {
                'task_id': task_id, 'conversation': conversation, 'action': action,
                'expected_revision': task['revision'],
                'expected_patch_sha256': task['delivery']['patch_sha256'],
            })
            self.assertEqual(code, 200, body)
            return body

        review_action(patches[0], 'accept_review')
        worker()
        self.assertEqual(tasks(conversation)[patches[0]]['status'], 'done')
        self.assertEqual(tasks(conversation)[patches[1]]['status'], 'review')
        review_action(patches[1], 'accept_review')
        worker()
        for (name, repo), task_id in zip(repos.items(), patches):
            app.command(['git', 'config', 'user.name', 'Test'], repo)
            app.command(['git', 'config', 'user.email', 'test@localhost'], repo)
            commit = review_action(task_id, 'commit_prepared')['delivery']
            self.assertIsNone(commit['pushed_at'])
            vault, = project_wikis.glob(f'{name}-*')
            delivery_page, = (vault / 'wiki/delivery').glob(f'{task_id}-*.md')
            self.assertIn('Approved by owner', delivery_page.read_text())
            self.assertIn(commit['commit_sha'], delivery_page.read_text())
            self.assertIn(delivery_page.name, (vault / 'wiki/index.md').read_text())
