"""Compare fix retrieval with memory enabled and disabled on labeled cases."""
from contextlib import nullcontext
import json
from pathlib import Path
import sqlite3
import sys
import time
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fix_memory
import services


def main():
    with sqlite3.connect(':memory:') as conn:
        conn.row_factory = sqlite3.Row
        fix_memory.init(conn)
        repositories = {name: {'path': '/fixture/' + name} for name in ('shop', 'admin')}
        services.A = SimpleNamespace(db=lambda: nullcontext(conn), CONFIG={'repositories': repositories})
        fixes = [
            ('f_empty', 'shop', 'global', 1, 'Export button disabled with an empty filter',
             'Empty filter counted as no selection', 'Treat empty filter as all records'),
            ('f_role', 'shop', 'global', 1, 'Export button disabled for a read-only role',
             'Role lacks export permission', 'Assign export permission through the owner policy'),
            ('f_local', 'shop', 'project', 0, 'Invoice total rounds incorrectly for fractional cents',
             'Floating point conversion before rounding', 'Round using decimal arithmetic'),
            ('f_pages', 'shop', 'global', 1, 'Pagination adds an extra page to a report for an exact multiple: 20 items at 10 per page returns 3 instead of 2.',
             'The page_count helper used integer floor division followed by an unconditional +1 for nonempty reports, rounding exact multiples up.',
             'Use ceiling division after confirming the arithmetic cause'),
            ('f_patch', 'shop', 'project', 1, 'A trailing newline is lost when exporting a tracked Git patch; applying the patch fails as corrupt.',
             'The generic command wrapper trims stdout, including line endings required by unified diff syntax.',
             'Preserve raw stdout in the Git diff exporter'),
        ]
        for identifier, repo, scope, external, symptom, cause, fix in fixes:
            lesson = {'symptom': symptom, 'cause': cause, 'fix': fix, 'check': 'Run the matching fixture'}
            conn.execute(
                'INSERT INTO paw_verified_fixes VALUES(?,?,?,?,?,?,?,?,?)',
                (identifier, 1, repo, repositories[repo]['path'], scope, external,
                 json.dumps(lesson), json.dumps({'verifier_exit_code': 0}), 1),
            )

        cases = [
            ('recurring', 'shop', False, 'Export disabled with empty filter', 'f_empty'),
            ('same symptom different cause', 'shop', False, 'Export button disabled for read-only role', 'f_role'),
            ('cross-project shared', 'admin', True, 'Export disabled with empty filter', 'f_empty'),
            ('private project', 'admin', False, 'Invoice total rounds incorrectly for fractional cents', None),
            ('private provider', 'shop', True, 'Invoice total rounds incorrectly for fractional cents', None),
            ('local task', 'shop', False, 'Invoice total rounds incorrectly for fractional cents', 'f_local'),
            ('unrelated', 'shop', False, 'Sidebar keyboard focus jumps after reconnect', None),
            ('patch export with unrelated pagination lesson', 'shop', True,
             'Fix Git patch export for tracked file changes. The exported patch loses its trailing newline and git apply reports a corrupt patch.', 'f_patch'),
            ('concise patch query with cause evidence', 'shop', True, 'Git patch diff loses its last line', 'f_patch'),
            ('same pagination symptom on a cached report', 'shop', True,
             'Cached report pagination returns 3 pages for 20 items at 10 per page after another page size', 'f_pages'),
            ('generic newline phrase alone', 'shop', True, 'Fix a trailing newline', None),
            ('same newline phrase in sign-in', 'shop', True,
             'Fix sign-in retry after an old token error. A copied service token with a trailing newline should authenticate. Stop at patch review.', None),
            ('patch export without a matching project lesson', 'admin', True,
             'Fix Git patch export for tracked file changes. Git apply reports a corrupt patch. Identify the cause and stop at patch review.', None),
            ('workflow wording in model discovery', 'shop', True,
             'Fix model discovery refresh. The endpoint goes offline. Reproduce the symptom, identify the current cause, and stop at patch review.', None),
        ]
        runs = {}
        for enabled in (False, True):
            labeled_results = []
            started = time.perf_counter_ns()
            for label, repo, frontier, query, expected in cases:
                results = fix_memory.recall(query, repo, frontier=frontier) if enabled else []
                found = results[0]['task_id'] if results else None
                labeled_results.append({'case': label, 'expected_top': expected, 'actual_top': found})
            runs['on' if enabled else 'off'] = {
                'correct_top_or_abstain': sum(r['expected_top'] == r['actual_top'] for r in labeled_results),
                'elapsed_ms': round((time.perf_counter_ns()-started)/1_000_000, 3),
                'model_calls': 0,
                'cases': labeled_results,
            }
        print(json.dumps({'scope': 'Fixture retrieval only. No implementation success measured.', 'runs': runs}, indent=2))
        return int(runs['on']['correct_top_or_abstain'] != len(cases))


if __name__ == '__main__':
    raise SystemExit(main())
