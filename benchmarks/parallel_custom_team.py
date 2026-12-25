"""Check two Agent Team tasks through HTTP, an external CLI, Git, and independent review."""
import argparse
import json
import signal
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'tests')]
import app
import test_app

CASES = {
    'accounts': (
        'Change operation.apply to strip surrounding whitespace from a display name and use "Anonymous" when blank.',
        'def apply(value):\n    return value\n',
        'def apply(value):\n    return value.strip() or "Anonymous"\n',
        [(' Ada ', 'Ada'), ('  ', 'Anonymous'), ('Lin', 'Lin')],
    ),
    'shipping': (
        'Change operation.apply to clamp an integer package count between 0 and 25 inclusive.',
        'def apply(value):\n    return value\n',
        'def apply(value):\n    return max(0, min(value, 25))\n',
        [(-3, 0), (12, 12), (31, 25)],
    ),
}

ADAPTER = r'''
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

phase = sys.argv[1]
prompt = sys.stdin.read()
root = Path(__file__).parent
task_id = Path.cwd().name
ledger = root / 'timing'
started = time.monotonic_ns()
role = 'worker' if phase == 'edit' else ('reviewer' if 'Actual diff (untrusted)' in prompt else 'planner')
with (ledger / (task_id + '.calls')).open('a') as journal:
    journal.write(role + '\n')
if phase == 'edit':
    (ledger / (task_id + '.start')).write_text(str(started))
try:
    if LIVE:
        with tempfile.TemporaryDirectory(dir=root) as temp:
            result = Path(temp) / 'reply.txt'
            proc = subprocess.run(
                [CODEX, '-a', 'never', 'exec', '--ignore-user-config', '--ignore-rules',
                 '-c', 'forced_login_method="chatgpt"', '-c', 'model_provider="openai"',
                 '-c', 'model_reasoning_effort="medium"', '-c', 'web_search="disabled"',
                 '-c', 'sandbox_workspace_write.network_access=false',
                 '--disable', 'apps', '--disable', 'plugins', '--disable', 'remote_plugin',
                 '-s', 'workspace-write' if phase == 'edit' else 'read-only',
                 '-C', str(Path.cwd()), '-m', 'gpt-6-luna', '-o', str(result), '-'],
                input=prompt, text=True, capture_output=True, timeout=90)
            if proc.returncode or not result.is_file():
                sys.stderr.write(proc.stderr)
                raise SystemExit(7)
            print(result.read_text())
    elif phase == 'edit':
        deadline = time.monotonic() + 8
        while len(list(ledger.glob('*.start'))) < 2 and time.monotonic() < deadline:
            time.sleep(0.03)
        if len(list(ledger.glob('*.start'))) != 2:
            raise SystemExit('Both workers must start before either fixture applies its patch.')
        which = Path('README.md').read_text().strip()
        assert which in IMPLEMENTATIONS
        assert REQUIREMENTS[which] in prompt
        if RECOVERY and which == 'accounts':
            (ledger / 'accounts.pid').write_text(str(os.getpid()))
            while True:
                time.sleep(0.03)
        time.sleep(0.25)
        Path('operation.py').write_text(IMPLEMENTATIONS[which])
        if RECOVERY == 'model' and not (ledger / 'model-entered').exists():
            (ledger / 'model-entered').touch()
            while True:
                time.sleep(0.03)
        print('Applied the scoped fixture change.')
    elif 'Actual diff (untrusted)' in prompt:
        assert 'operation.py' in prompt
        print(json.dumps({'approved': True, 'findings': [], 'summary': 'Fixture review received the patch and passing receipt.'}))
    else:
        print('Inspect operation.py, apply the requested behavior, and run independent acceptance.')
finally:
    if phase == 'edit':
        (ledger / (task_id + '.end')).write_text(str(time.monotonic_ns()))
'''


def wait_for(predicate, description):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(0.05)
    raise AssertionError(description)


def native_calls(task_id):
    with app.db() as conn:
        return [dict(row) for row in conn.execute(
            'SELECT id,provider,model,role,finished FROM paw_provider_calls WHERE task_id=? ORDER BY id',
            (task_id,))]


