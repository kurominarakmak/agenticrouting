import json
import sys
import unittest

import app
import harnesses
import test_app

PATCH = """diff --git a/greeting.py b/greeting.py
new file mode 100644
--- /dev/null
+++ b/greeting.py
@@ -0,0 +1 @@
+def greet(name): return 'Hello, '+(name or 'friend')+'!'
"""


class HarnessTests(unittest.TestCase):
    def setUp(self):
        self.fixture = test_app.PilotTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.tearDown)
        fake = self.fixture.root / 'fixture-adapter'
        fake.write_text(f'#!{sys.executable}\nPATCH = {PATCH!r}\n' + '''
import json
from pathlib import Path
import sys
args = sys.argv[1:]
payload = sys.stdin.read()
if "--tools" in args:
    assert "--no-extensions" in args
    allowed = args[args.index("--tools")+1]
    assert "bash" not in allowed
    if "write" in allowed:
        Path("greeting.py").write_text("def greet(name): return 'Hello, '+(name or 'friend')+'!'\\n")
    print("Pi fixture answered")
elif "--sandbox" in args and "--mode" in args:
    assert "--force" not in args and "--yolo" not in args
    assert "--model" in args
    if args[args.index("--mode")+1] == "ask":
        print(json.dumps({"type":"result","subtype":"success","result":PATCH,"usage":{"inputTokens":19,"outputTokens":7}}))
    else:
        assert json.loads(payload)["event"] == "user"
        print(json.dumps({"event":"result","result":{"status":"SUCCESS","response":PATCH,"usage":{"input_tokens":18,"output_tokens":5}}}))
else:
    assert args == ["--model=fixture-model"]
    assert "greeting" in payload.lower()
    print(PATCH)
''')
        fake.chmod(0o700)
        app.CONFIG['external_harnesses'] = {
            'pi': {'enabled':True,'executable': str(fake), 'models':['fixture-model'], 'mode':'edit',
                   'reasoning_efforts_by_model':{'fixture-model':['medium']}},
            'cursor': {'enabled':True,'executable': str(fake), 'models':['fixture-model']},
            'antigravity': {'enabled':True,'executable': str(fake), 'models':['fixture-model']},
            'custom-fixture': {'enabled':True,'profile':'command','executable':str(fake), 'models':['fixture-model'],
                               'mode':'patch','read_args':['--model={model}']},
        }

    def test_harnesses_run_on_disposable_worktrees_and_stop_at_review(self):
        app.CONFIG['verifier_sandbox'] = [str(self.fixture.fake), 'sandbox', '--']
        app.CONFIG['codex'] = '/nonexistent-codex-for-this-fixture'
        for runtime in ('pi', 'cursor', 'antigravity', 'custom-fixture'):
            with self.subTest(runtime=runtime):
                params = {'text':'Implement greeting.py','repo':'demo','workflow':'single','override':runtime}
                if runtime == 'pi':
                    params['reasoning_effort'] = 'medium'
                status, result = self.fixture.request('POST','/api/chat',params)
                self.assertEqual(status,200,result)
                app.worker(once=True)
                task = next(item for item in app.snapshot()['tasks'] if item['id']==result['task_id'])
                self.assertEqual(task['status'],'review',task['error'])
                self.assertIsNone(task['delivery']['commit_sha'])
                self.assertEqual(app.read_receipt(task['id'],1)['exit_code'],0)
                with app.db() as conn:
                    call = conn.execute('SELECT provider, native, finished FROM paw_provider_calls WHERE task_id=?',
                                        (task['id'],)).fetchone()
                self.assertEqual(tuple(call)[:2],(runtime,1))
                self.assertIsNotNone(call['finished'])
        self.assertFalse((self.fixture.repo/'greeting.py').exists())

    def test_read_only_and_exact_models_enforced_at_submission(self):
        app.CONFIG['external_harnesses']['pi']['mode'] = 'read-only'
        payload = {'text': 'Explain the greeting contract','workflow':'ask','override':'pi'}
        status, result = self.fixture.request('POST','/api/chat',payload)
        self.assertEqual((status,result['answer']),(200,'Pi fixture answered'))
        self.assertEqual(self.fixture.request('POST','/api/chat',payload | {'workflow':'single','repo':'demo'})[0],400)
        self.assertEqual(self.fixture.request('POST','/api/chat',payload | {'override':'pi|different'})[0],400)
        runtimes = app.services.discover(force=True)['runtimes']
        self.assertTrue(any(row['id']=='pi' and row['external'] and 'workspace-write' not in row['capabilities'] for row in runtimes))

    def test_antigravity_reports_failed_turn_even_at_exit_zero(self):
        with self.assertRaisesRegex(ValueError,'execution error'):
            harnesses.response({},'antigravity',json.dumps({'event':'result','result':{'status':'ERROR','response':''}}))
