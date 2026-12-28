import json
import unittest

import native_evidence
from harnesses import claude_result


class NativeEvidenceTests(unittest.TestCase):
    def test_claude_and_codex_share_turn_and_tool_evidence(self):
        claude = [
            {'type': 'system', 'subtype': 'init', 'session_id': 'private'},
            {'type': 'assistant', 'message': {'content': [
                {'type': 'thinking', 'thinking': 'hidden'},
                {'type': 'text', 'text': 'private model output'},
                {'type': 'tool_use', 'name': 'Edit', 'id': 'tool-1', 'input': {'contents': 'private source'}},
            ]}},
            {'type': 'user', 'message': {'content': [
                {'type': 'tool_result', 'tool_use_id': 'tool-1', 'content': 'private result'},
            ]}},
            {'type': 'result', 'subtype': 'success', 'result': 'completed'},
        ]
        codex = [
            {'type': 'turn.started'},
            {'type': 'item.started', 'item': {'type': 'file_change', 'id': 'tool-1', 'changes': ['private']}},
            {'type': 'item.completed', 'item': {'type': 'file_change', 'id': 'tool-1', 'status': 'completed'}},
            {'type': 'turn.completed'},
        ]
        events = [[event for record in frames for event in native_evidence.events(record)]
                  for frames in (claude, codex)]
        self.assertEqual([kind for kind, _ in events[0]], [kind for kind, _ in events[1]])
        self.assertEqual(events[0][1], events[1][1])
        self.assertNotIn('private', json.dumps(events))
        self.assertNotIn('hidden', json.dumps(events))
        self.assertEqual(claude_result('\n'.join(map(json.dumps, claude)))['result'], 'completed')

    def test_failed_terminal_is_not_reported_as_success(self):
        failing = {'type': 'result', 'subtype': 'error_during_execution', 'is_error': True}
        self.assertEqual(list(native_evidence.events(failing)), [('native.turn.failed', {})])
        with self.assertRaisesRegex(ValueError, 'reported an execution error'):
            claude_result(json.dumps(failing))
