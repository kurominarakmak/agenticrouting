"""Owner-registered CLI harnesses. Prompts are passed on stdin, never in argv."""
import json
from pathlib import Path
import re
import shutil
import subprocess
from urllib.parse import urlsplit

LEGACY = ('codex-chatgpt', 'claude-subscription', 'glm-coding-plan')
PROFILES = {'pi': ('Pi', 'pi'), 'cursor': ('Cursor Agent', 'cursor-agent'),
            'antigravity': ('Antigravity', 'agy'), 'command': ('Command harness', None),
            'claude-compatible': ('Claude Code · Messages API', 'claude')}


def registered(config):
    profiles = config.get('external_harnesses') or {}
    if not isinstance(profiles,dict):
        raise ValueError('external_harnesses must be a mapping of runtime IDs to configurations')
    return {key: spec for key, spec in profiles.items()
            if re.fullmatch(r'[a-z][a-z0-9-]{0,39}', key) and key not in (*LEGACY, 'auto', 'local-only', 'dsh-local', 'hermes')
            and isinstance(spec, dict) and spec.get('enabled') is True and spec.get('profile', key) in PROFILES}


def native_ids(config):
    return (*LEGACY, *registered(config))


def enabled(config, runtime):
    return runtime in registered(config) or runtime in LEGACY and runtime in config.get('enabled_harnesses', [])


def model_ids(spec):
    return [model for model in spec.get('models', []) if isinstance(model, str)
            and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._:/+-]{0,199}', model)]


def mode(spec, runtime):
    profile = spec.get('profile', runtime)
    selected = spec.get('mode', 'edit' if profile in ('pi', 'claude-compatible') else 'read-only' if profile == 'command' else 'patch')
    if selected not in ('read-only', 'patch', 'edit') or (selected == 'edit' and profile == 'cursor'):
        raise ValueError('Unsupported execution mode for this harness')
    return selected


def binary(spec, runtime):
    profile = spec.get('profile', runtime)
    name = spec.get('executable') or PROFILES[profile][1]
    found = shutil.which(str(Path(name).expanduser()) if isinstance(name,str) else '')
    return str(Path(found).resolve()) if found else None


def select(spec, runtime, model, writable):
    if model not in model_ids(spec):
        raise ValueError('Choose an exact model registered for this harness')
    selected = mode(spec, runtime)
    if writable and selected == 'read-only':
        raise ValueError('This harness is configured for read-only roles')
    return selected


def compatible_endpoint(spec):
    value = spec.get('base_url', '')
    url = urlsplit(value)
    loopback = url.hostname in ('127.0.0.1', '::1')
    if (not url.hostname or (url.scheme != 'https' and not (url.scheme == 'http' and loopback))
            or url.username is not None or url.query or url.fragment):
        raise ValueError('Use an HTTPS provider URL or a loopback HTTP URL without embedded credentials')
    if not loopback and not spec.get('secret_file'):
        raise ValueError('A remote compatible harness requires a dedicated secret file')
    return value.rstrip('/')

