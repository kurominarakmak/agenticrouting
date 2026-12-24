"""Durable graph control flow for a single task revision."""
from typing import TypedDict, Any
import time

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt as interrupt
from langsmith import tracing_context


class TaskState(TypedDict, total=False):
    iteration: int
    deadline: float
    max_iterations: int
    has_reviewer: bool
    prompt: str
    plan: str
    feedback: str
    next: str
    before_hashes: dict
    output: str
    agentlog: str
    upstream: dict | None
    receipt: dict
    diff: str
    review: dict | None
    cycles: list[dict]
    failure_signature: str
    owner_review: bool
    answer_text: str
    local_receipt: dict


def run(database, task_id, revision, handlers, initial, fence, emit, stage, *, approved=False):
    builder = StateGraph(TaskState)

    def wrap(name, handler):
        def node(state):
            fence()
            emit(name)
            if name != 'approval':
                stage(name, state)
            return handler(state)
        return node

    for name, handler in handlers.items():
        builder.add_node(name, wrap(name, handler))
    builder.add_edge(START, 'resolve')
    builder.add_conditional_edges('resolve', lambda state: state['next'],
                                  {'end': END, 'planner': 'planner', 'worker': 'worker', 'answer': 'answer'})
    builder.add_edge('planner', 'worker')
    builder.add_edge('worker', 'verify')
    builder.add_conditional_edges('verify', lambda state: 'reviewer' if state['has_reviewer'] and
                                  not state['receipt']['exit_code'] else 'decide')
    builder.add_edge('reviewer', 'decide')
    builder.add_conditional_edges('decide', lambda state: state['next'],
                                  {'planner': 'planner', 'worker': 'worker', 'prepare': 'prepare'})
    builder.add_edge('prepare', 'deliver')
    builder.add_edge('deliver', 'approval')
    builder.add_edge('approval', 'finish')
    builder.add_edge('finish', END)
    builder.add_edge('answer', 'validate_answer')
    builder.add_edge('validate_answer', END)

    config = {'configurable': {'thread_id': f'{task_id}:{revision}'}, 'recursion_limit': 100}
    with tracing_context(enabled=False), SqliteSaver.from_conn_string(str(database)) as saver:
        graph = builder.compile(checkpointer=saver)
        saved = graph.get_state(config)
        waiting = any(t.interrupts for t in saved.tasks)
        if waiting and not approved:
            return saved.values
        if waiting:
            request = Command(resume={'accepted_revision': revision})
        elif saved.next:
            request = None
        else:
            request = initial
        graph.invoke(request, config, durability='sync')
        saved = graph.get_state(config)
        if any(t.interrupts for t in saved.tasks):
            return saved.values
        return None

def prune_checkpoints(app, retain_days):
    if not 1 <= retain_days <= 3650:
        raise ValueError('Checkpoint retention must be 1–3650 days')
    database = app.STATE / 'langgraph.sqlite'
    if not database.is_file():
        return 0
    with app.gate(), app.db() as conn:
        cutoff = time.time() - retain_days * 86400
        old_tasks = {row['id'] for row in conn.execute(
            """SELECT t.id FROM tasks t JOIN paw_jobs j ON j.task_id=t.id
               WHERE t.status IN ('done','archived') AND t.completed_at < ?""", (cutoff,))}
        with SqliteSaver.from_conn_string(str(database)) as saver:
            saver.setup()
            threads = [row[0] for row in saver.conn.execute('SELECT DISTINCT thread_id FROM checkpoints')
                       if row[0].rsplit(':', 1)[0] in old_tasks]
            for thread in threads:
                saver.delete_thread(thread)
    return len(threads)
