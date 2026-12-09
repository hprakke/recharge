// Runs .claude/hooks/guard-git.mjs as Claude Code does (PreToolUse JSON on stdin) against a throwaway git repo.
// node --test tests/hooks/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const HOOK = resolve(import.meta.dirname, '../../.claude/hooks/guard-git.mjs');
const SRC = 'next/src/Recharge.ModApi/MenuPager.cs';
const DLL = 'next/src/Recharge.App/loader/Recharge.ModApi.dll';

function repo(branch = 'fix/x') {
  const dir = mkdtempSync(join(tmpdir(), 'guard-git-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  mkdirSync(join(dir, 'next/src/Recharge.ModApi'), { recursive: true });
  mkdirSync(join(dir, 'next/src/Recharge.App/loader'), { recursive: true });
  writeFileSync(join(dir, SRC), 'a'); writeFileSync(join(dir, DLL), 'a'); writeFileSync(join(dir, 'README.md'), 'a');
  git('add', '-A'); git('commit', '-qm', 'init');
  if (branch !== 'dev') git('checkout', '-qb', branch);
  return { dir, git, touch: (f) => writeFileSync(join(dir, f), String(Math.random())) };
}

function run(dir, command) {
  const r = spawnSync(process.execPath, [HOOK], { cwd: dir, input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8' });
  return { blocked: r.status === 2, stderr: r.stderr };
}

test('h.1 regression: add of loader source chained with commit is blocked', () => {
  const { dir, touch } = repo();
  touch(SRC);
  assert.equal(run(dir, `git add ${SRC} && git commit -m fix`).blocked, true);
});

test('h.2 regression: add of the DLLs chained with commit is allowed when source was staged earlier', () => {
  const { dir, git, touch } = repo();
  touch(SRC); touch(DLL); git('add', SRC);
  assert.equal(run(dir, `git add ${DLL} && git commit -m fix`).blocked, false);
});

test('h.3 regression: git -C <dir> commit on dev is blocked', () => {
  const { dir } = repo('dev');
  const other = mkdtempSync(join(tmpdir(), 'guard-git-cwd-'));
  assert.equal(run(other, `git -C "${dir}" commit -m x`).blocked, true);
});

test('h.4 regression: git -C <dir> push origin dev is blocked', () => {
  const { dir } = repo();
  assert.equal(run(dir, `git -C "${dir}" push origin dev`).blocked, true);
});

test('h.5 regression: git add -A && git commit counts every change', () => {
  const { dir, touch } = repo();
  touch(SRC);
  assert.equal(run(dir, 'git add -A && git commit -m fix').blocked, true);
});

test('h.6 neighbour: source + DLLs staged together is allowed', () => {
  const { dir, touch } = repo();
  touch(SRC); touch(DLL);
  assert.equal(run(dir, `git add ${SRC} ${DLL} && git commit -m fix`).blocked, false);
});

test('h.7 neighbour: plain commit with staged source only is blocked; escape hatch allows it', () => {
  const { dir, git, touch } = repo();
  touch(SRC); git('add', SRC);
  assert.equal(run(dir, 'git commit -m fix').blocked, true);
  assert.equal(run(dir, 'git commit -m "fix [loader-source-only]"').blocked, false);
});

test('h.8 neighbour: commit on dev blocked, feature-branch push allowed, non-loader commit allowed', () => {
  assert.equal(run(repo('dev').dir, 'git commit -m x').blocked, true);
  const { dir, touch } = repo();
  assert.equal(run(dir, 'git push -u fork fix/x').blocked, false);
  touch('README.md');
  assert.equal(run(dir, 'git add README.md && git commit -m docs').blocked, false);
});

test('h.9 edge: commit message mentioning git add of a .cs path does not count', () => {
  const { dir, touch } = repo();
  touch('README.md');
  assert.equal(run(dir, `git add README.md && git commit -m "note: later git add ${SRC}"`).blocked, false);
});
