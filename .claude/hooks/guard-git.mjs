#!/usr/bin/env node
// PreToolUse hook (Bash/PowerShell): hard guards the skills can't enforce on their own.
//  1. No commits on dev/master - we branch off dev and PR into it (docs/dev-workflow.md).
//  2. No pushing dev/master.
//  3. No committing loader/module source without the re-staged DLLs (.claude/rules/loader-dlls.md).
// Exit 2 = block (stderr is shown to Claude); exit 0 = allow.
//
// The hook runs BEFORE the command, so for `git add ... && git commit` the index doesn't hold the added files yet:
// files named by earlier `git add` segments are counted as part of the commit. `git -C <dir>` is followed.
// Tests: node --test tests/hooks/
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

let input = '';
for await (const chunk of process.stdin) input += chunk;
let cmd = '';
try { cmd = JSON.parse(input)?.tool_input?.command ?? ''; } catch { process.exit(0); }
if (!/\bgit\b/.test(cmd)) process.exit(0);

const git = (cwd, args) => {
  try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
};
const lines = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const block = (msg) => { process.stderr.write('[guard-git] ' + msg + '\n'); process.exit(2); };

// Each simple command of a compound line (heredoc bodies and message text never start with `git`).
const OPTS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);
function parse(segment) {
  const tokens = (segment.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((t) => t.replace(/^(["'])(.*)\1$/, '$2'));
  if (tokens[0] !== 'git') return null;
  let cwd = process.cwd();
  let i = 1;
  for (; i < tokens.length && tokens[i].startsWith('-'); i++) {
    if (OPTS_WITH_VALUE.has(tokens[i])) {
      if (tokens[i] === '-C') cwd = resolve(cwd, tokens[i + 1] ?? '.');
      i++;
    }
  }
  return { cwd, sub: tokens[i], args: tokens.slice(i + 1) };
}
const commands = cmd.split(/\r?\n|&&|\|\||;|\|/).map((s) => parse(s.trim())).filter(Boolean);

// Files a `git add` segment will stage (repo-relative, as `git diff --name-only` prints them).
function addedFiles({ cwd, args }) {
  const flags = args.filter((a) => a.startsWith('-'));
  const paths = args.filter((a) => !a.startsWith('-'));
  const all = flags.some((f) => f === '-A' || f === '--all' || /^-[a-zA-Z]*A/.test(f));
  const update = flags.some((f) => f === '-u' || f === '--update');
  const spec = all || (update && !paths.length) ? [] : paths;
  if (!all && !update && !spec.length) return [];
  const tracked = lines(git(cwd, ['diff', '--name-only', '--', ...spec]));
  const untracked = update && !all ? [] : lines(git(cwd, ['ls-files', '--others', '--exclude-standard', '--full-name', '--', ...spec]));
  return tracked.concat(untracked);
}

const isProtected = (b) => b === 'dev' || b === 'master';
const pending = []; // files staged by earlier `git add` segments of this command

for (const c of commands) {
  if (c.sub === 'add') { pending.push(...addedFiles(c)); continue; }

  if (c.sub === 'commit') {
    const branch = git(c.cwd, ['branch', '--show-current']);
    if (isProtected(branch)) {
      block(`refusing to commit on '${branch}': create a branch off dev (fix/<#>-<slug> or feat/<#>-<slug>) and commit there.`);
    }
    // Files that will be in this commit: staged ones, earlier adds, plus tracked changes when -a/--all is used.
    let files = lines(git(c.cwd, ['diff', '--cached', '--name-only'])).concat(pending);
    if (c.args.some((a) => a === '--all' || (/^-[a-zA-Z]*a/.test(a) && !a.startsWith('--')))) {
      files = files.concat(lines(git(c.cwd, ['diff', '--name-only'])));
    }
    const loaderSrc = files.filter((f) => /^next\/src\/Recharge\.(Loader(\.Core)?|ModApi|Module\.[^/]+)\/.*\.cs$/.test(f));
    const dlls = files.filter((f) => /^next\/src\/Recharge\.App\/loader\/.*\.dll$/.test(f));
    // Escape hatch, only after the user agreed the change won't ship yet: put [loader-source-only] in the commit message.
    if (loaderSrc.length && !dlls.length && !cmd.includes('[loader-source-only]')) {
      block(`loader/module source is in this commit without re-staged DLLs (${loaderSrc.slice(0, 3).join(', ')}${loaderSrc.length > 3 ? ', …' : ''}).\n` +
        'Run the stage-loader skill (bash tools/stage-loader.sh) and stage next/src/Recharge.App/loader/*.dll, ' +
        'Or, only if the user agrees it will not ship yet, add [loader-source-only] to the commit message.');
    }
  }

  if (c.sub === 'push') {
    // Refspec targets: arguments after the remote, flags skipped, the part after ':' if any.
    const args = c.args.filter((t) => t && !t.startsWith('-') && !/^\d?>/.test(t));
    const targets = args.slice(1).map((t) => t.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, ''));
    if (targets.some(isProtected)) block('refusing to push dev/master: push the feature branch and open a PR into dev.');
    const branch = git(c.cwd, ['branch', '--show-current']);
    if (isProtected(branch)) block(`refusing to push while on '${branch}'.`);
  }
}
process.exit(0);
