"""The workspace badge and history cursor must not be inferred from a bounded view."""
import json
import unittest
import app
import test_app as test_support


class WorkspaceWindowTests(unittest.TestCase):
    setUp = test_support.PilotTests.setUp
    tearDown = test_support.PilotTests.tearDown
    request = test_support.PilotTests.request

    def test_unread_total_includes_notifications_outside_latest_fifty(self):
        with app.db() as c:
            for i in range(51):
                c.execute("INSERT INTO paw_notifications(kind,text,created,seen) VALUES('fixture',?,?,?)",
                          (f"Notice {i}", i, int(i > 0)))
        status, state = self.request("GET", "/api/state")
        self.assertEqual(status, 200)
        self.assertEqual(len(state["notifications"]), 50)
        self.assertTrue(all(n["seen"] for n in state["notifications"]))
        self.assertEqual(state["notification_unread_total"], 1)
        self.assertEqual(self.request("POST", "/api/notifications/seen", {})[0], 200)
        self.assertEqual(self.request("GET", "/api/state")[1]["notification_unread_total"], 0)

    def test_next_offset_counts_only_history_window_not_supplemental_active_tasks(self):
        ids = []
        with app.db() as c:
            for n in range(109):
                task = app.KB.create_task(c,title=f"History {n}",assignee="default",
                                          workspace_kind="dir",workspace_path=str(self.repo))
                if n >= 5:
                    app.KB.complete_task(c,task,summary="fixture",fire_lifecycle_hook=False)
                c.execute("INSERT INTO paw_jobs(task_id,conversation,repo,route) VALUES(?,?,?,?)",
                          (task, "window", "demo", json.dumps({"mode":"job","runtime":"fixture"})))
                ids.append(task)
        a = self.request("GET", "/api/state")[1]
        self.assertEqual(len(a["tasks"]), 105)
        self.assertEqual(a["task_next_offset"], 100)
        b = self.request("GET", "/api/state?offset=" + str(a["task_next_offset"]))[1]
        self.assertIsNone(b["task_next_offset"])
        self.assertEqual({t["id"] for t in a["tasks"]+b["tasks"]}, set(ids))

