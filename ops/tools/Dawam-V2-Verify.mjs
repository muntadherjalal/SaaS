import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const SHA = 'f10100db2147843d7d5c9f1a5936267292056860';
const BRANCH = 'ops/evidence-v2';
const REMOTE = 'https://github.com/muntadherjalal/SaaS.git';
const RECEIPT = 'ops/evidence/V2-003.json';
const PRIOR_RECEIPT_SHA = '44999354452bb683ed78a1420a8ebd276d2b8b85';
const cleanEnv = { ...process.env };
delete cleanEnv.DAWAM_TEST_DATABASE_URL;
delete cleanEnv.DATABASE_URL;
delete cleanEnv.DAWAM_AUTH_SEED_PASSWORD;
const report = { schema: 1, task: 'V2-003', testedSha: SHA, createdAt: new Date().toISOString(), checks: {}, runtime: 'not_run', status: 'blocked' };

function run(exe, args, cwd, env=cleanEnv, timeout=600000) {
  const r = spawnSync(exe, args, { cwd, env, encoding:'utf8', timeout, maxBuffer: 16*1024*1024, windowsHide:true, stdio:['ignore','pipe','pipe'] });
  return { code: r.status, out:r.stdout || '', error: Boolean(r.error) };
}
function strict(result, reason) {
  if (result.error || result.code !== 0) throw new Error(reason);
  return result.out.trim();
}
function tap(s) {
  const count = key => {
    const matches = [...s.matchAll(new RegExp('^# '+key+' (\\d+)\\s*$', 'gm'))];
    return matches.length === 1 ? Number(matches[0][1]) : null;
  };
  return { total:count('tests'), passed:count('pass'), failed:count('fail'), skipped:count('skipped'), cancelled:count('cancelled'), todo:count('todo') };
}
function vitest(j) {
  return { total:j.numTotalTests??null, passed:j.numPassedTests??null, failed:j.numFailedTests??null, skipped:j.numPendingTests??null, todo:j.numTodoTests??null, cancelled:0 };
}
function valid(c, n) {
  return c.total===n && c.passed===n && c.failed===0 && c.skipped===0 && c.todo===0 && c.cancelled===0;
}
function validateUrl(raw) {
  try {
    const u = new URL(raw);
    return ['postgres:', 'postgresql:'].includes(u.protocol) && u.hostname === '127.0.0.1' &&
      u.port === '5432' && u.username === 'dawam_app' && !!u.password &&
      /^\/dawam_demo_test_[a-zA-Z0-9]+$/.test(u.pathname) && !u.search && !u.hash;
  } catch { return false; }
}
if (process.argv.includes('--self-test')) {
  const s = '# tests 23\n# pass 23\n# fail 0\n# skipped 0\n# cancelled 0\n# todo 0\n';
  assert(valid(tap(s),23)); assert(!valid(tap(s.replace('skipped 0','skipped 1')),23));
  assert(!valid(tap(s.replace('pass 23','pass 22')),23)); assert(!valid(tap(s+s),23));
  assert(!valid(tap(''),23));
  const v = {numTotalTests:31,numPassedTests:31,numFailedTests:0,numPendingTests:0,numTodoTests:0};
  assert(valid(vitest(v),31)); assert(!valid(vitest({...v,numPendingTests:1}),31));
  assert(!valid(vitest({...v,numTodoTests:1}),31)); assert(!valid(vitest({}),31));
  assert(validateUrl('postgresql://dawam_app:synthetic@127.0.0.1:5432/dawam_demo_test_abc1'));
  assert(!validateUrl('postgresql://dawam_app:synthetic@127.0.0.1:5432/dawam_demo_auth'));
  assert(!validateUrl('postgresql://dawam_app:synthetic@remote.invalid:5432/dawam_demo_test_abc1'));
  assert(!validateUrl('postgresql://dawam_app:synthetic@127.0.0.1:5432/dawam_demo_test_ab?ssl=true'));
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(),'Dawam-Tap-Test-'));
  try {
    fs.writeFileSync(path.join(fixtureDir,'example.test.ts'),"import { test } from 'node:test'; test('synthetic', () => {});");
    const fixture = run(process.execPath,['--disable-warning=ExperimentalWarning','--experimental-strip-types','--test','--test-reporter=tap','example.test.ts'],fixtureDir);
    assert.equal(fixture.code,0);
    assert(valid(tap(fixture.out),1));
  } finally { fs.rmSync(fixtureDir,{recursive:true,force:true}); }
  console.log('15/15 self-checks passed'); process.exit(0);
}
const root = path.resolve('E:/SaaS-v2-integration');
const git = (cwd, ...args) => run('git',args,cwd);
const get = (cwd,...args) => strict(git(cwd,...args),'git_operation_failed');
const npmCli = path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'Dawam-V2-Verification-'));
const output = path.join(temp,'V2-003.json');
const testUrl = process.env.DAWAM_TEST_DATABASE_URL;
delete process.env.DAWAM_TEST_DATABASE_URL;
function preflight() {
  if (process.platform !== 'win32') throw new Error('windows_required');
  if (!validateUrl(testUrl)) throw new Error('fresh_test_database_url_required');
  if (!fs.existsSync(npmCli)) throw new Error('npm_cli_not_found');
  if (path.resolve(get(root,'rev-parse','--show-toplevel')).toLowerCase() !== root.toLowerCase()) throw new Error('unexpected_worktree');
  if (get(root,'rev-parse','HEAD') !== SHA) throw new Error('wrong_sha');
  if (git(root,'symbolic-ref','-q','HEAD').code !== 1) throw new Error('detached_head_required');
  if (get(root,'status','--porcelain','--untracked-files=all')) throw new Error('dirty_worktree');
  const remote = get(root,'remote','get-url','origin');
  if (remote !== REMOTE && remote !== REMOTE.replace(/\.git$/,'')) throw new Error('unexpected_remote');
}
function execute(name, cwd, args, env=cleanEnv, countParser=null, expected=0, directNode=false) {
  console.log('Running '+name+'...');
  const r = run(process.execPath,directNode?args:[npmCli,...args],cwd,env);
  let result = { exitCode:r.code, status:r.code===0 && !r.error?'pass':'fail' };
  if (countParser) {
    try { result.counts = countParser(r.out); }
    catch { result.counts = null; }
    if (!result.counts || !valid(result.counts,expected)) result.status='fail';
  }
  report.checks[name]=result;
  console.log(name+': '+result.status);
  return result.status==='pass';
}
function dependencies(part, packageName) {
  const dir = path.join(root,'apps',part);
  if (fs.existsSync(path.join(dir,'node_modules',packageName,'package.json'))) {
    report.checks[part+'_dependencies']={status:'existing',note:'reused installed dependencies'};
    return true;
  }
  return execute(part+'_dependencies',dir,['ci','--ignore-scripts','--no-audit','--no-fund','--prefer-offline']);
}
const resumeApi=process.argv.includes('--resume-api');
const clone=path.join(temp,'evidence-repo');
function cloneEvidence() {
  strict(run('git',['clone','--quiet','--single-branch','--branch',BRANCH,'--no-tags',REMOTE,clone],temp),'evidence_clone_failed');
  if (get(clone,'branch','--show-current')!==BRANCH || get(clone,'remote','get-url','origin')!==REMOTE) throw new Error('wrong_evidence_target');
  if (get(clone,'status','--porcelain')) throw new Error('evidence_repo_dirty');
}
function runApiTests(api) {
  return execute('api_tests',api,['--disable-warning=ExperimentalWarning','--experimental-strip-types','--test','--test-reporter=tap','test/*.test.ts'],{...cleanEnv,DAWAM_TEST_DATABASE_URL:testUrl},tap,23,true);
}
let preflightPassed=false;
try {
  preflight(); preflightPassed=true; report.checks.preflight={status:'pass'};
  const api=path.join(root,'apps','api'), web=path.join(root,'apps','web');
  if (resumeApi) {
    cloneEvidence();
    if (get(clone,'rev-parse','HEAD')!==PRIOR_RECEIPT_SHA) throw new Error('prior_evidence_changed');
    const prior=JSON.parse(fs.readFileSync(path.join(clone,RECEIPT),'utf8'));
    const keep=['api_dependencies','api_typecheck','api_build','web_dependencies','web_tests','web_typecheck','web_build'];
    if (prior.task!=='V2-003'||prior.testedSha!==SHA||prior.runtime!=='not_run'||
        prior.checks.preflight?.status!=='pass'||prior.checks.postflight?.status!=='pass'||
        prior.checks.api_tests?.exitCode!==0||prior.checks.api_tests?.counts?.total!==null||
        !['api_typecheck','api_build','web_tests','web_typecheck','web_build'].every(x=>prior.checks[x]?.status==='pass')||
        !valid(prior.checks.web_tests.counts,31)) throw new Error('prior_receipt_not_eligible');
    for (const key of keep) report.checks[key]=prior.checks[key];
    report.previousReceiptCommit=PRIOR_RECEIPT_SHA;
    report.reusedChecks=keep;
    console.log('Reusing verified prior receipt checks.');
    runApiTests(api);
  } else {
  if (dependencies('api','typescript')) {
    runApiTests(api);
    execute('api_typecheck',api,['run','typecheck']);
    execute('api_build',api,['run','build']);
  }
  if (dependencies('web','vitest')) {
    const json=path.join(temp,'vitest.json');
    execute('web_tests',web,['test','--','--reporter=json','--outputFile='+json],cleanEnv,()=>vitest(JSON.parse(fs.readFileSync(json,'utf8'))),31);
    execute('web_typecheck',web,['run','typecheck']);
    execute('web_build',web,['run','build']);
  }
  }
  if (get(root,'rev-parse','HEAD')!==SHA || get(root,'status','--porcelain','--untracked-files=all')) throw new Error('worktree_changed_after_checks');
  report.checks.postflight={status:'pass'};
  const required=['api_tests','api_typecheck','api_build','web_tests','web_typecheck','web_build'];
  report.status=required.every(x=>report.checks[x]?.status==='pass')?'automated_checks_passed_runtime_pending':'checks_failed';
} catch(e) {
  report.blocker=String(e.message).match(/^[a-z_]+$/)?.[0] || 'verification_error';
}
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n','utf8');
console.log('Receipt: '+output);
console.log('Verification: '+report.status);
if (!preflightPassed || !report.checks.postflight) {
  console.log('No publication: preflight or final worktree check failed.');
  process.exitCode=1;
} else {
  try {
    if (!resumeApi) cloneEvidence();
    const base=get(clone,'rev-parse','HEAD');
    const remoteBefore=get(clone,'ls-remote','--heads','origin','refs/heads/'+BRANCH);
    if (remoteBefore.split(/\s+/)[0]!==base) throw new Error('evidence_branch_changed');
    const dest=path.join(clone,RECEIPT);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.copyFileSync(output,dest);
    get(clone,'add','--',RECEIPT);
    if (get(clone,'diff','--cached','--name-only')!==RECEIPT) throw new Error('unexpected_staged_paths');
    get(clone,'commit','-m','V2-003: sanitized automated verification receipt');
    const head=get(clone,'rev-parse','HEAD');
    // Explicit normal push. No other ref, force, tags, or automatic retry.
    const pushed=git(clone,'-c','push.followTags=false','-c','push.recurseSubmodules=no','push','origin','HEAD:refs/heads/'+BRANCH);
    const remoteAfter=get(clone,'ls-remote','--heads','origin','refs/heads/'+BRANCH);
    if (remoteAfter.split(/\s+/)[0]!==head) throw new Error('publication_unverified');
    console.log('Evidence published: '+BRANCH+' @ '+head);
    if (pushed.code!==0) console.log('Push reported an error but published SHA was verified.');
  } catch {
    console.log('Evidence publication failed or could not be verified. Receipt kept locally. Do not retry blindly.');
    process.exitCode=1;
  }
}
if (report.status!=='automated_checks_passed_runtime_pending') process.exitCode=1;
