"""Comparable, content-free observations from Codex CLI and Claude Code."""

CLAUDE_TOOLS = {
    'Read': 'read', 'Glob': 'search', 'Grep': 'search',
    'Edit': 'edit', 'Write': 'edit', 'MultiEdit': 'edit', 'Bash': 'command',
}
CODEX_TOOLS = {'command_execution': 'command', 'file_change': 'edit',
               'mcp_tool_call': 'mcp', 'web_search': 'search'}


def events(record):
    kind = record.get('type')
    if kind == 'system' and record.get('subtype') == 'init':
        yield 'native.turn.started', {}
    elif kind == 'result' and 'subtype' in record:
        failed = record.get('is_error') or record.get('subtype') not in (None, 'success')
        yield ('native.turn.failed' if failed else 'native.turn.completed'), {}
    elif kind in ('assistant', 'user'):
        message = record.get('message')
        blocks = message.get('content') if isinstance(message, dict) else None
        if not isinstance(blocks, list):
            return
        for block in blocks:
            if not isinstance(block, dict):
                continue
            if kind == 'assistant' and block.get('type') == 'tool_use':
                yield 'tool.requested', {
                    'tool': CLAUDE_TOOLS.get(str(block.get('name')), 'native.tool'),
                    'call_id': block.get('id'),
                }
            elif kind == 'user' and block.get('type') == 'tool_result':
                yield 'tool.completed', {
                    'call_id': block.get('tool_use_id'),
                    'is_error': bool(block.get('is_error')),
                }
    elif kind in ('thread.started', 'turn.started', 'turn.completed', 'turn.failed'):
        yield 'native.' + kind, {}
    elif kind in ('item.started', 'item.completed'):
        item = record.get('item')
        if not isinstance(item, dict) or item.get('type') not in CODEX_TOOLS:
            return
        payload = {'tool': CODEX_TOOLS[item['type']], 'call_id': item.get('id')}
        if kind == 'item.completed':
            payload['exit_code'] = item.get('exit_code')
            payload['is_error'] = item.get('status') == 'failed' or bool(item.get('exit_code'))
        yield ('tool.requested' if kind == 'item.started' else 'tool.completed'), payload
