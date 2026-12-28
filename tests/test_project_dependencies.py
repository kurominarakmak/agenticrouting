"""API-to-frontend acceptance workflow over two disposable Git repositories."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

import app
import test_app


BACKEND = '''import json
from http.server import BaseHTTPRequestHandler, HTTPServer


def status():
    return {"status": "ok"}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/api/status":
            self.send_error(404)
            return
        body = json.dumps(status()).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        print(server.server_port, flush=True)
        server.serve_forever()
'''

FRONTEND = '''export async function statusLabel(baseUrl) {
  const response = await fetch(baseUrl + "/api/status");
  const data = await response.json();
  return data.status;
}
'''

FRONTEND_TEST = '''import assert from "node:assert/strict";
import test from "node:test";
import { statusLabel } from "./status.mjs";

test("renders the status and API contract version from the real backend", async () => {
  assert.equal(await statusLabel(process.argv[2]), "ok (v2)");
});
'''

INTEGRATION = '''import os
from pathlib import Path
import subprocess
import sys

upstream = Path(os.environ["SYNTROPIC_UPSTREAM_WORKTREE"])
with subprocess.Popen([sys.executable, str(upstream / "api.py")], stdout=subprocess.PIPE, text=True) as server:
    try:
        port = int(server.stdout.readline())
        print("Testing frontend against a live disposable backend over HTTP", flush=True)
        result = subprocess.run([os.environ.get("NODE_FOR_FIXTURE", "node"), "status.test.mjs", f"http://127.0.0.1:{port}"])
    finally:
        server.terminate()
    raise SystemExit(result.returncode)
'''

HARNESS = '''import json
from pathlib import Path
import subprocess
import sys

args = sys.argv[1:]
if args[:2] == ["login", "status"]:
    print("Logged in using ChatGPT")
    sys.exit()
if args[0] == "sandbox":
    sys.exit(subprocess.call(args[args.index("--") + 1:]))
prompt = sys.stdin.read()
assert "Use API contract v2 for both applications." in prompt
if Path("api.py").is_file():
    assert "Backend project context marker." in prompt
    assert "Frontend project context marker." not in prompt
    assert "Add the version field to /api/status." in prompt
    path = Path("api.py")
    path.write_text(path.read_text().replace('{"status": "ok"}', '{"status": "ok", "version": 2}'))
else:
    assert "Frontend project context marker." in prompt
    assert "Backend project context marker." not in prompt
    assert "Render the version alongside the status." in prompt
    source = prompt.split("read-only worktree. Make changes only in your assigned repository: ", 1)[1].splitlines()[0]
    upstream = json.loads(source)
    assert '"version": 2' in (Path(upstream["worktree"]) / "api.py").read_text()
    path = Path("status.mjs")
    path.write_text(path.read_text().replace("return data.status;", "return data.status + ` (v${data.version})`;"))
Path(args[args.index("-o") + 1]).write_text("Fixture applied its configured repository change.")
'''


class ProjectDependenciesTests(unittest.TestCase):
    def test_status_api_handoff_stops_at_two_independent_reviews(self):
        fixture = test_app.PilotTests()
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        backend = fixture.repo
        frontend = fixture.root / 'frontend'
        subprocess.run(['git', 'init', '-q', str(frontend)], check=True)
        (backend / 'api.py').write_text(BACKEND)
        (frontend / 'status.mjs').write_text(FRONTEND)
        (frontend / 'status.test.mjs').write_text(FRONTEND_TEST)
        for repo in (backend, frontend):
            app.command(['git', 'add', '.'], repo)
            app.command(['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', 'commit', '-m', 'Baseline'], repo)

        fixture.fake.write_text(f'#!{sys.executable}\n' + HARNESS)
        backend_test = fixture.root / 'backend-test.py'
        backend_test.write_text('from api import status\nassert status() == {"status": "ok", "version": 2}\nprint("PASS: API status includes version 2")\n')
        integration = fixture.root / 'frontend-integration.py'
        node = shutil.which('node')
        self.assertIsNotNone(node)
        integration.write_text(INTEGRATION.replace('os.environ.get("NODE_FOR_FIXTURE", "node")', repr(node)))
        app.CONFIG['repositories'] = {
            'backend': {'path': str(backend), 'verify': [sys.executable, '-c', backend_test.read_text()]},
            'frontend': {'path': str(frontend), 'verify': [sys.executable, str(integration)]},
        }
        fixture.config.write_text(json.dumps(app.CONFIG))
        for name, path in (('backend', backend), ('frontend', frontend)):
            baseline = subprocess.run(app.CONFIG['repositories'][name]['verify'], cwd=path, text=True,
                                      capture_output=True, env=app.clean_env() | {'SYNTROPIC_UPSTREAM_WORKTREE': str(backend)}, timeout=20)
            self.assertEqual(baseline.returncode, 1, baseline.stdout + baseline.stderr)
            if name == 'frontend':
                self.assertIn('ok (v2)', baseline.stdout)
            self.save_evidence(f'{name}-before.log', f'Exit {baseline.returncode}\n{baseline.stdout}{baseline.stderr}')

        chat = app.submit('How many legs does a dog have?', workflow='ask', repo='')['conversation']
        with app.db() as conn, conn:
            app.message(conn, chat, 'user', 'Use API contract v2 for both applications.')
            for name in ('backend', 'frontend'):
                app.message(conn, chat, 'user', f'{name.title()} project context marker.',
                            meta={'context_repos': [name]})
        payload = {'text': 'Add API contract version 2 and display it in the frontend.', 'conversation': chat,
                   'workflow': 'single', 'override': 'codex-chatgpt', 'projects': ['frontend', 'backend'],
                   'project_dependencies': {'frontend': 'backend'},
                   'project_instructions': {'frontend': 'Render the version alongside the status.',
                                            'backend': 'Add the version field to /api/status.'}}
        status, _ = fixture.request('POST', '/api/chat', payload | {'project_dependencies': {'frontend': 'backend', 'backend': 'frontend'}})
        self.assertEqual(status, 400)
        status, result = fixture.request('POST', '/api/chat', payload)
        self.assertEqual(status, 200, result)
        frontend_id, backend_id = result['task_ids']
        conversation = result['conversation']
        def state():
            return {item['id']: item for item in app.snapshot(conversation)['tasks']}
        waiting = state()[frontend_id]
        self.assertEqual(waiting['status'], 'waiting_dependency')
        self.assertEqual(waiting['project_progress'], {
            'verification': None,
            'dependency': {'repo': 'backend', 'state': 'waiting', 'revision': 1},
        })
        first_worker = fixture.start_worker()
        self.assertEqual(first_worker.wait(timeout=30), 0)
        self.assertEqual(state()[backend_id]['status'], 'review')
        self.assertEqual(state()[frontend_id]['attempts'], 0)
        self.assertEqual(state()[frontend_id]['project_progress']['dependency']['state'], 'available')
        self.assertEqual(state()[backend_id]['project_progress']['verification']['exit_code'], 0)

        second_worker = fixture.start_worker()
        self.assertEqual(second_worker.wait(timeout=30), 0)
        tasks = state()
        for name, task_id in (('backend', backend_id), ('frontend', frontend_id)):
            task = tasks[task_id]
            self.assertEqual(task['status'], 'review', task['error'])
            receipt = app.read_receipt(task_id, 1)
            self.assertEqual(receipt['exit_code'], 0)
            self.assertEqual(task['delivery']['status'], 'prepared')
            self.assertEqual(task['approval'], 'none')
            self.assertIsNone(task['delivery']['commit_sha'])
            self.assertIsNone(task['delivery']['pr_url'])
            self.save_evidence(f'{name}.patch', (fixture.state / task['delivery']['patch_path']).read_text())
            self.save_evidence(f'{name}-after.log', f"Exit 0\n{(fixture.state / receipt['verification_log']).read_text()}")
        self.assertEqual(tasks[frontend_id]['project_progress'], {
            'verification': {'iteration': 1, 'exit_code': 0},
            'dependency': {'repo': 'backend', 'state': 'tested', 'revision': 1},
        })
        handoff = app.read_receipt(frontend_id, 1)['upstream']
        self.assertEqual(handoff['task_id'], backend_id)
        self.assertEqual(handoff['patch_sha256'], tasks[backend_id]['delivery']['patch_sha256'])
        self.save_evidence('review-state.json', json.dumps({
            name: {'task_id': task_id, 'status': tasks[task_id]['status'],
                   'approval': tasks[task_id]['approval'], 'patch_sha256': tasks[task_id]['delivery']['patch_sha256']}
            for name, task_id in [('backend', backend_id), ('frontend', frontend_id)]
        }, indent=2) + '\n')
        # A changed upstream must invalidate the dependent receipt even after both verifiers passed.
        downstream_receipt = app.read_receipt(frontend_id, 1)
        path = Path(handoff['worktree']) / 'api.py'
        original = path.read_text()
        try:
            path.write_text(original + '\n# changed after verification\n')
            with app.db() as conn, self.assertRaisesRegex(ValueError, 'changed after verification'):
                app.validate_handoff(conn, frontend_id, conversation, downstream_receipt)
        finally:
            path.write_text(original)
        self.assertEqual([state()[task_id]['status'] for task_id in (backend_id, frontend_id)], ['review', 'review'])

    @staticmethod
    def save_evidence(name, text):
        if folder := os.environ.get('SYNTROPIC_DEPENDENCY_EVIDENCE'):
            Path(folder, name).write_text(text)
