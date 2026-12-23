"""Durable graph control flow for a single task revision."""
from typing import TypedDict, Any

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
