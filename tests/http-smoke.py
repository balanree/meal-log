"""Local-only API smoke test; uses the starter's documented mock sign-in."""
import json, uuid
from urllib.request import build_opener, HTTPCookieProcessor, Request
from http.cookiejar import CookieJar
from urllib.error import HTTPError
base='http://127.0.0.1:5173'
client=build_opener(HTTPCookieProcessor(CookieJar()))
def call(path, payload=None):
    headers={'Content-Type':'application/json','Origin':base}
    req=Request(base+path,data=None if payload is None else json.dumps(payload).encode(),headers=headers)
    with client.open(req) as response:return json.load(response)
with client.open(base+'/signin-with-chatgpt?return_to=/') as response:
    html=response.read().decode();assert response.status==200 and 'meal log' in html
tracker=call('/api/log'); assert 'weekly_calories' in tracker
try:
    build_opener().open(base+'/api/log')
    raise AssertionError('Anonymous reads must fail')
except HTTPError as e:assert e.code==401
rpc=lambda method,params={}:call('/mcp',{'jsonrpc':'2.0','id':1,'method':method,'params':params})
assert '2026-07-28' in rpc('server/discover')['result']['supportedVersions']
names={x['name'] for x in rpc('tools/list')['result']['tools']}
assert {'get_tracker','find_entries','add_entry','correct_entry','remove_entry','entry_history'}<=names
args={'request_id':str(uuid.uuid4()),'date':'2026-12-01','meal':'lunch','food':'Local QA sandwich','portion':'1 sandwich','calories':600,'source':'manual','notes':'Local test only'}
a=rpc('tools/call',{'name':'add_entry','arguments':args})['result'];assert not a['isError'],a
entry=a['structuredContent']['entry']
repeat=rpc('tools/call',{'name':'add_entry','arguments':args})['result'];assert repeat['structuredContent']['already_saved']
prior=call('/api/log?date=2026-12-01')['daily_calories']
edit={'request_id':str(uuid.uuid4()),'entry_id':entry['id'],'expected_version':1,'changes':{'calories':300,'portion':'half a sandwich'}}
corrected=call('/api/log',{'name':'correct_entry','arguments':edit})
assert corrected['entry']['version']==2
fresh=rpc('tools/call',{'name':'get_tracker','arguments':{'date':'2026-12-01'}})['result']['structuredContent']
assert fresh['daily_calories']==prior-300
history=call('/api/log?entry_id='+entry['id'])['changes'];assert len(history)==2
removed=rpc('tools/call',{'name':'remove_entry','arguments':{'request_id':str(uuid.uuid4()),'entry_id':entry['id'],'expected_version':2}})['result'];assert not removed['isError'],removed
assert call('/api/log?date=2026-12-01')['daily_calories']==prior-600
print('PASS: authenticated page, anonymous isolation, tool discovery, MCP save/retry, browser API correction, fresh MCP totals, history, removal.')
# Goals + meal plans use the same durable state across browser and chat tools.
plan_date='2099-01-05'
g=rpc('tools/call',{'name':'get_goals','arguments':{'date':plan_date}})['result']['structuredContent']
goal_args={'effective_date':plan_date,'expected_version':g['version_for_date'],'request_id':str(uuid.uuid4()),'targets':{'calories':2200,'protein_g':150,'carbs_g':250,'fat_g':70},'notes':'Local QA only; not user targets.'}
call('/api/log',{'name':'set_goals','arguments':goal_args})
plan_args={**args,'date':plan_date,'request_id':str(uuid.uuid4()),'protein_g':40,'carbs_g':65,'fat_g':20}
p=rpc('tools/call',{'name':'plan_meal','arguments':plan_args})['result'];assert not p['isError'],p
pid=p['structuredContent']['entry']['id']
state=call('/api/log?date='+plan_date)
assert state['daily_calories']==0 and state['remaining']['protein_g']['remaining']==150
assert state['remaining']['protein_g']['remaining_after_plan']==110
assert state['planned_entries'][0]['id']==pid
schema=next(t for t in rpc('tools/list')['result']['tools'] if t['name']=='plan_meal')['inputSchema']
assert {'protein_g','carbs_g','fat_g'}<=set(schema['properties'])
actual={'entry_id':pid,'expected_version':1,'request_id':str(uuid.uuid4()),'changes':{'calories':300,'protein_g':20,'carbs_g':32.5,'fat_g':10,'portion':'half a sandwich'}}
call('/api/log',{'name':'mark_meal_eaten','arguments':actual})
repeat=rpc('tools/call',{'name':'mark_meal_eaten','arguments':actual})['result'];assert not repeat['isError'],repeat
state=rpc('tools/call',{'name':'get_tracker','arguments':{'date':plan_date}})['result']['structuredContent']
assert state['daily_calories']==300 and len(state['entries'])==1 and len(state['planned_entries'])==0
assert state['remaining']['protein_g']['remaining']==130 and state['weekly_nutrition']['carbs_g']['total']==32.5
call('/api/log',{'name':'remove_entry','arguments':{'entry_id':pid,'expected_version':2,'request_id':str(uuid.uuid4())}})
print('PASS: goal save, macro tool schemas, plan forecast, mark eaten across REST/MCP, idempotent retry, weekly macros, and remaining targets.')
