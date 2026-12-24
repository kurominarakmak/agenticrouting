"""Owner-maintained goals and reproducible experiments."""
import json
from pathlib import Path
import time
import uuid

import services
from pr_delivery import SECRET

FIELDS = ('title', 'objective', 'hypothesis', 'baseline', 'metrics', 'acceptance', 'results')
STATES = ('open', 'running', 'complete', 'rejected')


def init(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS paw_workspace_records(
        id TEXT PRIMARY KEY, repo TEXT NOT NULL, kind TEXT NOT NULL,
        revision INTEGER NOT NULL, updated REAL NOT NULL, body TEXT NOT NULL)""")
    if 'repo_path' not in {row[1] for row in conn.execute('PRAGMA table_info(paw_workspace_records)')}:
        conn.execute("ALTER TABLE paw_workspace_records ADD COLUMN repo_path TEXT NOT NULL DEFAULT ''")


def read(row):
    result = dict(row)
    result.pop("repo_path", None)
    return json.loads(result.pop('body')) | result


def list_records():
    with services.A.db() as conn:
        return [read(row) for row in conn.execute('SELECT * FROM paw_workspace_records ORDER BY updated DESC LIMIT 100')]


def save(data):
    app = services.A
    repo, kind = data.get('repo'), data.get('kind')
    if not isinstance(repo, str) or repo not in app.CONFIG['repositories'] or kind not in ('goal', 'experiment'):
        raise ValueError('Choose a project and Goal or Experiment')
    repo_path = str(Path(app.CONFIG['repositories'][repo]['path']).resolve())
    fields = {}
    for key in FIELDS:
        limit = 160 if key == 'title' else 2400
        value = data.get(key, '')
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError(f'{key.title()} must fit {limit} characters')
        fields[key] = value.strip()
    required = ('title', 'objective') if kind == 'goal' else FIELDS[:-1]
    if any(not fields[key] for key in required):
        raise ValueError('Fill in the project goal or experiment design before saving')
    share = data.get('share_with_agents', False)
    if type(share) is not bool or (share and (kind != 'goal' or any(SECRET.search(value) for value in fields.values()))):
        raise ValueError('Only goals without credential-like values may be shared with agents')
    status = data.get('status', 'open')
    if status not in STATES or (kind == 'experiment' and status in ('complete', 'rejected') and not fields['results']):
        raise ValueError('Record results before deciding the experiment')
    task_id = data.get('task_id') or None
    record_id = data.get('id')
    with app.db() as conn, app.KB.write_txn(conn):
        if task_id is not None and (not isinstance(task_id, str) or not conn.execute(
                'SELECT 1 FROM paw_jobs WHERE task_id=? AND repo=?', (task_id, repo)).fetchone()):
            raise ValueError('Evidence task must belong to the selected project')
        body = json.dumps(fields | {'status': status, 'task_id': task_id, 'share_with_agents': share})
        if record_id is None:
            record_id = uuid.uuid4().hex
            conn.execute('INSERT INTO paw_workspace_records(id,repo,kind,revision,updated,body,repo_path) VALUES(?,?,?,1,?,?,?)',
                         (record_id, repo, kind, time.time(), body, repo_path))
        else:
            if not isinstance(record_id, str) or type(data.get('revision')) is not int:
                raise ValueError('Reload this record before editing')
            count = conn.execute("""UPDATE paw_workspace_records SET body=?,revision=revision+1,updated=?
                                    WHERE id=? AND revision=? AND repo=? AND kind=? AND repo_path=?""",
                                 (body, time.time(), record_id, data['revision'], repo, kind, repo_path)).rowcount
            if count != 1:
                raise ValueError('This record changed. Reload it before saving.')
        return read(conn.execute('SELECT * FROM paw_workspace_records WHERE id=?', (record_id,)).fetchone())

def agent_goals(repo):
    repo_path = str(Path(services.A.CONFIG['repositories'][repo]['path']).resolve())
    with services.A.db() as conn:
        rows = conn.execute("""SELECT body FROM paw_workspace_records WHERE repo=? AND repo_path=? AND kind='goal'
                               AND json_extract(body,'$.share_with_agents')=1
                               AND json_extract(body,'$.status') IN ('open','running')
                               ORDER BY updated DESC LIMIT 4""", (repo, repo_path)).fetchall()
    return [{key: item[key][:500] for key in ('title', 'objective')} for item in
            (json.loads(row['body']) for row in rows)]