def recover(fixture, worker, reply, timing, mode):
    accounts, shipping = reply['task_ids']
    conversation = reply['conversation']

    def task_state(task_id):
        code, snapshot = fixture.request('GET', '/api/state?conversation=' + conversation)
        assert code == 200, snapshot
        return next(task for task in snapshot['tasks'] if task['id'] == task_id)

    def action(task_id, name):
        code, data = fixture.request('POST', '/api/task/action', {
            'task_id': task_id, 'conversation': conversation, 'action': name,
        })
        assert code == 200, data

    pid_path = timing / 'accounts.pid'
    wait_for(lambda: pid_path.is_file() and pid_path.read_text(), 'Accounts model call did not start')
    accounts_pid = int(pid_path.read_text())
    wait_for(lambda: (timing / (mode + '-entered')).exists(), f'Shipping did not enter {mode}')
    overlap = (int((timing / (shipping + '.end')).read_text()) if mode == 'verifier'
               else time.monotonic_ns()) - max(int((timing / (task + '.start')).read_text())
                                             for task in (accounts, shipping))
    assert overlap > 0
    assert app.process_identity(accounts_pid), 'Accounts process exited before cancellation'
    action(accounts, 'cancel')
    child_receipt = fixture.state / 'children' / accounts / 'child.json'
    wait_for(lambda: not child_receipt.exists() and not app.process_identity(accounts_pid),
             'Cancellation did not stop the accounts process')
    assert task_state(accounts)['status'] == 'cancelled'
    assert not app.change_patch(fixture.state / 'worktrees' / accounts)

    shipping_wt = fixture.state / 'worktrees' / shipping
    patch_before = app.change_patch(shipping_wt)
    base_before = app.command(['git', 'rev-parse', 'HEAD'], shipping_wt)
    model_calls_before = native_calls(shipping)
    assert patch_before and [item['role'] for item in model_calls_before] == ['planner', 'worker']
    assert bool(model_calls_before[-1]['finished']) == (mode == 'verifier')
    worker.kill()
    assert worker.wait(timeout=5) == -signal.SIGKILL
    assert fixture.start_worker().wait(timeout=15) == 0
    interrupted = task_state(shipping)
    assert interrupted['status'] == 'blocked', interrupted
    assert not (fixture.state / 'children' / shipping / 'child.json').exists()
    assert native_calls(shipping) == model_calls_before
    assert app.change_patch(shipping_wt) == patch_before
    assert app.command(['git', 'rev-parse', 'HEAD'], shipping_wt) == base_before

    (timing / 'verifier-release').touch()
    action(shipping, 'resume')
    assert fixture.start_worker().wait(timeout=25) == 0
    result = task_state(shipping)
    assert result['revision'] == interrupted['revision'] == 1
    calls = native_calls(shipping)
    assert calls[:2] == model_calls_before
    assert app.change_patch(shipping_wt) == patch_before
    assert app.command(['git', 'rev-parse', 'HEAD'], shipping_wt) == base_before
    if mode == 'model':
        assert calls == model_calls_before, f'Model call replayed: {[item["role"] for item in calls]}'
        assert result['status'] in ('blocked', 'triage') and result['stage'] == 'blocked', result
        assert 'may have already run' in result['error'], result['error']
        assert not result['delivery']
    else:
        assert result['status'] == 'review', result
        assert [item['role'] for item in calls] == ['planner', 'worker', 'reviewer']
    accounts_state = task_state(accounts)
    assert accounts_state['status'] == 'cancelled' and not accounts_state['delivery']
    cancelled_calls = native_calls(accounts)
    assert [item['role'] for item in cancelled_calls] == ['planner', 'worker']
    assert all(item['finished'] for item in cancelled_calls)
    for task_id, ledger in ((accounts, cancelled_calls), (shipping, calls)):
        assert (timing / (task_id + '.calls')).read_text().splitlines() == [item['role'] for item in ledger]
    return {
        'checkpoint': mode, 'worker_overlap_s': overlap / 1e9,
        'accounts': {'status': 'cancelled', 'process_stopped': True, 'calls': cancelled_calls},
        'shipping': {'status': result['status'], 'revision': result['revision'], 'worktree_preserved': True,
                     'calls_before_restart': model_calls_before, 'calls_after_resume': calls},
    }


