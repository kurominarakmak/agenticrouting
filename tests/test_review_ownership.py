"""Local owner-intent concurrency contract. No remote or delivery command is permitted."""
import inspect
from pathlib import Path
import unittest
from unittest.mock import patch

import app
import pr_delivery
import test_app as support
import workflows


class ViewedReviewTests(unittest.TestCase):
    def setUp(self):
        # On the old implementation, fail at the contract boundary; never exercise
        # an unguarded stale owner decision.
        self.assertIn("expected_revision", inspect.signature(workflows.action).parameters)
        fixture = support.PilotTests()
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        self.f = fixture
        app.services.update_settings({"orchestration":{"pr_policy":{"demo":{"require_owner_review_before_done":True}}}})
        out=app.submit("Implement a test greeting for a local concurrency check",repo="demo",workflow="single",override="codex-chatgpt|fixture-native-model")
        app.worker(once=True)
        self.task=next(t for t in app.snapshot()["tasks"] if t["id"]==out["task_id"])
        self.assertEqual(self.task["status"],"review")
        self.identity={"task_id":self.task["id"],"conversation":self.task["conversation"],
                       "expected_revision":self.task["revision"],"expected_patch_sha256":self.task["delivery"]["patch_sha256"]}

    def state(self):
        with app.db() as db:
            return (tuple(db.execute("SELECT stage,approval,revision FROM paw_jobs WHERE task_id=?",(self.task["id"],)).fetchone()),
                    tuple(db.execute("SELECT status,action_log,commit_sha,pushed_at,pr_url FROM paw_pr_delivery WHERE task_id=?",(self.task["id"],)).fetchone()),
                    tuple(db.execute("SELECT COUNT(*) FROM paw_messages WHERE task_id=?",(self.task["id"],)).fetchone()),
                    self.f.task(self.task["id"]).status)

    def test_mismatched_view_is_rejected_before_any_state_change_or_repository_command(self):
        start=self.state()
        with patch.object(pr_delivery,"_commit_locked",side_effect=AssertionError("No commit authorized")), \
             patch.object(pr_delivery,"_push_locked",side_effect=AssertionError("No push authorized")), \
             patch.object(pr_delivery,"_create_pr_locked",side_effect=AssertionError("No PR authorized")):
            for action in ("accept_review","commit_prepared","push_prepared","create_pr"):
                for stale in ({"expected_revision":self.task["revision"]+1},{"expected_patch_sha256":"0"*64}):
                    with self.subTest(action=action,field=list(stale)):
                        code,body=self.f.request("POST","/api/task/action",self.identity|stale|{"action":action})
                        self.assertEqual(code,409,body)
                        self.assertRegex(body["error"].lower(),"review|refresh|changed")
                        self.assertEqual(self.state(),start)

    def test_bad_precondition_is_not_a_legacy_request_and_current_local_review_still_works(self):
        start=self.state()
        for changed in ({"expected_revision":False},{"expected_revision":None},{"expected_patch_sha256":"not-a-patch"},{"expected_patch_sha256":None}):
            code,body=self.f.request("POST","/api/task/action",self.identity|changed|{"action":"accept_review"})
            self.assertEqual(code,400,body)
            self.assertEqual(self.state(),start)
        code,result=self.f.request("POST","/api/task/action",self.identity|{"action":"accept_review"})
        self.assertEqual(code,200,result)
        self.assertEqual(result["task_id"],self.task["id"])
        self.assertNotEqual(self.state(),start)
        self.assertIsNone(pr_delivery.snapshot(self.task["id"])["commit_sha"])

    def test_artifact_read_and_approval_fail_closed_on_unavailable_or_changed_saved_evidence(self):
        from urllib.parse import urlencode
        row=self.task["delivery"];where=self.f.state/row["patch_path"]
        route="/api/artifact?"+urlencode({"path":row["patch_path"],"expected_sha256":row["patch_sha256"]})
        start=self.state();raw=where.read_bytes()
        try:
            where.write_bytes(raw+b"\nlocal test receipt mismatch\n")
            code,body=self.f.request("GET",route)
            self.assertEqual(code,409,body)
            code,body=self.f.request("POST","/api/task/action",self.identity|{"action":"accept_review"})
            self.assertEqual(code,409,body)
            self.assertEqual(self.state(),start)
        finally:where.write_bytes(raw)
