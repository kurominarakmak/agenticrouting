"""Matched Single Agent and Agent Team benchmark on fresh, identical Git fixtures."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app


def run_mode(base, settings, mode, model, effort):
    base.mkdir(mode=0o700)
    repo = base / 'repo'
    shutil.copytree(ROOT / 'benchmarks/fixtures/scorer', repo)
    for argv in (
        ['git', 'init', '-q', str(repo)],
        ['git', '-C', str(repo), 'add', '.'],
        ['git', '-C', str(repo), '-c', 'user.name=Benchmark', '-c', 'user.email=benchmark@example.invalid',
         'commit', '-qm', 'Identical scorer baseline'],
    ):
        subprocess.run(argv, check=True)
    verifier = [sys.executable, str(ROOT / 'benchmarks/verify_scorer.py')]
    baseline = subprocess.run(verifier, cwd=repo, capture_output=True, text=True)
    if baseline.returncode == 0:
        raise ValueError('The baseline must fail the independent verifier')
    assignment = {'mode': 'manual', 'enabled': True, 'backend': 'native',
                  'runtime': 'codex-chatgpt', 'model': model, 'reasoning_effort': effort}
    config = dict(settings, codex_model=model, codex_reasoning_effort=effort,
                  roles={'worker': assignment, 'planner': assignment, 'reviewer': assignment},
                  repositories={'demo': {'path': str(repo), 'verify': verifier}},
                  knowledge_roots={}, enabled_harnesses=['codex-chatgpt'], supervisor={'enabled': False},
                  native_call_budget=3, native_task_call_budget=3, providers={}, remote_origin='')
    path = base / 'config.json'
    path.write_text(json.dumps(config))
    app.setup(path, base / 'state')
    app.services.update_settings({'orchestration': {'policy': {'max_iterations': 1, 'max_wall_seconds': 260}}})
    app.ensure_auth('codex-chatgpt')
    started = time.monotonic()
    request = (
        'Implement scorer.py from the committed README.md, rules.json and cases.csv. '
        'Follow the score boundaries, invalid inputs, clamping and rounding contract. '
        'Preserve the fixture inputs and stop at patch review.'
    )
    result = app.submit(request, repo='demo', workflow=mode, override='codex-chatgpt', reasoning_effort=effort)
    app.worker(once=True)
    elapsed = round(time.monotonic()-started, 3)
    task = next(t for t in app.snapshot(result['conversation'])['tasks'] if t['id'] == result['task_id'])
    receipt_path = base / 'state/artifacts' / task['id'] / 'receipt-1.json'
    receipt = json.loads(receipt_path.read_text()) if receipt_path.exists() else {}
    with app.db() as conn:
        calls = [dict(row) for row in conn.execute(
            'SELECT provider,model,role,input_tokens,output_tokens,finished FROM paw_provider_calls WHERE task_id=? ORDER BY id',
            (task['id'],))]
    summary = {
        'workflow': mode, 'status': task['status'], 'seconds': elapsed,
        'baseline_exit_code': baseline.returncode, 'verification_exit_code': receipt.get('exit_code'),
        'patch_sha256': (task.get('delivery') or {}).get('patch_sha256'),
        'calls': calls, 'error': task['error'], 'task_id': task['id'],
    }
    (base / 'result.json').write_text(json.dumps(summary, indent=2))
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path, required=True)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--model', required=True)
    parser.add_argument('--effort', default='medium')
    parser.add_argument('--pairs', type=int, default=1)
    args = parser.parse_args()
    if not 1 <= args.pairs <= 5:
        parser.error('Choose one to five matched pairs')
    settings = json.loads(args.config.read_text())
    args.directory.mkdir(mode=0o700)
    rows = []
    for index in range(args.pairs):
        order = ('single', 'team') if index % 2 == 0 else ('team', 'single')
        for mode in order:
            row = run_mode(args.directory/f'{index + 1}-{mode}', settings, mode, args.model, args.effort)
            rows.append(row)
            (args.directory/'comparison.json').write_text(json.dumps(rows, indent=2))
            print(json.dumps(row), flush=True)
    return int(any(row['status'] != 'review' or row['verification_exit_code'] != 0 for row in rows))


if __name__ == '__main__':
    sys.exit(main())
