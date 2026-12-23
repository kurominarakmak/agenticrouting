"""A local driver's two settings forms cannot silently replace each other's current configuration."""
import unittest
import test_app as fixture_support


class SettingsRevisionTests(unittest.TestCase):
    def setUp(self):
        case = fixture_support.PilotTests()
        case.setUp()
        self.addCleanup(case.tearDown)
        self.f = case

    def settings(self):
        code, response = self.f.request("GET", "/api/state")
        self.assertEqual(code, 200)
        value = response["settings"]
        # Stop before any attempted stale save on the previous, unversioned implementation.
        self.assertIs(type(value.get("orchestration_revision")), int)
        return value

    def edit(self, n, **precondition):
        return self.f.request("POST", "/api/settings", {
            "orchestration": {"policy": {"native_call_budget": n}}, **precondition,
        })

    def test_current_owner_edit_succeeds_and_stale_owner_edit_cannot_replace_it(self):
        before = self.settings()
        seen = before["orchestration_revision"]
        code, saved = self.edit(29, expected_orchestration_revision=seen)
        self.assertEqual(code, 200, saved)
        self.assertGreater(saved["orchestration_revision"], seen)
        code, detail = self.edit(17, expected_orchestration_revision=seen)
        self.assertEqual(code, 409, detail)
        current = self.settings()
        self.assertEqual(current["orchestration"]["policy"]["native_call_budget"], 29)
        self.assertEqual(current["orchestration_revision"], saved["orchestration_revision"])

    def test_legacy_configuration_edit_advances_revision_but_unrelated_preference_does_not(self):
        before = self.settings()
        seen = before["orchestration_revision"]
        code, result = self.f.request("POST", "/api/settings", {"notifications": not before["notifications"]})
        self.assertEqual(code, 200, result)
        self.assertEqual(result["orchestration_revision"], seen)
        code, result = self.edit(31)
        self.assertEqual(code, 200, result)
        self.assertGreater(result["orchestration_revision"], seen)
        for value in (False, None, -1, "3"):
            code, error = self.edit(22, expected_orchestration_revision=value)
            self.assertEqual(code, 400, error)
        self.assertEqual(self.settings()["orchestration"]["policy"]["native_call_budget"], 31)
