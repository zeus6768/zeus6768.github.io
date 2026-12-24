const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');

test('home introduction publishes only its config and reports deployment', { timeout: 30000 }, async t => {
  const project = path.resolve(__dirname, '..');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'home-editor-test-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const repo = path.join(temp, 'repo');
  const remote = path.join(temp, 'remote.git');
  const bin = path.join(temp, 'bin');
  await fs.mkdir(repo); await fs.mkdir(bin);
  const command = (cmd, args, cwd = repo) => execFileSync(cmd, args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
  command('git', ['init', '--bare', remote], temp);
  command('git', ['init', '-b', 'main']);
  command('git', ['config', 'user.name', 'Test']);
  command('git', ['config', 'user.email', 'test@example.invalid']);
  for (const name of ['hugo.toml', 'themes', 'content', 'static', 'editor'])
    await fs.cp(path.join(project, name), path.join(repo, name), { recursive: true });
  await fs.symlink(path.join(project, 'node_modules'), path.join(repo, 'node_modules'));
  await fs.writeFile(path.join(repo, '.gitignore'), 'node_modules\n.local-editor\npublic\nresources\n.hugo_build.lock\n');
  command('git', ['add', '.']); command('git', ['commit', '-m', 'Initial']);
  command('git', ['remote', 'add', 'origin', remote]); command('git', ['push', '-u', 'origin', 'main']);
  await fs.writeFile(path.join(bin, 'gh'), '#!/bin/sh\nprintf \'[{"databaseId":1,"status":"completed","conclusion":"success","url":"https://example.invalid/run"}]\'\n', { mode: 0o755 });
  const port = 31000 + Math.floor(Math.random() * 20000);
  const server = spawn(process.execPath, ['editor/server.mjs'], { cwd: repo, env: { ...process.env, PORT: String(port), PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => { if (server.exitCode === null) { server.kill('SIGTERM'); await once(server, 'exit'); } });
  const base = `http://127.0.0.1:${port}`;
  let response;
  for (let i = 0; i < 100; i++) {
    try { response = await fetch(base + '/api/home'); break; } catch { await new Promise(resolve => setTimeout(resolve, 50)); }
  }
  assert.ok(response, 'server did not start');
  const info = await response.json();
  assert.ok(info.revision);
  const page = await (await fetch(base + '/')).text();
  assert.match(page, /소개 편집/);
  const published = await fetch(base + '/api/home/publish', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ ...info, title: '새 소개', content: '새 설명', github: 'https://github.com/example' }) });
  assert.equal(published.status, 200, await published.clone().text());
  const job = await published.json();
  let state;
  for (let i = 0; i < 100; i++) {
    state = await (await fetch(base + '/api/job')).json();
    if (!state.active && (state.error || state.run?.status === 'completed')) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(state.id, job.id); assert.equal(state.error, undefined);
  assert.equal(state.run?.conclusion, 'success');
  const updated = await (await fetch(base + '/api/home')).json();
  assert.equal(updated.title, '새 소개'); assert.equal(updated.github, 'https://github.com/example');
  assert.equal(command('git', ['status', '--porcelain']).toString(), '');
  const stale = await fetch(base + '/api/home/publish', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ ...info, title: '오래된 수정' }) });
  assert.equal(stale.status, 400);
  assert.match((await stale.json()).error, /설정이 변경/);
  await fs.appendFile(path.join(repo, 'hugo.toml'), '\n# local edit\n');
  const dirtyInfo = await (await fetch(base + '/api/home')).json();
  const dirty = await fetch(base + '/api/home/publish', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ ...dirtyInfo, title: '다른 수정' }) });
  assert.equal(dirty.status, 400);
  assert.match((await dirty.json()).error, /커밋/);
  assert.match(await fs.readFile(path.join(repo, 'hugo.toml'), 'utf8'), /# local edit/);
});
