"""Owner-curated fix lessons and bounded, scope-aware retrieval."""
import hashlib
import json
import math
from pathlib import Path
import re
import subprocess
import time

import services
import lesson_wiki
from pr_delivery import SECRET

FIELDS = ('symptom', 'cause', 'fix', 'check')
STOP_WORDS = frozenset(
    "about after all also and any around been before being both can change could did does doing done "
    "end error even failing failure find fix for from had happens has have here how instead into issue "
    "its just keep last let make may more most new now old once only our over own please problem project "
    "report reproduce same set should still task test than that the their them then there these they this "
    "those through too under until use used using very was were what when where which while who why will "
    "with would you your".split()
)


def init(conn):
    conn.execute("""
        CREATE TABLE IF NOT EXISTS paw_verified_fixes (
            task_id TEXT NOT NULL, revision INTEGER NOT NULL, repo TEXT NOT NULL,
            repo_path TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('project','global')),
            share_frontier INTEGER NOT NULL, lesson TEXT NOT NULL, evidence TEXT NOT NULL,
            updated REAL NOT NULL, PRIMARY KEY(task_id, revision)
        )
    """)

    conn.execute("""CREATE TABLE IF NOT EXISTS paw_fix_embeddings (
        model TEXT NOT NULL, digest TEXT NOT NULL, vector TEXT NOT NULL,
        PRIMARY KEY(model, digest))""")


def semantic_scores(query, model, candidates):
    # The app always uses the loopback Ollama endpoint for private lessons.
    def embed(texts):
        payload = services.http_json('http://127.0.0.1:11434/api/embed',
                                     {'model': model, 'input': texts}, timeout=8)
        vectors = payload['embeddings']
        if len(vectors) != len(texts):
            raise ValueError('Invalid embedding count')
        normalized = []
        for vector in vectors:
            norm = math.hypot(*vector)
            if not norm or not math.isfinite(norm) or len(vector) > 4096:
                raise ValueError('Invalid embedding vector')
            normalized.append([number / norm for number in vector])
        return normalized

    vectors = {}
    texts = {key: lesson['symptom'] + '\n' + lesson['cause'] for key, lesson in candidates}
    keys = {key: hashlib.sha256(text.encode()).hexdigest() for key, text in texts.items()}
    with services.A.db() as conn:
        for key, digest in keys.items():
            row = conn.execute('SELECT vector FROM paw_fix_embeddings WHERE model=? AND digest=?',
                               (model, digest)).fetchone()
            if row:
                vectors[key] = json.loads(row['vector'])
    missing = [key for key in keys if key not in vectors]
    query_vector, *embedded = embed([query[:3000], *(texts[key] for key in missing)])
    if missing:
        with services.A.db() as conn:
            for key, vector in zip(missing, embedded):
                vectors[key] = vector
                conn.execute('INSERT OR IGNORE INTO paw_fix_embeddings VALUES(?,?,?)',
                             (model, keys[key], json.dumps(vector)))
    return {key: sum(left * right for left, right in zip(query_vector, vector))
            for key, vector in vectors.items() if len(query_vector) == len(vector)}


def save(data):
    app = services.A
    task_id, conversation, revision = (data.get(key) for key in ('task_id', 'conversation', 'revision'))
    if not isinstance(task_id, str) or not isinstance(conversation, str) or type(revision) is not int:
        raise ValueError('Select the completed task and its current revision')
    scope, share_frontier = data.get('scope', 'project'), data.get('share_frontier', False)
    if scope not in ('project', 'global') or type(share_frontier) is not bool:
        raise ValueError('Choose Project or Global and a valid sharing preference')
    lesson = {}
    for field in FIELDS:
        value = data.get(field)
        if not isinstance(value, str) or not 1 <= len(value.strip()) <= 600:
            raise ValueError(f'{field.capitalize()} must contain 1–600 characters')
        if SECRET.search(value):
            raise ValueError('Remove credential-like values before saving memory')
        lesson[field] = value.strip()
    with app.gate(), app.db() as conn, app.KB.write_txn(conn):
        job = conn.execute(
            'SELECT repo,revision,cancel,paused,kind FROM paw_jobs WHERE task_id=? AND conversation=?',
            (task_id, conversation),
        ).fetchone()
        if not job or job['revision'] != revision or job['cancel'] or job['paused'] or job['kind'] != 'execute':
            raise ValueError('This task revision cannot be saved as a verified fix')
        repo = job['repo']
        repo_config = app.CONFIG['repositories'].get(repo)
        if not repo_config:
            raise ValueError('The source project must still be allowlisted')
        worktree = app.STATE / 'worktrees' / task_id
        git_dir = ['git', 'rev-parse', '--path-format=absolute', '--git-common-dir']
        try:
            same_repository = app.command(git_dir, worktree) == app.command(git_dir, repo_config['path'])
        except (OSError, subprocess.SubprocessError):
            same_repository = False
        if not same_repository:
            raise ValueError('The verified worktree must belong to the current source repository')
        facts = app._verified_report_context(task_id, conversation, repo)
        if not facts.get('verified') or facts.get('task_status') != 'done':
            raise ValueError('A completed task with a current passing verification receipt is required')
        evidence = {key: facts[key] for key in ('verified_at', 'verifier_exit_code', 'case_count', 'receipt_sha256')}
        evidence['changed_files'] = facts['changed_files'][:8]
        updated = time.time()
        files, evidence['wiki'] = lesson_wiki.prepare(task_id, revision, repo, lesson, evidence, updated)
        conn.execute("""
            INSERT INTO paw_verified_fixes
                (task_id,revision,repo,repo_path,scope,share_frontier,lesson,evidence,updated)
            VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT(task_id,revision) DO UPDATE SET scope=excluded.scope,
                share_frontier=excluded.share_frontier,lesson=excluded.lesson,
                evidence=excluded.evidence,updated=excluded.updated
        """, (task_id, revision, repo, str(Path(repo_config['path']).resolve()),
              scope, int(share_frontier), json.dumps(lesson), json.dumps(evidence), updated))
        rows = conn.execute('SELECT evidence,updated FROM paw_verified_fixes ORDER BY updated DESC')
        lesson_wiki.publish(app.STATE / 'llm-wiki', files, rows)
    return {'task_id': task_id, 'revision': revision, 'scope': scope, 'evidence': evidence}


