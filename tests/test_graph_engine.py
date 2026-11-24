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
            result = app.submit('Implement greeting.py in capstone', repo='__project_alias__', workflow='team',
                                override='codex-chatgpt|fixture-native-model')
        task_id = result['task_id']
        verdict = {'approved': True, 'findings': [], 'summary': 'Checked actual diff'}
        with patch.object(app.workflows, 'harness_text', return_value='Implement and verify greeting') as planner, \
             patch.object(app.workflows, 'review_changes', return_value=verdict) as reviewer:
            app.worker(once=True)
        planner.assert_called_once()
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
