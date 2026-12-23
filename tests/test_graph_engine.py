import time
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app
from graph_engine import interrupt, run
import test_app


class CheckpointTests(unittest.TestCase):
    def test_reopens_after_failure_without_repeating_completed_worker(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'graph.sqlite'
            visited = []

            def verify(state):
                if not verify.recovered:
                    raise OSError('simulated interruption')
                return {'receipt': {'exit_code': 0}}

            verify.recovered = False

            def approval(state):
                self.assertEqual(interrupt({'revision': 2}), {'accepted_revision': 2})
                return {}

            handlers = {name: lambda state: {} for name in (
                'answer', 'validate_answer', 'reviewer', 'planner', 'worker', 'prepare', 'finish', 'deliver')}
            handlers.update(resolve=lambda state: {'next': 'worker'},
                            verify=verify, decide=lambda state: {'next': 'prepare'}, approval=approval)
            args = path, 'fixture', 2, handlers, {'has_reviewer': False}, lambda: None, visited.append, lambda *args: None
            with self.assertRaises(OSError):
                run(*args)
            verify.recovered = True
            self.assertIsNotNone(run(*args))
            self.assertEqual(visited.count('worker'), 1)
            self.assertEqual(visited.count('deliver'), 1)
            before = visited[:]
            self.assertIsNotNone(run(*args))
            self.assertEqual(before, visited)
            self.assertIsNone(run(*args, approved=True))
            self.assertEqual(visited[-2:], ['approval', 'finish'])


class ManualGraphTests(unittest.TestCase):
    def setUp(self):
        test_app.PilotTests.setUp(self)

    def tearDown(self):
        test_app.PilotTests.tearDown(self)

    def test_manual_team_bypasses_classifier_and_resumes_after_owner_approval(self):
        app.CONFIG['repositories']['demo']['aliases'] = ['capstone']
        role = {'mode': 'manual', 'enabled': True, 'backend': 'native', 'runtime': 'codex-chatgpt',
                'model': 'fixture-native-model', 'reasoning_effort': 'medium'}
        app.services.update_settings({'orchestration': {
            'roles': {'planner': role, 'reviewer': role},
            'pr_policy': {'demo': {'require_owner_review_before_done': True}},
        }})
        with patch.object(app, 'route', side_effect=AssertionError('No AI routing')):
            result = app.submit('/poteto-mode --skill tdd Implement greeting.py in capstone', repo='__project_alias__', workflow='team',
                                override='codex-chatgpt|fixture-native-model')
        task_id = result['task_id']
        verdict = {'approved': True, 'findings': [], 'summary': 'Checked actual diff'}
        with patch.object(app.workflows, 'harness_text', return_value='Implement and verify greeting') as planner, \
             patch.object(app.workflows, 'review_changes', return_value=verdict) as reviewer:
            app.worker(once=True)
        planner.assert_called_once()
        self.assertTrue(result['route']['pstack'])
        self.assertEqual(result['route']['pstack_skill'], 'tdd')
        self.assertIn('# TDD Bug Fix', planner.call_args.args[3])
        self.assertIn('Pstack-inspired task playbook', planner.call_args.args[3])
        self.assertNotIn('/poteto-mode', planner.call_args.args[3])
        with self.assertRaisesRegex(ValueError, 'skill names'):
            app.submit('/poteto-mode --skill ../escape Do work', workflow='single')
        reviewer.assert_called_once()
        self.assertIn('greeting.py', reviewer.call_args.args[3])
        status = app.snapshot()['tasks'][0]
        self.assertEqual(status['graph_node'], 'approval')
        self.assertEqual(status['status'], 'review')
        self.assertEqual(status['delivery']['status'], 'prepared')
        app.workflows.action(task_id, result['conversation'], 'accept_review', actor='authenticated-owner')
        with patch.object(app, 'run_child', side_effect=AssertionError('Approval must not rerun inference')):
            app.worker(once=True)
        self.assertEqual(app.snapshot()['tasks'][0]['status'], 'done')
        self.assertEqual(app.project_history('demo')[0]['task_id'], task_id)


    def test_killed_worker_recovers_at_verifier_checkpoint(self):
        entered = self.root / 'verifier-entered'
        release = self.root / 'verifier-release'
        source = self.verify.read_text()
        self.verify.write_text(
            f"from pathlib import Path\nimport time\nPath({str(entered)!r}).touch()\n"
            f"while not Path({str(release)!r}).exists(): time.sleep(0.05)\n" + source
        )
        result = app.submit('Implement greeting.py', workflow='single', override='codex-chatgpt')
        process = test_app.PilotTests.start_worker(self)
        deadline = time.monotonic() + 10
        while not entered.exists() and process.poll() is None and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertTrue(entered.exists(), 'Worker must have checkpointed before the verifier starts')
        process.kill()
        process.wait(timeout=5)
        test_app.PilotTests.start_worker(self).wait(timeout=15)
        self.assertEqual(app.snapshot()['tasks'][0]['status'], 'blocked')
        app.workflows.action(result['task_id'], result['conversation'], 'resume', actor='authenticated-owner')
        release.touch()
        test_app.PilotTests.start_worker(self).wait(timeout=15)
        self.assertEqual(app.snapshot()['tasks'][0]['status'], 'done')
        with app.db() as c:
            native_calls = c.execute('SELECT COUNT(*) FROM paw_native_calls').fetchone()[0]
        self.assertEqual(native_calls, 1)

    def test_verified_fix_recall_is_scoped_and_enters_the_worker_prompt(self):
        app.CONFIG['repositories']['other'] = dict(app.CONFIG['repositories']['demo'])
        result = app.submit('Implement greeting function for blank names', workflow='single', override='codex-chatgpt')
        task_id = result['task_id']
        payload = {
            'task_id': task_id, 'conversation': result['conversation'], 'revision': 1,
            'symptom': 'Greeting function returns an empty message for a blank name',
            'cause': 'Blank name does not trigger the default greeting',
            'fix': 'Use friend when name is empty',
            'check': 'Run the independent greeting verifier with an empty name',
        }
        request = lambda fields, **kwargs: test_app.PilotTests.request(
            self, 'POST', '/api/memory/verified-fix', fields, **kwargs)
        self.assertEqual(request(payload, auth=False)[0], 403)
        self.assertEqual(request(payload)[0], 400)
        app.worker(once=True)
        self.assertEqual(request(payload | {'revision': 2})[0], 400)
        self.assertEqual(request(payload | {'fix': 'password=fixture-secret'})[0], 400)
        code, saved = request(payload)
        self.assertEqual(code, 200)
        self.assertEqual(saved['scope'], 'project')
        self.assertEqual(app.snapshot()['tasks'][0]['fix_memory_scope'], 'project')
        query = 'Fix the greeting function for blank names'
        self.assertEqual(app.fix_memory.recall(query, 'demo')[0]['task_id'], task_id)
        self.assertEqual(app.fix_memory.recall(query, 'other'), [])
        self.assertEqual(app.fix_memory.recall(query, 'demo', frontier=True), [])
        self.assertEqual(request(payload | {'scope': 'global', 'share_frontier': True})[0], 200)
        self.assertEqual(app.fix_memory.recall(query, 'other', frontier=True)[0]['task_id'], task_id)

        next_task = app.submit(query, repo='other', workflow='single', override='codex-chatgpt')
        with patch.object(app, 'run_child', wraps=app.run_child) as child:
            app.worker(once=True)
        prompt = next(call.args[5] for call in child.call_args_list if call.kwargs.get('role') == 'worker')
        self.assertIn('Past verified fixes', prompt)
        self.assertIn('Use friend when name is empty', prompt)
        self.assertIn('check the cause before adapting', prompt)
        with app.db() as conn:
            event = conn.execute(
                "SELECT payload FROM paw_agent_events WHERE task_id=? AND event_type='memory.recalled'",
                (next_task['task_id'],),
            ).fetchone()
        self.assertIn(task_id, event['payload'])

        worktree = self.state / 'worktrees' / task_id
        (worktree / 'greeting.py').write_text('manually changed after verification')
        self.assertEqual(request(payload)[0], 400)
