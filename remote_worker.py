"""Delegate a patch to an enrolled Syntropic host, then verify it locally."""
import hashlib
import json
import re
import subprocess
import time
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('Remote worker redirect refused')


def run(app, spec, job, worktree, artifact, prompt, selection, deadline, current):
    remote_repo = spec.get('repo')
    origin = spec.get('origin')
    if not isinstance(remote_repo, str) or not remote_repo or not isinstance(origin, str):
        raise ValueError('Enrolled remote worker requires an origin and repository')
    origin = origin.rstrip('/')
    url = urlsplit(origin)
    if (url.scheme != 'https' and not (url.scheme == 'http' and url.hostname == '127.0.0.1')
            or not url.hostname or url.username or url.password or url.path or url.query or url.fragment):
        raise ValueError('Remote worker requires an enrolled HTTPS origin or an IPv4 loopback test origin')
    secret_name = spec.get('token_file', '')
    if not isinstance(secret_name, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,70}', secret_name):
        raise ValueError('Remote worker requires a token filename under state/secrets')
    folder = (app.STATE / 'secrets').resolve()
    secret = (folder / secret_name).resolve()
    if secret.parent != folder or not secret.is_file() or secret.stat().st_mode & 0o077:
        raise ValueError('Set an owner-only token file for the remote worker')
    token = secret.read_text().strip()
    if not token or '\n' in token:
        raise ValueError('Invalid remote worker token')
    opener = build_opener(ProxyHandler({}), NoRedirect())

    def call(path, payload=None, raw=False):
        request = Request(origin + path, data=json.dumps(payload).encode() if payload is not None else None,
                          headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
        with opener.open(request, timeout=8) as response:
            value = response.read(2_000_001)
        if len(value) > 2_000_000:
            raise ValueError('Remote worker response is too large')
        return value if raw else json.loads(value)

    rev = job['revision']
    base_commit = app.command(['git','rev-parse','HEAD'], worktree)
    intent = artifact / f'remote-worker-{rev}.json'
    if intent.exists():
        remote = json.loads(intent.read_text())
        if remote.get('origin') != origin or remote.get('base_commit') != base_commit or not remote.get('task_id'):
            raise ValueError('Remote dispatch is ambiguous. Check the enrolled host before submitting a new revision.')
    else:
        remote = {'origin': origin, 'base_commit': base_commit}
        with intent.open('x') as file:
            json.dump(remote, file)
        submitted = call('/api/chat', {
            'text': prompt, 'repo': remote_repo, 'workflow': 'single', 'worker_base': base_commit,
            'override': selection['runtime'] + '|' + selection['model'],
            'reasoning_effort': selection.get('reasoning_effort'), 'fast_mode': selection.get('fast_mode',False),
        })
        remote.update(task_id=submitted['task_id'], conversation=submitted['conversation'])
        replacement = intent.with_suffix('.tmp')
        replacement.write_text(json.dumps(remote))
        replacement.replace(intent)

    remote_id = remote['task_id']
    if not isinstance(remote_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', remote_id):
        raise ValueError('Remote worker returned an invalid task identifier')
    try:
        while time.monotonic() < deadline:
            if app.WORKER_STOP.is_set():
                raise app.Interrupted('Worker shutdown; remote task preserved')
            current()
            state = call('/api/state?' + urlencode({'task': remote_id}))
            candidate = next((row for row in state['tasks'] if row['id'] == remote_id
                              and row['conversation'] == remote['conversation']), None)
            if candidate and candidate['status'] in ('review', 'done'):
                break
            if candidate and candidate['status'] in ('blocked','failed','cancelled','paused','awaiting_approval'):
                raise ValueError('Remote worker needs attention on its enrolled host')
            time.sleep(0.6)
        else:
            raise TimeoutError('Remote worker timed out; its task is preserved on the enrolled host')
    except app.Interrupted as exc:
        if str(exc) in ('Cancelled', 'Paused', 'Instruction superseded'):
            action = 'pause' if str(exc) == 'Paused' else 'cancel'
            try:
                call('/api/task/action', {'task_id': remote_id, 'conversation': remote['conversation'], 'action': action})
            except (OSError, ValueError):
                remote['stop_unconfirmed'] = True
                intent.write_text(json.dumps(remote))
        raise

    delivery = candidate.get('delivery') or {}
    revision = candidate['revision']
    receipt = call('/api/artifact?' + urlencode({'path': f'artifacts/{remote_id}/receipt-{revision}.json'}))
    if not delivery.get('publish_allowed') or receipt.get('base_commit') != base_commit or receipt.get('exit_code') != 0:
        raise ValueError('Remote patch must match the clean base and have a passing acceptance receipt')
    digest = delivery['patch_sha256']
    patch_path = delivery['patch_path']
    if not isinstance(patch_path,str) or not patch_path.startswith(f'artifacts/{remote_id}/') or '..' in patch_path.split('/'):
        raise ValueError('Remote patch must belong to this task')
    patch = call('/api/artifact?' + urlencode({'path': patch_path, 'expected_sha256': digest}), raw=True)
    if hashlib.sha256(patch).hexdigest() != digest:
        raise ValueError('Remote patch digest does not match the reviewed artifact')
    current()
    existing = app.change_patch(worktree)
    if existing and hashlib.sha256(existing.encode()).hexdigest() != digest:
        raise ValueError('Cannot apply a remote patch over different local worktree changes')
    if not existing:
        for flags in (['--check'], []):
            result = subprocess.run(['git','apply',*flags,'-'], input=patch, cwd=worktree,
                                    env=app.clean_env(), capture_output=True, timeout=20)
            if result.returncode:
                raise ValueError('The remote patch could not be applied to the pinned local base')
    from pr_delivery import _changed_paths
    _changed_paths(worktree)
    if hashlib.sha256(app.change_patch(worktree).encode()).hexdigest() != digest:
        raise ValueError('Local worktree does not reproduce the remote patch')
    return {'task_id': remote_id, 'revision': revision, 'patch_sha256': digest}
