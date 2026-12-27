// Exercise the real HTTP route against an isolated SQLite database, without an AI key.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

async function main() {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wf-city-'));
  const child = spawn(process.execPath, [require.resolve('../aliyun-backend/server')], {
    env: { PATH: process.env.PATH, PORT: String(port), WF_DB_PATH: path.join(dir, 'test.db'), WF_ENV_FILE: path.join(dir, 'unused') },
    stdio: 'ignore',
  });
  const exited = once(child, 'exit');
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
      if (await fetch(base + '/health').then(r => r.ok, () => false)) { ready = true; break; }
      await delay(50);
    }
    assert.ok(ready, 'test API did not start');
    // These routes were mounted by server.js, outside createApp. Check the real entry point.
    for (const [method, route] of [['GET', '/trade/api/briefs'], ['POST', '/trade/api/state'], ['POST', '/trade/api/order']]) {
      const response = await fetch(base + route, { method });
      assert.equal(response.status, 404, `${method} ${route} should stay offline`);
    }
    for (const [model, cached] of [['chat', false], ['reasoner', false], ['deepseek-chat', true], ['deepseek-reasoner', true]]) {
      const response = await fetch(base + '/api/city-intro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ city: '上海', model }) });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).cached, cached, model);
    }
    console.log('city model cache test passed');
  } finally {
    child.kill();
    await exited;
    await fs.rm(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
