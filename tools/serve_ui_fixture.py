"""Private test-service entry point. Only run via check_workspace_ui.py."""
from __future__ import annotations
import json
import os
from pathlib import Path
import shutil
import signal
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]


def main():
    import app
    import services
    import test_app

    receipt = Path(sys.argv[1]).resolve()
    if ROOT.name != "app" or ROOT.parent != receipt.parent or Path(os.environ["HOME"]).parent != ROOT.parent:
        raise SystemExit("Use the isolated launcher, not this service entry point.")
    fixture = test_app.PilotTests()
    fixture.setUp()
    try:
        repos = app.CONFIG["repositories"]
        repos["studio"] = repos.pop("demo")
        companion = fixture.root / "companion"
        shutil.copytree(fixture.repo, companion)
        repos["canvas"] = repos["studio"] | {"path": str(companion)}
        # Independent working trees, never aliases or paths from an operator's configuration.
        # Preserve the original two fixture names/order used by the two-project worker tests.
        for slug in ("zeta-research-ingestion-pipeline", "zeta-customer-mobile-workspace",
                     "zeta-data-contract-registry", "zeta-quality-evidence-archive",
                     "zeta-public-documentation", "zeta-repository-verification"):
            extra = fixture.root / slug
            shutil.copytree(fixture.repo, extra)
            repos[slug] = repos["studio"] | {"path": str(extra)}
        notes = fixture.root / "notes"
        notes.mkdir()
        (notes / "routing.txt").write_text("Orbit projects use a local router with offline review.")
        harness = fixture.root / "fixture-external-harness"
        harness.write_text(f"#!{sys.executable}\nimport sys\nsys.stdin.read()\nprint('Configured fixture harness answered.')\n")
        harness.chmod(0o700)
        app.CONFIG.update(
            external_harnesses={"fixture-cli": {"enabled": True, "profile": "command",
                "label": "Fixture CLI", "executable": str(harness), "models": ["fixture-answer-model"]}},
            # This synthetic, DISABLED adapter exercises exact IDs in the owner form. It is never contacted.
            providers={"list-editor-fixture": {"type": "openai-compatible", "base_url": "http://127.0.0.1:1234/v1",
                "enabled": False, "remote": False, "reasoning_parameter": "reasoning_effort",
                "models": ["initial-fixture-model"]}},
            codex_reasoning_efforts_by_model={"fixture-native-model": ["low", "medium", "high", "max"]},
            codex_fast_models=["fixture-native-model"], knowledge_roots={
                "workspace-notes": {"path": str(notes), "share_frontier": False}},
            mcp_python=sys.executable, mcp_servers={"ui-fixture": {
                "enabled": True, "transport": "stdio", "command": sys.executable,
                "args": [str(ROOT / "tests/mcp_fixture.py")],
                "allowed_tools": {"read_status": "read"}, "finance": False}})
        fixture.config.write_text(json.dumps(app.CONFIG))
        services.index_root("workspace-notes")

        # Genuine task graph/worktrees, detached worker and verifier; deterministic test CLI only.
        for title, repo, needs_owner in [
            ("Implement the greeting fallback for blank display names", "studio", False),
            ("Review the greeting fallback in the companion project", "canvas", True),
        ]:
            services.update_settings({"orchestration": {"pr_policy": {
                n: {"require_owner_review_before_done": needs_owner} for n in repos}}})
            app.submit(title, repo=repo, workflow="single", override="codex-chatgpt|fixture-native-model")
            app.worker(once=True)
        expected = {t["status"] for t in app.snapshot()["tasks"]}
        if not {"done", "review"} <= expected:
            raise RuntimeError(f"Fixture failed authenticated worker preflight: {sorted(expected)}")
        with app.db() as db:
            for i in range(6):
                conv = "fixture-triage-owner" if i == 0 else f"fixture-attention-{i}"
                title = ("Clarify the greeting requirement before implementation" if i == 0
                         else f"Owner clarification {i}")
                db.execute("INSERT INTO paw_conversations VALUES(?,?)", (conv, time.time()))
                task = app.KB.create_task(db, title=title, assignee="default", triage=True,
                    workspace_kind="dir", workspace_path=str(fixture.repo))
                route = app.manual_route(title, "single", "codex-chatgpt|fixture-native-model")
                db.execute("INSERT INTO paw_jobs(task_id,conversation,repo,route,activity) VALUES(?,?,?,?,?)",
                    (task, conv, "studio", json.dumps(route), "Needs revised instructions from the owner"))
                app.message(db, conv, "user", title, task)
                if i == 0:
                    app.message(db, conv, "assistant", "Clarification needed.", task)
        # Negative branches must come from the real worker, not synthetic active/failed rows.
        # Restore both files before the ordinary worker serves any user-driven fixture tests.
        verifier = fixture.verify.read_bytes()
        mode = fixture.root / "mode"
        assert not mode.exists()
        try:
            fixture.verify.write_text("raise AssertionError('Fixture acceptance marker: the greeting check failed.')\n")
            failed = app.submit("Implement an isolated greeting with a failed acceptance check", repo="studio",
                workflow="single", override="codex-chatgpt|fixture-native-model")
            app.worker(once=True)
            row = next(t for t in app.snapshot()["tasks"] if t["id"] == failed["task_id"])
            failure_receipt = fixture.state / "artifacts" / row["id"] / f"receipt-{row['revision']}.json"
            assert row["status"] == "failed" and json.loads(failure_receipt.read_text())["exit_code"] != 0
            mode.write_text("fail")
            stopped = app.submit("Implement a greeting in an interrupted local worker", repo="studio",
                workflow="single", override="codex-chatgpt|fixture-native-model")
            app.worker(once=True)
            row = next(t for t in app.snapshot()["tasks"] if t["id"] == stopped["task_id"])
            assert row["status"] == "failed" and not any(p.endswith(f"/receipt-{row['revision']}.json") for p in row["artifacts"])
        finally:
            fixture.verify.write_bytes(verifier)
            mode.unlink(missing_ok=True)
        fixture.start_worker(once=False)
        target = {"schema": "syntropic-disposable-ui-v1", "url": f"http://127.0.0.1:{fixture.server.server_port}/ui/",
                  "tokenFile": str(fixture.state / "token")}
        staging = receipt.with_suffix(".pending")
        staging.write_text(json.dumps(target))
        os.chmod(staging, 0o600)
        staging.replace(receipt)
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        while True:
            time.sleep(60)
    finally:
        fixture.tearDown()


if __name__ == "__main__":
    main()
