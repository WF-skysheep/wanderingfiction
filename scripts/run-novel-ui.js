// Use an explicit result from the test frame. Chrome's DOM dump waits for process
// teardown and can time out even when the last assertion has already run.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

class BrowserStartTimeout extends Error {}

async function runViewport(fixture, width, label) {
  const bin = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
  const dir = fs.mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : os.tmpdir(), 'wf-ui-'));
  const route = '/' + randomUUID();
  // Chrome limits its outer window size, so keep the exact CSS viewport in an iframe.
  const page = `<!doctype html><meta charset="utf-8"><script>
    onmessage = e => {
      if (e.source !== document.querySelector('iframe')?.contentWindow || e.origin !== location.origin) return;
      fetch(location.pathname, { method: 'POST', body: e.data });
    };
  </script><iframe width="${width}" height="850" style="border:0" srcdoc="${fixture.replaceAll('&','&amp;').replaceAll('"','&quot;')}"></iframe>`;
  let started, finish;
  const loaded = new Promise(resolve => { started = resolve; });
  const done = new Promise(resolve => { finish = resolve; });
  const server = http.createServer((req, res) => {
    if (req.url !== route) return res.writeHead(404).end();
    if (req.method === 'GET') {
      started();
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
    }
    if (req.method !== 'POST') return res.writeHead(405).end();
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body = (body + chunk).slice(0, 4096); });
    req.on('end', () => { res.writeHead(204).end(); finish(body); });
  });
  let browser, exited, timer;
  let diagnostic = '';
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    browser = spawn(bin, ['--headless', '--disable-background-networking', '--no-first-run',
      '--disable-gpu', '--no-default-browser-check', '--disable-component-update',
      '--use-mock-keychain', '--disable-sync',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--window-size=' + width + ',850', '--user-data-dir=' + path.join(dir, 'profile'),
      'http://127.0.0.1:' + server.address().port + route], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, HOME: dir, TMPDIR: dir } });
    browser.stderr.setEncoding('utf8');
    browser.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-2000); });
    exited = once(browser, 'exit');
    const stopped = exited.then(([code, signal]) => {
      throw Error('Chrome exited before reporting a result (' + (signal || code) + ')\n' + diagnostic);
    });
    const startup = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new BrowserStartTimeout(`Chrome did not open ${label} at ${width}px\n${diagnostic}`)), 15000);
    });
    await Promise.race([loaded, startup, stopped]);
    clearTimeout(timer);
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(`${label} timed out at ${width}px\n${diagnostic}`)), 45000);
    });
    const result = await Promise.race([done, timeout, stopped]);
    assert.equal(result, 'WF_UI_PASS');
    console.log(`${label} passed (${width}px)`);
  } finally {
    clearTimeout(timer);
    if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
      browser.kill();
      const stop = setTimeout(() => browser.kill('SIGKILL'), 3000);
      try { await exited; } finally { clearTimeout(stop); }
    }
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

module.exports = async function runNovelUi(fixture, widths, label) {
  for (const width of widths) {
    try {
      await runViewport(fixture, width, label);
    } catch (error) {
      // A fresh profile is safe only if Chrome never requested the test page.
      if (!(error instanceof BrowserStartTimeout)) throw error;
      console.warn(`Chrome did not request ${label} at ${width}px. Restarting once.`);
      await runViewport(fixture, width, label);
    }
  }
};
