import tempfile,subprocess,pathlib,shutil,os,json,urllib.request,time,signal
root=pathlib.Path.cwd(); temp=pathlib.Path(tempfile.mkdtemp(prefix='blog-check-'));repo=temp/'repo';repo.mkdir()
for name in ['themes','content','static','editor','archetypes']:shutil.copytree(root/name,repo/name)
for name in ['hugo.toml','.gitignore','package.json','package-lock.json']:shutil.copy(root/name,repo/name)
(repo/'node_modules').symlink_to(root/'node_modules',target_is_directory=True)
def git(*args,cwd=repo):return subprocess.check_output(['git',*args],cwd=cwd,stderr=subprocess.STDOUT).decode()
git('init','-b','main');git('config','user.email','test@example.com');git('config','user.name','Test');git('add','.');git('commit','-m','Initial')
git('init','--bare',str(temp/'origin.git'));git('remote','add','origin',str(temp/'origin.git'));git('push','-u','origin','main')
bin=temp/'bin';bin.mkdir();(bin/'gh').write_text('#!/bin/sh\necho \'[{"databaseId":1,"status":"completed","conclusion":"success","url":"https://example.com/run"}]\'\n');(bin/'gh').chmod(0o755)
env={**os.environ,'PORT':'3001','PATH':str(bin)+':'+os.environ['PATH']};proc=subprocess.Popen(['node','editor/server.mjs'],cwd=repo,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
base='http://127.0.0.1:3001'
def call(route,data=None):
 req=urllib.request.Request(base+'/api/'+route,data=json.dumps(data).encode() if data is not None else None,headers={'Origin':base,'Content-Type':'application/json'})
 try:return json.loads(urllib.request.urlopen(req).read())
 except urllib.error.HTTPError as e:raise Exception(e.read().decode())
try:
 for _ in range(50):
  try:call('list');break
  except:time.sleep(.1)
 d=call('open',{});d.update(title='처음 제목',body='# 실제 본문',tags=['test']);d=call('save',d)
 req=urllib.request.Request(base+'/api/preview',data=json.dumps(d).encode(),headers={'Origin':base});assert '실제 본문' in urllib.request.urlopen(req).read().decode()
 assert '글쓰기' in urllib.request.urlopen(base+'/').read().decode()
 def publish(d,remove=False):
  call('publish',{'id':d['id'],'remove':remove})
  for _ in range(100):
   j=call('job')
   if not j['active']:
    assert not j.get('error'),j
    assert j['run']['conclusion']=='success',j
    return
   time.sleep(.1)
  raise Exception('timeout')
 publish(d);print('PASS first publish with isolated local Git remote and mocked Actions')
 source=call('list')['posts'][0]['source'];d=call('open',{'source':source});d['title']='바뀐 제목';d=call('save',d);publish(d)
 assert 'url: /처음-제목/' in (repo/source).read_text();print('PASS title change keeps first URL')
 d=call('open',{'source':source});publish(d,True);assert not (repo/source).exists();print('PASS delete publication')
 assert not git('status','--porcelain');print('PASS clean working tree')
finally:
 proc.send_signal(signal.SIGTERM);proc.wait(timeout=5)
 if proc.returncode:print(proc.stdout.read().decode())
 shutil.rmtree(temp)
