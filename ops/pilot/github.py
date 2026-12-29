"""Run under the CTO's existing gh session. Never print API bodies or tokens."""
import json, os, re, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATES = HERE.parents[1] / 'scripts/research/github'
PLAN = json.loads((TEMPLATES / 'administration.json').read_text())
RULE = json.loads((TEMPLATES / 'main.ruleset.json').read_text())
ORG, REPO = 'CSTMR-AI', 'repos/CSTMR-AI/cork'
OWNER, USER = 'dgroch', 2666385

def require(ok, msg):
    if not ok:
        raise SystemExit(msg)

def api(path, body=None, method='POST'):
    cmd = ['gh', 'api', '--hostname', 'github.com', path]
    if body is not None:
        cmd += ['-X', method, '--input', '-']
    r = subprocess.run(cmd, input=json.dumps(body), text=True, capture_output=True,
                       env={**os.environ, 'GH_DEBUG':'', 'GH_PROMPT_DISABLED':'1'})
    status = re.search(r'HTTP (\d+)', r.stderr)
    require(not r.returncode, 'Denied or failed '+path+' '+(status[1] if status else '')+'. Check grants and read back before retrying.')
    data = json.loads(r.stdout)
    require(not isinstance(data, dict) or not data.get('errors'), 'GraphQL failed. Check organisation project access.')
    return data

def gql(query, **variables):
    return api('graphql', {'query':query,'variables':variables})['data']

def repo(path):
    return api(REPO+path)

def project(write):
    title = PLAN['project']['name']
    result = gql('query { organization(login:"CSTMR-AI") { id projectsV2(first:100) { pageInfo{hasNextPage} nodes{id title} } } }')['organization']
    rows = result['projectsV2']
    found = [p for p in rows['nodes'] if p['title']==title]
    require(not rows['pageInfo']['hasNextPage'] and len(found)<=1, 'Review project inventory manually')
    if not found and write:
        found = [gql('mutation($org:ID!,$name:String!){createProjectV2(input:{ownerId:$org,title:$name}){projectV2{id}}}',
                     org=result['id'], name=title)['createProjectV2']['projectV2']]
    require(found, 'Project missing')
    pid = found[0]['id']
    def read():
        p = gql('query($id:ID!){node(id:$id){... on ProjectV2{number public closed fields(first:100){nodes{... on ProjectV2FieldCommon{name dataType}}}}}}', id=pid)['node']
        require(p['public'] is False and not p['closed'], 'Stop. Verify project visibility.')
        print('Private Project', p['number'], pid)
        return {f['name']:f['dataType'] for f in p['fields']['nodes']}
    fields = read()
    require(fields.get('Status')=='SINGLE_SELECT', 'Check built-in Status field')
    for name in PLAN['project']['fields'][1:]:
        if name not in fields and write:
            gql('mutation($id:ID!,$name:String!){createProjectV2Field(input:{projectId:$id,name:$name,dataType:TEXT}){clientMutationId}}',id=pid,name=name)
    fields = read()
    require(all(fields.get(n)=='TEXT' for n in PLAN['project']['fields'][1:]), 'Check project fields')
    print('Confirm base access No access and owner-only membership in Manage access before use.')

def environments(write):
    view = repo('/environments?per_page=100')
    require(view['total_count']==len(view['environments']), 'Review paginated environments')
    existing = {e['name'] for e in view['environments']}
    policy = dict(protected_branches=False, custom_branch_policies=True)
    for name in PLAN['environments']:
        path = '/environments/'+name
        if name not in existing and write:
            api(REPO+path, dict(prevent_self_review=True,can_admins_bypass=False,wait_timer=0,
                reviewers=[dict(type='User',id=USER)],deployment_branch_policy=policy),'PUT')
        e = repo(path)
        print(name, e['id'])
        reviews = [r for r in e['protection_rules'] if r['type']=='required_reviewers']
        require(e['deployment_branch_policy']==policy and len(reviews)==1 and reviews[0]['prevent_self_review']
                and [(r['type'],r['reviewer']['id']) for r in reviews[0]['reviewers']]==[('User',USER)],
                'Unexpected environment protection. Stop and review '+name)
        route = path+'/deployment-branch-policies'
        if repo(route)['total_count']==0 and write:
            api(REPO+route, dict(name='main',type='branch'))
        branches = repo(route)
        require(branches['total_count']==1 and [(b['name'],b['type']) for b in branches['branch_policies']]==[('main','branch')],
                'Review branch restrictions for '+name)
        require(e.get('can_admins_bypass') is False, 'Uncheck Allow administrators to bypass configured protection rules for '+name+' and rerun.')

def subset(expected, actual):
    if isinstance(expected,dict):
        return isinstance(actual,dict) and all(k in actual and subset(v,actual[k]) for k,v in expected.items())
    if isinstance(expected,list):
        return isinstance(actual,list) and len(actual)==len(expected) and all(any(subset(v,x) for x in actual) for v in expected)
    return expected==actual

def ruleset(write, number):
    require(number.isdigit(), 'Supply a PR number')
    import base64
    owners = repo('/contents/.github/CODEOWNERS?ref=main')
    text = base64.b64decode(owners['content']).decode()
    require([s.split() for s in text.splitlines() if s.strip() and not s.lstrip().startswith('#')]==[['*','@'+OWNER]]
            and not repo('/codeowners/errors?ref=main')['errors'], 'Require verified sole CODEOWNER on main')
    require(repo('/contents/.github/workflows/research.yml?ref=main')['type']=='file','Missing research workflow')
    pr = repo('/pulls/'+number)
    require(pr['base']['ref']=='main' and pr['head']['repo']['full_name'].lower()=='cstmr-ai/cork','Use a same-repo PR to main')
    runs = repo('/commits/'+pr['head']['sha']+'/check-runs?per_page=100')
    for c in RULE['rules'][-1]['parameters']['required_status_checks']:
        jobs = [r for r in runs['check_runs'] if r['name']==c['context']]
        require(len(jobs)==1 and jobs[0]['app']['id']==c['integration_id'] and jobs[0]['conclusion']=='success',
                'Missing, ambiguous or unsuccessful required check '+c['context'])
    current = repo('/rulesets?per_page=100')
    matches = [r for r in current if r['name']==RULE['name']]
    require(len(current)<100 and len(matches)<=1,'Review existing rulesets')
    if not matches and write:
        matches = [api(REPO+'/rulesets',RULE)]
    require(matches,'Ruleset missing')
    rule = repo('/rulesets/'+str(matches[0]['id']))
    require(subset(RULE,rule),'Existing ruleset differs. Review manually.')
    print('Verified', rule['name'], rule['id'])

def main(args):
    require(len(args) in (1,2) and args[0] in ('project','environments','ruleset','verify'), 'Use project, environments, ruleset PR or verify PR')
    action = args[0]
    write = action!='verify'
    if write:
        require(os.getenv('CORK_NO_COST')=='confirmed','Confirm $0 entitlements and existing inventory first')
    require(repo('')['permissions']['admin'] and repo('/collaborators/'+OWNER+'/permission')['user']['id']==USER
            and repo('/collaborators/'+OWNER+'/permission')['permission'] in ('write','admin','maintain'), 'Verify admin and owner write access')
    if action in ('project','verify'): project(write)
    if action in ('environments','verify'): environments(write)
    if action in ('ruleset','verify'):
        require(len(args)==2,'Supply PR number')
        ruleset(write,args[1])

if __name__=='__main__':
    main(sys.argv[1:])
