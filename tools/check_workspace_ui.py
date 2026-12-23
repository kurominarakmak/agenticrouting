"""Build and check the real web UI against a disposable, local-only application.

See frontend/UI-VERIFICATION.md. No package installation, owner config or credentials.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import importlib.util
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time

REPO = Path(__file__).resolve().parents[1]
PIN = "9adc6071904dba099b667700f3ec177b3fb95eca"
BROWSER_FILES = frozenset({
    "workspace.spec.ts", "bench.spec.ts", "product.spec.ts", "lifecycle.spec.ts",
    "ownership.spec.ts", "resilience.spec.ts", "access-and-actions.spec.ts",
    "navigation-data.spec.ts", "stitch-journeys.spec.ts", "device-permission.spec.ts", "mobile-safe-area.spec.ts", "decision-review.spec.ts", "owner-intent.spec.ts", "draft-scope.spec.ts", "workspace-continuity.spec.ts", "settings-intent.spec.ts", "event-lifecycle.spec.ts", "project-scope-layout.spec.ts", "short-composer.spec.ts", "operator-list-entry.spec.ts", "connect-file.spec.ts", "project-disclosure.spec.ts", "failure-evidence.spec.ts", "provider-capabilities.spec.ts",
})
LEGACY = {"app.js", "components.js", "style.css", "index.html", "config.example.json"}


def clean_environment(root: Path) -> dict[str, str]:
    """Never pass through HOME, provider keys, git/SSH agents or injected proxies."""
    home, temp = root / "home", root / "tmp"
    for directory in (home, temp):
        directory.mkdir(exist_ok=True, mode=0o700)
    bins = [str(Path(exe).parent) for key in ("node", "npm", "git")
            if (exe := shutil.which(key))]
    return {
        "HOME": str(home), "TMPDIR": str(temp), "XDG_CONFIG_HOME": str(home / ".config"),
        "XDG_CACHE_HOME": str(home / ".cache"), "PATH": os.pathsep.join(dict.fromkeys(
            [*bins, *os.defpath.split(os.pathsep)])), "LANG": "C.UTF-8",
        "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_TERMINAL_PROMPT": "0", "PYTHONNOUSERSITE": "1", "PYTHONDONTWRITEBYTECODE": "1",
        "npm_config_audit": "false", "npm_config_fund": "false", "CI": "1",
    }


def shadow_checkout(repo: Path, out: Path, hermes: Path) -> None:
    """Stage tracked public runtime sources only. Never copy an existing installation."""
    repo, out = repo.resolve(), out.resolve()
    tracked = subprocess.check_output(["git", "-C", str(repo), "ls-files", "-z"]).split(b"\0")
    for raw in filter(None, tracked):
        name = os.fsdecode(raw)
        rel = Path(name)
        allowed = ((len(rel.parts) == 1 and (rel.suffix == ".py" or name in LEGACY))
                   or name in {"tests/test_app.py", "tests/mcp_fixture.py", "tools/serve_ui_fixture.py"}
                   or name.startswith(("assets/", "docs/project-skills/", "docs/pstack-upstream/")))
        if not allowed:
            continue
        src = repo / rel
        if src.resolve() != src or not src.is_file():
            raise ValueError(f"Tracked runtime path is not a regular in-repo file: {rel}")
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
    dist = repo / "frontend/dist"
    if not (dist / "index.html").is_file():
        raise ValueError("Build frontend first; generated index.html missing.")
    for src in sorted(dist.rglob("*")):
        rel = src.relative_to(dist)
        if src.is_symlink() or src.resolve() != src:
            raise ValueError("Generated frontend must contain only ordinary in-repo files.")
        if not src.is_file() or not (str(rel) == "index.html" or rel.parts[0] == "bundles"):
            continue
        target = out / "frontend/dist" / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
    cfg = json.loads((out / "config.example.json").read_text())
    cfg.update(hermes_source=str(hermes), repositories={}, providers={}, knowledge_roots={},
               mcp_servers={}, notification_webhook={"enabled": False, "url": "", "include_titles": False},
               remote_origin="", claude=str(out / "no-claude"), dsh={"enabled": False},
               glm={"enabled": False}, prevent_idle_sleep=False)
    (out / "config.json").write_text(json.dumps(cfg))


def strict_stats(stats: dict, expected: int) -> bool:
    return (expected > 0 and stats.get("expected") == expected
            and all(stats.get(key) == 0 for key in ("unexpected", "flaky", "skipped")))


def planned_tests(suites: list) -> dict[str, str]:
    cases = {}
    for suite in suites:
        for spec in suite.get("specs", []):
            cases[spec["id"]] = Path(spec["file"]).name
        cases.update(planned_tests(suite.get("suites", [])))
    return cases


def run(cmd: list, cwd: Path, env: dict, **kwargs):
    return subprocess.run(cmd, cwd=cwd, env=env, check=True, text=True, **kwargs)


def browser_path(frontend: Path, selected: Path | None) -> Path:
    if selected:
        browser = selected.expanduser().resolve()
    else:
        # Resolves the installed binary only, never a browser profile or its credentials.
        check = subprocess.check_output(["node", "-e",
            "process.stdout.write(require('playwright').chromium.executablePath())"],
            cwd=frontend, text=True)
        browser = Path(check.strip()).resolve()
    if not browser.is_file() or not os.access(browser, os.X_OK):
        raise ValueError("Install Playwright Chromium or provide an executable with --browser.")
    return browser


@contextmanager
def fixture(shadow: Path, root: Path, env: dict):
    receipt = root / "fixture.json"
    log_path = root / "service.log"
    # Standard-library guard is loaded in the fixture HTTP service and worker; no
    # local/remote model endpoints may be contacted. The only MCP server is stdio.
    guard = root / "guard"
    guard.mkdir()
    (guard / "sitecustomize.py").write_text(
        "import socket, sys\n"
        "def _offline(event, args):\n"
        "    if event == 'socket.connect' and args[0].family in (socket.AF_INET, socket.AF_INET6):\n"
        "        raise OSError('UI test fixture: outbound TCP disabled')\n"
        "    if event == 'socket.getaddrinfo' and args[0] not in (None, '', 'localhost', '127.0.0.1', '::1'):\n"
        "        raise OSError('UI test fixture: external DNS disabled')\n"
        "sys.addaudithook(_offline)\n"
    )
    with log_path.open("w") as log:
        proc = subprocess.Popen([sys.executable, "-u", str(shadow/"tools/serve_ui_fixture.py"), str(receipt)],
            cwd=shadow, env=env | {"PYTHONPATH": str(guard)},
            stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        until = time.monotonic() + 100
        while not receipt.exists():
            if proc.poll() is not None or time.monotonic() > until:
                raise RuntimeError("Local test server did not start:\n" + log_path.read_text()[-4000:])
            time.sleep(0.1)
        meta = json.loads(receipt.read_text())
        yield {"SYNTROPIC_FIXTURE_RECEIPT": str(receipt), "SYNTROPIC_URL": meta["url"],
               "SYNTROPIC_TOKEN_FILE": meta["tokenFile"], "SYNTROPIC_UI_FIXTURE": "1",
               "SYNTROPIC_UI_MCP_SERVER": "ui-fixture", "SYNTROPIC_MULTI_PROJECT_FIXTURE": "1"}
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=12)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--hermes", type=Path, required=True, help="local pinned Hermes source checkout")
    p.add_argument("--browser", type=Path, help="optional local Chromium executable")
    p.add_argument("--report", type=Path, help="new JSON file; excludes access tokens and user paths")
    p.add_argument("--serve-seconds", type=int, default=0,
                   help="serve a local disposable demo instead of running tests, max 3600 seconds")
    args = p.parse_args()
    if args.serve_seconds not in range(0, 3601):
        p.error("--serve-seconds must be 0..3600")
    if args.report and args.report.exists():
        p.error("--report must be a new file")
    for m in ("langgraph", "mcp", "yaml", "jsonschema"):
        if not importlib.util.find_spec(m):
            p.error(f"Missing Python dependency {m}: install requirements-ui-fixture.txt in a venv.")
    hermes = args.hermes.expanduser().resolve()
    if subprocess.check_output(["git", "-C", str(hermes), "rev-parse", "HEAD"], text=True).strip() != PIN:
        p.error(f"Hermes checkout must be at {PIN}; do not use an arbitrary checkout.")
    frontend = REPO / "frontend"
    if not (frontend/"node_modules/@playwright/test/cli.js").is_file():
        p.error("Run npm ci --prefix frontend first (matching the committed lockfile).")
    browser = None if args.serve_seconds else browser_path(frontend, args.browser)
    with tempfile.TemporaryDirectory(prefix="syntropic-ui-check-") as temp:
        root = Path(temp).resolve()
        env = clean_environment(root)
        run(["npm", "run", "build"], frontend, env)
        if not args.serve_seconds:
            run(["npm", "run", "test:components"], frontend, env)
        shadow = root / "app"
        shadow.mkdir()
        shadow_checkout(REPO, shadow, hermes)
        with fixture(shadow, root, env) as target:
            if args.serve_seconds:
                print("Disposable demo:", target["SYNTROPIC_URL"],
                      "\nOne-time fixture token file:", target["SYNTROPIC_TOKEN_FILE"],
                      "\nExpires in", args.serve_seconds, "seconds; Ctrl-C to close.", flush=True)
                time.sleep(args.serve_seconds)
                return
            result = root / "results.json"
            env.update(target, SYNTROPIC_CHROMIUM=str(browser), SYNTROPIC_TEST_OUTPUT=str(root/"artifacts"))
            cli = ["node", "node_modules/@playwright/test/cli.js", "test"]
            plan = json.loads(run(cli+["--list", "--reporter=json"], frontend, env, capture_output=True).stdout)
            tests = planned_tests(plan.get("suites", []))
            missing = BROWSER_FILES - set(tests.values())
            if missing or not tests:
                raise RuntimeError("Missing required test files: " + ", ".join(sorted(missing)))
            run(cli, frontend, env | {"SYNTROPIC_JSON_REPORT": str(result)})
            data = json.loads(result.read_text())
            if not strict_stats(data["stats"], len(tests)) or set(planned_tests(data["suites"])) != set(tests):
                raise RuntimeError(f"Strict gate failed: {data.get('stats')}; planned {len(tests)}.")
            summary = {
                "commit": run(["git", "rev-parse", "HEAD"], REPO, env, capture_output=True).stdout.strip(),
                "hermes": PIN, "chromium": run([str(browser), "--version"], frontend, env, capture_output=True).stdout.strip(),
                "planned": len(tests), "passed": data["stats"]["expected"], "skipped": 0, "failed": 0, "flaky": 0,
                "testFiles": sorted(set(tests.values())), "localOnly": True,
                "scope": "Real HTTP, SQLite, Hermes, worker, verification and MCP stdio; deterministic native CLI, no external account.",
            }
            report = json.dumps(summary, indent=2) + "\n"
            if args.report:
                with args.report.open("x") as f:
                    f.write(report)
            print(report, end="")


if __name__ == "__main__":
    main()