def list_saved():
    with services.A.db() as conn:
        rows = conn.execute("""
            SELECT task_id, revision, repo, scope, share_frontier, lesson, evidence
            FROM paw_verified_fixes ORDER BY updated DESC LIMIT 100
        """).fetchall()
    return [
        {'task_id': row['task_id'], 'revision': row['revision'], 'repo': row['repo'],
         'scope': row['scope'], 'share_frontier': bool(row['share_frontier']),
         **json.loads(row['lesson']), 'evidence': json.loads(row['evidence'])}
        for row in rows
    ]


def terms(text):
    words = set(re.findall(r'[^\W_]{3,}', text.casefold())) - STOP_WORDS
    return {
        word[:-1] if len(word) > 4 and word.endswith('s') and not word.endswith(('ss', 'us', 'is', 'ous'))
        else word
        for word in words
    } - STOP_WORDS


def recall(query, repo, *, frontier=False, exclude=None):
    app = services.A
    if app.CONFIG.get('fix_memory_recall', True) is False:
        return []
    query_terms = terms(query)
    model = app.CONFIG.get('fix_embedding_model')
    if len(query_terms) < 2 and not model:
        return []
    repo_path = str(Path(app.CONFIG['repositories'][repo]['path']).resolve())
    with app.db() as conn:
        rows = conn.execute("""
            SELECT * FROM paw_verified_fixes
            WHERE (scope='global' OR (repo=? AND repo_path=?))
            AND (?=0 OR share_frontier=1) AND task_id<>?
            ORDER BY updated DESC LIMIT 200
        """, (repo, repo_path, int(frontier), exclude or '')).fetchall()
    ranked = []
    similarity = {}
    if model and rows:
        try:
            similarity = semantic_scores(query, model, [
                ((row['task_id'], row['revision']), json.loads(row['lesson'])) for row in rows[:24]
            ])
        except (OSError, ValueError, KeyError, TypeError):
            pass
    ordered = sorted(similarity.values(), reverse=True)
    semantic_threshold = max(0.86, ordered[1] + 0.025 if len(ordered) > 1 else 0.86)
    for row in rows:
        lesson = json.loads(row['lesson'])
        symptom_terms = terms(lesson['symptom'])
        symptom_matches = query_terms & symptom_terms
        cause_matches = query_terms & (terms(lesson['cause']) - symptom_terms)
        # A shared phrase alone is weak evidence unless it covers much of the symptom.
        lexical = len(symptom_matches) >= 2 and (2 * len(symptom_matches) >= len(symptom_terms) or cause_matches)
        semantic = similarity.get((row['task_id'], row['revision']), 0.0)
        if not lexical and (not query.strip() or semantic < semantic_threshold):
            continue
        score = (2 * len(symptom_matches) + len(cause_matches) if lexical else 0) + semantic
        ranked.append((score, row['repo'] == repo, row, lesson))
    ranked.sort(key=lambda match: (match[0], match[1], match[2]['updated']), reverse=True)
    return [
        {'task_id': row['task_id'], 'revision': row['revision'], 'project': row['repo'],
         'scope': row['scope'], **lesson, 'evidence': json.loads(row['evidence'])}
        for _, _, row, lesson in ranked[:3]
    ]


def proposals():
    """Derive reviewable suggestions from approved work, without inventing a cause."""
    with services.A.db() as conn:
        rows = conn.execute("""SELECT j.task_id,j.revision,j.repo,t.title,d.changed_files
            FROM paw_jobs j JOIN tasks t ON t.id=j.task_id
            JOIN paw_pr_delivery d ON d.task_id=j.task_id AND d.revision=j.revision
            LEFT JOIN paw_verified_fixes f ON f.task_id=j.task_id AND f.revision=j.revision
            WHERE t.status='done' AND j.kind='execute' AND j.cancel=0 AND j.paused=0
                AND d.publish_allowed=1 AND f.task_id IS NULL
            ORDER BY d.prepared_at DESC LIMIT 30""").fetchall()
    return [{'task_id': row['task_id'], 'revision': row['revision'], 'repo': row['repo'],
             'title': row['title'], 'changed_files': json.loads(row['changed_files'])[:8]} for row in rows]
