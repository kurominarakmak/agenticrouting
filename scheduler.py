"""Bounded same-host task dispatch over the Hermes queue."""
from collections import Counter
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import fcntl
import json
import time

import control
import services

MAX_SLOTS = 8


def claim_ready(app, slots, active_repositories):
    claimed_tasks = []
    counts = Counter(active_repositories)
    with app.db() as conn:
        app.KB.recompute_ready(conn)
        for candidate in app.KB.list_tasks(conn, status='ready'):
            job = conn.execute('SELECT * FROM paw_jobs WHERE task_id=?', (candidate.id,)).fetchone()
            if not job or job['cancel'] or job['paused'] or job['approval']=='pending':
                continue
            if job['approval']!='graph-approved' and job['attempts']>=app.CONFIG.get('max_attempts',3):
                continue
            repo = job['repo']
            limit = app.CONFIG['repositories'].get(repo, {}).get('max_parallel', MAX_SLOTS)
            if type(limit) is int and limit >= 1 and counts[repo] >= limit:
                continue
            upstream = json.loads(job['route']).get('upstream_task')
            if upstream and not app.upstream_ready(app.upstream_row(conn, upstream, job['conversation'])):
                continue
            claimed = app.KB.claim_task(conn,candidate.id,ttl_seconds=app.CONFIG.get('timeout',300)*2+60)
            if claimed:
                claimed_tasks.append((claimed, repo))
                counts[repo] += 1
                if len(claimed_tasks) >= slots:
                    break
    return claimed_tasks


def worker(app, once):
    with (app.STATE / 'worker.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise ValueError('Another worker already owns this state directory') from exc
        app.WORKER_STOP.clear()
        app.recover_child()
        with app.db() as conn:
            for task in app.KB.list_tasks(conn, status='running'):
                app.KB.block_task(conn, task.id, reason='Worker interrupted. Worktree/logs preserved; send a follow-up to resume.', kind='needs_input')
                control.emit(task.id,'task.interrupted',{'activity':'Worker interrupted; no side effects replayed'},conn=conn)
        with ThreadPoolExecutor(max_workers=MAX_SLOTS, thread_name_prefix='syntropic-worker') as pool:
            active = {}
            while not app.WORKER_STOP.is_set():
                (app.STATE / 'heartbeat').write_text(str(time.time()))
                try:
                    services.deliver_notifications()
                except (OSError, ValueError):
                    pass
                concurrency = services.orchestration_settings()['policy'].get('max_concurrency',1)
                slots = max(1,min(MAX_SLOTS,concurrency)) - len(active)
                if slots > 0:
                    for task, repo in claim_ready(app, slots, active.values()):
                        active[pool.submit(app.execute, task)] = repo
                if once:
                    for future in active:
                        future.result()
                    return
                if active:
                    completed, _ = wait(active, timeout=1, return_when=FIRST_COMPLETED)
                    for future in completed:
                        del active[future]
                        future.result()
                else:
                    app.WORKER_STOP.wait(1)
