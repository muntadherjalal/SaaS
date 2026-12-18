import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const SHA='f10100db2147843d7d5c9f1a5936267292056860';
const ROOT='E:/SaaS-v2-integration', TOOLS='E:/SaaS-automation-tools';
const REMOTE='https://github.com/muntadherjalal/SaaS.git';
const BRANCH='ops/evidence-v2', FILE='ops/evidence/V2-003-runtime.json';
const WEB='http://127.0.0.1:5174', API='http://127.0.0.1:3002';
const PW='1.66.1';
const db=process.env.DAWAM_RUNTIME_DB_URL;
const passwords={
  'employee-1':process.env.DAWAM_E2E_EMPLOYEE1,
  'employee-2':process.env.DAWAM_E2E_EMPLOYEE2,
  'admin-2':process.env.DAWAM_E2E_ADMIN2
};
for(const key of ['DAWAM_RUNTIME_DB_URL','DAWAM_E2E_EMPLOYEE1','DAWAM_E2E_EMPLOYEE2','DAWAM_E2E_ADMIN2']) delete process.env[key];
const env={...process.env};
for(const key of ['DATABASE_URL','DAWAM_TEST_DATABASE_URL','PORT','DAWAM_WEB_ORIGIN','DAWAM_DEMO','DAWAM_STORAGE','NODE_ENV','DEBUG','PWDEBUG','NODE_OPTIONS','VITE_API_BASE_URL','DAWAM_AUTH_SEED_PASSWORD']) delete env[key];
const validDb = value => {
  try {
    const u=new URL(value);
    return u.protocol==='postgresql:'&&u.username==='dawam_app'&&!!u.password&&u.hostname==='127.0.0.1'&&u.port==='5432'&&u.pathname==='/dawam_demo_auth'&&!u.search&&!u.hash;
  } catch {return false;}
};
const nextKind = events => {
  const accepted=events.filter(e=>e.status==='ACCEPTED').sort((a,b)=>Date.parse(a.occurredAt)-Date.parse(b.occurredAt));
  return accepted.at(-1)?.kind==='IN'?'OUT':'IN';
};
const other=kind=>kind==='IN'?'OUT':'IN';
const ids=events=>events.map(e=>e.clientEventId).sort();
function delta(baseline,after,kinds) {
  assert.equal(new Set(ids(after)).size,after.length);
  const known=new Set(ids(baseline));
  assert.ok(ids(baseline).every(id=>ids(after).includes(id)));
  const added=after.filter(e=>!known.has(e.clientEventId)).sort((a,b)=>Date.parse(a.occurredAt)-Date.parse(b.occurredAt));
  assert.equal(added.length,kinds.length);
  assert.deepEqual(added.map(e=>e.kind),kinds);
  assert.ok(added.every(e=>e.status==='ACCEPTED'&&e.employeeId==='employee-1'));
}
if(process.argv.includes('--self-test')){
  assert.ok(validDb('postgresql://dawam_app:synthetic@127.0.0.1:5432/dawam_demo_auth'));
  assert.ok(!validDb('postgresql://dawam_app:synthetic@127.0.0.1:5432/dawam_demo'));
  assert.ok(!validDb('postgresql://dawam_app:synthetic@other:5432/dawam_demo_auth'));
  assert.equal(nextKind([]),'IN');
  const a={clientEventId:'a',kind:'IN',status:'ACCEPTED',occurredAt:'2026-12-01T01:00:00Z',employeeId:'employee-1',companyId:'company-1'};
  const b={...a,clientEventId:'b',kind:'OUT',occurredAt:'2026-12-01T01:01:00Z'};
  assert.equal(nextKind([a]),'OUT');
  delta([a],[a,b],['OUT']);
  assert.throws(()=>delta([a],[a,a,b],['OUT']));
  assert.throws(()=>delta([a],[b],['OUT']));
  console.log('8/8 runtime helper self-checks passed'); process.exit(0);
}
const report={schema:1,task:'V2-003',testedSha:SHA,createdAt:new Date().toISOString(),playwright:PW,checks:{}};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'Dawam-V2-Runtime-'));
const clone=path.join(temp,'evidence');
const receipt=path.join(temp,'V2-003-runtime.json');
const children=new Set();
let browser,context,page,stage='preflight',publish=false;
const git=(cwd,...args)=>{
  const r=spawnSync('git',args,{cwd,env,encoding:'utf8',windowsHide:true,timeout:120000});
  assert.equal(r.status,0); return r.stdout.trim();
};
const shaOf=(dir)=>git(dir,'rev-parse','HEAD');
const remoteSha=(dir,branch)=>git(dir,'ls-remote','--heads','origin','refs/heads/'+branch).split(/\s+/)[0];
function assertTree(){
  assert.equal(shaOf(ROOT),SHA);
  assert.equal(git(ROOT,'status','--porcelain','--untracked-files=all'),'');
  assert.equal(git(ROOT,'branch','--show-current'),'');
  assert.equal(git(ROOT,'remote','get-url','origin'),REMOTE);
  assert.equal(remoteSha(ROOT,'integration/v2-auth'),SHA);
  assert.equal(git(TOOLS,'status','--porcelain'),'');
}
function free(port){return new Promise(resolve=>{const s=net.connect(port,'127.0.0.1');s.setTimeout(1000);s.on('connect',()=>{s.destroy();resolve(false)});s.on('error',e=>{s.destroy();resolve(e.code==='ECONNREFUSED')});s.on('timeout',()=>{s.destroy();resolve(false)})})}
function launch(cwd,args,extra={}){
  const p=spawn(process.execPath,args,{cwd,env:{...env,...extra},stdio:'ignore',windowsHide:true});
  children.add(p);p.on('error',()=>{});return p;
}
async function waitHealth(url,p){
  for(let i=0;i<60;i++){
    assert.ok(p.pid&&p.exitCode===null&&p.signalCode===null);
    try{const r=await fetch(url+'/health',{signal:AbortSignal.timeout(1000)});if(r.ok&&(await r.json()).status==='ok')return;}catch{}
    await sleep(500);
  }throw Error('health');
}
async function stop(p){
  if(!p||!p.pid||p.exitCode!==null||p.signalCode!==null)return;
  p.kill();for(let i=0;i<50;i++){if(p.exitCode!==null||p.signalCode!==null)return;await sleep(100);}
  throw Error('child_stop');
}
async function check(name,fn){
  stage=name;console.log('Checking: '+name);
  await fn();report.checks[name]='pass';console.log(name+': pass');
}
const apiDir=path.join(ROOT,'apps','api'),webDir=path.join(ROOT,'apps','web');
async function startApi(){
  assert.ok(await free(3002));
  const p=launch(apiDir,['dist/main.js'],{DAWAM_DEMO:'synthetic',DAWAM_STORAGE:'postgres',DATABASE_URL:db});
  await waitHealth(API,p);return p;
}
async function request(route,code=200){
  const r=await context.request.get(WEB+'/api/v1/'+route,{timeout:10000});assert.equal(r.status(),code);
  const result=await r.json();await r.dispose();return result;
}
async function attendance(){const data=await request('attendance');assert.ok(Array.isArray(data.events));return data.events;}
async function login(user,company){
  await page.locator('#login-username').fill(user);
  await page.locator('#login-password').fill(passwords[user]);
  await page.getByRole('button',{name:'تسجيل الدخول',exact:true}).click();
  await page.getByText('الجلسة الموثقة: '+user+' · '+company,{exact:true}).waitFor();
  const result=await request('auth/me');assert.equal(result.actor.id,user);assert.equal(result.actor.companyId,company);
  const cookie=(await context.cookies(WEB)).find(c=>c.name==='dawam_session');
  assert.ok(cookie?.httpOnly&&cookie.sameSite==='Strict');
}
const panel=()=>page.locator('section[aria-labelledby="outbox-title"]');
const rows=()=>panel().locator('tbody tr');
async function waitCount(locator,n){
  for(let i=0;i<100;i++){if(await locator.count()===n)return;await sleep(200);}
  assert.equal(await locator.count(),n);
}
async function punch(kind,total,offline){
  await page.getByRole('button',{name:kind==='IN'?'تسجيل دخول (IN)':'تسجيل خروج (OUT)',exact:true}).click();
  await waitCount(rows(),total);
  if(offline)await waitCount(rows().filter({hasText:'قيد الانتظار'}),total-2);
  else await waitCount(rows().filter({hasText:'ACCEPTED'}),total);
}
async function logout(){
  await page.getByRole('button',{name:'تسجيل الخروج',exact:true}).click();
  await page.locator('#login-username').waitFor();
  await request('auth/me',401);
}
async function scoped(company,employee){
  const events=await attendance();
  const boot=await request('demo/bootstrap');
  assert.ok(boot.employees.length>0&&boot.employees.every(e=>e.companyId===company&&(!employee||e.id===employee)));
  const allowed=new Set(company==='company-2'?['employee-3']:employee?[employee]:['employee-1','employee-2']);
  assert.ok(events.every(e=>allowed.has(e.employeeId)));
  assert.ok(boot.employees.every(e=>allowed.has(e.id)));
}
let api,baseline,finalEvents,kinds;
try{
  await check('preflight',async()=>{
    assert.equal(process.platform,'win32');assert.ok(validDb(db));assert.ok(Object.values(passwords).every(Boolean));
    assertTree();report.toolsSha=shaOf(TOOLS);
    assert.ok(fs.existsSync(path.join(apiDir,'dist/main.js'))&&fs.existsSync(path.join(webDir,'dist/index.html')));
    git(temp,'clone','--quiet','--single-branch','--branch',BRANCH,'--no-tags',REMOTE,clone);
    assert.equal(git(clone,'remote','get-url','origin'),REMOTE);
    const prior=JSON.parse(fs.readFileSync(path.join(clone,'ops/evidence/V2-003.json'),'utf8'));
    assert.equal(prior.testedSha,SHA);assert.equal(prior.status,'automated_checks_passed_runtime_pending');
    for(const [test,n] of [['api_tests',23],['web_tests',31]]){
      const c=prior.checks[test];assert.equal(c.status,'pass');assert.equal(c.counts.total,n);assert.equal(c.counts.passed,n);assert.equal(c.counts.skipped,0);
    }
    assert.ok(['api_typecheck','api_build','web_typecheck','web_build','preflight','postflight'].every(k=>prior.checks[k]?.status==='pass'));
    if(fs.existsSync(path.join(clone,FILE)))assert.notEqual(JSON.parse(fs.readFileSync(path.join(clone,FILE),'utf8')).status,'runtime_passed');
    assert.ok(await free(3002)&&await free(5174));
    publish=true;
  });
  let chromium;
  await check('playwright_dependency',async()=>{
    const require=createRequire('E:/Dawam-Automation-Runtime/package.json');
    assert.equal(require('playwright/package.json').version,PW);
    ({chromium}=require('playwright'));
  });
  await check('postgres_readonly_connection',async()=>{
    const require=createRequire(path.join(apiDir,'package.json'));
    const {Pool}=require('pg');
    const pool=new Pool({connectionString:db,connectionTimeoutMillis:4000,max:1});
    try {
      const result=await pool.query('SELECT current_database() AS db, current_user AS username');
      assert.equal(result.rows[0].db,'dawam_demo_auth');assert.equal(result.rows[0].username,'dawam_app');
      await pool.query('SELECT a.username, s.token_digest FROM dawam_demo.auth_accounts a CROSS JOIN dawam_demo.auth_sessions s LIMIT 0');
    } catch(e) {
      const allowed={'28P01':'password_authentication_failed','28000':'authorization_failed','3D000':'database_missing','42P01':'migration_schema_missing','42501':'permission_denied','ECONNREFUSED':'connection_refused','ETIMEDOUT':'connection_timeout'};
      report.databaseDiagnostic=allowed[e?.code]??'connection_or_schema_check_failed';
      throw Error('database_check');
    } finally {await pool.end();}
  });
  await check('api_start',async()=>{api=await startApi();});
  await check('web_start',async()=>{
    const web=launch(webDir,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5174','--strictPort']);
    await waitHealth(WEB,web);
  });
  await check('browser_start',async()=>{
    report.browserAttempts={};
    for(const channel of ['msedge','chrome']){
      try{browser=await chromium.launch({channel,headless:true,env,timeout:20000});report.browser=channel;report.browserAttempts[channel]='pass';break;}
      catch(e){
        const m=String(e?.message??'');
        report.browserAttempts[channel]=/executable doesn't exist|not found|distribution.*not found/i.test(m)?'browser_not_found':/timeout/i.test(m)?'timeout':'launch_failed';
      }
    }
    assert.ok(browser);
  });
  await check('browser_initial_page',async()=>{
    context=await browser.newContext();page=await context.newPage();page.setDefaultTimeout(20000);
    await page.goto(WEB);await page.locator('#login-username').waitFor();await request('auth/me',401);
  });
  await check('service_worker_ready',async()=>{
    await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    await page.reload();await page.locator('#login-username').waitFor();
  });
  await check('employee1_login',async()=>{
    await login('employee-1','company-1');
    await page.locator('#punch-card-title').waitFor();await panel().waitFor();
    await scoped('company-1','employee-1');baseline=await attendance();kinds=[nextKind(baseline)];for(let i=1;i<4;i++)kinds.push(other(kinds[i-1]));
    await waitCount(rows(),0);
  });
  await check('online_punches',async()=>{
    await punch(kinds[0],1,false);await sleep(100);
    await punch(kinds[1],2,false);delta(baseline,await attendance(),kinds.slice(0,2));
  });
  await check('offline_queue',async()=>{
    await context.setOffline(true);await page.getByText('غير متصل بالشبكة',{exact:true}).waitFor();
    await punch(kinds[2],3,true);await sleep(100);
    await punch(kinds[3],4,true);await panel().getByText('معلق / يحتاج إعادة: 2',{exact:true}).waitFor();
  });
  await check('reconnect_no_duplicates',async()=>{
    await context.setOffline(false);
    await waitCount(rows().filter({hasText:'ACCEPTED'}),4);
    await panel().getByText('معلق / يحتاج إعادة: 0',{exact:true}).waitFor();
    finalEvents=await attendance();delta(baseline,finalEvents,kinds);
    await page.reload();await page.getByText('الجلسة الموثقة: employee-1 · company-1',{exact:true}).waitFor();
    await waitCount(rows().filter({hasText:'ACCEPTED'}),4);
    assert.deepEqual(ids(await attendance()),ids(finalEvents));report.newAccepted=4;
  });
  await check('explicit_idempotent_replay',async()=>{
    const newEvent=finalEvents.find(e=>!ids(baseline).includes(e.clientEventId));assert.ok(newEvent);
    const {clientEventId,employeeId,kind,occurredAt,source,verification}=newEvent;
    const {csrfToken}=await request('auth/me');
    const response=await context.request.post(WEB+'/api/v1/attendance/events',{
      headers:{Origin:WEB,'X-Dawam-CSRF':csrfToken},
      data:{clientEventId,employeeId,kind,occurredAt,source,verification},timeout:10000
    });
    assert.equal(response.status(),200);
    const event=await response.json();await response.dispose();assert.equal(event.id,newEvent.id);
    assert.deepEqual(ids(await attendance()),ids(finalEvents));
  });
  await check('api_restart_persistence',async()=>{
    await stop(api);api=await startApi();
    await page.reload();await page.getByText('الجلسة الموثقة: employee-1 · company-1',{exact:true}).waitFor();
    assert.deepEqual(ids(await attendance()),ids(finalEvents));
  });
  await check('normal_logout',logout);
  await check('employee2_isolation',async()=>{
    await login('employee-2','company-1');await panel().waitFor();await waitCount(rows(),0);
    await scoped('company-1','employee-2');
    const denied=await request('payroll/preview?employeeId=employee-1&month=2026-12',403);assert.equal(denied.error.code,'FORBIDDEN');
    await logout();
  });
  await check('admin2_tenant_isolation',async()=>{
    await login('admin-2','company-2');await scoped('company-2');
    const denied=await request('payroll/preview?employeeId=employee-1&month=2026-12',403);assert.equal(denied.error.code,'FORBIDDEN');
    await logout();
  });
  await check('offline_logout_lock',async()=>{
    await login('employee-1','company-1');await page.locator('#punch-card-title').waitFor();
    await context.setOffline(true);await page.getByText('غير متصل بالشبكة',{exact:true}).waitFor();
    await page.getByRole('button',{name:'تسجيل الخروج',exact:true}).click();
    await page.locator('#offline-logout-title').waitFor();
    assert.equal(await page.locator('#punch-card-title').count(),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('dawam_v2_pending_logout')),'1');
    await page.reload();await page.locator('#offline-logout-title').waitFor();
    assert.equal(await page.locator('#punch-card-title').count(),0);
    await context.setOffline(false);
    await page.getByRole('button',{name:'إكمال تسجيل الخروج / إعادة المصادقة',exact:true}).click();
    await page.locator('#login-username').waitFor();await request('auth/me',401);
    assert.equal(await page.evaluate(()=>localStorage.getItem('dawam_v2_pending_logout')),null);
    await login('employee-1','company-1');await logout();
  });
  report.status='runtime_passed';
}catch{
  report.checks[stage]='fail';report.status='runtime_failed';report.blocker=stage;
  console.log('Stopped at: '+stage+' (no raw logs or credentials published)');
}finally{
  try{if(browser)await browser.close();for(const child of children)await stop(child);}
  catch{report.status='runtime_failed';report.blocker='cleanup';report.checks.cleanup='fail';}
}
try{
  if(publish){assertTree();report.checks.postflight='pass';}
}catch{publish=false;report.status='runtime_failed';report.blocker='postflight';}
report.completedAt=new Date().toISOString();
fs.writeFileSync(receipt,JSON.stringify(report,null,2)+'\n');
console.log('Local receipt: '+receipt);
if(publish){
  try{
    const base=shaOf(clone);assert.equal(remoteSha(clone,BRANCH),base);
    const dest=path.join(clone,FILE);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(receipt,dest);
    git(clone,'add','--',FILE);assert.equal(git(clone,'diff','--cached','--name-only'),FILE);
    git(clone,'commit','-m','V2-003: sanitized runtime verification receipt');
    const head=shaOf(clone);
    git(clone,'-c','push.followTags=false','-c','push.recurseSubmodules=no','push','origin','HEAD:refs/heads/'+BRANCH);
    assert.equal(remoteSha(clone,BRANCH),head);console.log('Evidence published: '+BRANCH+' @ '+head);
  }catch{console.log('Publication not verified; local receipt retained.');process.exitCode=1;}
}else console.log('No publication: preflight or postflight blocked.');
if(report.status!=='runtime_passed')process.exitCode=1;
console.log(report.status);