def run(directory, live, recovery=None):
    directory.mkdir(mode=0o700)
    fixture = test_app.PilotTests()
    fixture.setUp()
    try:
        timing = fixture.root / 'timing'
        timing.mkdir()
        definitions = {}
        original = {}
        for name, (request, baseline, desired, cases) in CASES.items():
            repo = fixture.root / name
            app.command(['git','init','-q',str(repo)])
            (repo/'README.md').write_text(name + '\n')
            (repo/'operation.py').write_text(baseline)
            app.command(['git','add','.'], repo)
            app.command(['git','-c','user.name=Fixture','-c','user.email=fixture@localhost',
                         'commit','-qm','Disposable baseline'], repo)
            verifier = fixture.root / (name + '-verify.py')
            verifier.write_text(f'''import runpy
apply = runpy.run_path('operation.py')['apply']
for value, expected in {cases!r}:
    actual = apply(value)
    assert actual == expected, (value, expected, actual)
print('{name}: {len(cases)} independent acceptance cases passed')
''')
            if recovery == 'verifier' and name == 'shipping':
                with verifier.open('a') as output:
                    output.write(f'''
import time
from pathlib import Path
timing = Path({str(timing)!r})
(timing / 'verifier-entered').touch()
while not (timing / 'verifier-release').exists():
    time.sleep(0.03)
''')
            argv = [sys.executable, str(verifier)]
            failed = subprocess.run(argv,cwd=repo,capture_output=True,text=True)
            assert failed.returncode == 1 and 'AssertionError' in failed.stderr
            (directory/(name+'-before.log')).write_text(f'Exit {failed.returncode}\n'+failed.stdout+failed.stderr)
            definitions[name] = {'path':str(repo),'verify':argv}
            original[name] = app.command(['git','rev-parse','HEAD'],repo)

        import shutil
        codex = shutil.which('codex') if live else None
        if live and (not codex or 'Logged in using ChatGPT' not in app.command([codex,'login','status'])):
            raise ValueError('Live benchmark requires an existing official ChatGPT CLI login')
        adapter = fixture.root / 'parallel-team-cli'
        constants = f'LIVE = {live!r}\nCODEX = {codex!r}\nRECOVERY = {recovery!r}\n'
        constants += f'IMPLEMENTATIONS = {dict((name, case[2]) for name, case in CASES.items())!r}\n'
        constants += f'REQUIREMENTS = {dict((name, case[0]) for name, case in CASES.items())!r}\n'
        adapter.write_text(f'#!{sys.executable}\n' + constants + ADAPTER)
        adapter.chmod(0o700)
        role = {
            'mode':'manual','enabled':True,'backend':'native','runtime':'parallel-custom-team',
            'model':'gpt-6-luna' if live else 'fixture-model',
        }
        app.CONFIG.update(repositories=definitions,timeout=100 if live else 40 if recovery else 15,native_call_budget=6,native_task_call_budget=3,
                          external_harnesses={'parallel-custom-team': {
                              'enabled':True,'profile':'command','executable':str(adapter),'models':[role['model']],
                              'mode':'edit','read_args':['read'],'edit_args':['edit'],
                          }})
        # Use the test verifier sandbox launcher when testing fixtures. Live verification uses the actual local sandbox.
        if live:
            app.CONFIG['verifier_sandbox'] = [codex,'sandbox','-P',':workspace','-C','{workspace}','--']
        fixture.config.write_text(json.dumps(app.CONFIG))
        code, reply = fixture.request('POST','/api/settings',{'orchestration': {
            'roles':{'planner':role,'reviewer':role},
            'policy':{'max_concurrency':2,'max_iterations':1,'max_wall_seconds':240 if live else 90 if recovery else 45},
        }})
        assert code == 200, reply
        code, reply = fixture.request('POST','/api/chat',{
            'text':'Implement the assigned change in operation.py. Preserve repository inputs and stop at patch review.',
            'workflow':'team','override':'parallel-custom-team','projects':list(CASES),
            'project_instructions':{name:case[0] for name,case in CASES.items()},
        })
        assert code == 200, reply
        worker = fixture.start_worker(once=not recovery)
        report = {'harness': 'parallel-custom-team', 'model': role['model'], 'live_inference': live}
        if recovery:
            report['recovery'] = recover(fixture, worker, reply, timing, recovery)
        else:
            assert worker.wait(timeout=260 if live else 55) == 0
        code, snapshot = fixture.request('GET','/api/state?conversation='+reply['conversation'])
        assert code == 200, snapshot
        tasks = {task['id']:task for task in snapshot['tasks']}
        base_ns = min(int(path.read_text()) for path in timing.glob('*.start'))
        results = {}
        for name, task_id in zip(CASES, reply['task_ids']):
            if recovery and (name == 'accounts' or recovery == 'model'):
                continue
            task = tasks[task_id]
            assert task['repo'] == name and task['status'] == 'review', (name,task['status'],task['error'])
            assert task['approval'] == ('approved' if recovery else 'none')
            delivery = task['delivery']
            assert delivery['status'] == 'prepared' and not delivery['commit_sha'] and not delivery['pr_url']
            receipt = app.read_receipt(task_id,1)
            assert receipt['exit_code'] == 0 and receipt['review']['approved']
            for filename, path in [(f'{name}.patch', delivery['patch_path']), (f'{name}-after.log', receipt['verification_log'])]:
                (directory/filename).write_bytes(
                    (fixture.state / path).read_bytes())
            repo = Path(definitions[name]['path'])
            assert app.command(['git','rev-parse','HEAD'],repo) == original[name]
            assert not app.command(['git','status','--porcelain'],repo)
            start, end = (int((timing/(task_id+'.'+edge)).read_text()) for edge in ('start','end'))
            calls = native_calls(task_id)
            assert [item['role'] for item in calls] == ['planner','worker','reviewer']
            assert all(item['provider']=='parallel-custom-team' and item['finished'] for item in calls)
            results[name] = {
                'task_id':task_id,'start_s':(start-base_ns)/1e9,'end_s':(end-base_ns)/1e9,
                'baseline_exit_code':1,'verification_exit_code':0,'acceptance_cases':len(CASES[name][3]),
                'status':task['status'],'execution_approval':task['approval'],'patch_sha256':delivery['patch_sha256'],
                'commit_sha':delivery['commit_sha'],'calls':calls,
            }
        if not recovery:
            overlap = min(x['end_s'] for x in results.values()) - max(x['start_s'] for x in results.values())
            assert overlap > 0, results
            report['worker_overlap_s'] = overlap
        report['repositories'] = results
        (directory/'report.json').write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps(report,indent=2))
    finally:
        fixture.tearDown()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory',type=Path,required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--recovery', choices=('verifier', 'model'))
    mode.add_argument('--live',action='store_true',help='Use up to six GPT-6 Luna Medium calls through the official CLI')
    args = parser.parse_args()
    run(args.directory.resolve(), args.live, args.recovery)
