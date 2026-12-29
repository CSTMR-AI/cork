import base64, unittest
from unittest.mock import patch
import github as g

class Pilot(unittest.TestCase):
    def test_project(self):
        projects=[]
        fields={'Status':'SINGLE_SELECT'}
        def gql(q,**args):
            if 'organization(' in q:
                return dict(organization=dict(id='org',projectsV2=dict(nodes=projects,pageInfo=dict(hasNextPage=False))))
            if 'createProjectV2(' in q:
                projects.append(dict(id='proj',title=args['name']))
                return dict(createProjectV2=dict(projectV2=projects[0]))
            if 'createProjectV2Field' in q:
                self.assertNotIn(args['name'],fields)
                fields[args['name']]='TEXT'
                return {}
            return dict(node=dict(number=1,public=False,closed=False,fields=dict(nodes=[dict(name=k,dataType=v) for k,v in fields.items()])))
        with patch.object(g,'gql',gql):
            g.project(True)
            g.project(True)
            g.project(False)
            self.assertEqual(len(projects),1)
            self.assertEqual(len(fields),3)
            with patch.object(g,'gql',lambda q,**kw: {'node':dict(public=True)} if 'node(id:' in q else gql(q,**kw)):
                self.assertRaises(SystemExit,g.project,True)

    def test_environments(self):
        envs,policies={},{}
        def api(path,body=None,method='POST'):
            parts=path.removeprefix(g.REPO).split('?')[0].split('/')
            if len(parts)==2:
                return dict(total_count=len(envs),environments=list(envs.values()))
            name=parts[2]
            if len(parts)==4:
                if body:
                    self.assertNotIn(name,policies)
                    policies[name]=[body]
                return dict(total_count=len(policies.get(name,[])),branch_policies=policies.get(name,[]))
            if body:
                self.assertNotIn(name,envs)
                self.assertEqual(method,'PUT')
                envs[name]=dict(name=name,id=len(envs)+1,can_admins_bypass=body['can_admins_bypass'],
                  deployment_branch_policy=body['deployment_branch_policy'],
                  protection_rules=[dict(type='required_reviewers',prevent_self_review=body['prevent_self_review'],
                  reviewers=[dict(type='User',reviewer=body['reviewers'][0])])])
            return envs[name]
        with patch.object(g,'api',api):
            g.environments(True)
            g.environments(True)
            g.environments(False)
            self.assertEqual(len(policies),4)
            envs['release']['can_admins_bypass']=True
            self.assertRaises(SystemExit,g.environments,True)

    def test_rules(self):
        jobs=[dict(name=n,app={'id':15368},conclusion='success') for n in ('build-and-test','synthetic')]
        rules=[]
        def api(path,body=None):
            p=path.removeprefix(g.REPO)
            if 'CODEOWNERS' in p: return dict(content=base64.b64encode(b'* @dgroch').decode())
            if 'errors' in p: return dict(errors=[])
            if 'workflows' in p: return dict(type='file')
            if 'pulls' in p: return dict(base=dict(ref='main'),head=dict(repo=dict(full_name='CSTMR-AI/cork'),sha='abc'))
            if 'commits' in p: return dict(check_runs=jobs)
            if body:
                rules.append(dict(id=1,**body))
                return rules[0]
            return rules[0] if p=='/rulesets/1' else rules
        with patch.object(g,'api',api):
            jobs[1]['conclusion']='skipped'
            self.assertRaises(SystemExit,g.ruleset,True,'3')
            self.assertFalse(rules)
            jobs[1]['conclusion']='success'
            g.ruleset(True,'3')
            g.ruleset(True,'3')
            self.assertEqual(len(rules),1)
            rules[0]['bypass_actors']=[{}]
            self.assertRaises(SystemExit,g.ruleset,True,'3')


if __name__=='__main__': unittest.main()