def invocation(spec, runtime, model, cwd, prompt, *, writable=False, schema=None, effort=None):
    selected = select(spec, runtime, model, writable)
    exe = binary(spec, runtime)
    if not exe:
        raise ValueError('The configured harness executable is unavailable on this worker')
    profile = spec.get('profile', runtime)
    if schema:
        prompt += '\nReturn only valid JSON matching this schema: ' + json.dumps(schema)
    direct_edit = writable and selected == 'edit'
    if writable and selected == 'patch':
        prompt += ('\nPropose the implementation by emitting only one fenced diff block containing a complete Git unified diff '
                   'against the current workspace. Include diff --git headers and full new-file hunks. '
                   'Do not edit files or run write commands.')
    if profile == 'pi':
        tools = 'read,grep,find,ls,edit,write' if direct_edit else 'read,grep,find,ls'
        argv = [exe, '--print', '--no-session', '--no-extensions', '--no-skills',
                '--no-prompt-templates', '--no-approve', '--no-context-files', '--model', model, '--tools', tools]
    elif profile == 'claude-compatible':
        compatible_endpoint(spec)
        argv = [exe, '--print', '--output-format', 'stream-json', '--verbose', '--restricted', '--setting-sources', '',
                '--strict-mcp-config', '--mcp-config',
                '{"mcpServers":{}}',
                '--permission-mode', 'acceptEdits' if direct_edit else 'manual',
                '--permission-prompts', 'none', '--tools',
                'Read,Glob,Grep,Edit,Write' if direct_edit else 'Read,Glob,Grep', '--model', model]
        if effort:
            argv += ['--effort', effort]
    elif profile == 'cursor':
        argv = [exe, '--print', '--mode', 'ask', '--sandbox', 'enabled', '--output-format', 'json',
                '--workspace', str(cwd), '--model', model]
    elif profile == 'antigravity':
        argv = [exe, '--no-server', '--sandbox', '--disable-slash-commands', '--mode',
                'accept-edits' if direct_edit else 'plan', '--model', model,
                '--input-format', 'stream-json', '--output-format', 'stream-json']
        prompt = json.dumps({'event': 'user', 'message': {'content': prompt}}) + '\n'
    else:
        args = spec.get('edit_args' if direct_edit else 'read_args', [])
        if not isinstance(args, list) or len(args) > 40 or any(not isinstance(x,str) or len(x) > 4000 for x in args):
            raise ValueError('A command harness requires an argument list')
        # The configured executable owns argument semantics. No shell expansion is used.
        argv = [exe] + [x.replace('{model}', model).replace('{workspace}', str(cwd)) for x in args]
    if effort is not None:
        if profile == 'pi':
            argv += ['--thinking', effort]
        elif profile == 'antigravity':
            argv += ['--effort', effort]
    return argv, prompt, writable and selected == 'patch'


def claude_result(raw):
    # Native worker logs combine stdout and stderr, including Claude CLI diagnostics.
    filtered = '\n'.join(line for line in raw.splitlines()
                         if not re.match(r'^\[claude-code:[a-z0-9_-]+\] ', line))
    try:
        event = json.loads(filtered)
    except ValueError:
        terminal = []
        for line in filtered.splitlines():
            try:
                record = json.loads(line)
            except ValueError:
                continue
            if isinstance(record, dict) and record.get('type') == 'result':
                terminal.append(record)
        if len(terminal) != 1:
            raise ValueError('Claude Code did not return one valid headless result') from None
        event = terminal[0]
    if not isinstance(event, dict) or event.get('is_error') or event.get('subtype') not in (None, 'success'):
        raise ValueError('Claude Code reported an execution error')
    return event


def response(spec, runtime, raw):
    profile = spec.get('profile', runtime)
    if profile in ('pi','command'):
        return raw.strip()
    if profile == 'claude-compatible':
        value = claude_result(raw).get('result')
    elif profile == 'cursor':
        try:
            event = json.loads(raw)
        except ValueError as exc:
            raise ValueError('Cursor did not return a valid headless result') from exc
        if not isinstance(event,dict) or event.get('is_error') or event.get('subtype') not in (None,'success'):
            raise ValueError('Cursor reported an execution error')
        value = event.get('result')
    else:
        value = None
        for line in raw.splitlines():
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if not isinstance(event,dict) or event.get('event') != 'result':
                continue
            result = event.get('result', {})
            if result.get('status') != 'SUCCESS':
                raise ValueError('Antigravity reported an execution error')
            value = result.get('response')
    if not isinstance(value,str) or not value.strip():
        raise ValueError('Harness returned no final result')
    return value.strip()


def apply_patch(app, cwd, response_text):
    matches = re.findall(r'```(?:diff|patch)\s*\n([\s\S]+?)\n```', response_text)
    patch = (matches[0] if len(matches) == 1 else response_text.strip()) + '\n'
    if not patch.startswith('diff --git ') or len(patch.encode()) > 1_000_000:
        raise ValueError('Harness did not produce a bounded unified Git patch')
    for args in (['--check'], []):
        checked = subprocess.run(['git','apply','--whitespace=error',*args,'-'], input=patch, text=True, cwd=cwd,
                                 env=app.clean_env(), capture_output=True, timeout=20)
        if checked.returncode:
            raise ValueError('Harness patch does not apply to the isolated workspace')
