import json
import sys
import threading
import time
import unittest
from unittest.mock import patch

import app
import control
import fix_memory
import graph_engine
import test_app


class RoadmapTests(unittest.TestCase):
    def setUp(self):
        self.fixture = test_app.PilotTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.tearDown)

    def test_claude_configured_effort_reaches_cli_and_usage_matches_reservation(self):
        stub = self.fixture.root / 'fixture-claude'
        stub.write_text(f'#!{sys.executable}\n' + '''
import json
import sys
args = sys.argv[1:]
if args[-2:] == ['auth', 'status']:
    print(json.dumps({'loggedIn': True, 'apiProvider': 'firstParty', 'authMethod': 'oauth_token'}))
else:
    assert args[args.index('--effort') + 1] == 'max'
    print(json.dumps({'type': 'result', 'result': 'Fixture answer', 'usage': {'input_tokens': 31, 'output_tokens': 7}}))
''')
        stub.chmod(0o700)
        app.CONFIG.update(claude=str(stub), claude_model='fixture-claude',
                          claude_reasoning_efforts_by_model={'fixture-claude': ['max']})
        app.CONFIG['enabled_harnesses'].append('claude-subscription')
        code, result = self.fixture.request('POST', '/api/chat', {
            'workflow':'ask', 'text':'Explain the acceptance contract', 'override':'claude-subscription',
            'reasoning_effort':'max',
        })
        self.assertEqual((code, result['answer']), (200, 'Fixture answer'))
        with app.db() as conn:
            result = conn.execute('SELECT provider,input_tokens,output_tokens,finished FROM paw_provider_calls').fetchone()
            self.assertEqual(tuple(result)[:3], ('claude-subscription', 31, 7))
            self.assertIsNotNone(result['finished'])

    def test_provider_probe_uses_synthetic_data_and_accounts_actual_call(self):
        app.CONFIG['providers'] = {'fixture-connect': {
            'type':'openai-compatible', 'base_url':'http://127.0.0.1:9999/v1',
            'enabled':True, 'models':['fixture-model'], 'remote':False,
        }}
        with patch.object(app.providers, '_request', return_value={
            'choices':[{'message':{'content':'READY'}}],
            'usage':{'prompt_tokens':12,'completion_tokens':1},
        }) as request:
            code, response = self.fixture.request('POST','/api/models/verify',{
                'provider':'fixture-connect','model':'fixture-model',
            })
        self.assertEqual(code, 200, response)
        self.assertTrue(response['inference_verified'])
        self.assertEqual(request.call_args.args[1]['messages'], [
            {'role':'user', 'content':'Reply with the single word READY.'},
        ])
        with app.db() as conn:
            self.assertEqual(tuple(conn.execute('SELECT role,input_tokens,output_tokens FROM paw_provider_calls').fetchone()),
                             ('connection-test',12,1))

    def test_goals_need_explicit_sharing_and_stay_bound_to_project_path(self):
        payload = {'repo':'demo', 'kind':'goal', 'title':'Reliability', 'objective':'Verify blank names'}
        code, record = self.fixture.request('POST','/api/workspace/records',payload)
        self.assertEqual(code,200)
        self.assertEqual(app.workspace_records.agent_goals('demo'),[])
        code, _ = self.fixture.request('POST','/api/workspace/records',record | {'share_with_agents':True})
        self.assertEqual(code,200)
        self.assertEqual(app.workspace_records.agent_goals('demo'),[{'title':'Reliability','objective':'Verify blank names'}])
        app.CONFIG['repositories']['demo']['path']=str(self.fixture.root / 'different')
        self.assertEqual(app.workspace_records.agent_goals('demo'),[])

    def test_experiment_requires_baseline_and_rejects_stale_edit(self):
        def save(data):
            return self.fixture.request('POST', '/api/workspace/records', data)
        record = {'repo':'demo', 'kind':'experiment', 'title':'Compare team and single agent',
                  'objective':'Measure verified completion', 'hypothesis':'Team finds more edge cases',
                  'baseline':'Single Agent', 'metrics':'Passing cases and elapsed time', 'acceptance':'All cases passed'}
        self.assertEqual(save(record | {'baseline':''})[0],400)
        code, saved = save(record)
        self.assertEqual(code,200)
        self.assertEqual(save(saved | {'status':'complete'})[0],400)
        self.assertEqual(save(saved | {'status':'complete','results':'Both passed independently'})[0],200)
        self.assertEqual(save(saved)[0],400)

    def test_parallel_team_research_and_planning_reach_separate_roles(self):
        role = {'mode':'manual','enabled':True,'backend':'native','runtime':'codex-chatgpt',
                'model':'fixture-native-model','reasoning_effort':'medium'}
        app.services.update_settings({'orchestration':{'roles':{key:role for key in ('planner','reviewer','researcher')},
            'pr_policy':{'demo':{'require_owner_review_before_done':True}}}})
        result = app.submit('Implement greeting.py', workflow='team', override='codex-chatgpt')
        barrier = threading.Barrier(2)
        def observe(*args, **kwargs):
            barrier.wait(timeout=5)
            return 'Check the blank name case'
        with patch.object(app.workflows,'harness_text',side_effect=observe) as calls, patch.object(
                app.workflows,'review_changes',return_value={'approved':True,'findings':[],'summary':'Fixture checked'}):
            app.worker(once=True)
        self.assertCountEqual([call.args[4] for call in calls.call_args_list], ['plan','research'])
        self.assertEqual(next(t for t in app.snapshot()['tasks'] if t['id']==result['task_id'])['status'],'review')

    def test_scheduler_four_slots_retention_and_proposals(self):
        app.services.update_settings({'orchestration':{'policy':{'max_concurrency':4}}})
        ids = [app.submit(f'Implement greeting.py case {index}',workflow='single',override='codex-chatgpt')['task_id']
               for index in range(4)]
        barrier = threading.Barrier(4)
        execute = app.execute
        def check(task):
            barrier.wait(timeout=5)
            execute(task)
        with patch.object(app,'execute',side_effect=check):
            app.worker(once=True)
        done = {t['id'] for t in app.snapshot()['tasks'] if t['status']=='done'}
        self.assertEqual(done,set(ids))
        self.assertEqual({x['task_id'] for x in fix_memory.proposals()},set(ids))
        with app.db() as conn:
            conn.execute('UPDATE tasks SET completed_at=? WHERE id=?',(time.time()-40*86400,ids[0]))
        self.assertEqual(graph_engine.prune_checkpoints(app,30),1)
        self.assertEqual(graph_engine.prune_checkpoints(app,30),0)

    def test_hybrid_recall_keeps_frontier_opt_in(self):
        app.CONFIG['fix_embedding_model'] = 'fixture-local-embeddings'
        lesson = {'symptom':'Page links skip records','cause':'Cursor signature mismatch','fix':'Use stable order','check':'Verify next page'}
        with app.db() as conn:
            conn.execute('INSERT INTO paw_verified_fixes VALUES(?,?,?,?,?,?,?,?,?)',
                         ('fixture',1,'demo',str(self.fixture.repo.resolve()),'project',0,json.dumps(lesson),'{}',time.time()))
        with patch.object(app.services,'http_json',return_value={'embeddings':[[1,0],[1,0]]}) as embedding:
            self.assertEqual(fix_memory.recall('เลื่อนไปหน้าถัดไปแล้วข้อมูลหาย','demo',frontier=True),[])
            embedding.assert_not_called()
            self.assertEqual(fix_memory.recall('เลื่อนไปหน้าถัดไปแล้วข้อมูลหาย','demo')[0]['task_id'],'fixture')
            self.assertIn('127.0.0.1',embedding.call_args.args[0])

    def test_enrolled_remote_worker_returns_pinned_patch_for_local_review(self):
        import os
        from pathlib import Path
        import subprocess
        import urllib.request

        manifest = self.fixture.root / 'remote.json'
        server_script = '''
import json
from pathlib import Path
import subprocess
import sys
import app
import test_app
fixture = test_app.PilotTests()
fixture.setUp()
try:
    clone = fixture.root / 'matching-base'
    subprocess.run(['git','clone','-q','--no-hardlinks',sys.argv[1],str(clone)],check=True)
    app.CONFIG['repositories']['demo']['path'] = str(clone)
    app.CONFIG['codex_reasoning_efforts_by_model'] = {'fixture-native-model':['medium']}
    fixture.config.write_text(json.dumps(app.CONFIG))
    fixture.start_worker(once=False)
    path = Path(sys.argv[2])
    path.with_suffix('.tmp').write_text(json.dumps({'port':fixture.server.server_port, 'token':fixture.token}))
    path.with_suffix('.tmp').replace(path)
    fixture.thread.join()
finally:
    fixture.tearDown()
'''
        app.command(['git','config','--local','user.name','Fixture'], self.fixture.repo)
        env = os.environ | {'PYTHONPATH':str(app.ROOT) + os.pathsep + str(app.ROOT / 'tests')}
        process = subprocess.Popen([sys.executable,'-c',server_script,str(self.fixture.repo),str(manifest)],
                                   env=env,start_new_session=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        self.addCleanup(app.terminate,process)
        until = time.monotonic() + 10
        while not manifest.exists() and process.poll() is None and time.monotonic() < until:
            time.sleep(0.1)
        remote = json.loads(manifest.read_text())
        secret_dir = self.fixture.state / 'secrets'
        secret_dir.mkdir(mode=0o700, exist_ok=True)
        token_file = secret_dir / 'worker-token'
        token_file.write_text(remote['token'])
        token_file.chmod(0o600)
        origin = f"http://127.0.0.1:{remote['port']}"
        app.CONFIG['repositories']['demo']['remote_worker'] = {
            'origin':origin,'token_file':'worker-token','repo':'demo',
        }
        task = app.submit('Implement greeting.py',workflow='single',override='codex-chatgpt')
        app.worker(once=True)
        local = next(t for t in app.snapshot()['tasks'] if t['id']==task['task_id'])
        self.assertEqual(local['status'],'review',local['error'])
        self.assertEqual(app.read_receipt(local['id'],1)['exit_code'],0)
        self.assertIn('greeting.py',app.change_patch(self.fixture.state/'worktrees'/local['id']))
        intent = json.loads((self.fixture.state/'artifacts'/local['id']/'remote-worker-1.json').read_text())
        req = urllib.request.Request(origin+'/api/state?task='+intent['task_id'],headers={
            'Authorization':'Bearer '+remote['token'],
        })
        with urllib.request.urlopen(req,timeout=8) as response:
            upstream = next(t for t in json.load(response)['tasks'] if t['id']==intent['task_id'])
        self.assertEqual((upstream['status'],upstream['approval']),('review','none'))
        self.assertEqual(app.control.native_budget()['used'],0)

    def test_adaptive_routing_requires_comparable_evidence_and_keeps_manual_selection(self):
        app.CONFIG['enabled_harnesses'] = ['codex-chatgpt','claude-subscription']
        app.CONFIG['adaptive_routing'] = True
        dimensions = {'mode':'job','task_kind':'coding','risk':'workspace-write','reasoning':'deep'}
        models = {'codex-chatgpt':'x', 'claude-subscription':'y'}
        runtimes = [{'id':runtime,'default_model':model,'billing':'subscription',
                     'available':True,'capabilities':['workspace-write','reasoning']} for runtime,model in models.items()]
        with patch.object(app.services,'discover',return_value={'runtimes':runtimes}):
            for _ in range(3):
                control.record_capability('codex-chatgpt','x','coding-acceptance',False,{})
            self.assertEqual(app.services.select_runtime(dimensions,'auto')['runtime'],'codex-chatgpt')
            for _ in range(3):
                control.record_capability('claude-subscription','y','coding-acceptance',True,{})
            verdict = app.services.select_runtime(dimensions,'auto')
            self.assertEqual(verdict['runtime'],'claude-subscription')
            self.assertEqual(verdict['routing_evidence']['sample_size'],3)
            self.assertEqual(app.services.select_runtime(dimensions,'codex-chatgpt')['runtime'],'codex-chatgpt')
