#!/usr/bin/env node
// PreToolUse hook (Bash/PowerShell): hard guards the skills can't enforce on their own.
//  1. No commits on dev/master - we branch off dev and PR into it (docs/dev-workflow.md).
//  2. No pushing dev/master.
//  3. No committing loader/module source without the re-staged DLLs (.claude/rules/loader-dlls.md).
// Exit 2 = block (stderr is shown to Claude); exit 0 = allow.
import { execSync } from 'node:child_process';

let input = '';
for await (const chunk of process.stdin) input += chunk;
let cmd = '';
try { cmd = JSON.parse(input)?.tool_input?.command ?? ''; } catch { process.exit(0); }
if (!/\bgit\b/.test(cmd)) process.exit(0);

const git = (args) => { try { return execSync('git ' + args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const block = (msg) => { process.stderr.write('[guard-git] ' + msg + '\n'); process.exit(2); };
const branch = git('branch --show-current');

if (/\bgit\s+(-\S+\s+)*commit\b/.test(cmd)) {
  if (branch === 'dev' || branch === 'master') {
    block(`refusing to commit on '${branch}': create a branch off dev (fix/<#>-<slug> or feat/<#>-<slug>) and commit there.`);
  }
  // Files that will be in this commit: staged ones, plus tracked changes when -a/--all is used.
  let files = git('diff --cached --name-only').split('\n').filter(Boolean);
  if (/\s-(a|[a-zA-Z]*a[a-zA-Z]*)\b|--all\b/.test(cmd)) files = files.concat(git('diff --name-only').split('\n').filter(Boolean));
  const loaderSrc = files.filter((f) => /^next\/src\/Recharge\.(Loader(\.Core)?|ModApi|Module\.[^/]+)\/.*\.cs$/.test(f));
  const dlls = files.filter((f) => /^next\/src\/Recharge\.App\/loader\/.*\.dll$/.test(f));
  // Escape hatch, only after the user agreed the change won't ship yet: put [loader-source-only] in the commit message.
  if (loaderSrc.length && !dlls.length && !cmd.includes('[loader-source-only]')) {
    block(`loader/module source is in this commit without re-staged DLLs (${loaderSrc.slice(0, 3).join(', ')}${loaderSrc.length > 3 ? ', …' : ''}).\n` +
      'Run the stage-loader skill (bash tools/stage-loader.sh) and stage next/src/Recharge.App/loader/*.dll, ' +
      'Or, only if the user agrees it will not ship yet, add [loader-source-only] to the commit message.');
  }
}

if (/\bgit\s+(-\S+\s+)*push\b/.test(cmd)) {
  // Only the real `git push ...` segments of a compound command (not text in commit messages or heredocs). For each,
  // the refspec targets: arguments after the remote, flags skipped, the part after ':' if any.
  const segments = cmd.split(/\r?\n|&&|\|\||;|\|/).map((s) => s.trim()).filter((s) => /^git\s+(-\S+\s+)*push\b/.test(s));
  for (const seg of segments) {
    const args = seg.split(/\s+/).slice(seg.split(/\s+/).indexOf('push') + 1).filter((t) => t && !t.startsWith('-') && !/^\d?>/.test(t));
    const targets = args.slice(1).map((t) => t.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, ''));
    if (targets.some((t) => t === 'dev' || t === 'master')) block('refusing to push dev/master: push the feature branch and open a PR into dev.');
  }
  if (branch === 'dev' || branch === 'master') block(`refusing to push while on '${branch}'.`);
}
process.exit(0);
