// Test only against temporary local bare repositories. Never contacts GitHub.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const root = mkdtempSync(path.join(tmpdir(),'dawam-git-test-'));
const remote = path.join(root,'remote.git'), repo=path.join(root,'repo'), ops=path.join(root,'ops');
let count=0;
function run(cmd,args,cwd=root) { return spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:30000});}
function g(...args) {let r=run('git',args,repo);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
function helper(expect, ...args) {
  const r=run(process.execPath,[path.join(ops,'dawam-git.mjs'),...args,repo]);
  let result=JSON.parse(r.stdout);assert.equal(r.status,expect);count++;return result;
}
try{
  mkdirSync(repo);mkdirSync(ops);
  assert.equal(run('git',['init','--bare',remote]).status,0);
  g('init','-b','main');g('config','user.name','Dawam Test');g('config','user.email','test@example.invalid');
  g('remote','add','origin',remote);
  writeFileSync(path.join(repo,'base.txt'),'base');g('add','base.txt');g('commit','-m','base');
  const base=g('rev-parse','HEAD');g('push','origin','main');
  g('switch','-c','feat/test');g('push','origin','feat/test');
  copyFileSync(new URL('./dawam-git.mjs',import.meta.url),path.join(ops,'dawam-git.mjs'));
  writeFileSync(path.join(ops,'tasks.json'),JSON.stringify({coordinationBranch:'ops/coordination',allowedRemoteUrls:[remote],tasks:{TEST:{branch:'feat/test',base,allowedPrefixes:['apps/test/'],protectedPaths:['apps/test/protected.md']}}}));
  let r=helper(0,'status');assert.equal(r.heads.main,base);assert.equal(r.heads['feat/test'],base);
  r=helper(0,'preflight','TEST');assert.equal(r.alreadyPublished,true);assert.equal(r.hasTaskCommits,false);
  mkdirSync(path.join(repo,'apps/test'),{recursive:true});
  writeFileSync(path.join(repo,'apps/test/code.txt'),'code');
  r=helper(1,'publish','TEST');assert.equal(r.code,'WORKTREE_DIRTY');
  g('add','apps/test/code.txt');g('commit','-m','code');const head=g('rev-parse','HEAD');
  r=helper(0,'publish','TEST');assert.equal(r.state,'verified');assert.equal(r.remoteHead,head);
  r=helper(0,'publish','TEST');assert.equal(r.state,'already-published');assert.equal(r.remoteHead,head);
  writeFileSync(path.join(repo,'outside.txt'),'not owned');g('add','outside.txt');g('commit','-m','bad path');
  r=helper(1,'publish','TEST');assert.equal(r.code,'PATH_FORBIDDEN');
  g('switch','main');r=helper(1,'publish','TEST');assert.equal(r.code,'WRONG_BRANCH');
  r=helper(0,'status');assert.equal(r.heads.main,base);assert.equal(r.heads['feat/test'],head);
  // A second clone advances the feature branch; the local branch must not overwrite it.
  const other=path.join(root,'other');
  assert.equal(run('git',['clone','-b','feat/test',remote,other]).status,0);
  function og(...a){let p=run('git',a,other);assert.equal(p.status,0,p.stderr);return p.stdout.trim();}
  og('config','user.name','Other');og('config','user.email','test@example.invalid');
  writeFileSync(path.join(other,'apps/test/other.txt'),'other');og('add','apps/test/other.txt');og('commit','-m','other');og('push','origin','feat/test');
  const otherHead=og('rev-parse','HEAD');
  g('switch','-C','feat/test',head);
  writeFileSync(path.join(repo,'apps/test/local.txt'),'local');g('add','apps/test/local.txt');g('commit','-m','local');
  r=helper(1,'publish','TEST');assert.equal(r.code,'REMOTE_DIVERGED');
  r=helper(0,'status');assert.equal(r.heads['feat/test'],otherHead);assert.equal(r.heads.main,base);
  // Protected path and wrong origin must fail without any push.
  g('switch','-C','feat/test',head);
  writeFileSync(path.join(repo,'apps/test/protected.md'),'protected');g('add','apps/test/protected.md');g('commit','-m','protected');
  r=helper(1,'publish','TEST');assert.equal(r.code,'PATH_FORBIDDEN');
  g('remote','set-url','origin',path.join(root,'wrong.git'));
  r=helper(1,'status');assert.equal(r.code,'REMOTE_MISMATCH');
  console.log('PASS '+count+' independent local helper invocations; no network or production repository used.');
} finally {rmSync(root,{recursive:true,force:true});}
