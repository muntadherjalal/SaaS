// Deterministic Git delivery helper. No AI calls, auto-commit, force, or merge.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const manifest = JSON.parse(readFileSync(new URL('./tasks.json', import.meta.url), 'utf8'));
const [command, ...args] = process.argv.slice(2);
const taskId = command === 'status' ? undefined : args[0];
const repo = (command === 'status' ? args[0] : args[1]) || process.cwd();
const task = taskId ? manifest.tasks[taskId] : undefined;
const remote = 'origin';
const env = {...process.env, GIT_TERMINAL_PROMPT:'0', GCM_INTERACTIVE:'never'};
const output = (data) => console.log(JSON.stringify(data, null, 2));
function fail(code, message, extra = {}) { output({ok:false,code,message,...extra}); process.exit(1); }
function git(argv, allowed = [0]) {
  const r = spawnSync('git', ['-C', repo, ...argv], {encoding:'utf8', env, timeout:120000, maxBuffer:16*1024*1024});
  if (r.error && allowed !== null) fail('GIT_EXECUTION_FAILED','Git was unavailable, timed out, or could not execute.',{operation:argv[0]});
  if (allowed !== null && !allowed.includes(r.status)) fail('GIT_COMMAND_FAILED','Git operation failed. Inspect the exact operation locally without exposing credentials.',{operation:argv[0],exitCode:r.status});
  return {status:r.status,text:r.stdout || ''};
}
const lines = (s) => s.trim().split(/\r?\n/).filter(Boolean);
const nul = (s) => s.split('\0').filter(Boolean);
function validateRemote() {
  git(['rev-parse','--is-inside-work-tree']);
  const fetchUrls = lines(git(['remote','get-url','--all',remote]).text);
  const pushUrls = lines(git(['remote','get-url','--push','--all',remote]).text);
  if (fetchUrls.length !== 1 || pushUrls.length !== 1 || !manifest.allowedRemoteUrls.includes(fetchUrls[0]) || !manifest.allowedRemoteUrls.includes(pushUrls[0])) {
    fail('REMOTE_MISMATCH','Expected one approved fetch and push URL for origin. No URLs printed.');
  }
}
function headRefs(branches) {
  const refs = branches.map(b => 'refs/heads/'+b);
  const rows = lines(git(['ls-remote','--refs','--exit-code',remote,...refs],[0,2]).text);
  const heads = new Map(rows.map(row => {const [sha, ref] = row.split('\t'); return [ref.replace(/^refs\/heads\//,''),sha];}));
  return Object.fromEntries(branches.map(b => [b,heads.get(b)||null]));
}
function cleanStatus() {return nul(git(['status','--porcelain=v1','-z','--untracked-files=normal']).text).length===0;}
function currentHead() {return git(['rev-parse','HEAD']).text.trim();}
function ancestor(a,b) {return git(['merge-base','--is-ancestor',a,b],[0,1]).status===0;}
function validateTask() {
  if (!task || !task.branch || !task.base || !Array.isArray(task.allowedPrefixes)) fail('TASK_NOT_WRITABLE','Choose a registered write task.');
  if (task.branch==='main'||task.branch===manifest.coordinationBranch) fail('BRANCH_FORBIDDEN','Delivery to this branch is forbidden.');
  const branch = git(['symbolic-ref','--quiet','--short','HEAD'],[0,1]).text.trim();
  if (branch!==task.branch) fail('WRONG_BRANCH','Open the existing assigned isolated checkout.',{expectedBranch:task.branch,currentBranch:branch||'detached'});
  const head=currentHead();
  if (!ancestor(task.base, head)) fail('BASE_MISMATCH','The approved task base is not an ancestor of HEAD.');
  const commits=lines(git(['rev-list','--reverse',task.base+'..'+head]).text);
  if (lines(git(['rev-list','--merges',task.base+'..'+head]).text).length) fail('MERGE_COMMIT','Merge commits are forbidden in task delivery.');
  const changed=new Set();
  for (const commit of commits) {
    const files=nul(git(['diff-tree','--no-commit-id','--name-only','-r','-z','--no-renames',commit]).text);
    for (const file of files) {
      if (!task.allowedPrefixes.some(p=>file.startsWith(p))||
          (task.protectedPaths||[]).includes(file)||
          /(^|\/)(node_modules|dist|coverage|\.cache|\.git|\.env(?:\..*)?)(\/|$)/i.test(file)||
          /\.(pem|key|pfx|p12)$/i.test(file)) fail('PATH_FORBIDDEN','A task commit touches a forbidden path.',{path:file,commit});
      changed.add(file);
    }
  }
  return {head,branch,commits:commits.length,changedFiles:changed.size,clean:cleanStatus()};
}
function fetchHead(branch) {
  // Exactly one fetch, only if needed. No merge or rebase.
  git(['fetch','--no-tags',remote,'refs/heads/'+branch]);
  return git(['rev-parse','FETCH_HEAD']).text.trim();
}
if (!['status','preflight','publish'].includes(command)) fail('USAGE','node ops/dawam-git.mjs status [repo] | preflight TASK [repo] | publish TASK [repo]');
validateRemote();
if (command==='status') {
  const branches=[...new Set(['main',manifest.coordinationBranch,...Object.values(manifest.tasks).filter(t=>t.branch).map(t=>t.branch)])];
  output({ok:true,operation:'status',heads:headRefs(branches)}); process.exit(0);
}
const local=validateTask();
const remoteHead=headRefs([task.branch])[task.branch];
if (!remoteHead) fail('REMOTE_BRANCH_MISSING','Coordinator must create the registered branch first.',{branch:task.branch});
if (command==='preflight') {
  output({ok:true,operation:'preflight',taskId,...local,remoteHead,alreadyPublished:remoteHead===local.head,hasTaskCommits:local.commits>0,node:process.version});
  process.exit(0);
}
if (!local.clean) fail('WORKTREE_DIRTY','Review and commit only the task files first. Nothing was pushed.');
if (remoteHead===local.head) {
  output({ok:true,operation:'publish',state:'already-published',taskId,...local,remoteHead,hasTaskCommits:local.commits>0});process.exit(0);
}
if (!local.commits) fail('NO_TASK_COMMITS','There are no implementation commits to publish.');
const remoteObject=git(['cat-file','-e',remoteHead+'^{commit}'],[0,1,128]);
const knownRemote=remoteObject.status===0 ? remoteHead : fetchHead(task.branch);
if (knownRemote!==remoteHead) fail('REMOTE_MOVED','Remote branch changed during verification. Recheck before publishing.');
if (!ancestor(remoteHead,local.head)) fail('REMOTE_DIVERGED','Remote branch is not an ancestor of the local head. Preserve both histories; no push.');
// Explicit refspec, no tags, no force; a racing divergent write is rejected by Git.
const result=git(['-c','push.followTags=false','-c','push.recurseSubmodules=no','push','--porcelain',remote,'HEAD:refs/heads/'+task.branch],null);
// Always verify after a push attempt, including ambiguous failures. Never retry automatically.
const verified=headRefs([task.branch])[task.branch];
if(verified!==local.head) fail('PUSH_UNVERIFIED','Remote does not match the committed local head. Do not retry blindly.',{taskId,localHead:local.head,remoteHead:verified,pushExit:result.status});
output({ok:true,operation:'publish',state:'verified',taskId,...local,remoteHead:verified,pushExit:result.status});
