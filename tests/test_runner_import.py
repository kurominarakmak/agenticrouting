"""Loading fixture tests must leave the upstream runtime's top-level tools namespace alone."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class FixtureImportTests(unittest.TestCase):
    def test_discovery_before_loading_an_upstream_tools_package(self):
        # Model the real order in unittest discovery: project test modules first,
        # then the Hermes checkout is placed on sys.path during app initialization.
        repo = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as raw:
            temp = Path(raw)
            namespace = temp / "tools"
            namespace.mkdir()
            (namespace / "__init__.py").write_text("")
            (namespace / "registry.py").write_text("origin = 'upstream runtime'")
            code = """
import sys
sys.path[:0] = [sys.argv[1] + '/tests', sys.argv[1]]
import test_ui_fixture_isolation
sys.path.insert(0, sys.argv[2])
from tools.registry import origin
assert origin == 'upstream runtime'
"""
            result = subprocess.run([sys.executable, "-I", "-c", code, str(repo), str(temp)],
                                    cwd=temp, env={"PATH": os.defpath, "HOME": str(temp)},
                                    capture_output=True, text=True, timeout=15)
            self.assertEqual(result.returncode, 0, result.stderr)
