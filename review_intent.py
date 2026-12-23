"""Optimistic preconditions for an explicit owner decision, not a new permission.

The caller holds the existing revision gate throughout check and operation. Older
clients that send no preconditions retain the original action contract.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import re

MAX_ARTIFACT_BYTES = 2_000_000
OWNER_ACTIONS = frozenset({"accept_review", "commit_prepared", "push_prepared", "create_pr"})


class ReviewChanged(ValueError):
    def __init__(self):
        super().__init__("The reviewed changes are no longer current. Refresh the review and inspect the evidence before deciding.")


def patch_identity(value: object) -> str:
    if not isinstance(value, str) or not re.fullmatch("[0-9a-f]{64}", value):
        raise ValueError("Expected patch identity must be a SHA-256 digest.")
    return value


def check_bytes(data: bytes, expected: str) -> None:
    if hashlib.sha256(data).hexdigest() != expected:
        raise ReviewChanged()


@dataclass(frozen=True)
class ViewedReview:
    revision: int
    patch: str | None

    @classmethod
    def parse(cls, action, revision, patch):
        if revision is None and patch is None:
            return None  # Existing API clients omitted both optional preconditions.
        if action not in OWNER_ACTIONS:
            raise ValueError("Review preconditions apply only to explicit owner decisions.")
        if type(revision) is not int or revision < 1:
            raise ValueError("Expected revision must be a positive integer.")
        return cls(revision, patch_identity(patch) if patch is not None else None)

    def check(self, app, conn, task_id, *, require_patch=False):
        job = conn.execute("SELECT revision,route FROM paw_jobs WHERE task_id=?", (task_id,)).fetchone()
        if not job or job["revision"] != self.revision:
            raise ReviewChanged()
        row = conn.execute("SELECT revision,patch_sha256,patch_path FROM paw_pr_delivery WHERE task_id=?",
                           (task_id,)).fetchone()
        needs_patch = require_patch or json.loads(job["route"]).get("workflow") in ("single", "team")
        if row is None:
            if self.patch is not None or needs_patch:
                raise ReviewChanged()
            return  # Non-code review: the revision alone identifies the reviewed result.
        if self.patch is None:
            raise ValueError("A prepared change requires the viewed patch identity and revision.")
        if row["revision"] != self.revision or row["patch_sha256"] != self.patch:
            raise ReviewChanged()
        try:
            # The file actually displayed must still correspond to the registered change.
            directory = (app.STATE / "artifacts" / task_id).resolve()
            path = (app.STATE / row["patch_path"]).resolve()
            if not path.is_relative_to(directory) or not path.is_file():
                raise ReviewChanged()
            with path.open("rb") as stream:
                data = stream.read(MAX_ARTIFACT_BYTES + 1)
            if len(data) > MAX_ARTIFACT_BYTES:
                raise ReviewChanged()
            check_bytes(data, self.patch)
            receipt = app.read_receipt(task_id, self.revision)
            if (not isinstance(receipt, dict) or receipt.get("revision") != self.revision
                    or type(receipt.get("exit_code")) is not int or receipt["exit_code"] != 0):
                raise ReviewChanged()
        except (OSError, ValueError) as exc:
            if isinstance(exc, ReviewChanged):
                raise
            raise ReviewChanged() from exc
