// Minimal Chrome DevTools Protocol client used to verify the game and capture
// screenshots in headless Edge/Chrome. No dependencies beyond Node 22+.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BROWSERS = [
  process.env.BROWSER_EXE,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

export async function launch({ port = 9333, width = 1600, height = 900, exe } = {}) {
  const { existsSync } = await import('node:fs');
  const bin = exe || BROWSERS.find((p) => existsSync(p));
  if (!bin) throw new Error('No Edge/Chrome executable found. Set BROWSER_EXE.');
  const profile = mkdtempSync(join(tmpdir(), 'bluff-cdp-'));
  const args = [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check',
    '--remote-allow-origins=*',
    '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    'about:blank',
  ];
  const proc = spawn(bin, args, { stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  let version = null;
  for (let i = 0; i < 80 && !version; i += 1) {
    try {
      const r = await fetch(`${base}/json/version`);
      version = await r.json();
    } catch { await sleep(150); }
  }
  if (!version) { proc.kill(); throw new Error('Browser did not expose a debugging port.'); }
  return { proc, port, base, profile };
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

export async function connect(browser) {
  const base = browser.base;
  const cdp = new CDP(base);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  cdp.targetId = targetId;
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  cdp.sessionId = sessionId;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  cdp.events = [];
  cdp.onEvent = (method, params) => { cdp.events.push({ method, params }); };
  return cdp;
}

class CDP {
  constructor(base) {
    this.base = base;
    this.nextId = 1;
    this.pending = new Map();
    this.sessionId = null;
  }

  async send(method, params = {}) {
    const id = this.nextId++;
    const payload = this.sessionId ? { id, method, params, sessionId: this.sessionId } : { id, method, params };
    const ws = await this._ws();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      ws.send(JSON.stringify(payload));
    });
  }

  async _ws() {
    if (this.ws) return this.ws;
    const list = await (await fetch(`${this.base}/json/version`)).json();
    const ws = new WebSocket(list.webSocketDebuggerUrl);
    this.ws = ws;
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method && this.onEvent) {
        this.onEvent(msg.method, msg.params, msg.sessionId);
      }
    });
    return ws;
  }

  async evaluate(expression, { awaitPromise = true } = {}) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error(`Page exception: ${d.exception?.description || d.text}`);
    }
    return res.result.value;
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
  }

  async waitFor(expression, { timeout = 15000, interval = 120, label = expression } = {}) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        last = await this.evaluate(`(() => { try { return !!(${expression}); } catch (e) { return false; } })()`);
        if (last) return true;
      } catch { /* navigation in progress */ }
      await sleep(interval);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  }

  async screenshot(path) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    writeFileSync(path, Buffer.from(data, 'base64'));
    return path;
  }

  async viewport(width, height, { mobile = false, scale = 1 } = {}) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await sleep(450);
  }

  consoleErrors() {
    return this.events
      .filter((e) => e.method === 'Runtime.exceptionThrown'
        || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
        || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'))
      .map((e) => {
        if (e.method === 'Runtime.exceptionThrown') return e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text;
        if (e.method === 'Runtime.consoleAPICalled') return e.params.args.map((a) => a.value ?? a.description).join(' ');
        return `${e.params.entry.text} ${e.params.entry.url || ''}`;
      });
  }

  async close() {
    try { this.ws?.close(); } catch { /* already closed */ }
  }
}
