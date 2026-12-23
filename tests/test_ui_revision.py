"""The chat may revise a known task, but never overwrite a later revision."""
import json
import time
import unittest
import app
import test_app


class WorkspaceRevisionTests(unittest.TestCase):
    setUp = test_app.PilotTests.setUp
    tearDown = test_app.PilotTests.tearDown
    request = test_app.PilotTests.request

    def test_revision_precondition_is_checked_before_mutating_messages_or_task(self):
        conversation = "fixture-triage-thread"
        with app.db() as db:
            db.execute("INSERT INTO paw_conversations VALUES(?,?)", (conversation,time.time()))
            task = app.KB.create_task(db,title="Triage an ambiguous instruction",assignee="default",triage=True,
                                      workspace_kind="dir",workspace_path=str(self.repo))
            route = app.manual_route("Write a greeting","single","codex-chatgpt|fixture-native-model")
            db.execute("INSERT INTO paw_jobs(task_id,conversation,repo,revision,route) VALUES(?,?,?,?,?)",
                       (task,conversation,"demo",2,json.dumps(route)))
        def payload(revision):
            return {"text":"Replace the empty name with friend","conversation":conversation,"task_id":task,
                    "repo":"demo","workflow":"single","expected_revision":revision}
        status, refused = self.request("POST","/api/chat",payload(1))
        self.assertIn(status,(400,409))
        self.assertIn("revision",refused["error"].lower())
        with app.db() as db:
            self.assertEqual(db.execute("SELECT revision FROM paw_jobs WHERE task_id=?",(task,)).fetchone()[0],2)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM paw_messages WHERE conversation=?",(conversation,)).fetchone()[0],0)
        status, accepted = self.request("POST","/api/chat",payload(2))
        self.assertEqual(status,200)
        self.assertEqual(accepted["task_id"],task)
        with app.db() as db:
            self.assertEqual(db.execute("SELECT revision FROM paw_jobs WHERE task_id=?",(task,)).fetchone()[0],3)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM paw_jobs").fetchone()[0],1)

