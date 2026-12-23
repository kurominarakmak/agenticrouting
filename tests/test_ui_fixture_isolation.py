"""A reproducible browser run must not touch an operator's workspace, tokens, or endpoints."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

# Hermes imports a top-level tools package *after* unittest discovery. Loading
# this project's launcher by module name would reserve that name in sys.modules.
_spec = importlib.util.spec_from_file_location(
    "syntropic_ui_fixture_runner", Path(__file__).resolve().parents[1] / "tools" / "check_workspace_ui.py")
assert _spec and _spec.loader
runner = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(runner)

class BrowserHarnessTests(unittest.TestCase):
    def test_shadow_uses_tracked_runtime_and_generated_config_not_personal_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);repo=base/"checkout";repo.mkdir();out=base/"shadow";out.mkdir()
            subprocess.run(["git","init","-q",str(repo)],check=True)
            (repo/"app.py").write_text("# tracked runtime")
            (repo/"config.example.json").write_text(json.dumps({"hermes_commit":"123","hermes_source":"/not-used","repositories":{"old":{"path":"private"}},"providers":{"old":{"remote":True}}}))
            (repo/"index.html").write_text("legacy")
            subprocess.run(["git","-C",str(repo),"add","app.py","config.example.json","index.html"],check=True)
            (repo/"config.json").write_text("private value; not JSON or test configuration")
            (repo/"local-helper.py").write_text("private helper must never be included")
            (repo/"state").mkdir();(repo/"state/token").write_text("operator-test-sentinel")
            (repo/"frontend/dist").mkdir(parents=True);(repo/"frontend/dist/index.html").write_text("built")
            runner.shadow_checkout(repo,out,base/"hermes")
            self.assertEqual((out/"app.py").read_text(),"# tracked runtime")
            self.assertEqual((out/"frontend/dist/index.html").read_text(),"built")
            self.assertFalse((out/"local-helper.py").exists());self.assertFalse((out/"state").exists())
            self.assertEqual((repo/"config.json").read_text(),"private value; not JSON or test configuration")
            config=json.loads((out/"config.json").read_text())
            self.assertEqual(config["hermes_source"],str(base/"hermes"))
            self.assertFalse(config["repositories"]);self.assertFalse(config["knowledge_roots"])
            self.assertFalse(config["providers"]);self.assertFalse(config["mcp_servers"])
            self.assertFalse(config["notification_webhook"]["enabled"])

    def test_child_environment_is_allowlisted_and_home_is_disposable(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{"UI_FAKE_SECRET":"do-not-pass","SSH_AUTH_SOCK":"not-a-real-agent","GITHUB_TOKEN":"not-a-real-credential"}):
            result=runner.clean_environment(Path(d))
            self.assertEqual(result["HOME"],str(Path(d)/"home"))
            for name in ("UI_FAKE_SECRET","SSH_AUTH_SOCK","GITHUB_TOKEN","OPENAI_API_KEY"):
                self.assertNotIn(name,result)

    def test_strict_summary_rejects_missing_skipped_failed_flaky_and_zero(self):
        good={"expected":48,"unexpected":0,"skipped":0,"flaky":0}
        self.assertTrue(runner.strict_stats(good,48))
        for key,value in [("expected",47),("unexpected",1),("skipped",1),("flaky",1)]:
            self.assertFalse(runner.strict_stats(good|{key:value},48))
        self.assertFalse(runner.strict_stats({k:0 for k in good},0))

