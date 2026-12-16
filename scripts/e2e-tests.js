'use strict';

// Real Electron end-to-end acceptance checks for the UI (C/D/E matrix).
// Uses isolated temporary userData, temporary Git repositories, fake local CLIs
// and local echo processes only. Never contacts a real AI service or network.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const workflowGit = require('../src/main/workflow/git');
const { createMemoryService } = require('../src/main/memory');
const { createWorkflowEngine } = require('../src/main/workflow/engine');

const ROOT = path.resolve(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const FAKE_CLI = path.join(__dirname, 'e2e-fake-cli.js');
const ECHO_CLI = path.join(__dirname, 'e2e-echo-cli.js');
const EVIDENCE = process.env.E2E_EVIDENCE_DIR || path.join(ROOT, 'docs', 'acceptance', 'evidence');
const KEEP_TEMP = process.env.E2E_KEEP_TEMP === '1';
const FILTERS = String(process.env.E2E_TEST_FILTER || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const tempRoots = [];
let passed = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check, timeoutMs = 15000, intervalMs = 60, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw lastError || new Error(`Timed out after ${timeoutMs}ms waiting for ${label}`);
}

function makeTempDir(prefix = 'cli-deck-e2e-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function gitSync(args, cwd) {
  return spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
  });
}

function git(args, cwd) {
  const res = gitSync(args, cwd);
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

function writeFile(root, rel, content) {
  const target = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  return target;
}

function initGitRepo(root, files = {}) {
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    writeFile(root, rel, content);
  }
  git(['init', '-q'], root);
  git(['config', 'user.email', 'test@example.com'], root);
  git(['config', 'user.name', 'CLI Deck E2E'], root);
  git(['config', 'commit.gpgsign', 'false'], root);
  git(['config', 'core.autocrlf', 'false'], root);
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'init'], root);
  return git(['rev-parse', 'HEAD'], root).trim();
}

function snapshotRepo(repo) {
  const entries = git(['ls-files', '-s', '-z'], repo);
  const cachedDiff = git(['diff', '--cached', '--binary', '--no-ext-diff', '--no-color'], repo);
  const list = {};
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (rel === '' && entry.name === '.git') continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, childRel);
      else if (entry.isFile()) list[childRel] = sha256(fs.readFileSync(abs));
    }
  };
  walk(repo, '');
  return {
    head: git(['rev-parse', 'HEAD'], repo).trim(),
    ref: git(['symbolic-ref', '--short', '-q', 'HEAD'], repo).trim(),
    status: git(['status', '--porcelain=v1', '--untracked-files=all'], repo),
    index: sha256(entries + '\0' + cachedDiff),
    files: list
  };
}

function cleanPathWithoutRealAgents(fakeBin) {
  const entries = (process.env.PATH || process.env.Path || '').split(';').filter(Boolean);
  const agents = ['claude', 'codex', 'kimi', 'opencode'];
  const exts = ['.exe', '.cmd', '.bat', '.ps1', ''];
  const filtered = entries.filter(
    (dir) =>
      dir.toLowerCase() !== fakeBin.toLowerCase() &&
      !agents.some((name) => exts.some((ext) => fs.existsSync(path.join(dir, name + ext))))
  );
  return [fakeBin, ...filtered].join(';');
}

function setupTestEnvironment(root, options = {}) {
  const fakeBin = path.join(root, 'fake-bin');
  const stateDir = path.join(root, 'fake-state');
  fs.mkdirSync(fakeBin, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  // Deliberately omit kimi.cmd unless configured, so unavailable-role scenarios use a realistic probe failure.
  const agents = Array.isArray(options.agents) ? options.agents : ['codex', 'claude', 'opencode'];
  for (const agent of agents) {
    fs.writeFileSync(
      path.join(fakeBin, `${agent}.cmd`),
      `@echo off\r\n"${process.execPath}" "${FAKE_CLI}" ${agent} %*\r\n`,
      'utf8'
    );
  }
  const hangAgents = Array.isArray(options.hangingAgents) ? options.hangingAgents : [];
  if (hangAgents.length) {
    const hangScript = path.join(root, 'hang-agent.js');
    fs.writeFileSync(hangScript, 'setTimeout(() => {}, 9000);\n', 'utf8');
    for (const agent of hangAgents) {
      fs.writeFileSync(
        path.join(fakeBin, `${agent}.cmd`),
        `@echo off\r\n"${process.execPath}" "${hangScript}" %*\r\n`,
        'utf8'
      );
    }
  }
  const env = {
    PATH: cleanPathWithoutRealAgents(fakeBin),
    FAKE_CLI_STATE: stateDir
  };
  return { fakeBin, stateDir, env };
}

/* -------------------------------------------------------------------------- */
/* Minimal CDP client                                                          */
/* -------------------------------------------------------------------------- */

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 0;
    this.pending = new Map();
    this.events = [];
    this.ws = null;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (event) => reject(new Error(`CDP websocket error: ${event?.message || 'unknown'}`)), {
        once: true
      });
    });
    this.ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const pending = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) pending.reject(new Error(JSON.stringify(msg.error)));
        else pending.resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  async eval(expression, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
      userGesture: true
    });
    if (res.exceptionDetails) {
      const description = res.exceptionDetails.exception?.description || JSON.stringify(res.exceptionDetails);
      throw new Error(`Renderer evaluation failed: ${description}`);
    }
    return res.result ? res.result.value : undefined;
  }

  async screenshot(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
    return filePath;
  }

  closeSocket() {
    try {
      this.ws && this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function launchElectron(options = {}) {
  const userData = options.userData || makeTempDir('cli-deck-e2e-userdata-');
  if (options.preConfig) {
    fs.mkdirSync(userData, { recursive: true });
    fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify(options.preConfig, null, 2), 'utf8');
  }
  const port = await getFreePort();
  const env = {
    ...process.env,
    CLI_DECK_USER_DATA: userData,
    ...(options.env || {})
  };
  const electronExe = options.electronExe || ELECTRON;
  const chromeFlags = [
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-features=CalculateNativeWinOcclusion'
  ];
  const args = options.appArgs
    ? [...options.appArgs, `--remote-debugging-port=${port}`, ...chromeFlags]
    : [ROOT, `--remote-debugging-port=${port}`, ...chromeFlags];
  const child = spawn(electronExe, args, {
    cwd: options.cwd || ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const target = await waitFor(
    async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (!res.ok) return null;
        const list = await res.json();
        return list.find((item) => item.type === 'page' && item.url && item.url.startsWith('file://')) || null;
      } catch {
        return null;
      }
    },
    options.connectTimeoutMs || 30000,
    180,
    'Electron DevTools target'
  );

  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');

  await waitFor(
    async () => {
      try {
        return await cdp.eval(
          "document.readyState === 'complete' && !!document.getElementById('app-shell') && typeof window.cliDeck === 'object' && !!window.cliDeckUI && !!window.CliDeckWorkflow"
        );
      } catch {
        return false;
      }
    },
    options.readyTimeoutMs || 20000,
    120,
    'renderer app ready'
  );
  await cdp.eval('new Promise((resolve) => { let done = false; const finish = () => { if (!done) { done = true; resolve(); } }; requestAnimationFrame(() => requestAnimationFrame(finish)); setTimeout(finish, 500); })');

  return {
    child,
    cdp,
    userData,
    port,
    getStdout: () => stdout,
    getStderr: () => stderr,
    async close() {
      try {
        if (child.exitCode === null) {
          await Promise.race([cdp.send('Browser.close').catch(() => {}), sleep(1500)]);
        }
      } catch {
        // ignore
      }
      cdp.closeSocket();
      if (child.exitCode === null) {
        const exited = await Promise.race([
          new Promise((resolve) => child.once('exit', () => resolve(true))),
          sleep(3500).then(() => false)
        ]);
        if (!exited && child.exitCode === null) {
          try {
            child.kill();
          } catch {
            // ignore
          }
        }
      }
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Page helpers                                                                */
/* -------------------------------------------------------------------------- */

async function shot(cdp, name, options = {}) {
  fs.mkdirSync(EVIDENCE, { recursive: true });
  const file = path.join(EVIDENCE, name.endsWith('.png') ? name : `${name}.png`);
  if (options.viewport) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: options.viewport.width,
      height: options.viewport.height,
      deviceScaleFactor: 1,
      mobile: false
    });
    await sleep(180);
  }
  if (options.colorScheme) {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: options.colorScheme }]
    });
    await sleep(150);
  }
  if (options.reduceMotion) {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    await sleep(100);
  }
  await cdp.eval('new Promise((resolve) => { let done = false; const finish = () => { if (!done) { done = true; resolve(); } }; requestAnimationFrame(() => requestAnimationFrame(finish)); setTimeout(finish, 500); })');
  await cdp.screenshot(file);
  if (options.clearViewport) {
    await cdp.send('Emulation.clearDeviceMetricsOverride');
  }
  return file;
}

async function setViewport(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false
  });
  await sleep(180);
}

async function clearViewport(cdp) {
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await sleep(100);
}

async function setValue(cdp, selector, value) {
  return cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Missing element for setValue: ' + ${JSON.stringify(selector)});
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  })()`);
}

async function setChecked(cdp, selector, checked) {
  return cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Missing checkbox: ' + ${JSON.stringify(selector)});
    if (el.checked !== ${checked ? 'true' : 'false'}) el.click();
    return el.checked;
  })()`);
}

async function selectValue(cdp, selector, value) {
  return cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Missing select: ' + ${JSON.stringify(selector)});
    el.value = ${JSON.stringify(value)};
    if (el.value !== ${JSON.stringify(value)}) throw new Error('Select value rejected: ' + el.value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  })()`);
}

async function click(cdp, selector, options = {}) {
  await waitFor(
    async () =>
      cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return Boolean(el && !el.disabled && el.getClientRects().length); })()`),
    options.timeoutMs || 8000,
    50,
    `clickable ${selector}`
  );
  await cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (${Boolean(options.scroll)}) el.scrollIntoView({ block: 'center', inline: 'center' });
    el.click();
    return true;
  })()`);
  await sleep(options.settleMs === undefined ? 40 : options.settleMs);
}

async function textOf(cdp, selector) {
  return cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.innerText : null; })()`);
}

async function waitText(cdp, selector, includes, timeoutMs = 8000) {
  return waitFor(
    async () => {
      const text = await textOf(cdp, selector);
      if (typeof text !== 'string') return false;
      const ok = Array.isArray(includes) ? includes.every((part) => text.includes(part)) : text.includes(includes);
      return ok ? text : false;
    },
    timeoutMs,
    60,
    `${selector} to contain ${JSON.stringify(includes)}`
  );
}

async function waitEval(cdp, expression, timeoutMs = 10000, label = expression) {
  return waitFor(async () => {
    const value = await cdp.eval(expression);
    return value || false;
  }, timeoutMs, 70, label);
}

const KEY_DEFS = {
  Enter: { vk: 13, code: 'Enter' },
  Escape: { vk: 27, code: 'Escape' },
  Tab: { vk: 9, code: 'Tab' },
  Backspace: { vk: 8, code: 'Backspace' },
  ArrowDown: { vk: 40, code: 'ArrowDown' },
  ArrowUp: { vk: 38, code: 'ArrowUp' },
  ArrowLeft: { vk: 37, code: 'ArrowLeft' },
  ArrowRight: { vk: 39, code: 'ArrowRight' },
  Home: { vk: 36, code: 'Home' },
  End: { vk: 35, code: 'End' },
  Space: { vk: 32, code: 'Space', text: ' ' },
  a: { vk: 65, code: 'KeyA' },
  c: { vk: 67, code: 'KeyC' },
  v: { vk: 86, code: 'KeyV' }
};

async function pressKey(cdp, key, modifiers = {}) {
  const def = KEY_DEFS[key] || { vk: 0, code: key };
  let mod = 0;
  if (modifiers.alt) mod |= 1;
  if (modifiers.ctrl) mod |= 2;
  if (modifiers.meta) mod |= 4;
  if (modifiers.shift) mod |= 8;
  const base = {
    key,
    code: def.code,
    windowsVirtualKeyCode: def.vk,
    nativeVirtualKeyCode: def.vk,
    modifiers: mod
  };
  const down = { ...base, type: 'keyDown' };
  if (key === 'Enter') {
    down.text = '\r';
    down.unmodifiedText = '\r';
  } else if (def.text) {
    down.text = def.text;
    down.unmodifiedText = def.text;
  }
  await cdp.send('Input.dispatchKeyEvent', down);
  await cdp.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
  await sleep(30);
}

async function insertText(cdp, text) {
  await cdp.send('Input.insertText', { text });
  await sleep(40);
}

async function typeInTerminal(cdp, text) {
  // Focus the active xterm helper textarea, then type actual characters via CDP.
  await cdp.eval(`(() => { const el = document.querySelector('.tile.active .xterm-helper-textarea'); if (el) el.focus(); return document.activeElement === el; })()`);
  await insertText(cdp, text);
  await pressKey(cdp, 'Enter');
}

async function nav(cdp, view) {
  await click(cdp, `#view-nav [data-view="${view}"]`);
  await waitFor(
    async () => (await cdp.eval(`document.getElementById('app-shell').dataset.view`)) === view,
    5000,
    50,
    `view ${view}`
  );
  await sleep(120);
}

async function sessions(cdp) {
  return cdp.eval(`(() => {
    const st = window.cliDeckUI.getState();
    const out = [];
    for (const s of st.sessions.values()) {
      let buffer = '';
      try {
        const b = s.term.buffer.active;
        for (let i = 0; i < b.length; i += 1) {
          const line = b.getLine(i);
          buffer += (line ? line.translateToString(true) : '') + '\\n';
        }
      } catch (error) {
        buffer = '[buffer error] ' + error.message;
      }
      out.push({
        id: s.id,
        title: s.displayName || s.baseName,
        baseName: s.baseName,
        cwd: s.cwd,
        command: s.command,
        args: s.args,
        structured: s.structured,
        memoryEnabled: s.memoryEnabled,
        exited: s.exited,
        exitCode: s.exitCode,
        signal: s.signal,
        active: s.id === st.activeId,
        cols: s.term.cols,
        rows: s.term.rows,
        buffer
      });
    }
    return { solo: st.solo, activeId: st.activeId, sessions: out };
  })()`);
}

async function waitSessionCount(cdp, count, timeoutMs = 12000) {
  return waitFor(async () => {
    const data = await sessions(cdp);
    return data.sessions.length === count ? data : null;
  }, timeoutMs, 100, `session count ${count}`);
}

async function openNewSessionDialog(cdp) {
  const sessionCount = await cdp.eval('window.cliDeckUI.getState().order.length');
  if (sessionCount === 0) {
    await waitFor(async () => cdp.eval("!!document.querySelector('#terminal-home [data-term-start]')"), 5000, 50, 'terminal home form');
    return;
  }
  await click(cdp, '#topbar-actions button.primary');
  await waitFor(async () => cdp.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog [data-term-start]')"), 5000, 50, 'session dialog');
}

async function sessionFormScope(cdp) {
  return cdp.eval("document.getElementById('app-dialog').open ? '#app-dialog' : '#terminal-home'");
}

async function fillSessionDialog(cdp, opts = {}) {
  const scope = await sessionFormScope(cdp);
  if (opts.cli !== undefined) {
    const labels = { claude: 'Claude Code', codex: 'Codex', kimi: 'Kimi Code', opencode: 'OpenCode', custom: 'Custom command' };
    const key = opts.cli === 'custom' ? 'custom' : `cli:${opts.cli}`;
    const clicked = await cdp.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      if (!root) return false;
      let btn = root.querySelector(${JSON.stringify(`[data-cli-option="${key}"]`)});
      if (!btn) {
        const labels = ${JSON.stringify(labels)};
        btn = [...root.querySelectorAll('[data-cli-option]')].find((b) => (b.innerText || '').includes(labels[${JSON.stringify(opts.cli)}]));
      }
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (!clicked) throw new Error(`CLI option not found: ${opts.cli}`);
    await sleep(60);
  }
  if (opts.command !== undefined) {
    const clickedCustom = await cdp.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      const adv = root && root.querySelector('.term-advanced');
      if (adv && adv.hidden) {
        const toggle = root.querySelector('[data-term-advanced-toggle]');
        if (toggle) toggle.click();
      }
      return Boolean(root && root.querySelector('input[aria-label="命令"], input[aria-label="Command"]'));
    })()`);
    if (!clickedCustom) throw new Error('command input missing');
    await setValue(cdp, `${scope} input[aria-label="命令"], ${scope} input[aria-label="Command"]`, opts.command);
  }
  if (opts.args) {
    const existing = await cdp.eval(`document.querySelectorAll(${JSON.stringify(scope)} + ' [data-arg-index]').length`);
    for (let i = existing; i < opts.args.length; i += 1) {
      const added = await cdp.eval(`(() => {
        const root = document.querySelector(${JSON.stringify(scope)});
        if (!root) return false;
        const b = root.querySelector('[data-term-add-arg]') || [...root.querySelectorAll('button')].find((x) => (x.innerText || '').includes(${JSON.stringify(opts.addArgLabel || '添加参数')}) || (x.innerText || '').includes('Add argument'));
        if (b) b.click();
        return !!b;
      })()`);
      if (!added) throw new Error('add argument button missing');
      await sleep(30);
    }
    for (let i = 0; i < opts.args.length; i += 1) {
      await setValue(cdp, `${scope} [data-arg-index="${i}"]`, opts.args[i]);
    }
  }
  if (opts.name !== undefined) {
    const ok = await cdp.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      const el = root && [...root.querySelectorAll('input[type="text"]')].find((i) => i.getAttribute('aria-label') === '名称' || i.getAttribute('aria-label') === 'Name');
      if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(opts.name)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error('name input missing');
  }
  if (opts.cwd !== undefined) {
    const ok = await cdp.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      const el = root && [...root.querySelectorAll('input[type="text"]')].find((i) => i.getAttribute('aria-label') === '工作目录' || i.getAttribute('aria-label') === 'Working directory');
      if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(opts.cwd)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error('cwd input missing');
  }
  if (opts.memory !== undefined) {
    const changed = await cdp.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      if (!root) return false;
      const label = [...root.querySelectorAll('label.check-row')].find((l) => /记忆|memory/i.test(l.innerText));
      if (!label) return false;
      const cb = label.querySelector('input[type="checkbox"]');
      if (!cb) return false;
      const want = ${opts.memory ? 'true' : 'false'};
      if (cb.checked !== want) cb.click();
      return cb.checked === want;
    })()`);
    if (!changed) throw new Error('memory checkbox not found');
  }
}

async function clickDialogPrimary(cdp) {
  const inDialog = await cdp.eval("document.getElementById('app-dialog').open");
  if (inDialog) {
    await cdp.eval(`(() => {
      const dialog = document.getElementById('app-dialog');
      if (!dialog) throw new Error('dialog missing');
      const all = [...dialog.querySelectorAll('button')];
      const target = all.find((b) => (b.className || '').includes('primary') && !b.disabled && b.getClientRects().length) ||
        all.find((b) => (b.className || '').includes('primary') && !b.disabled);
      if (!target) throw new Error('enabled primary dialog button missing');
      target.click();
      return true;
    })()`);
    await sleep(80);
    return;
  }
  await click(cdp, '#terminal-home [data-term-start]');
  await sleep(80);
}

async function closeDialogIfOpen(cdp) {
  const open = await cdp.eval("document.getElementById('app-dialog').open");
  if (!open) return;
  const closed = await cdp.eval(`(() => {
    const btn = document.querySelector('#app-dialog .modal-close, #app-dialog [data-apply-close], #app-dialog [data-apply-cancel], #app-dialog [data-preview-back]');
    return !!btn;
  })()`);
  if (closed) await cdp.eval(`(() => { const d = document.getElementById('app-dialog'); const btn = d.querySelector('.modal-close') || d.querySelector('[data-apply-close]') || d.querySelector('[data-apply-cancel]'); if (btn) btn.click(); return true; })()`);
  await sleep(100);
}

function pageErrors(cdp) {
  const errors = [];
  for (const ev of cdp.events) {
    if (ev.method === 'Runtime.exceptionThrown') {
      errors.push(ev.params.exceptionDetails?.exception?.description || ev.params.exceptionDetails?.text || 'exception');
    }
    if (ev.method === 'Log.entryAdded' && ev.params.entry?.level === 'error') {
      const text = ev.params.entry.text || '';
      if (!/Autofill|DevTools|Electron Security Warning/i.test(text)) errors.push(text);
    }
  }
  return errors;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error && error.code === 'EPERM';
  }
}

function readPidMarker(stateDir, name) {
  try {
    const value = Number(fs.readFileSync(path.join(stateDir, name), 'utf8').trim());
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

async function waitPidMarker(stateDir, name, timeoutMs = 12000) {
  return waitFor(() => readPidMarker(stateDir, name), timeoutMs, 80, `pid marker ${name}`);
}

async function waitPidDead(pid, timeoutMs = 10000) {
  return waitFor(() => !isPidAlive(pid), timeoutMs, 120, `pid ${pid} exit`);
}

async function test(name, fn) {
  if (FILTERS.length && !FILTERS.some((filter) => name.includes(filter))) {
    return;
  }
  const started = Date.now();
  try {
    await fn();
    passed += 1;
    console.log(`ok - ${name} (${Date.now() - started}ms)`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Workflow test helpers                                                       */
/* -------------------------------------------------------------------------- */

async function workflowScope() {
  return document.getElementById('app-dialog') && document.getElementById('app-dialog').open ? '#app-dialog' : '#view-workflows';
}

async function fillWorkflowForm(cdp, opts = {}) {
  await waitFor(async () => cdp.eval("!!document.querySelector('#view-workflows #wf-objective')"), 6000, 50, 'workflow form');
  if (opts.objective !== undefined) await setValue(cdp, '#view-workflows #wf-objective', opts.objective);
  if (opts.cwd !== undefined) {
    const openPicker = await cdp.eval(`(() => {
      const root = document.querySelector('#view-workflows');
      const picker = root && root.querySelector('.wf-composer-project-picker');
      if (picker && picker.hidden) {
        const toggle = root.querySelector('[data-wf-project-toggle]');
        if (toggle) toggle.click();
      }
      return !!root;
    })()`);
    if (!openPicker) throw new Error('project picker missing');
    await setValue(cdp, '#view-workflows #wf-cwd', opts.cwd);
  }
  if (opts.roles) {
    for (const role of ['planner', 'implementer', 'reviewer']) {
      if (opts.roles[role] !== undefined) {
        const sel = `#view-workflows #wf-role-${role}`;
        await waitFor(async () => cdp.eval(`!!document.querySelector(${JSON.stringify(sel)})`), 4000, 50, `role ${role}`);
        await selectValue(cdp, sel, opts.roles[role]);
      }
    }
  }
  if (opts.maxFixRounds !== undefined) await selectValue(cdp, '#view-workflows #wf-max-fix-rounds', String(opts.maxFixRounds));
  if (opts.testCommand !== undefined) await setValue(cdp, '#view-workflows #wf-test-command', opts.testCommand);
  if (opts.useWorktree !== undefined) {
    const current = await cdp.eval("window.CliDeckWorkflow.getDraft() && window.CliDeckWorkflow.getDraft().useWorktree");
    if (Boolean(current) !== Boolean(opts.useWorktree)) {
      await click(cdp, '#view-workflows [data-wf-isolation-open]');
      await waitFor(async () => cdp.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-wf-isolation-choice]')"), 4000, 50, 'isolation dialog');
      await click(cdp, `[data-wf-isolation-choice="${opts.useWorktree ? 'worktree' : 'direct'}"]`);
      await waitFor(async () => !(await cdp.eval("document.getElementById('app-dialog').open")), 4000, 50, 'isolation dialog closed');
      await sleep(120);
    }
  }
  if (opts.cwd !== undefined || opts.useWorktree !== undefined) {
    await sleep(380);
    await waitFor(
      async () =>
        cdp.eval(`(() => {
          const root = document.querySelector('#view-workflows [data-wf-page="compose"]');
          if (!root) return false;
          const state = root.dataset.inspectState;
          return state && state !== 'loading' && state !== 'idle';
        })()`),
      8000,
      80,
      'workflow directory inspection'
    );
  }
}

async function openNewWorkflow(cdp) {
  const hasComposer = await cdp.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')");
  if (!hasComposer) {
    const hasTopAction = await cdp.eval("!!document.querySelector('#topbar-actions button')");
    if (hasTopAction) await click(cdp, '#topbar-actions button');
  }
  await waitFor(async () => cdp.eval("!!document.querySelector('#view-workflows #wf-objective')"), 6000, 50, 'task composer');
  await waitFor(
    async () =>
      cdp.eval("(() => { const s = window.cliDeckUI.getAgentProbeState(); return s && (s.status === 'ready' || s.status === 'error'); })()"),
    12000,
    80,
    'agent probes settled'
  );
  await sleep(160);
}

async function previewAndStartWorkflow(cdp, opts = {}) {
  await fillWorkflowForm(cdp, opts);
  await click(cdp, '[data-wf-preview]');
  await waitFor(async () => cdp.eval("!!document.querySelector('[data-preview-start]')"), 8000, 60, 'workflow preview');
  if (opts.beforeStart) await opts.beforeStart();
  await click(cdp, '[data-preview-start]');
  await waitFor(
    async () =>
      cdp.eval("!document.getElementById('app-dialog').open && !!document.querySelector('#view-workflows .wf-title')"),
    10000,
    80,
    'workflow detail after start'
  );
}

async function waitProbesSettled(cdp, timeoutMs = 15000) {
  return waitFor(
    async () => {
      const st = await cdp.eval('window.cliDeckUI.getAgentProbeState()');
      return st && (st.status === 'ready' || st.status === 'error') ? st : null;
    },
    timeoutMs,
    80,
    'CLI probes settled'
  );
}

async function waitTerminalHome(cdp) {
  await waitFor(async () => cdp.eval("!!document.querySelector('#terminal-home [data-term-start]')"), 6000, 50, 'terminal home form');
  await waitProbesSettled(cdp);
}

async function selectTerminalOption(cdp, key) {
  const scope = await sessionFormScope(cdp);
  await click(cdp, `${scope} [data-cli-option="${key}"]`);
  await sleep(60);
}

async function readTerminalForm(cdp) {
  const scope = await sessionFormScope(cdp);
  return cdp.eval(`(() => {
    const root = document.querySelector(${JSON.stringify(scope)});
    if (!root) return null;
    const inputs = [...root.querySelectorAll('input[type="text"]')];
    const byLabel = (label) => {
      const el = inputs.find((i) => i.getAttribute('aria-label') === label);
      return el ? el.value : null;
    };
    const memLabel = [...root.querySelectorAll('label.check-row')].find((l) => /记忆|memory/i.test(l.innerText));
    const selected = root.querySelector('.term-cli-card.active, [data-cli-option="custom"].active');
    return {
      command: byLabel('命令') ?? byLabel('Command'),
      args: [...root.querySelectorAll('[data-arg-index]')].map((i) => i.value),
      name: byLabel('名称') ?? byLabel('Name'),
      cwd: byLabel('工作目录') ?? byLabel('Working directory'),
      memory: memLabel ? memLabel.querySelector('input[type="checkbox"]').checked : null,
      selected: selected ? selected.dataset.cliOption : null,
      startText: (root.querySelector('[data-term-start]')?.innerText || '').replace(/\\s+/g, ' ').trim(),
      startDisabled: root.querySelector('[data-term-start]')?.disabled,
      notice: (root.querySelector('.term-availability')?.innerText || '').trim()
    };
  })()`);
}

async function waitComposerInspectState(cdp, states = ['ok', 'blocked', 'error', 'empty'], timeoutMs = 8000) {
  return waitFor(
    async () => {
      const st = await cdp.eval("(document.querySelector('#view-workflows [data-wf-page=\"compose\"]') || { dataset: {} }).dataset.inspectState || ''");
      return states.includes(st) ? st : null;
    },
    timeoutMs,
    80,
    `composer inspect state ${states.join('/')}`
  );
}

async function waitComposerReady(cdp, timeoutMs = 8000) {
  await waitComposerInspectState(cdp, ['ok']);
  await waitFor(async () => !(await cdp.eval("document.querySelector('[data-wf-preview]').disabled")), timeoutMs, 80, 'composer preview ready');
}

async function openWorkflowReview(cdp) {
  await click(cdp, '[data-wf-preview]');
  await waitFor(async () => cdp.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-preview-start]')"), 8000, 70, 'workflow review dialog');
}

async function confirmWorkflowStart(cdp) {
  await click(cdp, '[data-preview-start]');
  await waitFor(
    async () =>
      cdp.eval("!document.getElementById('app-dialog').open && !!document.querySelector('#view-workflows .wf-title')"),
    10000,
    80,
    'workflow detail after start'
  );
}

async function setComposerIsolation(cdp, useWorktree) {
  const current = await cdp.eval('window.CliDeckWorkflow.getDraft() && window.CliDeckWorkflow.getDraft().useWorktree');
  if (Boolean(current) === Boolean(useWorktree)) return;
  await click(cdp, '#view-workflows [data-wf-isolation-open]');
  await waitFor(async () => cdp.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-wf-isolation-choice]')"), 4000, 60, 'isolation dialog');
  await click(cdp, `[data-wf-isolation-choice="${useWorktree ? 'worktree' : 'direct'}"]`);
  await waitFor(async () => !(await cdp.eval("document.getElementById('app-dialog').open")), 4000, 60, 'isolation dialog closed');
  await sleep(120);
}

function projectKeyFor(cwd) {
  return crypto.createHash('sha256').update(path.resolve(cwd).toLowerCase()).digest('hex').slice(0, 20);
}

function writeProjectMemory(userData, cwd, opts = {}) {
  const key = projectKeyFor(cwd);
  const now = Number(opts.lastSeen) || Date.now();
  const dir = path.join(userData, 'memory', 'projects');
  fs.mkdirSync(dir, { recursive: true });
  const memory = {
    cwd: path.resolve(cwd),
    projectKey: key,
    firstSeen: opts.firstSeen || now - 60 * 60 * 1000,
    lastSeen: now,
    sessionCount: opts.sessionCount === undefined ? 1 : opts.sessionCount,
    toolUsage: opts.toolUsage || { codex: 1 },
    frequentCommands: opts.frequentCommands || [],
    knownFailures: opts.knownFailures || [],
    recentSessions: opts.recentSessions || [],
    recentSummaries: opts.recentSummaries || []
  };
  fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify(memory, null, 2), 'utf8');
  return key;
}

async function waitRunStatus(cdp, predicate, timeoutMs = 30000) {
  return waitFor(async () => {
    const state = await cdp.eval('window.cliDeck.getWorkflowState()');
    const runs = state && Array.isArray(state.runs) ? state.runs : [];
    const run = runs.find(predicate);
    return run || null;
  }, timeoutMs, 150, 'workflow run status');
}

async function waitRunTerminal(cdp, runId, timeoutMs = 30000) {
  return waitFor(async () => {
    const state = await cdp.eval('window.cliDeck.getWorkflowState()');
    const run = (state.runs || []).find((r) => r.id === runId);
    if (run && run.status !== 'running' && run.status !== 'pending') return run;
    return null;
  }, timeoutMs, 120, `run ${runId} terminal`);
}


/* -------------------------------------------------------------------------- */
/* Cold-start fixture helpers (run history persisted before the app launches)  */
/* -------------------------------------------------------------------------- */

function createFixtureGateway(handlers = {}) {
  const gateway = {
    async probeAgents() {
      return ['claude', 'codex', 'kimi', 'opencode'].map((id) => ({ id, available: true, version: `fixture-${id}` }));
    },
    async createSession({ agentId, cwd, onEvent }) {
      return {
        agentId,
        cwd,
        async prompt(text) {
          const handler = handlers[agentId];
          const value = handler ? await handler({ agentId, cwd, text }) : 'ok';
          const result = typeof value === 'string' ? { text: value } : value || {};
          const finalText = result.text !== undefined ? result.text : '';
          onEvent({ type: 'message_delta', channel: 'assistant', agent: agentId, text: finalText });
          onEvent({ type: 'turn_completed', agent: agentId, text: finalText, stopReason: 'end_turn', cancelled: false });
          return { text: finalText, stopReason: 'end_turn', cancelled: false, sessionId: `fixture-${agentId}` };
        },
        async cancel() {},
        async close() {}
      };
    },
    async shutdown() {}
  };
  return gateway;
}

async function createColdFixtureRun(userDataDir, repo, opts = {}) {
  const handlers = opts.handlers || {};
  const engineOptions = { userDataDir, gateway: createFixtureGateway(handlers) };
  if (opts.prepareFailure) {
    const brokenGit = Object.create(workflowGit);
    brokenGit.createWorktree = async () => {
      throw new Error('simulated worktree preparation failure');
    };
    engineOptions.git = brokenGit;
  }
  const engine = createWorkflowEngine(engineOptions);
  try {
    const inspected = await engine.inspectWorkspace({ cwd: repo, useWorktree: true }, { windowId: 'fixture' });
    if (!inspected || !inspected.previewId) {
      throw new Error(`fixture inspect failed: ${JSON.stringify(inspected)}`);
    }
    const started = await engine.start(
      {
        objective: opts.objective,
        cwd: repo,
        roles: opts.roles || { planner: 'none', implementer: 'codex', reviewer: 'claude' },
        testCommand: opts.testCommand || '',
        maxFixRounds: 0,
        useWorktree: true,
        previewId: inspected.previewId
      },
      { windowId: 'fixture' }
    );
    const finished = await waitFor(
      () => {
        const run = engine.getRun(started.id);
        return run && run.status !== 'running' && run.status !== 'pending' ? run : null;
      },
      25000,
      100,
      `cold fixture run ${opts.objective}`
    );
    return finished;
  } finally {
    try {
      await engine.shutdown();
    } catch {
      // ignore fixture shutdown errors
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Tests                                                                       */
/* -------------------------------------------------------------------------- */

async function runTests() {
  // -------------------------------------------------------------------------
  // C01 · New workflow dialog validation, roles, rounds, preview, single start
  // -------------------------------------------------------------------------
  await test('C01: task composer fields, validation, roles, rounds, preview, single start', async () => {
    const root = makeTempDir();
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo-c01');
    initGitRepo(repo, {
      'README.md': '# C01 repo\n',
      'test.js': 'console.log("c01 test ok"); process.exit(0);\n'
    });
    const userData = path.join(root, 'userdata');
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      const probes = await c.eval('window.cliDeck.probeAgents()');
      assert.equal(Array.isArray(probes), true);
      assert.equal(probes.find((p) => p.id === 'codex').available, true);
      assert.equal(probes.find((p) => p.id === 'kimi').available, false);
      assert.match(probes.find((p) => p.id === 'codex').version, /fake-codex/);

      await openNewWorkflow(c);
      assert.equal(await c.eval("document.querySelector('#view-workflows [data-wf-page=\"compose\"]') !== null"), true, 'full-page composer');
      assert.equal(await c.eval("!!document.querySelector('#app-dialog').open"), false, 'composer is not a modal');
      assert.equal(await c.eval("!!document.querySelector('.wf-empty-card')"), false, 'teaching empty page removed');
      assert.equal(await c.eval("document.querySelector('#wf-cwd').value"), repo);
      assert.equal(await c.eval("window.CliDeckWorkflow.getDraft().useWorktree"), true, 'default isolation');
      assert.match(await textOf(c, '.wf-composer-isolation-hint'), /不包含本地未提交|独立工作树|application|confirm/i);
      const rounds = await c.eval("[...document.querySelectorAll('#wf-max-fix-rounds option')].map(o => o.value)");
      assert.deepEqual(rounds, ['0', '1', '2', '3', '4', '5']);
      // Default roles reflect the local probes (claude/codex/claude are available).
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'claude');
      assert.equal(await c.eval("document.querySelector('#wf-role-implementer').value"), 'codex');
      assert.equal(await c.eval("document.querySelector('#wf-role-reviewer').value"), 'claude');
      await waitFor(
        async () => (await c.eval("document.querySelector('#view-workflows [data-wf-page=\"compose\"]').dataset.inspectState")) === 'ok',
        8000,
        80,
        'repo inspection ok'
      );
      await shot(c, 'c01-new-composer.png');

      // Empty objective: preview disabled with an inline reason and no preview surface.
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true);
      assert.match(await textOf(c, '[data-wf-block-reason]'), /目标/);
      await click(c, '[data-wf-goto-issue]');
      assert.equal(await c.eval("document.activeElement && document.activeElement.id"), 'wf-objective', 'goto issue focuses objective');
      await c.eval("document.querySelector('[data-wf-preview]').click(); true");
      await sleep(250);
      assert.equal(await c.eval("!!document.querySelector('[data-preview-start]')"), false);
      await setValue(c, '#wf-objective', 'C01 验证工作流表单与预览');
      await waitFor(async () => !(await c.eval("document.querySelector('[data-wf-preview]').disabled")), 4000, 60, 'preview enabled after objective');

      // Missing directory: editor explains the issue and never opens preview or falls back to direct.
      const missing = path.join(root, 'does-not-exist-c01');
      await click(c, '[data-wf-project-toggle]');
      await setValue(c, '#wf-cwd', missing);
      await sleep(450);
      await waitFor(
        async () =>
          c.eval(`(() => {
            const root = document.querySelector('#view-workflows [data-wf-page="compose"]');
            return root && root.dataset.inspectState === 'blocked' && /不存在|unavailable|missing/i.test(document.querySelector('.wf-composer-project-alert').innerText || '');
          })()`),
        8000,
        100,
        'missing cwd diagnostic'
      );
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true, 'preview disabled for missing folder');
      assert.equal(await c.eval("document.querySelector('#wf-objective').value"), 'C01 验证工作流表单与预览');
      assert.equal(await c.eval("document.querySelector('#wf-cwd').value"), missing);
      assert.equal(await c.eval("window.CliDeckWorkflow.getDraft().useWorktree"), true, 'no silent direct fallback');

      // Restore repo, switch roles and rounds 0 -> 5 -> 1; unavailable CLI is blocked in the editor.
      await setValue(c, '#wf-cwd', repo);
      await sleep(450);
      await waitFor(
        async () => (await c.eval("document.querySelector('#view-workflows [data-wf-page=\"compose\"]').dataset.inspectState")) === 'ok',
        8000,
        100,
        'repo inspection restored'
      );
      const kimiOption = await c.eval(`(() => {
        const sel = document.querySelector('#wf-role-reviewer');
        const opt = [...sel.options].find((o) => o.value === 'kimi');
        return opt ? { text: opt.textContent, disabled: opt.disabled } : null;
      })()`);
      assert.ok(kimiOption, 'kimi option present');
      assert.equal(kimiOption.disabled, true, 'missing CLI option disabled in editor');
      assert.match(kimiOption.text, /未安装|不可用|unavailable/i);
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-max-fix-rounds', '0');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').value"), '0');
      await selectValue(c, '#wf-max-fix-rounds', '5');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').value"), '5');
      await selectValue(c, '#wf-max-fix-rounds', '1');

      // Valid configuration: reviewer codex, test command, preview reflects fields and permits start.
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await setValue(c, '#wf-test-command', 'node test.js');
      await waitFor(async () => !(await c.eval("document.querySelector('[data-wf-preview]').disabled")), 4000, 60, 'preview ready');
      const beforePreviewRuns = (await c.eval('window.cliDeck.getWorkflowState()')).runs.length;
      await click(c, '[data-wf-preview]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-preview-start]')"), 8000, 60, 'valid preview');
      assert.equal((await c.eval('window.cliDeck.getWorkflowState()')).runs.length, beforePreviewRuns, 'preview creates no run or worktree');
      const previewText = await textOf(c, '#app-dialog');
      assert.match(previewText, /C01 验证工作流表单与预览/);
      assert.match(previewText, /node test\.js/);
      assert.match(previewText, /Codex/);
      const startDisabled = await c.eval("document.querySelector('[data-preview-start]').disabled");
      assert.equal(startDisabled, false);
      await shot(c, 'c01-preview.png');

      const before = (await c.eval('window.cliDeck.getWorkflowState()')).runs.length;
      // Two synchronous clicks must still create only one run.
      await c.eval(`(() => { const b = document.querySelector('[data-preview-start]'); b.click(); b.click(); return true; })()`);
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 8000, 80, 'dialog closed after start');
      await waitFor(async () => (await c.eval('window.cliDeck.getWorkflowState()')).runs.length === before + 1, 5000, 80, 'run created');
      const state = await c.eval('window.cliDeck.getWorkflowState()');
      assert.equal(state.runs.length, before + 1);
      const run = state.runs[0];
      assert.equal(run.objective, 'C01 验证工作流表单与预览');
      assert.equal(run.roles.planner, 'none');
      assert.equal(run.roles.implementer, 'codex');
      assert.equal(run.roles.reviewer, 'codex');
      assert.equal(run.testCommand, 'node test.js');
      assert.equal(await c.eval("window.CliDeckWorkflow.getDraft() === null"), true, 'draft cleared only after valid run id');
      const finished = await waitRunTerminal(c, run.id, 30000);
      assert.equal(finished.status, 'completed');
      assert.equal(finished.decision.kind, 'ready');

      // Start success is not run success: a deliberately failing agent must surface failure.
      await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("!!document.querySelector('#wf-objective')"), 5000, 50, 'second task composer');
      await previewAndStartWorkflow(c, {
        objective: '[fail-agent] C01 启动成功但运行失败',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        maxFixRounds: 0,
        testCommand: ''
      });
      await waitFor(async () => (await c.eval('window.cliDeck.getWorkflowState()')).runs.length === before + 2, 5000, 80, 'second run created');
      const failRun = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective.includes('[fail-agent]'));
      const failFinished = await waitRunTerminal(c, failRun.id, 20000);
      assert.equal(failFinished.status, 'failed');
      await waitFor(
        async () => /失败|failed/i.test(await textOf(c, '#view-workflows')),
        6000,
        100,
        'failed run displayed'
      );
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  // -------------------------------------------------------------------------
  // C02 · Interleaved runs, manual selection, scroll follow, multi-round order
  // -------------------------------------------------------------------------
  await test('C02: interleaved runs, manual tabs/stage, scroll follow, multi-round order', async () => {
    const root = makeTempDir();
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo-c02');
    initGitRepo(repo, {
      'README.md': '# C02 repo\n',
      'test.js': 'console.log("c02 test ok"); process.exit(0);\n'
    });
    const app = await launchElectron({ userData: path.join(root, 'userdata'), env, preConfig: { language: 'zh', theme: 'light', defaultCwd: repo } });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      // B: fast run that completes first.
      await openNewWorkflow(c);
      await previewAndStartWorkflow(c, {
        objective: 'RUN-B-FAST 快速任务',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        maxFixRounds: 0,
        testCommand: ''
      });
      const runB = await waitRunStatus(c, (r) => r.objective.startsWith('RUN-B-FAST'));
      const doneB = await waitRunTerminal(c, runB.id, 15000);
      assert.equal(doneB.status, 'completed');

      // A: long streaming run.
      await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("!!document.querySelector('#wf-objective')"), 5000, 50, 'workflow dialog A');
      await previewAndStartWorkflow(c, {
        objective: '[longstream] [pid:c02-a] [stream-count:95] [stream-interval:70] RUN-A-STREAM 交错运行',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        maxFixRounds: 0,
        testCommand: 'node test.js'
      });
      const runA = await waitRunStatus(c, (r) => r.objective.includes('RUN-A-STREAM'));
      assert.equal(await c.eval('window.CliDeckWorkflow.getSelectedRunId()'), runA.id);
      await waitEval(c, "document.querySelector('[data-wf-tab=\"events\"]')?.getAttribute('aria-selected') === 'true'", 5000, 'A defaults to events');
      await waitFor(
        async () => c.eval("document.querySelectorAll('[data-wf-scroll=\"events-feed\"] .wf-entry').length >= 12"),
        10000,
        80,
        'streaming events arrive'
      );

      // Manual tab choice survives incoming events from the same run.
      await click(c, '[data-wf-tab="summary"]');
      await waitEval(c, "document.querySelector('[data-wf-tab=\"summary\"]')?.getAttribute('aria-selected') === 'true'", 3000, 'manual summary tab');
      const stateAtSwitch = await c.eval('window.cliDeck.getWorkflowState()');
      const entriesAtSwitch = stateAtSwitch.runs.find((r) => r.id === runA.id).stages[0].status;
      assert.equal(entriesAtSwitch, 'running');
      await sleep(450);
      assert.equal(await c.eval("document.querySelector('[data-wf-tab=\"summary\"]')?.getAttribute('aria-selected')"), 'true');
      assert.equal(await c.eval('window.CliDeckWorkflow.getSelectedRunId()'), runA.id);

      // Events feed: scroll away from tail, verify paused state and position retention.
      await click(c, '[data-wf-tab="events"]');
      await waitFor(
        async () => c.eval(`(() => { const f = document.querySelector('[data-wf-scroll="events-feed"]'); return f && f.scrollHeight - f.clientHeight > 220 && f.querySelectorAll('.wf-entry').length > 20; })()`),
        10000,
        80,
        'events feed overflows'
      );
      const scrollBefore = await c.eval(`(() => { const f = document.querySelector('[data-wf-scroll="events-feed"]'); f.scrollTop = 100; return { top: f.scrollTop, max: f.scrollHeight - f.clientHeight, count: f.querySelectorAll('.wf-entry').length }; })()`);
      assert.ok(scrollBefore.top >= 40, `expected to scroll away from tail, got ${scrollBefore.top} / ${scrollBefore.max}`);
      await waitFor(
        async () => c.eval("document.querySelector('[data-wf-events-state]')?.innerText.includes('已暂停')"),
        4000,
        60,
        'auto-follow paused'
      );
      assert.equal(await c.eval("document.querySelector('[data-wf-events-return]').hidden"), false);
      // Let more streaming events arrive and re-render.
      await waitFor(
        async () => c.eval(`(() => { const f = document.querySelector('[data-wf-scroll="events-feed"]'); return f && f.querySelectorAll('.wf-entry').length >= ${scrollBefore.count + 8}; })()`),
        8000,
        80,
        'more streamed events'
      );
      const scrollAfter = await c.eval(`(() => { const f = document.querySelector('[data-wf-scroll="events-feed"]'); return { top: f.scrollTop, max: f.scrollHeight - f.clientHeight, state: document.querySelector('[data-wf-events-state]')?.innerText || '' }; })()`);
      assert.match(scrollAfter.state, /已暂停/);
      assert.ok(Math.abs(scrollAfter.top - scrollBefore.top) <= 6, `scroll position jumped while paused: ${scrollBefore.top} -> ${scrollAfter.top}`);
      assert.ok(scrollAfter.max - scrollAfter.top > 80, 'should not have jumped back to the tail');
      await shot(c, 'c02-events-paused.png');
      await click(c, '[data-wf-events-return]');
      await waitFor(
        async () => c.eval(`(() => { const f = document.querySelector('[data-wf-scroll="events-feed"]'); return f && f.scrollHeight - f.scrollTop - f.clientHeight <= 30 && document.querySelector('[data-wf-events-state]')?.innerText.includes('跟随最新'); })()`),
        5000,
        70,
        'return to latest'
      );

      // Manual stage view (old/current stage) must not be overwritten by event updates.
      await c.eval(`document.querySelector('[data-wf-step]').click()`);
      await waitEval(c, "document.querySelector('[data-wf-tab=\"output\"]')?.getAttribute('aria-selected') === 'true'", 3000, 'output tab after stage click');
      const stageId = await c.eval("document.querySelector('[data-wf-step]').dataset.wfStep");
      await sleep(500);
      assert.equal(await c.eval("document.querySelector('[data-wf-tab=\"output\"]')?.getAttribute('aria-selected')"), 'true');
      assert.equal(await c.eval("document.querySelector('.wf-step.selected')?.dataset.wfStep"), stageId);

      // Switch to the finished B run while A keeps streaming; no cross-run leakage.
      await click(c, `#sidebar-context .context-item[data-run-id="${runB.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runB.id)}`), 4000, 60, 'switch to run B');
      await waitFor(
        async () => c.eval("document.querySelector('#view-workflows .wf-title')?.innerText.includes('RUN-B-FAST') && !!document.querySelector('#view-workflows .wf-diff-layout')"),
        8000,
        80,
        'run B diff rendered'
      );
      const viewB = await textOf(c, '#view-workflows');
      assert.equal(viewB.includes('RUN-A-STREAM'), false);
      assert.equal(viewB.includes('Stream line'), false);
      assert.match(viewB, /feature\.txt/);
      await shot(c, 'c02-run-b-diff.png');

      // Switch back to A: manual stage selection and paused scroll state are retained.
      assert.equal((await waitRunTerminal(c, runA.id, 15000)).status, 'completed');
      await click(c, `#sidebar-context .context-item[data-run-id="${runA.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runA.id)}`), 4000, 60, 'switch back to run A');
      await waitFor(
        async () => c.eval("document.querySelector('#view-workflows .wf-title')?.innerText.includes('RUN-A-STREAM')"),
        5000,
        70,
        'run A title'
      );
      assert.equal(await c.eval("document.querySelector('[data-wf-tab=\"output\"]')?.getAttribute('aria-selected')"), 'true');
      assert.equal(await c.eval("document.querySelector('.wf-step.selected')?.dataset.wfStep"), stageId);
      const runAVisual = await c.eval("(() => { const r = window.CliDeckWorkflow.getRuns().find(x => x.id === " + JSON.stringify(runA.id) + "); return { tabs: [...document.querySelectorAll('[data-wf-tab]')].map(b => [b.dataset.wfTab, b.getAttribute('aria-selected')]), steps: [...document.querySelectorAll('[data-wf-step]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim()) }; })()");
      assert.equal(runAVisual.tabs.find(([t]) => t === 'output')[1], 'true');
      assert.ok(runAVisual.steps.length >= 2);

      // Multi-round ordering and durations on a fix-first run.
      await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("!!document.querySelector('#wf-objective')"), 5000, 50, 'workflow dialog C');
      await previewAndStartWorkflow(c, {
        objective: '[fix-first] RUN-C-MULTIROUND 多轮修复',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'codex' },
        maxFixRounds: 1,
        testCommand: 'node test.js'
      });
      const runC = await waitRunStatus(c, (r) => r.objective.includes('RUN-C-MULTIROUND'));
      const doneC = await waitRunTerminal(c, runC.id, 25000);
      assert.equal(doneC.status, 'completed');
      assert.deepEqual(doneC.stages.map((s) => s.kind), ['implement', 'review', 'fix', 'review', 'test']);
      assert.deepEqual(doneC.stages.filter((s) => s.kind === 'review').map((s) => s.verdict), ['FAIL', 'PASS']);
      for (const stage of doneC.stages) {
        assert.equal(stage.status, 'completed');
        assert.ok(Number.isFinite(stage.startedAt) && Number.isFinite(stage.endedAt));
        assert.ok(stage.endedAt >= stage.startedAt);
      }
      assert.equal(doneC.stages[4].exitCode, 0);
      await waitEval(c, "document.querySelectorAll('[data-wf-step]').length === 5", 5000, 'five pipeline stages');
      const stepTexts = await c.eval("[...document.querySelectorAll('[data-wf-step]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())");
      assert.match(stepTexts[1], /初审.*需修改/);
      assert.match(stepTexts[2], /修复/);
      assert.match(stepTexts[3], /复审/);
      assert.match(stepTexts[4], /测试/);
      const stepDurations = await c.eval("[...document.querySelectorAll('[data-wf-step]')].map(b => b.querySelector('small')?.innerText || '')");
      assert.ok(stepDurations.every((t) => /\d/.test(t)), `expected durations in stage captions: ${JSON.stringify(stepDurations)}`);
      await shot(c, 'c02-multi-round.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });


  // -------------------------------------------------------------------------
  // C02b · Delayed old diff + replayed stale snapshot
  // -------------------------------------------------------------------------
  await test('C02b: delayed old diff and replayed stale snapshot never overwrite current run', async () => {
    const root = makeTempDir();
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo-c02b');
    initGitRepo(repo, { 'README.md': '# C02b repo\n' });
    const app = await launchElectron({
      userData: path.join(root, 'userdata'),
      env: {
        ...env,
        CLI_DECK_TEST_FIRST_DIFF_DELAY_MS: '1200',
        CLI_DECK_TEST_REPLAY_STALE_STATE: '1'
      },
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');

      // Run B: completed run whose diff only contains feature.txt.
      await openNewWorkflow(c);
      await previewAndStartWorkflow(c, {
        objective: '[slow] RUN-B-DIFF-ONLY 旧差异延迟',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        maxFixRounds: 0,
        testCommand: ''
      });
      const runB = await waitRunStatus(c, (r) => r.objective.includes('RUN-B-DIFF-ONLY'));
      // Select a manual tab before completion so no diff request is made yet.
      await waitEval(c, "document.querySelector('[data-wf-tab=\"events\"]')?.getAttribute('aria-selected') === 'true'", 4000, 'B defaults to events');
      await click(c, '[data-wf-tab="events"]');
      const doneB = await waitRunTerminal(c, runB.id, 20000);
      assert.equal(doneB.status, 'completed');

      // Run A: completed run whose diff contains feature.txt and notes.txt.
      await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("!!document.querySelector('#wf-objective')"), 5000, 50, 'workflow dialog A');
      await previewAndStartWorkflow(c, {
        objective: '[fix-first] [slow] RUN-A-OLD-DIFF 新差异',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        maxFixRounds: 0,
        testCommand: ''
      });
      const runA = await waitRunStatus(c, (r) => r.objective.includes('RUN-A-OLD-DIFF'));
      await waitEval(c, "document.querySelector('[data-wf-tab=\"events\"]')?.getAttribute('aria-selected') === 'true'", 4000, 'A defaults to events');
      await click(c, '[data-wf-tab="events"]');
      const doneA = await waitRunTerminal(c, runA.id, 20000);
      assert.equal(doneA.status, 'completed');

      // Out-of-order stale snapshots (lower revision) were replayed by the test hook.
      // Wait past the last replay delay and confirm the merged renderer state did not regress.
      await sleep(900);
      const stdoutAfterReplay = app.getStdout();
      assert.ok(stdoutAfterReplay.includes('test-stale-state-replayed'), 'stale snapshot replay hook fired');
      const mergedRuns = await c.eval(
        "window.CliDeckWorkflow.getRuns().map((r) => ({ id: r.id, status: r.status, revision: r.revision }))"
      );
      const mergedA = mergedRuns.find((r) => r.id === runA.id);
      const mergedB = mergedRuns.find((r) => r.id === runB.id);
      assert.equal(mergedA.status, 'completed', 'stale snapshot must not revert run A status');
      assert.equal(mergedB.status, 'completed', 'stale snapshot must not revert run B status');
      assert.ok(mergedA.revision >= doneA.revision);
      assert.ok(mergedB.revision >= doneB.revision);

      // Select run B and open its diff tab: this is the first getDiffInfo call, injected to return late.
      await click(c, `#sidebar-context .context-item[data-run-id="${runB.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runB.id)}`), 4000, 60, 'select run B');
      await waitFor(
        async () => c.eval("!!document.querySelector('#view-workflows .wf-title')?.innerText.includes('RUN-B-DIFF-ONLY')"),
        4000,
        60,
        'B title'
      );
      const bDiffSelected = await c.eval("document.querySelector('[data-wf-tab=\"diff\"]')?.getAttribute('aria-selected')");
      if (bDiffSelected !== 'true') await click(c, '[data-wf-tab="diff"]');
      await waitFor(
        async () => c.eval("!!document.querySelector('#view-workflows .wf-loading')"),
        3000,
        50,
        'delayed B diff shows loading'
      );
      const delayedAt = Date.now();

      // Switch to run A while B's response is still in flight. A loads immediately (not delayed).
      await click(c, `#sidebar-context .context-item[data-run-id="${runA.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runA.id)}`), 4000, 60, 'select run A');
      const aDiffSelected = await c.eval("document.querySelector('[data-wf-tab=\"diff\"]')?.getAttribute('aria-selected')");
      if (aDiffSelected !== 'true') await click(c, '[data-wf-tab="diff"]');
      await waitFor(
        async () => {
          const files = await c.eval("[...document.querySelectorAll('#view-workflows .wf-file-btn')].map((b) => b.textContent.trim())");
          return files.some((f) => f.includes('notes.txt')) && files.some((f) => f.includes('feature.txt'));
        },
        4000,
        60,
        'A diff rendered while B response pending'
      );
      const aShownBeforeLate = Date.now() - delayedAt;

      // Wait until B's delayed old response has arrived while A remains selected.
      const remaining = Math.max(0, 1900 - (Date.now() - delayedAt));
      await sleep(remaining);
      const whileA = await c.eval(`(() => ({
        selected: window.CliDeckWorkflow.getSelectedRunId(),
        title: document.querySelector('#view-workflows .wf-title')?.innerText || '',
        files: [...document.querySelectorAll('#view-workflows .wf-file-btn')].map((b) => b.textContent.trim()),
        loading: !!document.querySelector('#view-workflows .wf-loading')
      }))()`);
      assert.equal(whileA.selected, runA.id);
      assert.ok(whileA.title.includes('RUN-A-OLD-DIFF'), `expected A title, got: ${whileA.title}`);
      assert.equal(whileA.loading, false, 'A diff must not be replaced by loading after late B response');
      assert.ok(whileA.files.some((f) => f.includes('notes.txt')), `late B diff overwrote A diff files: ${JSON.stringify(whileA.files)}`);
      assert.ok(aShownBeforeLate < 1100, `A diff should render before the delayed B response arrives (${aShownBeforeLate}ms)`);

      // Switching back to B now shows B's own cached diff (feature.txt only, no notes.txt).
      await click(c, `#sidebar-context .context-item[data-run-id="${runB.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runB.id)}`), 4000, 60, 'select run B again');
      await waitFor(
        async () => {
          const files = await c.eval("[...document.querySelectorAll('#view-workflows .wf-file-btn')].map((b) => b.textContent.trim())");
          return files.some((f) => f.includes('feature.txt')) && files.every((f) => !f.includes('notes.txt'));
        },
        4000,
        60,
        'B diff shows its own content'
      );
      const titleB = await c.eval("document.querySelector('#view-workflows .wf-title')?.innerText || ''");
      assert.ok(titleB.includes('RUN-B-DIFF-ONLY'));
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  // -------------------------------------------------------------------------
  // C03 · Cold-start history: prepare failure, test failure, missing review,
  //       success with diff, success without diff
  // -------------------------------------------------------------------------
  await test('C03: cold-start failure history renders reasons, logs, review, diff, summary', async () => {
    const root = makeTempDir();
    const { env } = setupTestEnvironment(root);
    const userData = path.join(root, 'userdata');
    const repo = path.join(root, 'repo-c03');
    initGitRepo(repo, {
      'a.txt': 'line one\nline two\nline three\n',
      'ok.js': 'console.log("C03 OK TEST"); process.exit(0);\n',
      'fail.js': 'console.log("C03 TEST LOG MARKER"); console.error("C03 TEST ERROR MARKER"); process.exit(1);\n'
    });
    const writeChange = async ({ cwd }) => {
      fs.writeFileSync(path.join(cwd, 'a.txt'), 'line one\nC03 CHANGED LINE\nline three\n', 'utf8');
      return 'C03 IMPLEMENT OUTPUT MARKER';
    };
    // 1) Preparation failure: worktree creation fails before any stage runs.
    const prepFail = await createColdFixtureRun(userData, repo, {
      objective: 'C03-PREP-FAIL 准备失败',
      prepareFailure: true,
      testCommand: ''
    });
    assert.equal(prepFail.status, 'failed');
    assert.match(String(prepFail.error || ''), /simulated worktree preparation failure/);
    // 2) Test failure.
    const testFail = await createColdFixtureRun(userData, repo, {
      objective: 'C03-TEST-FAIL 测试失败',
      handlers: { codex: writeChange, claude: async () => 'Looks good.\nVERDICT: PASS' },
      testCommand: 'node fail.js'
    });
    assert.equal(testFail.status, 'failed');
    assert.ok(testFail.stages.some((stage) => stage.kind === 'test' && stage.status === 'failed'));
    // 3) Missing review verdict.
    const reviewMissing = await createColdFixtureRun(userData, repo, {
      objective: 'C03-REVIEW-MISSING 评审缺失',
      handlers: { codex: writeChange, claude: async () => 'C03 REVIEW LOG MARKER without a final verdict' },
      testCommand: 'node ok.js'
    });
    assert.equal(reviewMissing.status, 'needs_review');
    // 4) Success with a captured diff.
    const successDiff = await createColdFixtureRun(userData, repo, {
      objective: 'C03-SUCCESS-DIFF 成功有差异',
      handlers: { codex: writeChange, claude: async () => 'Looks good.\nVERDICT: PASS' },
      testCommand: 'node ok.js'
    });
    assert.equal(successDiff.status, 'completed');
    assert.equal(successDiff.hasDiff, true);
    assert.equal(successDiff.decision.kind, 'ready');
    // 5) Success without changes (no patch to apply).
    const noDiff = await createColdFixtureRun(userData, repo, {
      objective: 'C03-NO-DIFF 成功无差异',
      handlers: { codex: async () => 'No changes needed.', claude: async () => 'Looks good.\nVERDICT: PASS' },
      testCommand: 'node ok.js'
    });
    assert.equal(noDiff.status, 'completed');
    assert.equal(noDiff.hasDiff, false);
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      const selectRun = async (run) => {
        await waitFor(
          async () => c.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${run.id}"]')`),
          8000,
          80,
          `sidebar run ${run.objective}`
        );
        await click(c, `#sidebar-context .context-item[data-run-id="${run.id}"]`);
        await waitFor(
          async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(run.id)}`),
          5000,
          60,
          `select run ${run.objective}`
        );
        await waitFor(
          async () => c.eval(`(document.querySelector('#view-workflows .wf-title')?.innerText || '').includes(${JSON.stringify(run.objective)})`),
          6000,
          70,
          `title ${run.objective}`
        );
      };
      const selectedTab = () => c.eval("document.querySelector('[data-wf-tab][aria-selected=\"true\"]')?.dataset.wfTab || ''");
      const assertColdEventsHonest = async () => {
        await click(c, '[data-wf-tab="events"]');
        await waitText(c, '#view-workflows', '没有实时事件流');
        const fabricated = await c.eval("document.querySelectorAll('#view-workflows .wf-entry').length");
        assert.equal(fabricated, 0, 'cold history must not fabricate live event bubbles');
        const records = await c.eval("document.querySelectorAll('#view-workflows .wf-record').length");
        assert.ok(records >= 1, 'persisted records or error are shown');
        await click(c, '[data-wf-tab="summary"]');
      };

      await selectRun(prepFail);
      assert.equal(await selectedTab(), 'summary');
      let viewText = await textOf(c, '#view-workflows');
      assert.match(viewText, /工作流未能完成|失败/);
      assert.match(viewText, /simulated worktree preparation failure/);
      await assertColdEventsHonest();
      assert.match(await textOf(c, '#view-workflows'), /simulated worktree preparation failure/);

      await selectRun(testFail);
      await waitFor(async () => (await selectedTab()) === 'test', 5000, 60, 'test failure defaults to test tab');
      await waitText(c, '#view-workflows', 'C03 TEST LOG MARKER');
      viewText = await textOf(c, '#view-workflows');
      assert.match(viewText, /测试失败|1/);
      await click(c, '[data-wf-tab="summary"]');
      await waitText(c, '#view-workflows', '测试命令退出码为 1');
      const failSummary = await textOf(c, '#view-workflows');
      assert.match(failSummary, /工作流未能完成/);
      await assertColdEventsHonest();

      await selectRun(reviewMissing);
      await waitFor(async () => (await selectedTab()) === 'output', 5000, 60, 'needs_review defaults to output tab');
      await waitText(c, '#view-workflows', 'C03 REVIEW LOG MARKER');
      await click(c, '[data-wf-tab="summary"]');
      await waitFor(async () => /未给出明确结论|评审要求修改/.test(await textOf(c, '#view-workflows')), 5000, 60, 'missing verdict reason');
      await assertColdEventsHonest();

      await selectRun(successDiff);
      await waitFor(async () => (await selectedTab()) === 'diff', 5000, 60, 'ready diff defaults to diff tab');
      await waitFor(
        async () => /C03 CHANGED LINE/.test(await textOf(c, '#view-workflows')),
        8000,
        100,
        'cold diff content rendered'
      );
      await waitText(c, '#view-workflows', 'a.txt');
      assert.equal(await c.eval("document.querySelectorAll('#view-workflows .wf-entry').length"), 0);
      await click(c, '[data-wf-tab="summary"]');
      await waitText(c, '#view-workflows', '检查齐全');
      await assertColdEventsHonest();

      await selectRun(noDiff);
      assert.equal(await selectedTab(), 'summary');
      viewText = await textOf(c, '#view-workflows');
      assert.match(viewText, /没有捕获到可应用的改动|没有捕获到/);
      assert.match(viewText, /本次运行没有捕获到 Git 改动/);
      const noDiffInfo = await c.eval(`window.cliDeck.getWorkflowDiffInfo(${JSON.stringify(noDiff.id)})`);
      assert.equal(noDiffInfo.ok, true);
      assert.equal(noDiffInfo.data.available, false);
      assert.equal(noDiffInfo.data.reason, 'EMPTY');
      await assertColdEventsHonest();
      assert.equal(await c.eval("document.querySelector('#view-workflows .wf-title')?.innerText.includes('C03-NO-DIFF')"), true);
      await shot(c, 'c03-cold-nodiff-summary.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });


  // -------------------------------------------------------------------------
  // C04 · Stop a running agent and a running test process; verify real final
  //       state, no residual child process, background run untouched, restart
  // -------------------------------------------------------------------------
  await test('C04: stop agent and test stages, real terminal state, background run intact, restart', async () => {
    const root = makeTempDir();
    const { env, stateDir } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo-c04');
    initGitRepo(repo, {
      'README.md': '# C04 repo\n',
      'ok.js': 'console.log("C04 OK"); process.exit(0);\n',
      'hang-test.js':
        "const fs = require('fs'); const path = require('path');\n" +
        "fs.writeFileSync(path.join(process.env.FAKE_CLI_STATE, 'c04-test.pid'), String(process.pid), 'utf8');\n" +
        "console.log('C04 TEST RUNNING');\n" +
        "setTimeout(() => {}, 120000);\n"
    });
    const userData = path.join(root, 'userdata');
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo }
    });
    let c = app.cdp;
    let runAgentId = '';
    let runTestId = '';
    let runBgId = '';
    let agentPid = 0;
    let testPid = 0;
    let agentStageCount = 0;
    let testStageCount = 0;
    try {
      await nav(c, 'workflows');

      const startViaUi = async (opts) => {
        await openNewWorkflow(c);
        await previewAndStartWorkflow(c, {
          cwd: repo,
          maxFixRounds: 0,
          ...opts
        });
      };

      // Background run: long streaming agent, should keep running while other stops happen.
      await startViaUi({
        objective: '[longstream] [stream-count:300] [stream-interval:100] C04-BG 后台长任务',
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        testCommand: 'node ok.js'
      });
      const runBg = await waitRunStatus(c, (r) => r.objective.includes('C04-BG'));
      runBgId = runBg.id;
      assert.equal(await c.eval('window.CliDeckWorkflow.getSelectedRunId()'), runBgId);

      // Run whose agent hangs; stop while the implementer stage is running.
      await startViaUi({
        objective: '[hang-agent] [pid:c04-agent] C04-AGENT 智能体停止',
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        testCommand: ''
      });
      const runAgent = await waitRunStatus(c, (r) => r.objective.includes('C04-AGENT'));
      runAgentId = runAgent.id;
      await waitFor(
        async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runAgentId)}`),
        5000,
        60,
        'agent run selected'
      );
      agentPid = await waitPidMarker(stateDir, 'agent-c04-agent.pid', 15000);
      await waitFor(
        async () => {
          const st = await c.eval('window.cliDeck.getWorkflowState()');
          const run = st.runs.find((r) => r.id === runAgentId);
          return run && run.stages.length === 1 && run.stages[0].status === 'running';
        },
        8000,
        80,
        'agent stage running'
      );
      // Cancel the confirm dialog once: nothing may change.
      await click(c, '[data-wf-action="stop"]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-wf-stop-confirm]')"), 4000, 50, 'stop dialog');
      await click(c, '[data-wf-stop-cancel]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 3000, 50, 'stop dialog cancelled');
      let midState = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.id === runAgentId);
      assert.equal(midState.status, 'running');
      assert.equal(midState.stopRequested, false);

      await click(c, '[data-wf-action="stop"]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-wf-stop-confirm]')"), 4000, 50, 'stop dialog again');
      await shot(c, 'c04-stop-confirm.png');
      await click(c, '[data-wf-stop-confirm]');
      const stoppedAgent = await waitRunTerminal(c, runAgentId, 12000);
      assert.equal(stoppedAgent.status, 'cancelled');
      assert.equal(stoppedAgent.error, '');
      assert.equal(stoppedAgent.stopRequested, false);
      agentStageCount = stoppedAgent.stages.length;
      assert.equal(agentStageCount, 1);
      assert.equal(stoppedAgent.stages[0].status, 'cancelled');
      await waitPidDead(agentPid, 8000);
      const bgStillRunning = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.id === runBgId);
      assert.equal(bgStillRunning.status, 'running', 'background run must not be stopped');
      await waitFor(
        async () => /已取消/.test(await textOf(c, '#view-workflows')),
        5000,
        80,
        'cancelled state displayed'
      );
      await sleep(800);
      const agentAfter = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.id === runAgentId);
      assert.equal(agentAfter.stages.length, agentStageCount, 'no stages may be added after cancel');
      assert.equal(agentAfter.status, 'cancelled');

      // Run whose test command hangs; stop while the test stage is running.
      await startViaUi({
        objective: 'C04-TEST 测试进程停止',
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        testCommand: 'node hang-test.js'
      });
      const runTest = await waitRunStatus(c, (r) => r.objective.includes('C04-TEST'));
      runTestId = runTest.id;
      await waitFor(
        async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runTestId)}`),
        5000,
        60,
        'test run selected'
      );
      testPid = await waitPidMarker(stateDir, 'c04-test.pid', 15000);
      await waitFor(
        async () => {
          const st = await c.eval('window.cliDeck.getWorkflowState()');
          const run = st.runs.find((r) => r.id === runTestId);
          return run && run.stages.some((s) => s.kind === 'test' && s.status === 'running');
        },
        8000,
        80,
        'test stage running'
      );
      await click(c, '[data-wf-action="stop"]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-wf-stop-confirm]')"), 4000, 50, 'test stop dialog');
      await click(c, '[data-wf-stop-confirm]');
      const stoppedTest = await waitRunTerminal(c, runTestId, 12000);
      assert.equal(stoppedTest.status, 'cancelled');
      assert.equal(stoppedTest.stopRequested, false);
      testStageCount = stoppedTest.stages.length;
      assert.ok(testStageCount >= 2);
      const lastTestStage = stoppedTest.stages[stoppedTest.stages.length - 1];
      assert.equal(lastTestStage.kind, 'test');
      assert.equal(lastTestStage.status, 'cancelled');
      assert.equal(stoppedTest.stages.some((s) => s.status === 'running'), false);
      await waitPidDead(testPid, 10000);
      const bgAfterTests = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.id === runBgId);
      assert.equal(bgAfterTests.status, 'running', 'background run must survive test stop too');
      await sleep(700);
      const testAfter = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.id === runTestId);
      assert.equal(testAfter.stages.length, testStageCount, 'no stages may be added after test stop');
      assert.equal(testAfter.status, 'cancelled');

      // Let the background run finish normally on its own.
      const doneBg = await waitRunTerminal(c, runBgId, 40000);
      assert.equal(doneBg.status, 'completed');
      assert.equal(doneBg.decision.kind, 'manual');
      assert.deepEqual(doneBg.decision.requiredAcks, ['REVIEW_SKIPPED']);
      assert.equal(doneBg.stages.some((s) => s.status === 'failed' || s.status === 'cancelled'), false);
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
    assert.equal(isPidAlive(agentPid), false, 'agent process must be gone before restart');
    assert.equal(isPidAlive(testPid), false, 'test process must be gone before restart');

    // Cold restart with the same userData: final states must be truthful and stable.
    const app2 = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo }
    });
    c = app2.cdp;
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("document.querySelectorAll('#sidebar-context .context-item[data-run-id]').length >= 3"), 8000, 80, 'restarted run list');
      const state = await c.eval('window.cliDeck.getWorkflowState()');
      const a = state.runs.find((r) => r.id === runAgentId);
      const t = state.runs.find((r) => r.id === runTestId);
      const b = state.runs.find((r) => r.id === runBgId);
      assert.equal(a.status, 'cancelled');
      assert.equal(a.stages.length, agentStageCount);
      assert.equal(t.status, 'cancelled');
      assert.equal(t.stages.length, testStageCount);
      assert.equal(t.stages[t.stages.length - 1].status, 'cancelled');
      assert.equal(b.status, 'completed');
      assert.equal(b.decision.kind, 'manual');

      await click(c, `#sidebar-context .context-item[data-run-id="${runAgentId}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runAgentId)}`), 4000, 60, 'restart select agent run');
      await waitFor(async () => /已取消/.test(await textOf(c, '#view-workflows')), 6000, 80, 'cancelled reason after restart');
      assert.equal(await c.eval("document.querySelectorAll('#view-workflows .wf-step').length"), 1);

      await click(c, `#sidebar-context .context-item[data-run-id="${runTestId}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runTestId)}`), 4000, 60, 'restart select test run');
      await waitFor(async () => /已取消/.test(await textOf(c, '#view-workflows')), 6000, 80, 'cancelled test reason after restart');
      assert.equal(await c.eval("document.querySelectorAll('#view-workflows .wf-step').length"), testStageCount);
      assert.equal(pageErrors(c).length, 0, `page errors after restart: ${pageErrors(c).join('\n')}`);
    } finally {
      await app2.close();
    }
  });


  // -------------------------------------------------------------------------
  // C05 · Reuse historical direct run and a run with an unavailable role;
  //       switch both templates, edit manually, start a new isolated run
  // -------------------------------------------------------------------------
  await test('C05: reuse legacy direct and missing-role history, templates, manual edits, new isolated run', async () => {
    const root = makeTempDir();
    const { env, stateDir } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo-c05');
    initGitRepo(repo, {
      'old-direct-test.js': 'console.log("C05 TEST OK"); process.exit(0);\n',
      'README.md': '# C05 repo\n'
    });
    const userData = path.join(root, 'userdata');
    const runsDir = path.join(userData, 'workflows', 'runs');
    const now = Date.now();
    const legacyDirect = {
      id: 'run-c05-legacy-direct',
      objective: 'C05-LEGACY 旧直接模式历史',
      cwd: repo,
      workspaceDir: repo,
      repoRoot: repo,
      isolation: 'none',
      useWorktree: false,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node old-direct-test.js',
      maxFixRounds: 1,
      status: 'completed',
      phase: 'done',
      startedAt: now - 60000,
      endedAt: now - 55000,
      hasDiff: false,
      diffStat: '',
      stages: [
        { id: 's1', kind: 'implement', agent: 'codex', status: 'completed', startedAt: now - 59000, endedAt: now - 57000, output: 'C05 LEGACY OUTPUT' }
      ],
      artifacts: {},
      revision: 1
    };
    const missingRole = {
      id: 'run-c05-missing-role',
      objective: 'C05-MISSING-ROLE 缺少角色历史',
      cwd: repo,
      workspaceDir: path.join(userData, 'workflows', 'worktrees', 'run-c05-missing-role'),
      repoRoot: repo,
      isolation: 'worktree',
      useWorktree: true,
      roles: { planner: 'none', implementer: 'kimi', reviewer: 'none' },
      testCommand: 'node old-direct-test.js',
      maxFixRounds: 0,
      status: 'completed',
      phase: 'done',
      startedAt: now - 30000,
      endedAt: now - 25000,
      hasDiff: false,
      diffStat: '',
      stages: [
        { id: 's1', kind: 'implement', agent: 'kimi', status: 'completed', startedAt: now - 29000, endedAt: now - 27000, output: 'C05 KIMI HISTORY' }
      ],
      artifacts: {},
      revision: 1,
      extension: {
        schemaVersion: 2,
        revision: 1,
        source: { cwd: repo, isGit: true, root: repo, relativeCwd: '', head: git(['rev-parse', 'HEAD'], repo).trim(), ref: 'master', worktreeRoot: null },
        checks: { review: 'skipped', test: 'required' }
      }
    };
    // The direct legacy record has no schemaVersion 2 extension, like old history.
    for (const run of [legacyDirect, missingRole]) {
      const dir = path.join(runsDir, run.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run, null, 2), 'utf8');
    }

    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      const selectRun = async (run) => {
        await waitFor(
          async () => c.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${run.id}"]')`),
          8000,
          80,
          `sidebar ${run.id}`
        );
        await click(c, `#sidebar-context .context-item[data-run-id="${run.id}"]`);
        await waitFor(
          async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(run.id)}`),
          5000,
          60,
          `select ${run.id}`
        );
        await waitFor(
          async () => c.eval(`(document.querySelector('#view-workflows .wf-title')?.innerText || '').includes(${JSON.stringify(run.objective)})`),
          6000,
          70,
          `title ${run.id}`
        );
      };
      const waitInspectReady = async () => {
        await sleep(420);
        await waitFor(
          async () =>
            c.eval(`(() => {
              const root = document.querySelector('#view-workflows [data-wf-page="compose"]');
              if (!root) return false;
              return root.dataset.inspectState && root.dataset.inspectState !== 'loading' && root.dataset.inspectState !== 'idle';
            })()`),
          8000,
          80,
          'reuse form inspect ready'
        );
      };
      const runsCount = async () => (await c.eval('window.cliDeck.getWorkflowState()')).runs.length;
      const initialCount = await runsCount();
      assert.equal(initialCount, 2);

      // ---- Legacy direct history ----
      await selectRun(legacyDirect);
      await waitFor(async () => /历史运行缺少可核对的应用证据|只读/.test(await textOf(c, '#view-workflows')), 6000, 80, 'legacy summary read-only');
      await click(c, '[data-wf-action="reuse"]');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 5000, 50, 'reuse composer legacy');
      const notice1 = await textOf(c, '.wf-composer-source');
      assert.match(notice1, new RegExp(legacyDirect.id));
      assert.match(notice1, /直接|Direct/);
      assert.equal(await c.eval("document.querySelector('#wf-objective').value"), legacyDirect.objective);
      assert.equal(await c.eval("document.querySelector('#wf-cwd').value"), repo);
      assert.equal(await c.eval("document.querySelector('#wf-test-command').value"), 'node old-direct-test.js');
      assert.equal(await c.eval("window.CliDeckWorkflow.getDraft().useWorktree"), true, 'reused direct run restores isolation');
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'none');
      assert.equal(await c.eval("document.querySelector('#wf-role-implementer').value"), 'codex');
      assert.equal(await c.eval("document.querySelector('#wf-role-reviewer').value"), 'none');
      await waitInspectReady();
      assert.match(await textOf(c, '.wf-composer-isolation-hint'), /独立工作树|不包含本地未提交|隔离/);

      // Templates: clicking review asks first, does not apply before confirmation, and never starts a run.
      await click(c, '[data-wf-mode="full"]');
      await waitEval(c, "!!document.querySelector('[data-wf-template-confirm-area] [data-wf-template-apply]')", 3000, 'template confirm area');
      assert.match(await textOf(c, '[data-wf-template-confirm-area]'), /开发并评审|实现并评审/);
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'none', 'template must not apply before confirm');
      assert.equal(await c.eval("document.querySelector('#wf-role-reviewer').value"), 'none');
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true, 'pending template blocks preview');
      await click(c, '[data-wf-template-cancel]');
      assert.equal(await c.eval("!!document.querySelector('[data-wf-template-apply]')"), false);
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'none');

      await click(c, '[data-wf-mode="full"]');
      await waitEval(c, "!!document.querySelector('[data-wf-template-confirm-area] [data-wf-template-apply]')", 3000, 'template confirm review');
      await click(c, '[data-wf-template-apply]');
      await sleep(80);
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'claude');
      assert.equal(await c.eval("document.querySelector('#wf-role-implementer').value"), 'codex');
      assert.equal(await c.eval("document.querySelector('#wf-role-reviewer').value"), 'claude');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').value"), '1');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').disabled"), false);
      assert.equal(await c.eval("document.querySelector('#wf-objective').value"), legacyDirect.objective);
      assert.equal(await c.eval("document.querySelector('#wf-cwd').value"), repo);
      assert.equal(await c.eval("document.querySelector('#wf-test-command').value"), 'node old-direct-test.js');
      assert.equal(await runsCount(), initialCount, 'templates must not start runs');

      // Second template: implement only.
      await click(c, '[data-wf-mode="implement"]');
      await waitEval(c, "!!document.querySelector('[data-wf-template-confirm-area] [data-wf-template-apply]')", 3000, 'template confirm implement');
      assert.match(await textOf(c, '[data-wf-template-confirm-area]'), /仅实现/);
      await click(c, '[data-wf-template-apply]');
      await sleep(80);
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'none');
      assert.equal(await c.eval("document.querySelector('#wf-role-reviewer').value"), 'none');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').value"), '0');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').disabled"), true);
      assert.equal(await runsCount(), initialCount, 'templates must never execute workflow');

      // Manual edits after templates: reviewer codex, 2 rounds, planner codex.
      await selectValue(c, '#wf-role-planner', 'codex');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await selectValue(c, '#wf-max-fix-rounds', '2');
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'codex');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').value"), '2');
      await click(c, '[data-wf-preview]');
      await waitEval(c, "!!document.querySelector('[data-preview-start]')", 8000, 'legacy reuse preview');
      const preview1 = await textOf(c, '#app-dialog');
      assert.match(preview1, /C05-LEGACY/);
      assert.match(preview1, /node old-direct-test\.js/);
      assert.match(preview1, /独立|工作树|Worktree/);
      assert.equal(await c.eval("document.querySelector('[data-preview-start]').disabled"), false);
      await click(c, '[data-preview-start]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")) && (await c.eval("!!document.querySelector('#view-workflows .wf-title')")), 8000, 70, 'legacy reuse started');
      const afterStart1 = (await c.eval('window.cliDeck.getWorkflowState()')).runs;
      assert.equal(afterStart1.length, initialCount + 1, 'start must create exactly one new run');
      const newRun1 = afterStart1.find((r) => r.id !== legacyDirect.id && r.id !== missingRole.id && r.objective === legacyDirect.objective);
      assert.ok(newRun1, 'new run with reused objective exists');
      assert.notEqual(newRun1.id, legacyDirect.id);
      assert.equal(newRun1.cwd, legacyDirect.cwd);
      assert.equal(newRun1.testCommand, legacyDirect.testCommand);
      assert.equal(newRun1.maxFixRounds, 2);
      assert.deepEqual(newRun1.roles, { planner: 'codex', implementer: 'codex', reviewer: 'codex' });
      assert.equal(newRun1.useWorktree, true, 'reused direct run must default to isolation');
      assert.equal(newRun1.isolation, 'worktree');
      assert.ok(newRun1.worktreePath && newRun1.worktreePath !== repo);
      const done1 = await waitRunTerminal(c, newRun1.id, 25000);
      assert.equal(done1.status, 'completed');
      assert.equal(done1.decision.kind, 'ready');
      assert.equal(done1.decision.requiredAcks.length, 0);
      // Old history remains untouched.
      const old1 = afterStart1.find((r) => r.id === legacyDirect.id);
      assert.equal(old1.isolation, 'none');
      assert.equal(old1.useWorktree, false);
      assert.equal(old1.testCommand, 'node old-direct-test.js');
      assert.equal(old1.status, 'completed');

      // ---- History with an unavailable role (kimi not installed in test PATH) ----
      await selectRun(missingRole);
      await click(c, '[data-wf-action="reuse"]');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 5000, 50, 'reuse composer missing role');
      const notice2 = await textOf(c, '.wf-composer-source');
      assert.match(notice2, new RegExp(missingRole.id));
      assert.match(notice2, /工作树|Worktree/);
      assert.equal(await c.eval("document.querySelector('#wf-objective').value"), missingRole.objective);
      assert.equal(await c.eval("document.querySelector('#wf-cwd').value"), repo);
      assert.equal(await c.eval("document.querySelector('#wf-test-command').value"), 'node old-direct-test.js');
      assert.equal(await c.eval("window.CliDeckWorkflow.getDraft().useWorktree"), true);
      assert.equal(await c.eval("document.querySelector('#wf-role-implementer').value"), 'kimi');
      await waitFor(
        async () => /Kimi Code.*(未安装|不可用)|(未安装|不可用).*Kimi Code|unavailable/i.test((await textOf(c, '.wf-composer-roles-alert')) || ''),
        5000,
        60,
        'missing role indicated'
      );
      await waitInspectReady();
      await shot(c, 'c05-reuse-missing-role.png');
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true, 'unavailable role blocks preview in editor');
      assert.match(await textOf(c, '[data-wf-block-reason]'), /角色|role|不可用/i);
      await c.eval("document.querySelector('[data-wf-preview]').click(); true");
      await sleep(250);
      assert.equal(await c.eval("!!document.querySelector('[data-preview-start]')"), false, 'no preview surface for unavailable role');
      await click(c, '[data-wf-mode="full"]');
      await waitEval(c, "!!document.querySelector('[data-wf-template-confirm-area] [data-wf-template-apply]')", 3000, 'missing role template confirm');
      await click(c, '[data-wf-template-apply]');
      await sleep(80);
      assert.equal(await c.eval("document.querySelector('#wf-role-implementer').value"), 'codex');
      assert.equal(await c.eval("document.querySelector('#wf-role-planner').value"), 'claude');
      assert.equal(await c.eval("document.querySelector('#wf-role-reviewer').value"), 'claude');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await selectValue(c, '#wf-max-fix-rounds', '0');
      await click(c, '[data-wf-preview]');
      await waitEval(c, "!!document.querySelector('[data-preview-start]')", 8000, 'fixed role preview');
      assert.equal(await c.eval("document.querySelector('[data-preview-start]').disabled"), false);
      await click(c, '[data-preview-start]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")) && (await c.eval("!!document.querySelector('#view-workflows .wf-title')")), 8000, 70, 'missing role reuse started');
      const afterStart2 = (await c.eval('window.cliDeck.getWorkflowState()')).runs;
      assert.equal(afterStart2.length, initialCount + 2);
      const newRun2 = afterStart2.find((r) => r.objective === missingRole.objective && r.id !== missingRole.id);
      assert.ok(newRun2);
      assert.notEqual(newRun2.id, missingRole.id);
      assert.equal(newRun2.cwd, repo);
      assert.equal(newRun2.testCommand, 'node old-direct-test.js');
      assert.deepEqual(newRun2.roles, { planner: 'none', implementer: 'codex', reviewer: 'codex' });
      assert.equal(newRun2.maxFixRounds, 0);
      assert.equal(newRun2.useWorktree, true);
      assert.equal(newRun2.isolation, 'worktree');
      const done2 = await waitRunTerminal(c, newRun2.id, 25000);
      assert.equal(done2.status, 'completed');
      assert.equal(done2.decision.kind, 'ready');
      const old2 = afterStart2.find((r) => r.id === missingRole.id);
      assert.equal(old2.roles.implementer, 'kimi');
      assert.equal(await c.eval("document.querySelectorAll('#sidebar-context .context-item[data-run-id]').length"), initialCount + 2);
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
      void stateDir;
    } finally {
      await app.close();
    }
  });


  // -------------------------------------------------------------------------
  // C06 · UI apply dialogs for B01/B05/B07; long paths and HTML-like content
  // -------------------------------------------------------------------------
  await test('C06: UI apply B01/B05/B07 dialogs, conflict recovery, long path and HTML text safety', async () => {
    const root = makeTempDir();
    const { env, stateDir } = setupTestEnvironment(root);
    const okScript = 'console.log("C06 TEST OK"); process.exit(0);\n';
    const repoB01 = path.join(root, 'repo-b01');
    initGitRepo(repoB01, {
      'README.md': '# B01\n',
      'ok.js': okScript,
      'wip.txt': 'wip line\n'
    });
    fs.writeFileSync(path.join(repoB01, 'README.md'), '# B01 local unstaged edit\n', 'utf8');
    fs.writeFileSync(path.join(repoB01, 'staged.txt'), 'staged content\n', 'utf8');
    git(['add', 'staged.txt'], repoB01);
    fs.writeFileSync(path.join(repoB01, 'untracked.txt'), 'untracked content\n', 'utf8');
    const b01Before = snapshotRepo(repoB01);

    const repoB05 = path.join(root, 'repo-b05');
    initGitRepo(repoB05, { 'README.md': '# B05\n' });
    const b05Before = snapshotRepo(repoB05);

    const repoB07 = path.join(root, 'repo-b07');
    initGitRepo(repoB07, {
      'README.md': '# B07\n',
      'feature.txt': 'original feature\n',
      'ok.js': okScript
    });
    const b07Before = snapshotRepo(repoB07);

    const longDir = path.join(
      root,
      `repo-c06-long-${'a'.repeat(34)}`,
      `segment-${'b'.repeat(30)}`,
      `leaf-${'c'.repeat(30)}`,
      'repo 中文'
    );
    initGitRepo(longDir, { 'README.md': '# C06 long path\n', 'ok.js': okScript });

    const userData = path.join(root, 'userdata');
    // Cold historical failure whose error text contains HTML-like content.
    const htmlErrorText = 'Injected error <img src=x onerror=alert(1)> & <script>window.__errXss=1</script> end';
    const htmlErrorRun = {
      id: 'run-c06-html-error',
      objective: 'C06-HTML-ERROR 含 HTML 符号的错误',
      cwd: longDir,
      workspaceDir: longDir,
      repoRoot: longDir,
      isolation: 'none',
      useWorktree: false,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: '',
      maxFixRounds: 0,
      status: 'failed',
      phase: 'done',
      startedAt: Date.now() - 90000,
      endedAt: Date.now() - 85000,
      error: htmlErrorText,
      hasDiff: false,
      stages: [
        {
          id: 's1',
          kind: 'implement',
          agent: 'codex',
          status: 'completed',
          startedAt: Date.now() - 89000,
          endedAt: Date.now() - 86000,
          output: 'partial output'
        }
      ],
      artifacts: {},
      revision: 1
    };
    {
      const dir = path.join(userData, 'workflows', 'runs', htmlErrorRun.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(htmlErrorRun, null, 2), 'utf8');
    }

    let app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repoB01 }
    });
    let c = app.cdp;
    let runB01 = null;
    let runB05 = null;
    let runB07 = null;
    let runHtml = null;
    try {
      await nav(c, 'workflows');
      const startRun = async (opts) => {
        await openNewWorkflow(c);
        await previewAndStartWorkflow(c, {
          useWorktree: true,
          ...opts
        });
        const marker = opts.marker;
        const run = await waitRunStatus(c, (r) => r.objective.includes(marker));
        await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(run.id)}`), 5000, 60, `selected ${marker}`);
        const done = await waitRunTerminal(c, run.id, 30000);
        return done;
      };
      const selectRun = async (run) => {
        await waitFor(
          async () => c.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${run.id}"]')`),
          8000,
          80,
          `sidebar ${run.id}`
        );
        await click(c, `#sidebar-context .context-item[data-run-id="${run.id}"]`);
        await waitFor(
          async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(run.id)}`),
          5000,
          60,
          `select ${run.id}`
        );
        await waitFor(
          async () => c.eval(`(document.querySelector('#view-workflows .wf-title')?.textContent || '').includes(${JSON.stringify(run.objective)})`),
          6000,
          70,
          `title ${run.id}`
        );
      };
      const openApply = async () => {
        const checking = await c.eval(`(() => {
          const btn = document.querySelector('[data-wf-action="apply"]');
          if (!btn) return null;
          btn.click();
          const d = document.getElementById('app-dialog');
          return {
            open: !!d && d.open,
            text: d ? d.innerText : '',
            hasConfirm: !!(d && d.querySelector('[data-apply-confirm]')),
            hasCancel: !!(d && d.querySelector('[data-apply-cancel]'))
          };
        })()`);
        assert.ok(checking && checking.open, 'apply dialog opens immediately');
        assert.match(checking.text, /正在检查目标仓库/);
        assert.equal(checking.hasConfirm, false, 'confirm must not exist before preflight completes');
        await waitFor(
          async () => c.eval("!!document.querySelector('#app-dialog [data-apply-confirm]') || !!document.querySelector('#app-dialog [data-apply-retry]')"),
          8000,
          60,
          'preflight settled'
        );
      };

      // ---------------- B01: ready run, preflight, cancel, confirm, verify ----------------
      runB01 = await startRun({
        marker: 'C06-B01',
        objective: '[fix-first] C06-B01 应用到原仓库',
        cwd: repoB01,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'codex' },
        maxFixRounds: 1,
        testCommand: 'node ok.js'
      });
      assert.equal(runB01.status, 'completed');
      assert.equal(runB01.decision.kind, 'ready');
      assert.equal(await c.eval("!!document.querySelector('[data-wf-action=\"apply\"]')"), true);

      await openApply();
      const confirmText = await textOf(c, '#app-dialog');
      assert.match(confirmText, /确认应用到原仓库/);
      assert.match(confirmText, /写入目录/);
      assert.ok(confirmText.includes(repoB01));
      assert.match(confirmText, /评审通过/);
      assert.match(confirmText, /测试通过/);
      assert.match(confirmText, /补丁预检通过/);
      assert.match(confirmText, /无关的已有改动会保留/);
      assert.match(confirmText, /尚未写入任何内容/);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').disabled"), false);
      await shot(c, 'c06-apply-confirm.png');
      await click(c, '[data-apply-cancel]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 50, 'apply cancel closed');
      assert.deepEqual(snapshotRepo(repoB01), b01Before, 'cancel must not write anything');

      await openApply();
      assert.match(await textOf(c, '#app-dialog'), /确认应用到原仓库/);
      await click(c, '[data-apply-confirm]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-close]')"), 12000, 80, 'apply success dialog');
      const successText = await textOf(c, '#app-dialog');
      assert.match(successText, /已写入目标工作区/);
      assert.match(successText, /尚未提交/);
      assert.ok(successText.includes(repoB01));
      await shot(c, 'c06-apply-success.png');
      await click(c, '[data-apply-close]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 50, 'apply success closed');
      const b01After = snapshotRepo(repoB01);
      assert.equal(b01After.head, b01Before.head, 'apply must not create commits');
      assert.equal(b01After.index, b01Before.index, 'apply must not change the target index');
      assert.equal(fs.readFileSync(path.join(repoB01, 'README.md'), 'utf8'), '# B01 local unstaged edit\n');
      assert.equal(fs.readFileSync(path.join(repoB01, 'staged.txt'), 'utf8'), 'staged content\n');
      assert.equal(fs.readFileSync(path.join(repoB01, 'untracked.txt'), 'utf8'), 'untracked content\n');
      assert.equal(fs.readFileSync(path.join(repoB01, 'feature.txt'), 'utf8'), 'fake implementation v1\n');
      assert.equal(fs.readFileSync(path.join(repoB01, 'notes.txt'), 'utf8'), 'fixed value\n');
      assert.match(git(['status', '--porcelain=v1', '--untracked-files=all'], repoB01), /^\?\? feature\.txt$/m);
      const b01State = await waitFor(async () => {
        const st = await c.eval('window.cliDeck.getWorkflowState()');
        const r = st.runs.find((x) => x.id === runB01.id);
        return r && r.decision.kind === 'applied' ? r : null;
      }, 6000, 80, 'UI run applied state');
      assert.ok(Number.isFinite(b01State.appliedAt));
      assert.equal(await c.eval("!!document.querySelector('[data-wf-action=\"apply\"]')"), false, 'apply action hidden once applied');

      // ---------------- B05: manual acknowledgements for skipped review + tests ----------------
      runB05 = await startRun({
        marker: 'C06-B05',
        objective: 'C06-B05 人工确认',
        cwd: repoB05,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        maxFixRounds: 0,
        testCommand: ''
      });
      assert.equal(runB05.status, 'completed');
      assert.equal(runB05.decision.kind, 'manual');
      assert.deepEqual(runB05.decision.requiredAcks, ['REVIEW_SKIPPED', 'TEST_SKIPPED']);
      await openApply();
      await waitEval(c, "!!document.querySelector('#app-dialog [data-apply-ack=\"REVIEW_SKIPPED\"]')", 5000, 'ack checkboxes');
      const manualText = await textOf(c, '#app-dialog');
      assert.match(manualText, /人工确认/);
      assert.match(manualText, /评审跳过|跳过评审/);
      assert.match(manualText, /未配置测试/);
      assert.match(manualText, /需要确认/);
      assert.match(manualText, /知悉本次未评审/);
      assert.match(manualText, /未运行测试/);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-ack=\"TEST_SKIPPED\"]') !== null"), true);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').disabled"), true);
      // Clicking disabled confirm must not start a write.
      await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').click()");
      await sleep(250);
      assert.deepEqual(snapshotRepo(repoB05), b05Before, 'unacknowledged manual apply must not write');
      await setChecked(c, '#app-dialog [data-apply-ack="REVIEW_SKIPPED"]', true);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').disabled"), true);
      await setChecked(c, '#app-dialog [data-apply-ack="TEST_SKIPPED"]', true);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').disabled"), false);
      await setChecked(c, '#app-dialog [data-apply-ack="TEST_SKIPPED"]', false);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').disabled"), true);
      await setChecked(c, '#app-dialog [data-apply-ack="TEST_SKIPPED"]', true);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').disabled"), false);
      await shot(c, 'c06-manual-confirm.png');
      await click(c, '[data-apply-confirm]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-close]')"), 12000, 80, 'manual apply success');
      await click(c, '[data-apply-close]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 50, 'manual success closed');
      const b05After = snapshotRepo(repoB05);
      assert.equal(b05After.head, b05Before.head);
      assert.equal(b05After.index, b05Before.index);
      assert.equal(fs.readFileSync(path.join(repoB05, 'feature.txt'), 'utf8'), 'fake implementation v1\n');

      // ---------------- B07: real conflict dialog, no partial write, fix and retry ----------------
      runB07 = await startRun({
        marker: 'C06-B07',
        objective: 'C06-B07 冲突与重试',
        cwd: repoB07,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'codex' },
        maxFixRounds: 0,
        testCommand: 'node ok.js'
      });
      assert.equal(runB07.status, 'completed');
      assert.equal(runB07.decision.kind, 'ready');
      fs.writeFileSync(path.join(repoB07, 'feature.txt'), 'conflicting local edit\n', 'utf8');
      const b07Conflict = snapshotRepo(repoB07);
      await openApply();
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-retry]') && !!document.querySelector('#app-dialog .apply-diagnostics')"), 8000, 60, 'conflict dialog');
      const conflictText = await textOf(c, '#app-dialog');
      assert.match(conflictText, /补丁暂时无法应用/);
      assert.match(conflictText, /目标文件已有冲突，本次未写入/);
      assert.match(conflictText, /冲突文件/);
      assert.match(conflictText, /feature\.txt/);
      assert.match(conflictText, /Git 预检结果/);
      assert.match(conflictText, /打开原仓库/);
      assert.match(conflictText, /查看差异/);
      assert.match(conflictText, /重新预检/);
      const diagnostics = await textOf(c, '#app-dialog .apply-diagnostics');
      assert.ok(diagnostics && diagnostics.trim().length > 10, 'conflict diagnostics shown');
      assert.deepEqual(snapshotRepo(repoB07), b07Conflict, 'conflict must not write anything');
      await shot(c, 'c06-conflict.png');
      // View diff closes the dialog and switches tabs.
      await c.eval("[...document.querySelectorAll('#app-dialog button')].find(b => (b.innerText || '').includes('查看差异')).click()");
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 50, 'conflict view diff closed dialog');
      await waitEval(c, "document.querySelector('[data-wf-tab=\"diff\"]')?.getAttribute('aria-selected') === 'true'", 5000, 'diff tab after conflict viewDiff');
      await waitText(c, '#view-workflows', 'feature.txt');
      // Reopen: still conflicts until the target is fixed.
      await openApply();
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-retry]')"), 8000, 60, 'conflict again');
      fs.writeFileSync(path.join(repoB07, 'feature.txt'), 'original feature\n', 'utf8');
      await click(c, '[data-apply-retry]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-confirm]')"), 8000, 60, 'retry preflight confirm');
      const retryText = await textOf(c, '#app-dialog');
      assert.match(retryText, /确认应用到原仓库/);
      assert.equal(await c.eval("document.querySelector('#app-dialog [data-apply-confirm]').disabled"), false);
      await click(c, '[data-apply-confirm]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-close]')"), 12000, 80, 'conflict retry success');
      await click(c, '[data-apply-close]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 50, 'conflict success closed');
      const b07After = snapshotRepo(repoB07);
      assert.equal(b07After.head, b07Before.head);
      assert.equal(b07After.index, b07Before.index);
      assert.equal(fs.readFileSync(path.join(repoB07, 'feature.txt'), 'utf8'), 'fake implementation v1\n');

      // ---------------- HTML-like model output, review output, diff and long path ----------------
      const longObjective =
        `[html] C06-HTML-LONG <img src=x onerror=alert(1)> & <b>literal</b> ` + '很长的任务描述-'.repeat(10);
      runHtml = await startRun({
        marker: 'C06-HTML-LONG',
        objective: longObjective,
        cwd: longDir,
        roles: { planner: 'codex', implementer: 'codex', reviewer: 'codex' },
        maxFixRounds: 0,
        testCommand: 'node ok.js'
      });
      assert.equal(runHtml.status, 'completed');
      assert.equal(runHtml.decision.kind, 'ready');
      assert.equal(runHtml.roles.planner, 'codex');
      await waitEval(c, "!!document.querySelector('#view-workflows .wf-diff-layout')", 8000, 'html run diff rendered');
      await waitText(c, '#view-workflows', '<script>alert("x")</script> & done');
      const diffSafety = await c.eval(`(() => ({
        xss: window.__xss,
        imgs: document.querySelectorAll('#view-workflows img').length,
        scripts: document.querySelectorAll('#view-workflows script').length,
        html: document.querySelector('#view-workflows').innerHTML.includes('<img src=x onerror=alert(1)>') && !document.querySelector('#view-workflows').innerText.includes('<img src=x onerror=alert(1)>') ? 'unescaped-element' : 'ok',
        text: document.querySelector('#view-workflows').innerText
      }))()`);
      assert.equal(diffSafety.xss, undefined);
      assert.equal(diffSafety.imgs, 0);
      assert.equal(diffSafety.scripts, 0);
      assert.equal(diffSafety.html, 'ok');
      assert.ok(diffSafety.text.includes('<img src=x onerror=alert(1)> & <b>literal</b>'), 'objective rendered as literal text');
      // Planner output shows script-like text literally.
      await click(c, '[data-wf-tab="output"]');
      await waitFor(async () => c.eval("[...document.querySelectorAll('[data-wf-stage-chip]')].some(b => (b.innerText || '').includes('规划'))"), 5000, 60, 'planner stage chip');
      await c.eval("[...document.querySelectorAll('[data-wf-stage-chip]')].find(b => (b.innerText || '').includes('规划')).click()");
      await waitText(c, '#view-workflows', '<script>alert("plan")</script> & tags');
      // Reviewer output HTML-like text stays literal.
      await waitFor(async () => c.eval("[...document.querySelectorAll('[data-wf-stage-chip]')].some(b => (b.innerText || '').includes('初审'))"), 5000, 60, 'reviewer stage chip');
      await c.eval("[...document.querySelectorAll('[data-wf-stage-chip]')].find(b => (b.innerText || '').includes('初审')).click()");
      await waitText(c, '#view-workflows', '<script>alert("xss")</script> & <b>tags</b>');
      const outputSafety = await c.eval(`({
        xss: window.__xss,
        imgs: document.querySelectorAll('#view-workflows img').length,
        scripts: document.querySelectorAll('#view-workflows script').length,
        dialogImgs: document.querySelectorAll('#app-dialog img').length,
        dialogScripts: document.querySelectorAll('#app-dialog script').length
      })`);
      assert.equal(outputSafety.xss, undefined);
      assert.equal(outputSafety.imgs, 0);
      assert.equal(outputSafety.scripts, 0);
      // Live events stored in this session render raw model text as text too.
      await click(c, '[data-wf-tab="events"]');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-workflows .wf-entry').length > 0"), 5000, 60, 'live events after completion');
      const eventsSafety = await c.eval(`(() => {
        const root = document.querySelector('#view-workflows');
        return {
          xss: window.__xss,
          imgs: root.querySelectorAll('img').length,
          scripts: root.querySelectorAll('script').length,
          text: root.innerText
        };
      })()`);
      assert.equal(eventsSafety.xss, undefined);
      assert.equal(eventsSafety.imgs, 0);
      assert.equal(eventsSafety.scripts, 0);
      assert.ok(eventsSafety.text.includes('<img src=x onerror=alert(1)>') || eventsSafety.text.includes('<script>window.__xss=1</script>'));
      // Apply dialog shows the full very long target path as plain text.
      await openApply();
      const longConfirm = await textOf(c, '#app-dialog');
      assert.match(longConfirm, /确认应用到原仓库/);
      assert.ok(longConfirm.includes(longDir), 'long target path shown in full');
      assert.ok(longConfirm.includes('[html] C06-HTML-LONG'));
      const longSafety = await c.eval(`({
        xss: window.__xss,
        imgs: document.querySelectorAll('#app-dialog img').length,
        scripts: document.querySelectorAll('#app-dialog script').length
      })`);
      assert.equal(longSafety.xss, undefined);
      assert.equal(longSafety.imgs, 0);
      assert.equal(longSafety.scripts, 0);
      await shot(c, 'c06-long-html-confirm.png');
      await click(c, '[data-apply-cancel]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 50, 'long confirm closed');

      // Historical error containing HTML symbols is escaped in summary and records.
      await selectRun(htmlErrorRun);
      await waitText(c, '#view-workflows', htmlErrorText);
      const errSafety = await c.eval(`({
        errXss: window.__errXss,
        xss: window.__xss,
        imgs: document.querySelectorAll('#view-workflows img').length,
        scripts: document.querySelectorAll('#view-workflows script').length
      })`);
      assert.equal(errSafety.errXss, undefined);
      assert.equal(errSafety.xss, undefined);
      assert.equal(errSafety.imgs, 0);
      assert.equal(errSafety.scripts, 0);
      await click(c, '[data-wf-tab="events"]');
      await waitText(c, '#view-workflows', htmlErrorText);
      assert.equal(await c.eval("window.__errXss"), undefined);
      assert.equal(await c.eval("document.querySelectorAll('#view-workflows .wf-entry').length"), 0);
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }

    // Cold restart: applied state and target workspace remain consistent.
    app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repoB01 }
    });
    c = app.cdp;
    try {
      await nav(c, 'workflows');
      const state = await waitFor(async () => {
        const st = await c.eval('window.cliDeck.getWorkflowState()');
        const ids = [runB01.id, runB05.id, runB07.id, runHtml.id, htmlErrorRun.id];
        return ids.every((id) => st.runs.some((r) => r.id === id)) ? st : null;
      }, 8000, 80, 'restart runs loaded');
      for (const id of [runB01.id, runB05.id, runB07.id]) {
        const run = state.runs.find((r) => r.id === id);
        assert.equal(run.decision.kind, 'applied');
        assert.ok(Number.isFinite(run.appliedAt));
      }
      await click(c, `#sidebar-context .context-item[data-run-id="${runB01.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runB01.id)}`), 5000, 60, 'restart select B01');
      await waitFor(async () => /已写入目标工作区|已应用/.test(await textOf(c, '#view-workflows')), 6000, 80, 'applied state after restart');
      assert.equal(await c.eval("!!document.querySelector('[data-wf-action=\"apply\"]')"), false);
      assert.equal(fs.readFileSync(path.join(repoB07, 'feature.txt'), 'utf8'), 'fake implementation v1\n');
      assert.equal(await c.eval("window.__errXss"), undefined);
      assert.equal(await c.eval("window.__xss"), undefined);
      assert.equal(pageErrors(c).length, 0, `page errors after restart: ${pageErrors(c).join('\n')}`);
      void stateDir;
    } finally {
      await app.close();
    }
  });


  // -------------------------------------------------------------------------
  // D01 · Four real PTY echo sessions in same-named folders, rapid switching
  // -------------------------------------------------------------------------
  await test('D01: four real PTY echo sessions in same-named folders route input to active target only', async () => {
    const root = makeTempDir('cli-deck-e2e-d01-');
    const { env } = setupTestEnvironment(root);
    const dirs = [];
    for (let i = 1; i <= 4; i += 1) {
      const dir = path.join(root, `proj${i}`, 'app');
      fs.mkdirSync(dir, { recursive: true });
      dirs.push(dir);
    }
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirs[0], presets: [] }
    });
    const c = app.cdp;
    const clipboardBefore = await c.eval("window.cliDeck.readClipboardText().catch(() => '')");
    try {
      await nav(c, 'terminals');
      for (let i = 0; i < 4; i += 1) {
        await openNewSessionDialog(c);
        await fillSessionDialog(c, {
          command: process.execPath,
          args: [ECHO_CLI, 'echo', `S${i + 1}`],
          cwd: dirs[i],
          memory: false
        });
        await clickDialogPrimary(c);
        await waitSessionCount(c, i + 1, 15000);
      }
      const snap = await waitFor(async () => {
        const data = await sessions(c);
        if (data.sessions.length !== 4) return null;
        return data.sessions.every((s) => s.buffer.includes('READY echo')) ? data : null;
      }, 15000, 100, 'four READY echo sessions');
      const s = snap.sessions;
      const ids = s.map((item) => item.id);
      const order = await c.eval('window.cliDeckUI.getState().order.slice()');
      assert.deepEqual(order, ids);
      for (let i = 0; i < 4; i += 1) {
        assert.match(s[i].buffer, /READY echo PID=\d+/, `session ${i} pid`);
        assert.ok(s[i].buffer.replace(/\n/g, '').includes(`CWD=${dirs[i]}`), `session ${i} cwd expected ${dirs[i]} buffer=${JSON.stringify(s[i].buffer.slice(0, 400))}`);
        assert.equal(s[i].memoryEnabled, false);
        assert.ok(s[i].cols >= 20 && s[i].rows >= 5, `session ${i} fitted dims ${s[i].cols}x${s[i].rows}`);
      }
      // Same-named folders ("app") must still produce unique, disambiguated names.
      const titles = s.map((item) => item.title);
      assert.equal(new Set(titles).size, 4, `unique titles: ${titles.join(' | ')}`);
      assert.ok(titles.every((t) => t.includes('app')), `titles use folder name: ${titles.join(' | ')}`);
      for (let i = 0; i < 4; i += 1) {
        assert.ok(titles[i].includes(`proj${i + 1}/app`), `title ${i} ${titles[i]}`);
      }

      const selectIndex = (index) =>
        c.eval(`(() => {
          const el = document.querySelectorAll('#sidebar-context .context-item')[${index}];
          if (!el) throw new Error('missing context item ${index}');
          el.click();
          return true;
        })()`);
      const activeSnapshot = () =>
        c.eval(`(() => {
          const st = window.cliDeckUI.getState();
          const activeIdx = st.order.indexOf(st.activeId);
          const ctx = [...document.querySelectorAll('#sidebar-context .context-item')];
          const selectedIdx = ctx.findIndex((el) => el.classList.contains('selected'));
          const tiles = [...document.querySelectorAll('#terminal-grid .tile')];
          const activeTiles = tiles.filter((t) => t.classList.contains('active'));
          const activeTile = activeTiles[0] || null;
          const inactiveTile = tiles.find((t) => !t.classList.contains('active')) || null;
          const target = document.getElementById('terminal-input-target');
          const helper = activeTile ? activeTile.querySelector('.xterm-helper-textarea') : null;
          return {
            activeId: st.activeId,
            activeIdx,
            selectedIdx,
            activeTileId: activeTile ? activeTile.dataset.sessionId : null,
            activeTileCount: activeTiles.length,
            title: activeTile ? activeTile.querySelector('.tile-title').textContent : null,
            inputTarget: target ? target.textContent : '',
            helperFocused: Boolean(helper && document.activeElement === helper),
            activeBorder: activeTile ? getComputedStyle(activeTile).borderColor : '',
            inactiveBorder: inactiveTile ? getComputedStyle(inactiveTile).borderColor : '',
            activeShadow: activeTile ? getComputedStyle(activeTile).boxShadow : ''
          };
        })()`);
      const assertConsistent = async (index) => {
        await waitFor(async () => {
          const a = await activeSnapshot();
          return a.activeIdx === index && a.helperFocused;
        }, 5000, 50, `active+focus session ${index}`);
        const a = await activeSnapshot();
        assert.equal(a.selectedIdx, index, 'sidebar selection follows active session');
        assert.equal(a.activeTileId, ids[index], 'active tile matches');
        assert.equal(a.activeTileCount, 1, 'only one active tile');
        assert.equal(a.title, titles[index]);
        assert.ok(a.inputTarget.includes(titles[index]), `input target follows active: ${a.inputTarget}`);
        assert.notEqual(a.activeBorder, a.inactiveBorder, 'active tile border differs from inactive');
        assert.notEqual(a.activeShadow, 'none', 'active tile has highlight');
        return a;
      };

      // A→B→A rapid switch, then type; only A may receive the text, exactly once.
      await selectIndex(0);
      await assertConsistent(0);
      await typeInTerminal(c, 'token-d01-s1-first');
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('token-d01-s1-first'), 6000, 80, 'S1 first echo');
      await selectIndex(0);
      await selectIndex(1);
      await selectIndex(0);
      await assertConsistent(0);
      await typeInTerminal(c, 'token-d01-s1-rapid');
      await selectIndex(1);
      await assertConsistent(1);
      await typeInTerminal(c, 'token-d01-s2-typing');
      await selectIndex(3);
      await assertConsistent(3);
      await typeInTerminal(c, 'token-d01-s4-typing');

      await waitFor(async () => {
        const data = await sessions(c);
        return (
          data.sessions[0].buffer.includes('token-d01-s1-rapid') &&
          data.sessions[1].buffer.includes('token-d01-s2-typing') &&
          data.sessions[3].buffer.includes('token-d01-s4-typing')
        );
      }, 8000, 90, 'all typed tokens echoed');

      // Real clipboard paste via Ctrl+V into the active (S2) session twice-checked for duplicates.
      await selectIndex(1);
      await assertConsistent(1);
      await c.eval("window.cliDeck.writeClipboardText('token-d01-paste')");
      await sleep(80);
      const clipNow = await c.eval('window.cliDeck.readClipboardText()');
      assert.equal(clipNow, 'token-d01-paste', 'clipboard contains paste token');
      await pressKey(c, 'v', { ctrl: true });
      await waitFor(async () => (await sessions(c)).sessions[1].buffer.includes('token-d01-paste'), 4000, 80, 'pasted token shown');
      await pressKey(c, 'Enter');
      await waitFor(async () => (await sessions(c)).sessions[1].buffer.includes('ECHO S2 "token-d01-paste'), 5000, 80, 'pasted token echo');
      await sleep(250);
      const after = (await sessions(c)).sessions;
      const tokens = [
        ['token-d01-s1-first', 0],
        ['token-d01-s1-rapid', 0],
        ['token-d01-s2-typing', 1],
        ['token-d01-s4-typing', 3],
        ['token-d01-paste', 1]
      ];
      for (const [token, owner] of tokens) {
        for (let i = 0; i < 4; i += 1) {
          const buffer = after[i].buffer;
          const echoNeedle = `ECHO S${owner + 1} "${token}`;
          const echoCount = buffer.split(echoNeedle).length - 1;
          assert.equal(echoCount, owner === i ? 1 : 0, `${token} echoed ${echoCount} times in session ${i + 1} buffer=${token.includes('paste') ? JSON.stringify(buffer) : ''}`);
          assert.equal(buffer.includes(token), owner === i, `${token} must only appear in its own session (session ${i + 1})`);
        }
      }
      const expectedEcho = [true, true, false, true];
      for (let i = 0; i < 4; i += 1) {
        if (expectedEcho[i]) assert.ok(after[i].buffer.includes(`ECHO S${i + 1}`), `session ${i + 1} echoes its own prefix`);
        else assert.equal(after[i].buffer.includes('ECHO S'), false, `untouched session ${i + 1} has no echo lines`);
        for (let j = 0; j < 4; j += 1) {
          if (j !== i) {
            assert.equal(after[i].buffer.includes(`ECHO S${j + 1} `), false, `session ${i + 1} leaked output from S${j + 1}`);
          }
        }
      }
      await selectIndex(0);
      await assertConsistent(0);
      await shot(c, 'd01-four-sessions.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      try {
        if (typeof clipboardBefore === 'string') {
          await Promise.race([c.eval(`window.cliDeck.writeClipboardText(${JSON.stringify(clipboardBefore)})`), sleep(800)]);
        }
      } catch {
        // ignore
      }
      await app.close();
    }
  });

  // -------------------------------------------------------------------------
  // D02 · Focus mode, background output, view switch, resize, menu targeting
  // -------------------------------------------------------------------------
  await test('D02: focus mode, background output, view switch, resize, menu target safety', async () => {
    const root = makeTempDir('cli-deck-e2e-d02-');
    const { env, stateDir } = setupTestEnvironment(root);
    const dirA = path.join(root, 'focus', 'alpha');
    const dirB = path.join(root, 'focus', 'beta');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c = app.cdp;
    try {
      await setViewport(c, 1280, 800);
      await nav(c, 'terminals');
      await openNewSessionDialog(c);
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'pid=D02A'], cwd: dirA, name: 'Alpha', memory: false });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await openNewSessionDialog(c);
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'pid=D02B', 'tick=120'], cwd: dirB, name: 'Beta', memory: false });
      await clickDialogPrimary(c);
      const first = await waitSessionCount(c, 2, 15000);
      const pidA = await waitPidMarker(stateDir, 'echo-D02A.pid');
      const pidB = await waitPidMarker(stateDir, 'echo-D02B.pid');
      const idA = first.sessions[0].id;
      const idB = first.sessions[1].id;
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions[0].buffer.includes(`PID=${pidA}`) && data.sessions[1].buffer.includes(`PID=${pidB}`);
      }, 8000, 90, 'READY with pids');
      const tickCount = async () => {
        const data = await sessions(c);
        const b = data.sessions[1].buffer;
        const matches = b.match(/TICK pid=D02B (\d+)/g) || [];
        return matches.length;
      };
      const tickStart = await tickCount();
      await waitFor(async () => (await tickCount()) >= tickStart + 3, 5000, 100, 'background ticks flowing');

      const tiledDims = (await sessions(c)).sessions.map((x) => ({ cols: x.cols, rows: x.rows }));

      // Enter focus mode on Alpha.
      await click(c, `.tile[data-session-id="${idA}"] button[aria-label="聚焦会话"]`);
      await waitFor(async () => {
        const data = await sessions(c);
        return data.solo === true && data.activeId === idA && data.sessions[0].cols > tiledDims[0].cols;
      }, 5000, 70, 'focus mode fitted');
      const hiddenState = await c.eval(`(() => {
        const bTile = document.querySelector('.tile[data-session-id="${idB}"]');
        const grid = document.getElementById('terminal-grid');
        const aTile = document.querySelector('.tile[data-session-id="${idA}"]');
        const aHost = aTile.querySelector('.xterm-host').getBoundingClientRect();
        const gridRect = grid.getBoundingClientRect();
        return {
          soloClass: grid.classList.contains('solo'),
          bDisplay: getComputedStyle(bTile).display,
          aDisplay: getComputedStyle(aTile).display,
          hostInside: aHost.left >= gridRect.left - 1 && aHost.right <= gridRect.right + 1 && aHost.bottom <= gridRect.bottom + 1,
          focusLabel: aTile.querySelector('button[aria-label]') ? null : null,
          unfocusBtn: !!aTile.querySelector('button[aria-label="恢复平铺"]')
        };
      })()`);
      assert.equal(hiddenState.soloClass, true);
      assert.equal(hiddenState.bDisplay, 'none', 'non-focused tile hidden');
      assert.equal(hiddenState.aDisplay, 'flex');
      assert.equal(hiddenState.hostInside, true, 'focused host fits inside grid');
      assert.equal(hiddenState.unfocusBtn, true, 'restore tiling action visible');
      const focusedDims = (await sessions(c)).sessions[0];
      const tickBeforeView = await tickCount();

      // Hidden background session keeps producing output; switch views and back.
      await nav(c, 'workflows');
      await sleep(420);
      const tickInWorkflow = await tickCount();
      assert.ok(tickInWorkflow > tickBeforeView, `background ticks while in workflows view (${tickBeforeView} -> ${tickInWorkflow})`);
      await nav(c, 'terminals');
      await sleep(250);
      const tickBack = await tickCount();
      assert.ok(tickBack > tickInWorkflow, `background ticks after returning (${tickInWorkflow} -> ${tickBack})`);
      assert.equal(await c.eval('window.cliDeckUI.getState().solo'), true, 'focus mode persists across view switch');
      assert.equal(readPidMarker(stateDir, 'echo-D02A.pid'), pidA);
      assert.equal(readPidMarker(stateDir, 'echo-D02B.pid'), pidB);
      assert.equal(isPidAlive(pidA), true);
      assert.equal(isPidAlive(pidB), true);
      const afterView = await sessions(c);
      assert.ok(afterView.sessions[1].buffer.includes(`TICK pid=D02B ${tickBack}`) || afterView.sessions[1].buffer.includes('TICK pid=D02B'), 'background output retained and queryable');

      // Resize smaller while focused: dims shrink; restore viewport: dims return exactly.
      await setViewport(c, 1020, 660);
      await waitFor(async () => {
        const data = await sessions(c);
        const s0 = data.sessions[0];
        return s0.cols < focusedDims.cols && s0.rows <= focusedDims.rows;
      }, 5000, 90, 'focused dims shrink on resize');
      const smallDims = (await sessions(c)).sessions[0];
      assert.ok(smallDims.cols < focusedDims.cols, `cols shrink ${focusedDims.cols} -> ${smallDims.cols}`);
      const hostSmall = await c.eval(`(() => { const r = document.querySelector('.tile.active .xterm-host').getBoundingClientRect(); return { w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight }; })()`);
      assert.ok(hostSmall.w > 50 && hostSmall.h > 50 && hostSmall.w <= hostSmall.vw && hostSmall.h <= hostSmall.vh, `host fits viewport ${JSON.stringify(hostSmall)}`);
      const tickBeforeRestore = await tickCount();
      await setViewport(c, 1280, 800);
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions[0].cols === focusedDims.cols && data.sessions[0].rows === focusedDims.rows;
      }, 6000, 90, 'focused dims restored');
      await sleep(250);
      assert.ok((await tickCount()) > tickBeforeRestore, 'background output continues during/after resize');
      assert.equal(readPidMarker(stateDir, 'echo-D02A.pid'), pidA, 'alpha pid unchanged');
      assert.equal(readPidMarker(stateDir, 'echo-D02B.pid'), pidB, 'beta pid unchanged');

      // Restore tiling; both sessions visible with their original tiled dimensions.
      await click(c, `.tile[data-session-id="${idA}"] button[aria-label="恢复平铺"]`);
      await waitFor(async () => {
        const data = await sessions(c);
        if (data.solo !== false) return false;
        return data.sessions[0].cols === tiledDims[0].cols && data.sessions[1].cols === tiledDims[1].cols && data.sessions[1].rows === tiledDims[1].rows;
      }, 6000, 90, 'tiled dims restored');
      const tiledState = await c.eval(`(() => ({
        gridSolo: document.getElementById('terminal-grid').classList.contains('solo'),
        aDisplay: getComputedStyle(document.querySelector('.tile[data-session-id="${idA}"]')).display,
        bDisplay: getComputedStyle(document.querySelector('.tile[data-session-id="${idB}"]')).display,
        focusBtnA: !!document.querySelector('.tile[data-session-id="${idA}"] button[aria-label="聚焦会话"]')
      }))()`);
      assert.equal(tiledState.gridSolo, false);
      assert.equal(tiledState.aDisplay, 'flex');
      assert.equal(tiledState.bDisplay, 'flex');
      assert.equal(tiledState.focusBtnA, true);

      // Menu actions stay bound to their original session even if active session changes.
      await c.eval(`document.querySelectorAll('#sidebar-context .context-item')[1].click()`);
      await waitFor(async () => (await sessions(c)).activeId === idB, 4000, 60, 'Beta active');
      await click(c, `.tile[data-session-id="${idA}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'S1 menu open');
      const menuHeading = await c.eval("(document.querySelector('#popover-root .popover-heading')||{}).textContent || ''");
      assert.equal(menuHeading, 'Alpha');
      // Keyboard-style activation of another session's sidebar item does not dispatch pointerdown,
      // so the menu is still open after active session changes.
      await c.eval(`(() => { const el = document.querySelectorAll('#sidebar-context .context-item')[1]; el.click(); return true; })()`);
      await sleep(120);
      assert.equal(await c.eval("!!document.querySelector('#popover-root .popover')"), true, 'menu still open after switching active session');
      assert.equal((await sessions(c)).activeId, idB);
      await c.eval(`(() => {
        const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes('重命名'));
        if (!btn) throw new Error('rename item missing');
        btn.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog input[aria-label=\"会话名称\"]')"), 4000, 60, 'rename dialog');
      assert.equal(await c.eval("!!document.querySelector('#popover-root .popover')"), false, 'menu closed after action');
      await setValue(c, '#app-dialog input[aria-label="会话名称"]', 'Alpha Renamed');
      await clickDialogPrimary(c);
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions[0].title === 'Alpha Renamed' && data.sessions[1].title !== 'Alpha Renamed' && data.activeId === idB;
      }, 4000, 60, 'original target renamed while active stays Beta');
      assert.equal(await c.eval("!document.getElementById('app-dialog').open"), true);

      // Stale menu for a removed session must fail safely (no dialog, no crash, other session intact).
      await click(c, `.tile[data-session-id="${idA}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'S1 menu reopen');
      await c.eval("window.__staleMenuBtn = document.querySelector('#popover-root .popover button'); true");
      const beforeClose = await sessions(c);
      await c.eval(`(() => {
        const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes('关闭会话'));
        if (!btn) throw new Error('close item missing');
        btn.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog .danger-fill')"), 4000, 60, 'close confirm');
      await click(c, '#app-dialog .danger-fill');
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 1 && data.activeId === idB && !data.sessions.some((x) => x.id === beforeClose.sessions[0].id);
      }, 5000, 80, 'Alpha closed');
      await waitFor(async () => c.eval("!document.getElementById('app-dialog').open"), 4000, 60, 'close dialog dismissed');
      await c.eval("window.__staleMenuBtn.click(); true");
      await sleep(200);
      const afterStale = await sessions(c);
      assert.equal(afterStale.sessions.length, 1);
      assert.equal(afterStale.activeId, idB);
      assert.equal(await c.eval("!document.getElementById('app-dialog').open"), true, 'stale menu does not open a dialog');
      assert.equal(await c.eval("!!document.querySelector('#popover-root .popover')"), false);
      assert.equal(await c.eval('!document.contains(window.__staleMenuBtn) && !document.querySelector("#popover-root .popover")'), true, 'stale popover was detached from document');
      await waitPidDead(pidA, 8000);
      assert.equal(isPidAlive(pidB), true, 'background session still alive');
      await shot(c, 'd02-focus.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      try {
        await clearViewport(c);
      } catch {
        // ignore
      }
      await app.close();
    }
  });


  // -------------------------------------------------------------------------
  // D03 · Duplicate, rename, copy command, restart, exit, cleanup, empty state
  // -------------------------------------------------------------------------
  await test('D03: session actions duplicate/rename/copy/restart, exit cleanup, empty state and quick start', async () => {
    const root = makeTempDir('cli-deck-e2e-d03-');
    const { env } = setupTestEnvironment(root);
    const cwdA = path.join(root, 'proj-a');
    const cwdB = path.join(root, 'proj-b');
    fs.mkdirSync(cwdA, { recursive: true });
    fs.mkdirSync(cwdB, { recursive: true });
    const app = await launchElectron({
      env,
      preConfig: {
        language: 'zh',
        theme: 'light',
        defaultCwd: cwdA,
        presets: [
          { name: 'Echo 预设', command: process.execPath, args: [ECHO_CLI, 'echo', 'PRESET'] },
          { name: '失败预设', command: process.execPath, args: [ECHO_CLI, 'fail', 'FAILP'] }
        ]
      }
    });
    const c = app.cdp;
    const clipboardBefore = await c.eval("window.cliDeck.readClipboardText().catch(() => '')");
    try {
      await nav(c, 'terminals');
      const empty0 = await c.eval(`(() => ({
        emptyHidden: document.getElementById('terminal-empty').hidden,
        gridHidden: document.getElementById('terminal-grid').hidden,
        topbarButtons: document.querySelectorAll('#topbar-actions button').length,
        headVisible: getComputedStyle(document.getElementById('term-head')).display !== 'none',
        options: [...document.querySelectorAll('#terminal-home [data-cli-option]')].map((b) => ({ key: b.dataset.cliOption, label: (b.querySelector('b') || {}).textContent || b.innerText })),
        context: document.getElementById('sidebar-context').innerText
      }))()`);
      assert.equal(empty0.emptyHidden, false, 'empty state visible with no sessions');
      assert.equal(empty0.gridHidden, true);
      assert.equal(empty0.topbarButtons, 0, 'no duplicate topbar new buttons with zero sessions');
      assert.equal(empty0.headVisible, false, 'zero-session hides input target header');
      const optionKeys = empty0.options.map((o) => o.key);
      assert.deepEqual(optionKeys.filter((k) => k.startsWith('cli:')).sort(), ['cli:claude', 'cli:codex', 'cli:kimi', 'cli:opencode']);
      assert.deepEqual(optionKeys.filter((k) => k.startsWith('preset:')), ['preset:0', 'preset:1']);
      assert.ok(optionKeys.includes('custom'));
      assert.ok(empty0.context.includes('启动目录') && empty0.context.includes('proj-a'), empty0.context);

      // Selecting a saved preset only fills the draft; nothing starts or opens a duplicate dialog.
      await click(c, '#terminal-home [data-cli-option="preset:0"]');
      const presetDraft = await c.eval(`(() => ({
        command: document.querySelector('#terminal-home input[aria-label="命令"]').value,
        args: [...document.querySelectorAll('#terminal-home [data-arg-index]')].map((i) => i.value),
        name: [...document.querySelectorAll('#terminal-home input[type="text"]')].find((i) => i.getAttribute('aria-label') === '名称').value,
        cwd: [...document.querySelectorAll('#terminal-home input[type="text"]')].find((i) => i.getAttribute('aria-label') === '工作目录').value
      }))()`);
      assert.equal(presetDraft.command, process.execPath);
      assert.deepEqual(presetDraft.args, [ECHO_CLI, 'echo', 'PRESET']);
      assert.equal(presetDraft.name, 'Echo 预设');
      assert.equal(presetDraft.cwd, cwdA);
      assert.equal((await sessions(c)).sessions.length, 0, 'preset click does not auto-start');
      assert.equal(await c.eval("document.getElementById('app-dialog').open"), false, 'preset click stays inline');

      // Custom command option starts an empty draft; start a real echo session.
      await click(c, '#terminal-home [data-cli-option="custom"]');
      assert.equal(await c.eval("document.querySelector('#terminal-home input[aria-label=\"命令\"]').value"), '', 'custom draft starts empty');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'D03MAIN'],
        name: '主会话',
        cwd: cwdA,
        memory: false
      });
      await clickDialogPrimary(c);
      const s1 = await waitSessionCount(c, 1, 15000);
      const idA = s1.sessions[0].id;
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 90, 'main session READY');
      const bufA1 = (await sessions(c)).sessions[0].buffer;
      const pidA1 = Number(/PID=(\d+)/.exec(bufA1)[1]);
      assert.equal(isPidAlive(pidA1), true);
      assert.equal(s1.sessions[0].title, '主会话');

      const openMenu = async (id) => {
        await click(c, `.tile[data-session-id="${id}"] button[aria-label="会话操作"]`);
        await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'session menu');
      };
      const clickMenuItem = async (label) => {
        await c.eval(`(() => {
          const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes(${JSON.stringify(label)}));
          if (!btn) throw new Error('menu item missing: ' + ${JSON.stringify(label)});
          btn.click();
          return true;
        })()`);
        await sleep(60);
      };

      // Duplicate active session through its menu: prefilled dialog, new session appended.
      await openMenu(idA);
      await clickMenuItem('复制会话');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open"), 4000, 60, 'duplicate dialog');
      const dupDraft = await c.eval(`(() => ({
        command: document.querySelector('#app-dialog input[aria-label="命令"]').value,
        args: [...document.querySelectorAll('#app-dialog [data-arg-index]')].map((i) => i.value),
        cwd: [...document.querySelectorAll('#app-dialog input[type="text"]')].find((i) => i.getAttribute('aria-label') === '工作目录').value
      }))()`);
      assert.equal(dupDraft.command, process.execPath);
      assert.deepEqual(dupDraft.args, [ECHO_CLI, 'echo', 'D03MAIN']);
      assert.equal(dupDraft.cwd, cwdA);
      await clickDialogPrimary(c);
      const s2 = await waitSessionCount(c, 2, 15000);
      const idB = s2.sessions[1].id;
      assert.notEqual(idB, idA);
      assert.equal(s2.activeId, idB, 'duplicated session becomes active');
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 2 && data.sessions[1].buffer.includes('READY echo');
      }, 8000, 90, 'duplicate READY');
      const pidB = Number(/PID=(\d+)/.exec((await sessions(c)).sessions[1].buffer)[1]);
      assert.notEqual(pidB, pidA1);
      assert.equal(isPidAlive(pidB), true);
      const titles2 = (await sessions(c)).sessions.map((x) => x.title);
      assert.equal(new Set(titles2).size, 2, `duplicate titles disambiguated: ${titles2.join(' | ')}`);

      // Rename the duplicate (empty name rejected, trimmed value saved, UI labels update).
      await openMenu(idB);
      await clickMenuItem('重命名');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog input[aria-label=\"会话名称\"]')"), 4000, 60, 'rename dialog');
      const renamePrefill = await c.eval("document.querySelector('#app-dialog input[aria-label=\"会话名称\"]').value");
      assert.equal(renamePrefill, '主会话');
      await setValue(c, '#app-dialog input[aria-label="会话名称"]', '   ');
      await clickDialogPrimary(c);
      await waitFor(async () => c.eval("(() => { const e = document.querySelector('#app-dialog .field-error'); return !!e && !e.hidden && e.innerText.includes('请输入会话名称'); })()"), 3000, 60, 'rename empty validation');
      assert.equal(await c.eval("document.getElementById('app-dialog').open"), true, 'rename dialog stays open on empty name');
      await setValue(c, '#app-dialog input[aria-label="会话名称"]', ' 副本会话 ');
      await clickDialogPrimary(c);
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions[1].title === '副本会话' && data.sessions[0].title === '主会话';
      }, 4000, 60, 'rename applied');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 3000, 60, 'rename dialog closed');
      const renameUi = await c.eval(`(() => ({
        tileTitle: document.querySelector('.tile[data-session-id="${idB}"] .tile-title').textContent,
        ctxSelected: (document.querySelector('#sidebar-context .context-item.selected .context-item-title') || {}).textContent || '',
        inputTarget: document.getElementById('terminal-input-target').textContent
      }))()`);
      assert.equal(renameUi.tileTitle, '副本会话');
      assert.equal(renameUi.ctxSelected, '副本会话');
      assert.ok(renameUi.inputTarget.includes('副本会话'), renameUi.inputTarget);

      // Copy command uses Electron clipboard and real quoting.
      await openMenu(idB);
      await clickMenuItem('复制命令');
      await waitFor(async () => (await c.eval('window.cliDeck.readClipboardText()')).includes('D03MAIN'), 4000, 70, 'clipboard command');
      const copied = await c.eval('window.cliDeck.readClipboardText()');
      assert.ok(copied.includes(ECHO_CLI), `copied command includes echo script: ${copied}`);
      assert.ok(copied.includes(process.execPath), `copied command includes node executable: ${copied}`);
      assert.ok(copied.includes('echo') && copied.includes('D03MAIN'), copied);
      await waitFor(async () => ((await textOf(c, '#toast')) || '').includes('命令已复制'), 3000, 60, 'copy toast');

      // Restart a running source session: confirm, prefilled dialog, old session/PID replaced.
      await c.eval("document.querySelectorAll('#sidebar-context .context-item')[0].click(); true");
      await waitFor(async () => (await sessions(c)).activeId === idA, 4000, 60, 'source session active');
      await openMenu(idA);
      await clickMenuItem('重启');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog .modal-foot .primary, #app-dialog footer .primary, #app-dialog button.primary')"), 4000, 60, 'restart confirm');
      const confirmText = await textOf(c, '#app-dialog');
      assert.ok(confirmText.includes('重启会话') && confirmText.includes('确认重启'), confirmText);
      await clickDialogPrimary(c);
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog input[aria-label=\"命令\"]') && document.querySelector('#app-dialog input[aria-label=\"命令\"]').value.length > 0"), 4000, 60, 'restart dialog prefilled');
      const restartDraft = await c.eval(`(() => ({
        command: document.querySelector('#app-dialog input[aria-label="命令"]').value,
        args: [...document.querySelectorAll('#app-dialog [data-arg-index]')].map((i) => i.value),
        text: document.getElementById('app-dialog').innerText
      }))()`);
      assert.equal(restartDraft.command, process.execPath);
      assert.deepEqual(restartDraft.args, [ECHO_CLI, 'echo', 'D03MAIN']);
      assert.ok(restartDraft.text.includes('按历史配置新建会话') && restartDraft.text.includes('重新启动会新建会话'), restartDraft.text);
      await clickDialogPrimary(c);
      const s3 = await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 2 && !data.sessions.some((x) => x.id === idA) && data.sessions.some((x) => x.id === idB) ? data : null;
      }, 8000, 80, 'old session replaced');
      const restarted = s3.sessions.find((x) => x.id !== idB);
      const idC = restarted.id;
      await waitFor(async () => {
        const data = await sessions(c);
        const r = data.sessions.find((x) => x.id === idC);
        return r && r.buffer.includes('READY echo');
      }, 8000, 90, 'restarted READY');
      const restartedSnap = (await sessions(c)).sessions.find((x) => x.id === idC);
      const pidC = Number(/PID=(\d+)/.exec(restartedSnap.buffer)[1]);
      assert.notEqual(pidC, pidA1);
      await waitPidDead(pidA1, 8000);
      assert.equal(isPidAlive(pidC), true);
      assert.equal(restartedSnap.title, '主会话');
      await waitFor(async () => ((await textOf(c, '#toast')) || '').includes('已启动新会话'), 3000, 60, 'restart toast');

      // Exit restarted session via real input (`quit`). Exited input must not reach PTY.
      await c.eval(`document.querySelectorAll('#sidebar-context .context-item')[1].click(); true`);
      await waitFor(async () => (await sessions(c)).activeId === idC, 4000, 60, 'restarted active');
      await typeInTerminal(c, 'quit');
      await waitFor(async () => {
        const data = await sessions(c);
        const r = data.sessions.find((x) => x.id === idC);
        return r && r.exited === true;
      }, 8000, 80, 'session exited');
      const exitedSnap = (await sessions(c)).sessions.find((x) => x.id === idC);
      assert.equal(exitedSnap.exitCode, 0);
      assert.ok(exitedSnap.buffer.includes('BYE'), exitedSnap.buffer.slice(-200));
      await waitFor(async () => c.eval(`(() => { const bar = document.querySelector('.tile[data-session-id="${idC}"] .tile-exitbar'); return !!bar && bar.innerText.includes('已退出') && bar.innerText.includes('退出码 0'); })()`), 4000, 60, 'exit bar');
      const exitedUi = await c.eval(`(() => {
        const tile = document.querySelector('.tile[data-session-id="${idC}"]');
        const helper = tile.querySelector('.xterm-helper-textarea');
        return {
          disabledStdin: window.cliDeckUI.getState().sessions.get('${idC}').term.options.disableStdin === true,
          restartBtn: !!tile.querySelector('.tile-exitbar .restart-mini'),
          exitText: tile.querySelector('.tile-exitbar').innerText
        };
      })()`);
      assert.equal(exitedUi.disabledStdin, true, 'xterm stdin disabled after exit');
      assert.equal(exitedUi.restartBtn, true, 'restart button shown on exit bar');
      assert.ok(exitedUi.exitText.includes('已停止输入'), exitedUi.exitText);
      await typeInTerminal(c, 'must-not-send-after-exit');
      await pressKey(c, 'Enter');
      await sleep(350);
      const afterTypingExited = (await sessions(c)).sessions.find((x) => x.id === idC);
      assert.equal(afterTypingExited.buffer.includes('ECHO D03MAIN "must-not-send-after-exit'), false, 'no PTY input after exit');
      assert.equal(isPidAlive(pidC), false);
      assert.equal(await c.eval(`window.cliDeckUI.getState().sessions.get('${idC}').exited`), true);

      // Cleanup exited sessions removes only exited ones.
      await click(c, '#sidebar-context .context-action');
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 1 && data.sessions[0].id === idB && data.activeId === idB;
      }, 5000, 70, 'cleanup exited');
      assert.ok(((await textOf(c, '#toast')) || '').includes('已清理 1 个已退出会话'), await textOf(c, '#toast'));

      // Exit remaining session, then restart it from the exit bar mini action.
      await typeInTerminal(c, 'quit');
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 1 && data.sessions[0].exited === true;
      }, 8000, 80, 'remaining session exited');
      assert.equal(readPidMarker(env.FAKE_CLI_STATE, 'nonexistent.pid'), null);
      await waitFor(async () => c.eval(`!!document.querySelector('.tile[data-session-id="${idB}"] .tile-exitbar .restart-mini')`), 4000, 60, 'exit bar restart');
      await click(c, `.tile[data-session-id="${idB}"] .tile-exitbar .restart-mini`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog input[aria-label=\"命令\"]')"), 4000, 60, 'exited restart dialog');
      await clickDialogPrimary(c);
      const s4 = await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 1 && data.sessions[0].id !== idB && data.sessions[0].buffer.includes('READY echo') ? data : null;
      }, 8000, 90, 'exited session restarted');
      const idD = s4.sessions[0].id;
      const pidD = Number(/PID=(\d+)/.exec(s4.sessions[0].buffer)[1]);
      await waitPidDead(pidB, 8000);
      assert.equal(isPidAlive(pidD), true);
      assert.equal(s4.sessions[0].exited, false);
      assert.equal(s4.sessions[0].title, '副本会话');

      // Close last running session (confirm dialog) → empty state + quick start available.
      await openMenu(idD);
      await clickMenuItem('关闭会话');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog .danger-fill')"), 4000, 60, 'close confirm');
      const closeDialogText = await textOf(c, '#app-dialog');
      assert.ok(closeDialogText.includes('关闭会话') && closeDialogText.includes('确认关闭'), closeDialogText);
      await c.eval("document.querySelector('#app-dialog .danger-fill').click(); true");
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 0 && data.activeId === null;
      }, 5000, 70, 'last session closed');
      await waitPidDead(pidD, 8000);
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 3000, 60, 'close dialog closed');
      const emptyFinal = await c.eval(`(() => ({
        emptyHidden: document.getElementById('terminal-empty').hidden,
        gridHidden: document.getElementById('terminal-grid').hidden,
        tiles: document.querySelectorAll('#terminal-grid .tile').length,
        options: [...document.querySelectorAll('#terminal-home [data-cli-option]')].map((b) => b.dataset.cliOption),
        contextText: document.getElementById('sidebar-context').innerText,
        topbarButtons: document.querySelectorAll('#topbar-actions button').length,
        draftCwd: window.cliDeckUI.getTerminalDraft().cwd,
        startBtn: !!document.querySelector('#terminal-home [data-term-start]'),
        orchestrateBtn: !!document.querySelector('#terminal-home [data-term-orchestrate]')
      }))()`);
      assert.equal(emptyFinal.emptyHidden, false, 'empty state restored');
      assert.equal(emptyFinal.gridHidden, true);
      assert.equal(emptyFinal.tiles, 0);
      assert.ok(emptyFinal.options.includes('cli:codex') && emptyFinal.options.includes('preset:0') && emptyFinal.options.includes('custom'), 'CLI options available again');
      assert.ok(emptyFinal.contextText.includes('启动目录') && emptyFinal.contextText.includes('proj-a'), emptyFinal.contextText);
      assert.equal(emptyFinal.topbarButtons, 0, 'duplicate topbar new button hidden again');
      assert.equal(emptyFinal.draftCwd, cwdA, 'empty draft resets to settings default without modifying it');
      assert.equal(emptyFinal.startBtn, true, 'single primary start action present');
      assert.equal(emptyFinal.orchestrateBtn, true, 'secondary orchestration entry present');
      // Selecting a saved preset from the empty state fills the draft only.
      await click(c, '#terminal-home [data-cli-option="preset:0"]');
      assert.equal(await c.eval("document.querySelector('#terminal-home input[aria-label=\"命令\"]').value"), process.execPath);
      assert.equal(await c.eval("document.getElementById('app-dialog').open"), false, 'empty-state preset stays inline');
      assert.equal((await sessions(c)).sessions.length, 0, 'no auto-start from empty preset');
      const cfgAfter = await c.eval('window.cliDeck.getConfig()');
      assert.equal(cfgAfter.defaultCwd, cwdA, 'terminal selection never rewrites global default directory');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      try {
        if (typeof clipboardBefore === 'string') {
          await Promise.race([c.eval(`window.cliDeck.writeClipboardText(${JSON.stringify(clipboardBefore)})`), sleep(800)]);
        }
      } catch {
        // ignore
      }
      await app.close();
    }
  });


  // -------------------------------------------------------------------------
  // D04 · Memory-off session produces nothing; global raw-log off keeps summary
  // -------------------------------------------------------------------------
  await test('D04: memory-off session writes nothing; global raw log off keeps header-only log, summary and project memory', async () => {
    const root = makeTempDir('cli-deck-e2e-d04-');
    const { env } = setupTestEnvironment(root);
    const cwdProj = path.join(root, 'project-d04');
    fs.mkdirSync(cwdProj, { recursive: true });
    const userData = makeTempDir('cli-deck-e2e-d04-userdata-');
    const memoryRoot = path.join(userData, 'memory');
    const memoryArtifacts = () => {
      const out = [];
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const abs = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(abs);
          else out.push(abs);
        }
      };
      for (const sub of ['sessions', 'projects']) {
        const base = path.join(memoryRoot, sub);
        if (fs.existsSync(base)) walk(base);
      }
      return out;
    };
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: cwdProj, presets: [] }
    });
    const c = app.cdp;
    const clipboardBefore = await c.eval("window.cliDeck.readClipboardText().catch(() => '')");
    try {
      await nav(c, 'terminals');
      // Part 1: per-session memory off via the real dialog checkbox.
      await openNewSessionDialog(c);
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'MEMOFF'],
        name: 'NoMem',
        cwd: cwdProj,
        memory: false
      });
      await clickDialogPrimary(c);
      const off1 = await waitSessionCount(c, 1, 15000);
      const idOff1 = off1.sessions[0].id;
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 90, 'memory-off session READY');
      assert.equal(off1.sessions[0].memoryEnabled, false);
      const badge = await c.eval(`(() => { const b = document.querySelector('.tile[data-session-id="${idOff1}"] .tile-memory-off'); return { hidden: b.hidden, text: b.textContent }; })()`);
      assert.equal(badge.hidden, false, 'memory-off badge visible');
      assert.equal(badge.text, '未记录');

      // Copy command works and uses the isolated clipboard.
      await click(c, `.tile[data-session-id="${idOff1}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'menu open');
      await c.eval(`(() => { const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes('复制命令')); btn.click(); return true; })()`);
      await waitFor(async () => (await c.eval('window.cliDeck.readClipboardText()')).includes('MEMOFF'), 4000, 70, 'copied command');
      assert.ok((await c.eval('window.cliDeck.readClipboardText()')).includes(ECHO_CLI));

      await typeInTerminal(c, 'secret-off-token');
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('ECHO MEMOFF "secret-off-token'), 5000, 80, 'memory-off echo');
      await typeInTerminal(c, 'quit');
      await waitFor(async () => (await sessions(c)).sessions[0].exited === true, 8000, 80, 'memory-off exited');
      await sleep(700);
      assert.deepEqual(memoryArtifacts(), [], 'memory-off session created no log/meta/project file');
      const listOff = await c.eval('window.cliDeck.listProjectMemories()');
      assert.deepEqual(listOff, [], 'memory list stays empty for memory-off session');
      const projectOff = await c.eval(`window.cliDeck.getProjectMemory(${JSON.stringify(cwdProj)})`);
      assert.ok(!projectOff || projectOff.sessionCount === 0, `memory-off project untouched: ${JSON.stringify(projectOff)}`);

      // Restart from exit bar keeps memory off and still writes nothing.
      await c.eval(`document.querySelector('.tile[data-session-id="${idOff1}"] .tile-exitbar .restart-mini').click(); true`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog input[aria-label=\"命令\"]')"), 4000, 60, 'memory-off restart dialog');
      const offCheckbox = await c.eval(`(() => {
        const label = [...document.querySelectorAll('#app-dialog label.check-row')].find((l) => /记忆|memory/i.test(l.innerText));
        return label ? label.querySelector('input[type="checkbox"]').checked : null;
      })()`);
      assert.equal(offCheckbox, false, 'restart preserves memory-off checkbox');
      await clickDialogPrimary(c);
      const off2 = await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 1 && data.sessions[0].id !== idOff1 && data.sessions[0].buffer.includes('READY echo') ? data : null;
      }, 12000, 90, 'memory-off restarted');
      const idOff2 = off2.sessions[0].id;
      assert.equal(off2.sessions[0].memoryEnabled, false);
      await typeInTerminal(c, 'secret-off-restart');
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('ECHO MEMOFF "secret-off-restart'), 5000, 80, 'memory-off restarted echo');
      await typeInTerminal(c, 'quit');
      await waitFor(async () => (await sessions(c)).sessions[0].exited === true, 8000, 80, 'memory-off restarted exited');
      await sleep(700);
      assert.deepEqual(memoryArtifacts(), [], 'restarted memory-off session still wrote nothing');
      assert.deepEqual(await c.eval('window.cliDeck.listProjectMemories()'), []);
      assert.equal(fs.existsSync(path.join(memoryRoot, 'sessions')), false, 'no sessions directory created at all');
      assert.equal(fs.existsSync(path.join(memoryRoot, 'projects')), false, 'no projects directory created at all');

      // Part 2: turn global raw logging off through the Settings dialog.
      await click(c, '#settings-button');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && document.getElementById('app-dialog').innerText.includes('记录原始日志')"), 4000, 60, 'settings dialog');
      const rawChecked = await c.eval(`(() => {
        const label = [...document.querySelectorAll('#app-dialog label.check-row')].find((l) => l.innerText.includes('记录原始日志'));
        if (!label) throw new Error('raw logs checkbox missing');
        const cb = label.querySelector('input[type="checkbox"]');
        if (cb.checked) cb.click();
        return cb.checked;
      })()`);
      assert.equal(rawChecked, false, 'raw logs unchecked in settings');
      await clickDialogPrimary(c);
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 5000, 60, 'settings saved and closed');
      await waitFor(async () => ((await textOf(c, '#toast')) || '').includes('设置已保存'), 3000, 60, 'settings saved toast');
      const savedCfg = await c.eval('window.cliDeck.getConfig()');
      assert.equal(savedCfg.memory.rawLogsEnabled, false, 'rawLogsEnabled persisted false');
      assert.equal(await c.eval('window.cliDeckUI.getState().memoryCfg.rawLogsEnabled'), false);

      // New session dialog warning follows the memory checkbox; appended session inherits memory off.
      await openNewSessionDialog(c);
      const noteState = async () =>
        c.eval(`(() => {
          const root = document.querySelector('#app-dialog').open ? '#app-dialog' : '#terminal-home';
          const scope = document.querySelector(root);
          const notice = scope ? [...scope.querySelectorAll('.notice.warn')].find((n) => n.innerText.includes('全局原始日志已关闭')) : null;
          return notice ? !notice.hidden : null;
        })()`);
      const memToggle = async (want) =>
        c.eval(`(() => {
          const root = document.querySelector('#app-dialog').open ? '#app-dialog' : '#terminal-home';
          const scope = document.querySelector(root);
          const label = scope && [...scope.querySelectorAll('label.check-row')].find((l) => /记忆|memory/i.test(l.innerText));
          const cb = label.querySelector('input[type="checkbox"]');
          const want = ${want ? 'true' : 'false'};
          if (cb.checked !== want) cb.click();
          return cb.checked;
        })()`);
      assert.equal(await memToggle(true), true, 'append draft can turn memory on explicitly');
      await waitFor(async () => (await noteState()) === true, 3000, 60, 'raw-log-off warning visible');
      await memToggle(false);
      await waitFor(async () => (await noteState()) === false, 3000, 60, 'warning hidden when memory off');
      await memToggle(true);
      await waitFor(async () => (await noteState()) === true, 3000, 60, 'warning visible again when memory on');
      await shot(c, 'd04-rawlogs-warning.png');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'RAWOFF'],
        name: 'RawOff',
        cwd: cwdProj,
        memory: true
      });
      await clickDialogPrimary(c);
      const rawSnap = await waitFor(async () => {
        const data = await sessions(c);
        const created = data.sessions.find((x) => x.id !== idOff2 && x.id !== idOff1);
        return created && created.buffer.includes('READY echo') && data.activeId === created.id ? created : null;
      }, 12000, 90, 'raw-off session ready');
      const idRaw = rawSnap.id;
      await typeInTerminal(c, 'tok-rawoff-unique');
      await waitFor(async () => ((await sessions(c)).sessions.find((x) => x.id === idRaw) || {}).buffer?.includes('ECHO RAWOFF "tok-rawoff-unique'), 5000, 80, 'raw-off echo');
      await typeInTerminal(c, 'quit');
      await waitFor(async () => ((await sessions(c)).sessions.find((x) => x.id === idRaw) || {}).exited === true, 8000, 80, 'raw-off exited');

      // Wait until summary + project memory are written and log flushed past [exit].
      const findSessionFiles = () => {
        const sessionsRoot = path.join(memoryRoot, 'sessions');
        if (!fs.existsSync(sessionsRoot)) return { logPath: null, metaPath: null };
        for (const day of fs.readdirSync(sessionsRoot)) {
          const dir = path.join(sessionsRoot, day);
          if (!fs.statSync(dir).isDirectory()) continue;
          const logPath = path.join(dir, `${idRaw}.log`);
          const metaPath = path.join(dir, `${idRaw}.json`);
          if (fs.existsSync(logPath) || fs.existsSync(metaPath)) {
            return { logPath: fs.existsSync(logPath) ? logPath : null, metaPath: fs.existsSync(metaPath) ? metaPath : null };
          }
        }
        return { logPath: null, metaPath: null };
      };
      await waitFor(() => {
        const { logPath, metaPath } = findSessionFiles();
        if (!logPath || !metaPath) return false;
        const log = fs.readFileSync(logPath, 'utf8');
        return log.includes('[exit]') && log.includes('ended:');
      }, 8000, 100, 'raw-off session finalized');
      await sleep(250);
      const { logPath, metaPath } = findSessionFiles();
      const logText = fs.readFileSync(logPath, 'utf8');
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      assert.ok(logText.includes('rawLogsEnabled: false'), 'log header records rawLogsEnabled false');
      assert.ok(logText.includes('[raw logging disabled]'), 'log marks raw logging disabled');
      assert.ok(logText.includes('[exit]') && logText.includes('code: 0'), 'log still records exit metadata');
      assert.equal(logText.includes('tok-rawoff-unique'), false, 'raw input text withheld from log');
      assert.equal(logText.includes('READY echo'), false, 'raw output withheld from log');
      assert.equal(logText.includes('ECHO RAWOFF'), false, 'raw process output withheld from log');
      assert.equal(meta.id, idRaw);
      assert.ok(meta.title.startsWith('RawOff') && meta.title.includes('project-d04'), `meta title: ${meta.title}`);
      assert.equal(meta.status, 'succeeded');
      assert.equal(meta.exitCode, 0);
      assert.equal(meta.rawLogsEnabled, false);
      assert.equal(meta.rawLogTruncated, false);
      assert.ok(meta.commandLine.includes('RAWOFF'), meta.commandLine);
      assert.ok(meta.cwd.toLowerCase().endsWith('project-d04'), meta.cwd);
      assert.ok(Array.isArray(meta.recentOutputLines) && meta.recentOutputLines.length > 0, 'summary keeps recent output metadata');
      assert.ok(meta.recentOutputLines.some((line) => line.includes('READY echo') || line.includes('ECHO RAWOFF')), JSON.stringify(meta.recentOutputLines));
      assert.ok(Array.isArray(meta.userCommands) && meta.userCommands.some((cmd) => cmd.includes('tok-rawoff-unique')), JSON.stringify(meta.userCommands));

      const projectFiles = fs.existsSync(path.join(memoryRoot, 'projects'))
        ? fs.readdirSync(path.join(memoryRoot, 'projects')).filter((name) => name.endsWith('.json'))
        : [];
      assert.equal(projectFiles.length, 1, `project memory file count: ${projectFiles.join(', ')}`);
      const projectFile = JSON.parse(fs.readFileSync(path.join(memoryRoot, 'projects', projectFiles[0]), 'utf8'));
      assert.equal(projectFile.sessionCount, 1);
      assert.ok(projectFile.recentSessions.some((item) => item.id === idRaw && String(item.title).startsWith('RawOff')));
      const projectApi = await c.eval(`window.cliDeck.getProjectMemory(${JSON.stringify(cwdProj)})`);
      assert.ok(projectApi && projectApi.sessionCount === 1, JSON.stringify(projectApi));
      assert.equal(projectApi.recentSessions.some((item) => item.id === idRaw && String(item.title).startsWith('RawOff')), true);
      const listed = await c.eval('window.cliDeck.listProjectMemories()');
      assert.equal(listed.length, 1);
      assert.equal(listed[0].cwd.toLowerCase().endsWith('project-d04'), true);

      // Memory view still shows the summary record for the raw-log-off session.
      await nav(c, 'memory');
      await waitText(c, '#view-memory', 'RawOff');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      try {
        if (typeof clipboardBefore === 'string') {
          await Promise.race([c.eval(`window.cliDeck.writeClipboardText(${JSON.stringify(clipboardBefore)})`), sleep(800)]);
        }
      } catch {
        // ignore
      }
      await app.close();
    }
  });


  // -------------------------------------------------------------------------
  // D05 · Memory restart with spaces/CJK exe + tricky argv, legacy + missing cwd
  // -------------------------------------------------------------------------
  await test('D05: memory restart preserves exact argv for spaced/CJK executable; legacy fallback and missing cwd require manual review', async () => {
    const root = makeTempDir('cli-deck-e2e-d05-');
    const { env, stateDir } = setupTestEnvironment(root);
    const reportPath = path.join(stateDir, 'argv-report.jsonl');
    const appEnv = { ...env, FAKE_CLI_ARGV_REPORT: reportPath };
    const readReport = () => {
      if (!fs.existsSync(reportPath)) return [];
      return fs
        .readFileSync(reportPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    };

    // Executable path contains spaces and Chinese characters (hardlink, copy fallback).
    const binDir = path.join(root, '工具 目录', 'bin 目录');
    fs.mkdirSync(binDir, { recursive: true });
    const linkedExe = path.join(binDir, 'node 回显工具.exe');
    try {
      fs.linkSync(process.execPath, linkedExe);
    } catch {
      fs.copyFileSync(process.execPath, linkedExe);
    }
    const projectRoot = path.join(root, '项目 空间', 'repo 五');
    fs.mkdirSync(projectRoot, { recursive: true });
    const newCwd = path.join(root, '重开 目录', 'fallback cwd');
    fs.mkdirSync(newCwd, { recursive: true });

    const specialArgs = ['', '中文 空格', '"nested quotes"', "it's", 'trail\\', '  lead-trail  '];
    const expectedFullArgs = [ECHO_CLI, 'echo', 'D05', ...specialArgs];
    const expectedReportArgv = ['echo', 'D05', ...specialArgs];

    const userData = makeTempDir('cli-deck-e2e-d05-userdata-');
    const memoryRoot = path.join(userData, 'memory');
    const findMeta = (id) => {
      const sessionsRoot = path.join(memoryRoot, 'sessions');
      if (!fs.existsSync(sessionsRoot)) return null;
      for (const day of fs.readdirSync(sessionsRoot)) {
        const dir = path.join(sessionsRoot, day);
        if (!fs.statSync(dir).isDirectory()) continue;
        const candidate = path.join(dir, `${id}.json`);
        if (fs.existsSync(candidate)) return candidate;
      }
      return null;
    };

    const app = await launchElectron({
      userData,
      env: appEnv,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: projectRoot, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await openNewSessionDialog(c);
      await fillSessionDialog(c, {
        command: linkedExe,
        args: expectedFullArgs,
        name: '特殊参数',
        cwd: projectRoot,
        memory: true
      });
      await clickDialogPrimary(c);
      const first = await waitSessionCount(c, 1, 15000);
      const idSource = first.sessions[0].id;
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 12000, 100, 'source READY');
      const sourceSnap = (await sessions(c)).sessions[0];
      assert.equal(sourceSnap.command, linkedExe, 'source command stored');
      assert.deepEqual(sourceSnap.args, expectedFullArgs, 'source session keeps exact args including empty and quotes');
      const sourceReport = await waitFor(() => (readReport().length >= 1 ? readReport()[0] : null), 5000, 80, 'source argv report');
      assert.deepEqual(sourceReport.argv, expectedReportArgv, `source actual argv: ${JSON.stringify(sourceReport.argv)}`);
      assert.equal(sourceReport.cwd.toLowerCase(), projectRoot.toLowerCase());
      assert.equal(sourceReport.execPath.toLowerCase(), linkedExe.toLowerCase(), `child execPath ${sourceReport.execPath} vs ${linkedExe}`);

      await typeInTerminal(c, 'quit');
      await waitFor(async () => (await sessions(c)).sessions[0].exited === true, 8000, 80, 'source exited');
      await waitFor(async () => {
        const mem = await c.eval(`window.cliDeck.getProjectMemory(${JSON.stringify(projectRoot)})`);
        return mem && mem.sessionCount === 1 && mem.recentSessions.length === 1 ? mem : null;
      }, 8000, 100, 'project memory source record');
      await waitFor(() => Boolean(findMeta(idSource)), 5000, 100, 'source meta written');

      // Structured restart from the memory view.
      await nav(c, 'memory');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-restart-btn').length >= 1 && document.getElementById('view-memory').innerText.includes('特殊参数')"), 8000, 100, 'memory row for source');
      const sessionsBeforeDialog = (await sessions(c)).sessions.length;
      const reportBeforeDialog = readReport().length;
      await click(c, '#view-memory .memory-restart-btn');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog input[aria-label=\"命令\"]')"), 5000, 60, 'structured restart dialog');
      const draft = await c.eval(`(() => {
        const inputs = [...document.querySelectorAll('#app-dialog input[type="text"]')];
        const byLabel = (label) => { const el = inputs.find((i) => i.getAttribute('aria-label') === label); return el ? el.value : null; };
        const memLabel = [...document.querySelectorAll('#app-dialog label.check-row')].find((l) => /记忆|memory/i.test(l.innerText));
        return {
          command: byLabel('命令'),
          args: [...document.querySelectorAll('#app-dialog [data-arg-index]')].map((i) => i.value),
          name: byLabel('名称'),
          cwd: byLabel('工作目录'),
          memoryChecked: memLabel ? memLabel.querySelector('input[type="checkbox"]').checked : null,
          text: document.getElementById('app-dialog').innerText,
          legacy: !!document.querySelector('#app-dialog textarea')
        };
      })()`);
      assert.equal(draft.legacy, false, 'structured record opens structured dialog');
      assert.equal(draft.command, linkedExe);
      assert.deepEqual(draft.args, expectedFullArgs, 'prefilled args preserve empty arg, spaces, Chinese, nested quotes');
      assert.ok(String(draft.name).includes('特殊参数'), draft.name);
      assert.equal(draft.cwd, projectRoot);
      assert.equal(draft.memoryChecked, true);
      assert.ok(draft.text.includes('重新启动会新建会话'), draft.text);
      await sleep(350);
      assert.equal((await sessions(c)).sessions.length, sessionsBeforeDialog, 'structured restart does not auto-start');
      assert.equal(readReport().length, reportBeforeDialog, 'no child process spawned before submit');
      await clickDialogPrimary(c);
      const reportAfter = await waitFor(() => (readReport().length > reportBeforeDialog ? readReport() : null), 10000, 90, 'restart child argv report');
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === sessionsBeforeDialog + 1 && data.sessions.some((x) => x.id !== idSource && x.buffer.includes('READY echo')) ? data : null;
      }, 12000, 100, 'structured restarted READY');
      const afterStart = await sessions(c);
      const restarted = afterStart.sessions.find((x) => x.id !== idSource);
      assert.equal(afterStart.activeId, restarted.id);
      assert.equal(restarted.command, linkedExe);
      assert.deepEqual(restarted.args, expectedFullArgs, 'restarted UI session keeps exact args');
      assert.equal(restarted.cwd, projectRoot);
      assert.equal(restarted.memoryEnabled, true);
      const restartReport = reportAfter[reportBeforeDialog];
      assert.deepEqual(restartReport.argv, expectedReportArgv, `restarted actual argv: ${JSON.stringify(restartReport.argv)}`);
      assert.equal(restartReport.execPath.toLowerCase(), linkedExe.toLowerCase(), `restarted execPath ${restartReport.execPath}`);
      assert.equal(restartReport.cwd.toLowerCase(), projectRoot.toLowerCase());
      // The visible READY line reflects the same argument array (soft wraps removed).
      const visibleReady = restarted.buffer.replace(/\n/g, '');
      assert.ok(visibleReady.includes('ARGV=[""') && visibleReady.includes('nested quotes') && visibleReady.includes('lead-trail'), `READY ARGV output: ${visibleReady.slice(0, 500)}`);
      const idRestarted = restarted.id;
      await typeInTerminal(c, 'quit');
      await waitFor(async () => {
        const data = await sessions(c);
        const r = data.sessions.find((x) => x.id === idRestarted);
        return r && r.exited === true;
      }, 8000, 80, 'restarted session exited');
      await waitFor(async () => {
        const mem = await c.eval(`window.cliDeck.getProjectMemory(${JSON.stringify(projectRoot)})`);
        return mem && mem.sessionCount >= 2 && mem.recentSessions.length >= 2;
      }, 8000, 100, 'second project memory record');
      const metaPathRestarted = await waitFor(() => findMeta(idRestarted), 5000, 100, 'restarted meta exists');
      await sleep(200);
      // Move the session summary (meta json) out of memory storage → legacy record.
      fs.renameSync(metaPathRestarted, path.join(root, 'moved-meta.json'));
      // Move the original project directory away → missing cwd on legacy restart.
      const movedProject = `${projectRoot}-moved`;
      await waitFor(() => {
        try {
          fs.renameSync(projectRoot, movedProject);
          return true;
        } catch {
          return false;
        }
      }, 6000, 120, 'project directory moved away');

      await nav(c, 'memory');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-restart-btn').length >= 2"), 8000, 100, 'two memory rows');
      const sessionsBeforeLegacy = (await sessions(c)).sessions.length;
      const reportBeforeLegacy = readReport().length;
      await click(c, '#view-memory .memory-restart-btn');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog textarea[aria-label=\"旧命令\"]')"), 5000, 60, 'legacy restart dialog');
      const legacy = await c.eval(`(() => {
        const ta = document.querySelector('#app-dialog textarea[aria-label="旧命令"]');
        const label = [...document.querySelectorAll('#app-dialog label.check-row')].find((l) => l.innerText.includes('我已核对命令与参数'));
        const cwdInput = [...document.querySelectorAll('#app-dialog input[type="text"]')].find((i) => i.getAttribute('aria-label') === '工作目录');
        const startBtn = document.querySelector('#app-dialog button.primary');
        return {
          commandLine: ta ? ta.value : '',
          reviewed: label ? label.querySelector('input[type="checkbox"]').checked : null,
          cwd: cwdInput ? cwdInput.value : null,
          startDisabled: startBtn ? startBtn.disabled : null,
          text: document.getElementById('app-dialog').innerText
        };
      })()`);
      assert.ok(legacy.commandLine.includes('echo') && legacy.commandLine.includes(ECHO_CLI), `legacy command line: ${legacy.commandLine}`);
      assert.ok(legacy.text.includes('参数边界无法确认'), legacy.text);
      assert.ok(legacy.text.includes('原工作目录已不存在'), legacy.text);
      assert.equal(legacy.reviewed, false, 'legacy manual review checkbox starts unchecked');
      assert.equal(legacy.startDisabled, true, 'legacy start disabled before review and cwd fix');
      assert.equal(legacy.cwd, projectRoot);
      await shot(c, 'd05-legacy-dialog.png');
      // Clicking disabled start must not start anything; wait 300ms.
      await c.eval("const b = document.querySelector('#app-dialog button.primary'); if (b) b.click(); true");
      await sleep(300);
      assert.equal((await sessions(c)).sessions.length, sessionsBeforeLegacy, 'disabled legacy start does not auto-start');
      assert.equal(readReport().length, reportBeforeLegacy, 'no process spawned by disabled legacy start');
      // Review checkbox alone is not enough while cwd is missing.
      await c.eval(`(() => {
        const label = [...document.querySelectorAll('#app-dialog label.check-row')].find((l) => l.innerText.includes('我已核对命令与参数'));
        const cb = label.querySelector('input[type="checkbox"]');
        if (!cb.checked) cb.click();
        return cb.checked;
      })()`);
      await sleep(120);
      assert.equal(await c.eval("document.querySelector('#app-dialog button.primary').disabled"), true, 'start stays disabled with missing cwd after review');
      assert.equal((await sessions(c)).sessions.length, sessionsBeforeLegacy, 'still not auto-started');
      // Change cwd to an existing directory → warning clears, start becomes enabled, still no auto-start.
      await setValue(c, '#app-dialog input[aria-label="工作目录"]', newCwd);
      await waitFor(async () => c.eval("(() => { const n = [...document.querySelectorAll('#app-dialog .notice.warn')].find((x) => x.innerText.includes('原工作目录已不存在')); const b = document.querySelector('#app-dialog button.primary'); return (!n || n.hidden) && b && !b.disabled; })()"), 4000, 60, 'cwd changed start enabled');
      await sleep(300);
      assert.equal((await sessions(c)).sessions.length, sessionsBeforeLegacy, 'enabled legacy start waits for submit');
      assert.equal(readReport().length, reportBeforeLegacy, 'no process spawned before legacy submit');
      await clickDialogPrimary(c);
      const legacyReportAfter = await waitFor(() => (readReport().length > reportBeforeLegacy ? readReport() : null), 10000, 90, 'legacy child argv report');
      const legacyData = await waitFor(async () => {
        const data = await sessions(c);
        const created = data.sessions.find((x) => x.id !== idSource && x.id !== idRestarted);
        return created && created.buffer.includes('READY echo') ? { data, created } : null;
      }, 12000, 100, 'legacy session READY');
      assert.equal(legacyData.data.activeId, legacyData.created.id);
      assert.equal(legacyData.created.structured, false, 'legacy session launched through legacy command line');
      assert.equal(legacyData.created.cwd, newCwd);
      const legacyReport = legacyReportAfter[reportBeforeLegacy];
      assert.equal(legacyReport.argv[0], 'echo', JSON.stringify(legacyReport.argv));
      assert.equal(legacyReport.cwd.toLowerCase(), newCwd.toLowerCase());
      await typeInTerminal(c, 'quit');
      await waitFor(async () => {
        const data = await sessions(c);
        const r = data.sessions.find((x) => x.id === legacyData.created.id);
        return r && r.exited === true;
      }, 8000, 80, 'legacy session exited');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

// -------------------------------------------------------------------------
  // D06 · Multi-project memory history, filters, export, delete, cleanup, isolation
  // -------------------------------------------------------------------------
  await test('D06: multi-project memory history, >20 cap, stopped/failed filters, export, delete modes, cleanup logs, wrong combo rejected', async () => {
    const root = makeTempDir('cli-deck-e2e-d06-');
    const { env } = setupTestEnvironment(root);
    const projA = path.join(root, 'proj-d06-a');
    const projB = path.join(root, 'proj-d06-b');
    const projC = path.join(root, 'proj-d06-c');
    for (const dir of [projA, projB, projC]) fs.mkdirSync(dir, { recursive: true });
    const userData = makeTempDir('cli-deck-e2e-d06-userdata-');
    const memoryRoot = path.join(userData, 'memory');
    const fixtureConfig = {
      rawLogsEnabled: true,
      maxLogBytes: 20 * 1024 * 1024,
      rawLogRetentionDays: 30,
      failedRawLogRetentionDays: 60
    };
    const memSvc = createMemoryService({
      getMemoryRoot: () => memoryRoot,
      getMemoryConfig: () => fixtureConfig
    });
    const recordFixture = async (opts) => {
      const recorder = memSvc.createSessionRecorder({
        id: opts.id,
        title: opts.title,
        command: opts.command,
        args: opts.args || [],
        cwd: opts.cwd,
        structured: true
      });
      const stream = recorder.writeStream;
      const closed = stream.closed
        ? Promise.resolve()
        : new Promise((resolve) => {
            stream.once('close', resolve);
            stream.once('error', resolve);
          });
      memSvc.recordInput(recorder, opts.input || 'status\r');
      memSvc.recordOutput(recorder, opts.output || 'ok\n');
      memSvc.finalizeSessionRecorder(recorder, opts.exitCode === undefined ? 0 : opts.exitCode, opts.signal || null);
      await Promise.race([closed, sleep(3000)]);
      if (opts.expireDays) {
        const meta = JSON.parse(fs.readFileSync(recorder.metaPath, 'utf8'));
        meta.endTime = new Date(Date.now() - opts.expireDays * 24 * 60 * 60 * 1000).toISOString();
        fs.writeFileSync(recorder.metaPath, JSON.stringify(meta, null, 2), 'utf8');
      }
      return { id: opts.id, logPath: recorder.logPath, metaPath: recorder.metaPath };
    };

    const fixturesA = [];
    for (let i = 0; i < 22; i += 1) {
      const id = `d06-a-${String(i).padStart(2, '0')}`;
      const base = {
        id,
        title: `A Sess ${i}`,
        command: i % 2 === 0 ? 'codex' : 'claude',
        args: [],
        cwd: projA,
        exitCode: 0,
        output: `succeeded output ${i}\n`
      };
      if (i === 19) {
        base.title = 'A Build Fail 19';
        base.command = 'claude';
        base.exitCode = 1;
        base.output = 'FATAL: build failed during compile\n';
      } else if (i === 20) {
        base.title = 'A Timeout 20';
        base.command = 'codex';
        base.exitCode = 1;
        base.output = 'Error: request timed out while contacting registry\n';
      } else if (i === 21) {
        base.title = 'A Stopped 21';
        base.command = 'claude';
        base.exitCode = 0;
        base.signal = 'SIGTERM';
        base.output = 'user interrupted session\n';
      }
      if (i === 0) base.expireDays = 40;
      fixturesA.push(await recordFixture(base));
    }
    const fixtureB1 = await recordFixture({
      id: 'd06-b-01',
      title: 'B Custom One',
      command: 'mytool',
      args: ['--secret-b-token', '--flag'],
      cwd: projB,
      exitCode: 0,
      output: 'custom ok\n'
    });
    const fixtureB2 = await recordFixture({
      id: 'd06-b-02',
      title: 'B Codex Fail',
      command: 'codex',
      args: [],
      cwd: projB,
      exitCode: 1,
      output: 'Error: permission denied writing file\n'
    });
    const fixtureC1 = await recordFixture({
      id: 'd06-c-01',
      title: 'C OpenCode One',
      command: 'opencode',
      args: ['run'],
      cwd: projC,
      exitCode: 0,
      output: 'opencode ok\n'
    });
    const projDataA = memSvc.loadProjectMemory(projA);
    const projDataB = memSvc.loadProjectMemory(projB);
    const projDataC = memSvc.loadProjectMemory(projC);
    const keyA = projDataA.projectKey;
    const keyB = projDataB.projectKey;
    const keyC = projDataC.projectKey;
    assert.equal(projDataA.sessionCount, 22);
    assert.equal(projDataA.recentSessions.length, 20);
    assert.equal(projDataB.sessionCount, 2);
    assert.equal(projDataC.sessionCount, 1);

    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: projA, presets: [] }
    });
    const c = app.cdp;
    try {
      // Active UI session in projA with memory disabled (does not change fixtures).
      await nav(c, 'terminals');
      await openNewSessionDialog(c);
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'D06UI'],
        name: 'D06 UI',
        cwd: projA,
        memory: false
      });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 90, 'UI session READY');

      await nav(c, 'memory');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-row:not(.head)').length === 20"), 8000, 100, '20 current project rows');
      const current = await c.eval(`(() => ({
        text: document.getElementById('view-memory').innerText,
        rows: [...document.querySelectorAll('#view-memory .memory-row:not(.head)')].map((r) => r.innerText),
        counts: [...document.querySelectorAll('#view-memory .memory-count')].map((x) => x.innerText)
      }))()`);
      assert.ok(current.counts.some((x) => x.includes('最近 20 条 / 累计 22 次')), `counts: ${current.counts.join(' | ')}`);
      assert.ok(current.counts.some((x) => x.includes('20 条记录')), `counts: ${current.counts.join(' | ')}`);
      assert.equal(current.rows.length, 20);
      assert.ok(current.rows.some((r) => r.includes('A Stopped 21') && r.includes('已停止')), 'stopped row visible');
      assert.equal(current.text.includes('B Custom One'), false, 'no cross-project B rows in current project');
      assert.equal(current.text.includes('C OpenCode One'), false, 'no cross-project C rows in current project');
      assert.equal(current.text.includes('secret-b-token'), false, 'B secret command not leaked to project A');

      // Current view filters and reset.
      await setValue(c, '#view-memory [data-mem-focus="cur-query"]', 'Stopped 21');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-row:not(.head)').length === 1 && document.querySelector('#view-memory .memory-row:not(.head)').innerText.includes('A Stopped 21')"), 4000, 60, 'query filter');
      await setValue(c, '#view-memory [data-mem-focus="cur-query"]', '');
      await selectValue(c, '#view-memory [data-mem-focus="cur-status"]', 'stopped');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-row:not(.head)').length === 1 && document.querySelector('#view-memory .memory-row:not(.head)').innerText.includes('A Stopped 21')"), 4000, 60, 'stopped filter');
      await selectValue(c, '#view-memory [data-mem-focus="cur-status"]', 'failed');
      await waitFor(async () => {
        return c.eval(`(() => {
          const rows = [...document.querySelectorAll('#view-memory .memory-row:not(.head)')];
          const text = rows.map((r) => r.innerText).join('\\n');
          return rows.length === 2 && text.includes('A Build Fail 19') && text.includes('A Timeout 20');
        })()`);
      }, 4000, 60, 'failed filter rows');
      await setValue(c, '#view-memory [data-mem-focus="cur-query"]', 'zzz-nope');
      await waitFor(async () => {
        const empty = await textOf(c, '#view-memory .memory-empty');
        return empty && empty.includes('没有匹配的记录') && empty.includes('重置筛选');
      }, 4000, 60, 'no match empty state');
      await c.eval("document.querySelector('#view-memory .memory-empty button.outline').click(); true");
      await waitFor(async () => {
        return c.eval("document.querySelectorAll('#view-memory .memory-row:not(.head)').length === 20 && document.querySelector('#view-memory [data-mem-focus=\"cur-query\"]').value === '' && document.querySelector('#view-memory [data-mem-focus=\"cur-status\"]').value === 'all'");
      }, 4000, 60, 'current filters reset');

      // History: all projects, filters, reset, isolation.
      await click(c, '#sidebar-context .context-history-btn');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 6000, 80, 'three project rows');
      const historyText = await textOf(c, '#view-memory');
      assert.ok(historyText.includes('22 次会话'), 'project A count 22');
      assert.ok(historyText.includes('2 次会话'), 'project B count 2');
      assert.ok(historyText.includes('1 次会话'), 'project C count 1');
      assert.ok(historyText.includes(projA) && historyText.includes(projB) && historyText.includes(projC), 'all project paths shown');
      const clickVisibleReset = async () => {
        await c.eval(`(() => {
          const btn = [...document.querySelectorAll('#view-memory button')].find((b) => b.innerText.trim() === '重置筛选' && b.getClientRects().length);
          if (!btn) throw new Error('reset button missing');
          btn.click();
          return true;
        })()`);
      };
      await selectValue(c, '#view-memory [data-mem-focus="hist-tool"]', 'custom');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 1 && document.querySelector('#view-memory .memory-project-row').innerText.includes('proj-d06-b')"), 5000, 70, 'tool custom filter');
      await clickVisibleReset();
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3 && document.querySelector('#view-memory [data-mem-focus=\"hist-tool\"]').value === 'all'"), 5000, 70, 'history reset 1');
      await selectValue(c, '#view-memory [data-mem-focus="hist-status"]', 'stopped');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 1 && document.querySelector('#view-memory .memory-project-row').innerText.includes('proj-d06-a')"), 5000, 70, 'status stopped filter');
      await clickVisibleReset();
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 5000, 70, 'history reset 2');
      await selectValue(c, '#view-memory [data-mem-focus="hist-failure"]', 'build');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 1 && document.querySelector('#view-memory .memory-project-row').innerText.includes('proj-d06-a')"), 5000, 70, 'failure build filter');
      await clickVisibleReset();
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 5000, 70, 'history reset 3');
      await selectValue(c, '#view-memory [data-mem-focus="hist-tool"]', 'opencode');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 1 && document.querySelector('#view-memory .memory-project-row').innerText.includes('proj-d06-c')"), 5000, 70, 'tool opencode filter');
      await clickVisibleReset();
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 5000, 70, 'history reset 4');
      await selectValue(c, '#view-memory [data-mem-focus="hist-tool"]', 'codex');
      await waitFor(async () => {
        const rows = await c.eval("[...document.querySelectorAll('#view-memory .memory-project-row')].map((r) => r.innerText)");
        return rows.length === 2 && rows.some((t) => t.includes('proj-d06-a')) && rows.some((t) => t.includes('proj-d06-b'));
      }, 5000, 70, 'tool codex filter');
      await clickVisibleReset();
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 5000, 70, 'history reset 5');
      await setValue(c, '#view-memory [data-mem-focus="hist-query"]', 'secret-b-token');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 1 && document.querySelector('#view-memory .memory-project-row').innerText.includes('proj-d06-b')"), 6000, 80, 'query secret token filters to B only');
      await clickVisibleReset();
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 5000, 70, 'history reset 6');
      await setValue(c, '#view-memory [data-mem-focus="hist-query"]', 'no-such-project-zzz');
      await waitFor(async () => {
        const empty = await textOf(c, '#view-memory .memory-empty');
        return empty && empty.includes('重置筛选') && (await c.eval("document.querySelectorAll('#view-memory .memory-project-row').length")) === 0;
      }, 6000, 80, 'history no match');
      await clickVisibleReset();
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3 && document.querySelector('#view-memory [data-mem-focus=\"hist-query\"]').value === ''"), 5000, 70, 'history reset after empty');

      // Open project A detail.
      await c.eval(`(() => {
        const row = [...document.querySelectorAll('#view-memory .memory-project-row')].find((r) => r.innerText.includes('proj-d06-a'));
        if (!row) throw new Error('project A row missing');
        row.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('#view-memory .memory-detail-actions') && document.getElementById('view-memory').innerText.includes('proj-d06-a') && document.getElementById('view-memory').innerText.includes('22 次会话')"), 8000, 100, 'project A detail');
      const detailActions = await c.eval("[...document.querySelectorAll('#view-memory .memory-detail-actions button')].map((b) => b.innerText.trim())");
      for (const label of ['导出 Markdown', '导出 JSON', '清理日志', '打开目录', '删除']) {
        assert.ok(detailActions.some((t) => t.includes(label)), `detail action ${label} present: ${detailActions.join(' | ')}`);
      }
      // Export through the real preload API (does not launch an OS-associated app).
      const mdExport = await c.eval(`window.cliDeck.exportProjectMemory(${JSON.stringify(keyA)}, 'markdown')`);
      const jsonExport = await c.eval(`window.cliDeck.exportProjectMemory(${JSON.stringify(keyA)}, 'json')`);
      assert.equal(mdExport.format, 'md');
      assert.equal(jsonExport.format, 'json');
      assert.ok(fs.existsSync(mdExport.filePath), `md export exists: ${mdExport.filePath}`);
      assert.ok(fs.existsSync(jsonExport.filePath), `json export exists: ${jsonExport.filePath}`);
      assert.ok(path.resolve(mdExport.filePath).startsWith(path.resolve(memoryRoot, 'exports')), 'md export inside memory root exports');
      const mdText = fs.readFileSync(mdExport.filePath, 'utf8');
      assert.ok(mdText.includes('# CLI Deck memory'), 'markdown header');
      assert.ok(mdText.includes(`Project: \`${projA}\``), mdText.slice(0, 300));
      assert.ok(mdText.includes('- Sessions: 22'), 'markdown session count');
      assert.ok(mdText.includes('A Stopped 21'), 'markdown includes latest stopped session');
      assert.ok(mdText.includes('FATAL: build failed during compile'), 'markdown includes known failure');
      const jsonData = JSON.parse(fs.readFileSync(jsonExport.filePath, 'utf8'));
      assert.equal(jsonData.sessionCount, 22);
      assert.equal(jsonData.recentSessions.length, 20);
      assert.equal(jsonData.recentSummaries.length, 20);
      assert.equal(jsonData.cwd.toLowerCase(), projA.toLowerCase());
      assert.ok(jsonData.recentSessions.every((item) => item.id.startsWith('d06-a-')), 'export contains only project A sessions');

      // Optional UI export wiring: if contextBridge object allows a test spy, use it to avoid launching an external app.
      const uiExportSpy = await c.eval(`(() => {
        try {
          window.__openedByTest = [];
          const original = window.cliDeck.openPath;
          window.cliDeck.openPath = async (target) => { window.__openedByTest.push(target); return true; };
          return window.cliDeck.openPath !== original;
        } catch { return false; }
      })()`);
      if (uiExportSpy) {
        await c.eval(`(() => { const b = [...document.querySelectorAll('#view-memory .memory-detail-actions button')].find((x) => x.innerText.includes('导出 Markdown')); b.click(); return true; })()`);
        await waitFor(async () => {
          return c.eval(`(() => ({ opened: window.__openedByTest.slice(), toast: document.getElementById('toast').innerText }))()`).then((r) => r.opened.length === 1 && r.toast.includes('已导出到'));
        }, 5000, 80, 'UI export markdown toast/path');
        const spyOpened = await c.eval('window.__openedByTest.slice()');
        assert.equal(path.resolve(spyOpened[0]), path.resolve(mdExport.filePath));
      }

      // Cleanup expired raw logs via UI modal (only d06-a-00 expired = 1).
      const expiredLog = fixturesA[0].logPath;
      const expiredMeta = fixturesA[0].metaPath;
      // The app runs retention cleanup once on startup; verify it removed the expired log and kept meta,
      // then recreate the expired raw log so the manual UI cleanup path is exercised deterministically.
      assert.equal(fs.existsSync(expiredLog), false, 'startup cleanup removed expired log');
      assert.equal(fs.existsSync(expiredMeta), true, 'startup cleanup keeps expired meta');
      fs.writeFileSync(expiredLog, '# CLI Deck session d06-a-00\nrecreated expired raw log fixture\n', 'utf8');
      await c.eval(`(() => {
        const b = [...document.querySelectorAll('#view-memory .memory-detail-actions button')].find((x) => x.innerText.includes('清理日志'));
        if (!b) throw new Error('cleanup button missing');
        b.click();
        return true;
      })()`);
      await waitFor(async () => {
        const text = await textOf(c, '#app-dialog');
        return text && text.includes('清理日志') && text.includes('按保留期限清理过期的原始会话日志');
      }, 4000, 60, 'cleanup modal');
      await clickDialogPrimary(c);
      await waitFor(async () => {
        const toast = (await textOf(c, '#toast')) || '';
        return toast.includes('已清理 1 份原始日志');
      }, 6000, 80, 'cleanup toast count 1');
      await waitFor(() => !fs.existsSync(expiredLog), 4000, 80, 'expired log deleted');
      assert.equal(fs.existsSync(expiredMeta), true, 'expired meta retained after log cleanup');
      assert.equal(fs.existsSync(fixturesA[21].logPath), true, 'fresh project A log retained');
      assert.equal(fs.existsSync(fixtureB1.logPath), true, 'project B log retained');
      assert.equal(fs.existsSync(fixtureC1.logPath), true, 'project C log retained');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 3000, 60, 'cleanup modal closed');
      await waitFor(async () => c.eval("!!document.querySelector('#view-memory .memory-detail-actions') && document.querySelectorAll('#view-memory .memory-row:not(.head)').length === 20"), 5000, 70, 'detail reloaded after cleanup');

      // Delete project B with default "keep raw session files and logs".
      await click(c, '#view-memory [data-mem-focus="detail-back"]');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 6000, 80, 'back to history');
      const projectFileB = path.join(memoryRoot, 'projects', `${keyB}.json`);
      assert.equal(fs.existsSync(projectFileB), true);
      assert.equal(fs.existsSync(fixtureB1.logPath), true);
      assert.equal(fs.existsSync(fixtureB1.metaPath), true);
      assert.equal(fs.existsSync(fixtureB2.logPath), true);
      await c.eval(`(() => {
        const row = [...document.querySelectorAll('#view-memory .memory-project-row')].find((r) => r.innerText.includes('proj-d06-b'));
        if (!row) throw new Error('project B row missing');
        row.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('#view-memory .memory-detail-actions') && document.getElementById('view-memory').innerText.includes('proj-d06-b')"), 6000, 80, 'project B detail');
      await click(c, '#view-memory .memory-detail-actions button.danger');
      await waitFor(async () => {
        const text = await textOf(c, '#app-dialog');
        return text && text.includes('删除项目记忆') && text.includes(projB);
      }, 4000, 60, 'delete modal B');
      const deleteDefault = await c.eval(`(() => {
        const modal = document.getElementById('app-dialog');
        const radios = [...modal.querySelectorAll('input[type="radio"]')];
        const warn = [...modal.querySelectorAll('.notice.warn')].find((n) => n.innerText.includes('永久删除'));
        return {
          keep: radios[0] ? radios[0].checked : null,
          withFiles: radios[1] ? radios[1].checked : null,
          warnHidden: warn ? warn.hidden : null,
          confirmText: (modal.querySelector('.danger-fill') || {}).innerText || ''
        };
      })()`);
      assert.equal(deleteDefault.keep, true, 'default keeps session files');
      assert.equal(deleteDefault.withFiles, false);
      assert.equal(deleteDefault.warnHidden, true, 'no destructive warning on default');
      assert.ok(deleteDefault.confirmText.includes('确认删除'));
      await c.eval("document.querySelector('#app-dialog .danger-fill').click(); true");
      await waitFor(async () => c.eval("!document.getElementById('app-dialog').open && document.querySelectorAll('#view-memory .memory-project-row').length === 2 && !document.getElementById('view-memory').innerText.includes('proj-d06-b')"), 6000, 80, 'project B deleted from history');
      await waitFor(async () => ((await textOf(c, '#toast')) || '').includes('项目记忆已删除'), 3000, 60, 'delete toast');
      assert.equal(fs.existsSync(projectFileB), false, 'project B memory file deleted');
      assert.equal(fs.existsSync(fixtureB1.logPath), true, 'default delete keeps B log');
      assert.equal(fs.existsSync(fixtureB1.metaPath), true, 'default delete keeps B meta');
      assert.equal(fs.existsSync(fixtureB2.logPath), true, 'default delete keeps B second log');
      assert.equal(fs.existsSync(fixtureB2.metaPath), true, 'default delete keeps B second meta');

      // Delete project C WITH session files/logs.
      const projectFileC = path.join(memoryRoot, 'projects', `${keyC}.json`);
      assert.equal(fs.existsSync(projectFileC), true);
      assert.equal(fs.existsSync(fixtureC1.logPath), true);
      assert.equal(fs.existsSync(fixtureC1.metaPath), true);
      await c.eval(`(() => {
        const row = [...document.querySelectorAll('#view-memory .memory-project-row')].find((r) => r.innerText.includes('proj-d06-c'));
        if (!row) throw new Error('project C row missing');
        row.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('#view-memory .memory-detail-actions') && document.getElementById('view-memory').innerText.includes('proj-d06-c')"), 6000, 80, 'project C detail');
      await click(c, '#view-memory .memory-detail-actions button.danger');
      await waitFor(async () => {
        const text = await textOf(c, '#app-dialog');
        return text && text.includes('删除项目记忆') && text.includes(projC);
      }, 4000, 60, 'delete modal C');
      const withChecked = await c.eval(`(() => {
        const modal = document.getElementById('app-dialog');
        const label = [...modal.querySelectorAll('label.check-row')].find((l) => l.innerText.includes('同时删除该项目的会话文件与日志'));
        if (!label) throw new Error('with-files option missing');
        const radio = label.querySelector('input[type="radio"]');
        if (!radio.checked) radio.click();
        return radio.checked;
      })()`);
      assert.equal(withChecked, true);
      await waitFor(async () => {
        const warn = await c.eval(`(() => { const n = [...document.querySelectorAll('#app-dialog .notice.warn')].find((x) => x.innerText.includes('永久删除该项目已记录的会话文件')); return n ? !n.hidden : false; })()`);
        const keepChecked = await c.eval("document.querySelector('#app-dialog input[type=\"radio\"][value=\"keep\"]').checked");
        return warn && keepChecked === false;
      }, 4000, 60, 'with-files warning shown');
      await c.eval("document.querySelector('#app-dialog .danger-fill').click(); true");
      await waitFor(async () => c.eval("!document.getElementById('app-dialog').open && document.querySelectorAll('#view-memory .memory-project-row').length === 1 && !document.getElementById('view-memory').innerText.includes('proj-d06-c')"), 6000, 80, 'project C deleted from history');
      await waitFor(async () => ((await textOf(c, '#toast')) || '').includes('项目记忆已删除'), 3000, 60, 'delete C toast');
      assert.equal(fs.existsSync(projectFileC), false, 'project C memory file deleted');
      assert.equal(fs.existsSync(fixtureC1.logPath), false, 'with-files delete removes C log');
      assert.equal(fs.existsSync(fixtureC1.metaPath), false, 'with-files delete removes C meta');
      assert.equal(fs.existsSync(fixtureB1.logPath), true, 'project B log untouched by C deletion');
      assert.equal(fs.existsSync(fixturesA[21].logPath), true, 'project A log untouched by deletion');

      // Wrong project/session combinations must be rejected without reading another summary.
      const wrongMember = await c.eval(`window.cliDeck.getMemoryLaunchConfig({ projectKey: ${JSON.stringify(keyA)}, sessionId: 'd06-b-01' })`);
      assert.equal(wrongMember.ok, false, `wrong project/session rejected: ${JSON.stringify(wrongMember)}`);
      const wrongMemberJson = JSON.stringify(wrongMember);
      assert.equal(wrongMemberJson.includes('secret-b-token'), false, 'no B command leak in rejected response');
      assert.equal(wrongMemberJson.includes('mytool'), false, 'no B summary leak in rejected response');
      const missingAfterDelete = await c.eval(`window.cliDeck.getMemoryLaunchConfig({ projectKey: ${JSON.stringify(keyC)}, sessionId: 'd06-c-01' })`);
      assert.equal(missingAfterDelete.ok, false, 'deleted project rejected');
      const invalidInputs = await c.eval(`window.cliDeck.getMemoryLaunchConfig({ projectKey: '../evil', sessionId: '../../d06-c-01' })`);
      assert.equal(invalidInputs.ok, false, 'invalid key/session rejected');
      const validControl = await c.eval(`window.cliDeck.getMemoryLaunchConfig({ projectKey: ${JSON.stringify(keyA)}, sessionId: 'd06-a-21' })`);
      assert.equal(validControl.ok, true, `valid combo control: ${JSON.stringify(validControl)}`);
      assert.equal(validControl.data.source, 'structured');
      assert.equal(validControl.data.command, 'claude');
      const deletedLookup = await c.eval(`window.cliDeck.getProjectMemoryByKey(${JSON.stringify(keyB)})`);
      assert.equal(deletedLookup, null, 'deleted project key lookup returns null');
      const searchDeleted = await c.eval("window.cliDeck.searchProjectMemories({ query: 'secret-b-token', tool: 'all', status: 'all', failureCategory: 'all', limit: 100 })");
      assert.deepEqual(searchDeleted, [], 'deleted project token no longer searchable');
      const historyFinal = await textOf(c, '#view-memory');
      assert.ok(historyFinal.includes('proj-d06-a') && !historyFinal.includes('proj-d06-b') && !historyFinal.includes('proj-d06-c'));
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

// -------------------------------------------------------------------------
  // E01 · Design viewport / language / theme matrix screenshots and layout checks
  // -------------------------------------------------------------------------
  await test('E01: 1440/1240/900 viewports, zh/en, light/dark/system-follow screenshots and layout checks', async () => {
    const root = makeTempDir('cli-deck-e2e-e01-');
    const { env } = setupTestEnvironment(root);
    const userData = path.join(root, 'userdata');
    const repoLong = path.join(root, '客户 项目 工作区 超长目录名称 视觉验收 2026', '仓库 长路径 子目录');
    const repoOther = path.join(root, '另一个 项目 历史 记忆');
    initGitRepo(repoLong, {
      'README.md': '# E01 long path repository\n',
      'ok.js': 'process.exit(0);\n'
    });
    initGitRepo(repoOther, { 'README.md': '# E01 other repository\n' });
    const repoReady = path.join(root, 'repo-e01-ready');
    const repoManual = path.join(root, 'repo-e01-manual');
    const repoConflict = path.join(root, 'repo-e01-conflict');
    for (const dir of [repoReady, repoManual, repoConflict]) {
      initGitRepo(dir, {
        'README.md': '# E01 workflow fixture repository\n',
        'ok.js': 'process.exit(0);\n'
      });
    }

    // Seed project memory fixtures (no external services; temporary userData only).
    const memoryRoot = path.join(userData, 'memory');
    const fixtureConfig = {
      rawLogsEnabled: true,
      maxLogBytes: 20 * 1024 * 1024,
      rawLogRetentionDays: 30,
      failedRawLogRetentionDays: 60
    };
    const memSvc = createMemoryService({
      getMemoryRoot: () => memoryRoot,
      getMemoryConfig: () => fixtureConfig
    });
    const seedSession = async (opts) => {
      const recorder = memSvc.createSessionRecorder({
        id: opts.id,
        title: opts.title,
        command: opts.cmd,
        args: opts.args || [],
        cwd: opts.cwd,
        structured: true
      });
      const closed = recorder.writeStream.closed
        ? Promise.resolve()
        : new Promise((resolve) => {
            recorder.writeStream.once('close', resolve);
            recorder.writeStream.once('error', resolve);
          });
      memSvc.recordInput(recorder, 'status\r');
      memSvc.recordOutput(recorder, opts.output || 'ok\n');
      memSvc.finalizeSessionRecorder(recorder, opts.exitCode === undefined ? 0 : opts.exitCode, opts.signal || null);
      await Promise.race([closed, sleep(2000)]);
    };
    await seedSession({
      id: 'e01-a-01',
      title: '构建并验证工作台长路径项目',
      cmd: 'claude',
      cwd: repoLong,
      output: 'Build complete.\n'
    });
    await seedSession({
      id: 'e01-a-02',
      title: '修复类型检查失败',
      cmd: 'codex',
      cwd: repoLong,
      exitCode: 1,
      output: 'FATAL: build failed during compile\n'
    });
    await seedSession({
      id: 'e01-a-03',
      title: '长时间任务人工停止',
      cmd: 'claude',
      cwd: repoLong,
      exitCode: 0,
      signal: 'SIGTERM',
      output: 'stopped by user\n'
    });
    await seedSession({
      id: 'e01-a-04',
      title: '生成发布说明草稿',
      cmd: 'codex',
      cwd: repoLong,
      output: 'Release notes drafted.\n'
    });
    await seedSession({
      id: 'e01-b-01',
      title: '另一个项目的会话记录',
      cmd: 'opencode',
      args: ['run'],
      cwd: repoOther,
      output: 'Other project ok.\n'
    });
    await seedSession({
      id: 'e01-b-02',
      title: '另一个项目的失败记录',
      cmd: 'codex',
      cwd: repoOther,
      exitCode: 1,
      output: 'Error: permission denied\n'
    });

    // Seed workflow runs: ready (apply confirm), manual (ack required), conflict (modified target).
    const writeFeature = async ({ cwd }) => {
      fs.writeFileSync(path.join(cwd, 'feature.txt'), 'fake implementation v1\n', 'utf8');
      return '已实现 feature.txt 的新增内容。';
    };
    const reviewPass = async () => '变更符合目标并通过检查。\nVERDICT: PASS';
    const runReady = await createColdFixtureRun(userData, repoReady, {
      objective: 'E01 就绪任务：为工作台生成可应用补丁并完成评审',
      handlers: { codex: writeFeature, claude: reviewPass },
      roles: { planner: 'none', implementer: 'codex', reviewer: 'claude' },
      testCommand: 'node ok.js'
    });
    assert.equal(runReady.decision.kind, 'ready', `ready fixture decision: ${JSON.stringify(runReady.decision)}`);
    const runManual = await createColdFixtureRun(userData, repoManual, {
      objective: 'E01 人工确认任务：仅实现，跳过评审与测试',
      handlers: { codex: writeFeature },
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: ''
    });
    assert.equal(runManual.decision.kind, 'manual', `manual fixture decision: ${JSON.stringify(runManual.decision)}`);
    const runConflict = await createColdFixtureRun(userData, repoConflict, {
      objective: 'E01 冲突任务：目标文件在预检前已发生变化',
      handlers: { codex: writeFeature, claude: reviewPass },
      roles: { planner: 'none', implementer: 'codex', reviewer: 'claude' },
      testCommand: 'node ok.js'
    });
    assert.equal(runConflict.decision.kind, 'ready');
    fs.writeFileSync(path.join(repoConflict, 'feature.txt'), 'local conflicting content before apply\n', 'utf8');

    const metrics = {
      actualWindow: null,
      screenshots: [],
      checks: [],
      systemFollow: null
    };
    const capture = async (c, name, width, height) => {
      await setViewport(c, width, height);
      await sleep(220);
      await checkLayout(c, `${name} (${width}x${height})`, metrics);
      await shot(c, `e01-${name}.png`);
      const info = await c.eval(
        '({ innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio, theme: document.documentElement.dataset.theme, lang: document.documentElement.lang })'
      );
      metrics.screenshots.push({ file: `e01-${name}.png`, emulated: { width, height }, ...info });
    };
    const checkLayout = async (c, label, store) => {
      const res = await c.eval(`(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
        };
        const keySel = [
          '#view-nav .nav-item',
          '#topbar-actions button',
          '#sidebar .side-action',
          '#view-workflows [data-wf-action]',
          '#view-memory .memory-detail-actions button'
        ];
        const keyEls = [...document.querySelectorAll(keySel.join(','))].filter(visible);
        const labelOf = (el) => (el.innerText || el.getAttribute('aria-label') || el.id || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
        const outside = keyEls
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1;
          })
          .map(labelOf);
        const overlaps = [];
        for (let i = 0; i < keyEls.length; i += 1) {
          for (let j = i + 1; j < keyEls.length; j += 1) {
            const a = keyEls[i].getBoundingClientRect();
            const b = keyEls[j].getBoundingClientRect();
            if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
              overlaps.push(labelOf(keyEls[i]) + ' <> ' + labelOf(keyEls[j]));
            }
          }
        }
        const dialog = document.getElementById('app-dialog');
        let dialogOk = true;
        let dialogControlsOutside = [];
        if (dialog && dialog.open) {
          const dr = dialog.getBoundingClientRect();
          if (dr.left < -1 || dr.top < -1 || dr.right > vw + 1 || dr.bottom > vh + 1) dialogOk = false;
          const controls = [...dialog.querySelectorAll('.modal-foot button, .modal-head button, [data-apply-confirm], [data-apply-cancel], [data-preview-start]')].filter(visible);
          dialogControlsOutside = controls
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1;
            })
            .map(labelOf);
          if (!controls.length) dialogControlsOutside.push('no-visible-dialog-controls');
        }
        return {
          vw,
          vh,
          docOverflowX: document.documentElement.scrollWidth - vw,
          bodyOverflowX: document.body.scrollWidth - vw,
          outside,
          overlaps,
          dialogOk,
          dialogControlsOutside,
          visibleKeyControls: keyEls.length
        };
      })()`);
      store.checks.push({ label, ...res });
      assert.ok(res.docOverflowX <= 1 && res.bodyOverflowX <= 1, `${label}: horizontal overflow (${res.docOverflowX}/${res.bodyOverflowX})`);
      assert.deepEqual(res.outside, [], `${label}: key controls outside viewport`);
      assert.deepEqual(res.overlaps, [], `${label}: key controls overlap`);
      assert.ok(res.dialogOk, `${label}: dialog extends outside viewport`);
      assert.deepEqual(res.dialogControlsOutside, [], `${label}: dialog controls clipped or outside viewport`);
    };
    const closeDialog = async (c) => {
      await c.eval(`(() => {
        const d = document.getElementById('app-dialog');
        if (!d || !d.open) return true;
        const btn = d.querySelector('.modal-close') || d.querySelector('[data-apply-cancel]') || d.querySelector('[data-apply-close]');
        if (btn) btn.click();
        return true;
      })()`);
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'dialog closed');
    };
    const selectRun = async (c, run) => {
      await waitFor(
        async () => c.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${run.id}"]')`),
        8000,
        80,
        `sidebar run ${run.objective.slice(0, 12)}`
      );
      await click(c, `#sidebar-context .context-item[data-run-id="${run.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(run.id)}`), 5000, 60, 'select run');
      await waitFor(
        async () => c.eval(`(document.querySelector('#view-workflows .wf-title')?.innerText || '').includes(${JSON.stringify(run.objective.slice(0, 18))})`),
        6000,
        70,
        'run title'
      );
    };
    const createEchoSession = async (c, name) => {
      await nav(c, 'terminals');
      await openNewSessionDialog(c);
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'E01'],
        name,
        cwd: repoLong,
        memory: false
      });
      await clickDialogPrimary(c);
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.some((s) => s.buffer.includes('READY echo')) && data.sessions.some((s) => s.active);
      }, 12000, 90, 'E01 echo READY');
    };

    // ---------------- App 1: zh light ----------------
    const app1 = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repoLong, presets: [] }
    });
    try {
      const c = app1.cdp;
      metrics.actualWindow = await c.eval(
        '({ innerWidth: window.innerWidth, innerHeight: window.innerHeight, outerWidth: window.outerWidth, outerHeight: window.outerHeight, screen: { width: window.screen.width, height: window.screen.height, availWidth: window.screen.availWidth, availHeight: window.screen.availHeight }, devicePixelRatio: window.devicePixelRatio })'
      );
      await createEchoSession(c, '长路径终端 · 视觉验收');

      // Terminals zh light at 1440, 1240, 900 + new session dialog at 900.
      await nav(c, 'terminals');
      await capture(c, 'zh-light-1440-terminals', 1440, 900);
      await capture(c, 'zh-light-1240-terminals', 1240, 780);
      await setViewport(c, 900, 560);
      await sleep(200);
      await click(c, '#topbar-actions button.primary');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog input[aria-label]')"), 5000, 50, 'E01 new session dialog');
      await checkLayout(c, 'zh-light-900-new-session', metrics);
      await shot(c, 'e01-zh-light-900-new-session.png');
      metrics.screenshots.push({ file: 'e01-zh-light-900-new-session.png', emulated: { width: 900, height: 560 } });
      await closeDialog(c);
      await capture(c, 'zh-light-900-terminals', 900, 560);

      // Workflows zh light: ready run at 1440/1240/900, new workflow dialog at 1440 and 900.
      await nav(c, 'workflows');
      await selectRun(c, runReady);
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows .wf-diff-layout')"), 8000, 80, 'ready run diff');
      await capture(c, 'zh-light-1440-workflows', 1440, 900);
      await openNewWorkflow(c);
      await checkLayout(c, 'zh-light-1440-new-workflow', metrics);
      await shot(c, 'e01-zh-light-1440-new-workflow.png');
      metrics.screenshots.push({ file: 'e01-zh-light-1440-new-workflow.png', emulated: { width: 1440, height: 900 } });
      await selectRun(c, runReady);
      await setViewport(c, 900, 560);
      await sleep(220);
      await openNewWorkflow(c);
      await checkLayout(c, 'zh-light-900-new-workflow', metrics);
      await shot(c, 'e01-zh-light-900-new-workflow.png');
      metrics.screenshots.push({ file: 'e01-zh-light-900-new-workflow.png', emulated: { width: 900, height: 560 } });
      await selectRun(c, runReady);
      await capture(c, 'zh-light-900-workflows', 900, 560);
      await capture(c, 'zh-light-1240-workflows', 1240, 780);

      // Apply confirm (ready) at 1440.
      await capture(c, 'zh-light-1440-workflows', 1440, 900);
      await click(c, '[data-wf-action="apply"]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-confirm]')"), 8000, 70, 'ready apply confirm');
      await checkLayout(c, 'zh-light-1440-apply-confirm', metrics);
      await shot(c, 'e01-zh-light-1440-apply-confirm.png');
      metrics.screenshots.push({ file: 'e01-zh-light-1440-apply-confirm.png', emulated: { width: 1440, height: 900 } });
      await closeDialog(c);

      // Manual confirm at 900 (no test/review acks).
      await selectRun(c, runManual);
      await setViewport(c, 900, 560);
      await sleep(220);
      await click(c, '[data-wf-action="apply"]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-ack]')"), 8000, 70, 'manual apply confirm');
      const manualTitle = await c.eval("document.getElementById('app-dialog-title')?.innerText || ''");
      assert.ok(manualTitle.includes('人工确认') || manualTitle.includes('确认'), `manual title: ${manualTitle}`);
      await checkLayout(c, 'zh-light-900-manual-confirm', metrics);
      await shot(c, 'e01-zh-light-900-manual-confirm.png');
      metrics.screenshots.push({ file: 'e01-zh-light-900-manual-confirm.png', emulated: { width: 900, height: 560 } });
      await closeDialog(c);

      // Conflict modal at 1240.
      await selectRun(c, runConflict);
      await setViewport(c, 1240, 780);
      await sleep(220);
      await click(c, '[data-wf-action="apply"]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-retry]') && !!document.querySelector('#app-dialog .apply-diagnostics')"), 8000, 70, 'conflict modal');
      const conflictText = await textOf(c, '#app-dialog');
      assert.ok(conflictText.includes('补丁暂时无法应用'), `conflict title missing: ${conflictText.slice(0, 80)}`);
      assert.ok(conflictText.includes('目标文件已有冲突'), 'conflict banner');
      await checkLayout(c, 'zh-light-1240-conflict', metrics);
      await shot(c, 'e01-zh-light-1240-conflict.png');
      metrics.screenshots.push({ file: 'e01-zh-light-1240-conflict.png', emulated: { width: 1240, height: 780 } });
      await closeDialog(c);

      // Memory view zh light: current project, history, detail.
      await nav(c, 'memory');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-row:not(.head)').length === 4"), 8000, 100, 'memory current rows');
      await capture(c, 'zh-light-1440-memory', 1440, 900);
      await click(c, '#sidebar-context .context-history-btn');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 2"), 8000, 80, 'memory history two projects');
      await capture(c, 'zh-light-1240-memory-history', 1240, 780);
      await c.eval(`(() => {
        const row = [...document.querySelectorAll('#view-memory .memory-project-row')].find((r) => r.innerText.includes('长路径'));
        if (!row) throw new Error('long project row missing');
        row.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('#view-memory .memory-detail-actions') && document.getElementById('view-memory').innerText.includes('长路径')"), 8000, 100, 'memory detail');
      await capture(c, 'zh-light-1240-memory-detail', 1240, 780);
      assert.equal(pageErrors(c).length, 0, `page errors (zh light): ${pageErrors(c).join('\n')}`);
    } finally {
      await app1.close();
    }

    // ---------------- App 2: en dark ----------------
    const app2 = await launchElectron({
      userData,
      env,
      preConfig: { language: 'en', theme: 'dark', defaultCwd: repoLong, presets: [] }
    });
    try {
      const c = app2.cdp;
      assert.equal(await c.eval('document.documentElement.dataset.theme'), 'dark', 'en dark theme applied');
      await createEchoSession(c, 'Long path terminal · visual check');
      await nav(c, 'terminals');
      await capture(c, 'en-dark-1440-terminals', 1440, 900);
      await setViewport(c, 1240, 780);
      await sleep(200);
      await click(c, '#topbar-actions button.primary');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog input[aria-label]')"), 5000, 50, 'en new session dialog');
      await checkLayout(c, 'en-dark-1240-new-session', metrics);
      await shot(c, 'e01-en-dark-1240-new-session.png');
      metrics.screenshots.push({ file: 'e01-en-dark-1240-new-session.png', emulated: { width: 1240, height: 780 } });
      await closeDialog(c);

      await nav(c, 'workflows');
      await selectRun(c, runReady);
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows .wf-diff-layout')"), 8000, 80, 'en ready run diff');
      await capture(c, 'en-dark-1440-workflows', 1440, 900);
      await setViewport(c, 900, 560);
      await sleep(220);
      await openNewWorkflow(c);
      await checkLayout(c, 'en-dark-900-new-workflow', metrics);
      await shot(c, 'e01-en-dark-900-new-workflow.png');
      metrics.screenshots.push({ file: 'e01-en-dark-900-new-workflow.png', emulated: { width: 900, height: 560 } });
      await selectRun(c, runReady);
      await capture(c, 'en-dark-900-workflows', 900, 560);

      await selectRun(c, runConflict);
      await click(c, '[data-wf-action="apply"]');
      await waitFor(async () => c.eval("!!document.querySelector('#app-dialog [data-apply-retry]') && !!document.querySelector('#app-dialog .apply-diagnostics')"), 8000, 70, 'en conflict modal');
      await checkLayout(c, 'en-dark-900-conflict', metrics);
      await shot(c, 'e01-en-dark-900-conflict.png');
      metrics.screenshots.push({ file: 'e01-en-dark-900-conflict.png', emulated: { width: 900, height: 560 } });
      await closeDialog(c);

      await nav(c, 'memory');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-row:not(.head)').length === 4"), 8000, 100, 'en memory current rows');
      await capture(c, 'en-dark-1440-memory', 1440, 900);
      await click(c, '#sidebar-context .context-history-btn');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 2"), 8000, 80, 'en memory history two projects');
      await capture(c, 'en-dark-1240-memory-history', 1240, 780);
      await c.eval(`(() => {
        const row = [...document.querySelectorAll('#view-memory .memory-project-row')].find((r) => r.innerText.includes('2026') || r.innerText.includes('仓库'));
        if (!row) throw new Error('long project row missing in en history');
        row.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('#view-memory .memory-detail-actions')"), 8000, 100, 'en memory detail');
      await capture(c, 'en-dark-900-memory-detail', 900, 560);
      await capture(c, 'en-dark-1240-memory-detail', 1240, 780);
      assert.equal(pageErrors(c).length, 0, `page errors (en dark): ${pageErrors(c).join('\n')}`);
    } finally {
      await app2.close();
    }

    // ---------------- App 3: zh theme=auto follows prefers-color-scheme ----------------
    const app3 = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'auto', defaultCwd: repoLong, presets: [] }
    });
    try {
      const c = app3.cdp;
      await nav(c, 'workflows');
      await selectRun(c, runReady);
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows .wf-diff-layout')"), 8000, 80, 'auto theme run');
      await setViewport(c, 1240, 780);
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await waitFor(async () => c.eval("document.documentElement.dataset.theme === 'dark'"), 4000, 60, 'auto theme dark');
      await sleep(220);
      await checkLayout(c, 'zh-system-dark-1240-workflows', metrics);
      await shot(c, 'e01-zh-system-dark-1240-workflows.png');
      metrics.screenshots.push({ file: 'e01-zh-system-dark-1240-workflows.png', emulated: { width: 1240, height: 780 }, mode: 'prefers-color-scheme: dark' });
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await waitFor(async () => c.eval("document.documentElement.dataset.theme === 'light'"), 4000, 60, 'auto theme light');
      await sleep(220);
      await checkLayout(c, 'zh-system-light-1240-workflows', metrics);
      await shot(c, 'e01-zh-system-light-1240-workflows.png');
      metrics.screenshots.push({ file: 'e01-zh-system-light-1240-workflows.png', emulated: { width: 1240, height: 780 }, mode: 'prefers-color-scheme: light' });
      metrics.systemFollow = {
        configTheme: 'auto',
        dark: await c.eval('window.matchMedia("(prefers-color-scheme: dark)").matches'),
        resolvedTheme: await c.eval('document.documentElement.dataset.theme')
      };
      await c.send('Emulation.setEmulatedMedia', { features: [] });
      await clearViewport(c);
      assert.equal(pageErrors(c).length, 0, `page errors (system follow): ${pageErrors(c).join('\n')}`);
    } finally {
      await app3.close();
    }

    fs.mkdirSync(EVIDENCE, { recursive: true });
    fs.writeFileSync(path.join(EVIDENCE, 'e01-metrics.json'), JSON.stringify(metrics, null, 2), 'utf8');
  });

// -------------------------------------------------------------------------
  // E02 · Keyboard, focus, menu Esc, Chinese IME (CDP), selection copy, reduced motion, a11y names
  // -------------------------------------------------------------------------
  await test('E02: keyboard navigation, focus return, menu Esc, Chinese input, selection copy, reduced motion, accessibility names', async () => {
    const root = makeTempDir('cli-deck-e2e-e02-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo-e02');
    initGitRepo(repo, { 'README.md': '# E02 repo\n' });
    const app = await launchElectron({
      userData: path.join(root, 'userdata'),
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    const originalClipboard = await c.eval('window.cliDeck.readClipboardText()');
    try {
      const mouseClick = async (selector) => {
        const rect = await c.eval(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) throw new Error('mouseClick missing ' + ${JSON.stringify(selector)});
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
        await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', buttons: 1, clickCount: 1 });
        await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', buttons: 0, clickCount: 1 });
        await sleep(100);
      };
      const scanA11y = async (scopeSelector) => c.eval(`(() => {
        const scope = ${JSON.stringify(scopeSelector)} ? document.querySelector(${JSON.stringify(scopeSelector)}) : document;
        if (!scope) return { total: 0, unnamed: [], sample: [] };
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
        };
        const els = [...scope.querySelectorAll('button, [role="button"], input, select, textarea, a[href]')].filter(visible);
        const nameOf = (el) => {
          const aria = (el.getAttribute('aria-label') || '').trim();
          const labelledby = el.getAttribute('aria-labelledby');
          const byId = labelledby ? (document.getElementById(labelledby)?.innerText || '').trim() : '';
          const text = (el.innerText || '').replace(/\\s+/g, ' ').trim();
          const title = (el.getAttribute('title') || '').trim();
          const placeholder = (el.getAttribute('placeholder') || '').trim();
          const labels = el.labels ? [...el.labels].map((l) => (l.innerText || '').trim()).join(' ') : '';
          return aria || byId || text || title || placeholder || labels;
        };
        const unnamed = els
          .filter((el) => !nameOf(el))
          .map((el) => ({ tag: el.tagName, id: el.id, cls: String(el.className || '').slice(0, 80), type: el.type || '' }));
        return {
          total: els.length,
          unnamed,
          sample: els.slice(0, 8).map((el) => nameOf(el).slice(0, 30))
        };
      })()`);

      // Create a real local echo session (isolated temp repo, no external services).
      await nav(c, 'terminals');
      await openNewSessionDialog(c);
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'E02'],
        name: '键盘与输入验收',
        cwd: repo,
        memory: false
      });
      await clickDialogPrimary(c);
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 1 && data.sessions[0].buffer.includes('READY echo');
      }, 12000, 90, 'E02 session READY');
      await click(c, '.tile.active');

      // 1) Accessible names on main view.
      const a11yMain = await scanA11y(null);
      assert.ok(a11yMain.total >= 10, `expected interactive controls, got ${a11yMain.total}`);
      assert.deepEqual(a11yMain.unnamed, [], `unnamed interactive controls on terminals view: ${JSON.stringify(a11yMain.unnamed)}`);

      // 2) Tab navigation + visible focus ring.
      await c.eval(`(() => {
        const active = document.activeElement;
        if (active && active.blur) active.blur();
        document.body.setAttribute('tabindex', '-1');
        document.body.focus();
        document.body.removeAttribute('tabindex');
        return true;
      })()`);
      const tabStops = [];
      for (let i = 0; i < 14; i += 1) {
        await pressKey(c, 'Tab');
        const info = await c.eval(`(() => {
          const el = document.activeElement;
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return {
            tag: el.tagName,
            id: el.id,
            cls: String(el.className || '').slice(0, 60),
            text: (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 36),
            focusVisible: el.matches(':focus-visible'),
            outlineStyle: s.outlineStyle,
            outlineWidth: s.outlineWidth,
            w: Math.round(r.width),
            h: Math.round(r.height)
          };
        })()`);
        if (info) tabStops.push(info);
      }
      const distinctStops = new Set(tabStops.map((s) => `${s.tag}|${s.id}|${s.cls}|${s.text}`));
      assert.ok(distinctStops.size >= 6, `expected at least 6 tab stops, got ${JSON.stringify(tabStops)}`);
      assert.ok(tabStops.some((s) => (s.cls || '').includes('nav-item')), `nav item reachable by Tab: ${JSON.stringify(tabStops)}`);
      assert.ok(tabStops.some((s) => s.focusVisible), `focus-visible set during keyboard navigation: ${JSON.stringify(tabStops)}`);
      assert.ok(
        tabStops.some((s) => s.focusVisible && s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) >= 1.5),
        `visible focus outline on keyboard focus: ${JSON.stringify(tabStops)}`
      );

      // 3) Dialog opened by real mouse click: aria name, accessible controls, Esc closes and restores focus.
      await c.eval("window.__dialogTrigger = document.querySelector('#topbar-actions button.primary'); true");
      await mouseClick('#topbar-actions button.primary');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open"), 4000, 60, 'session dialog opened');
      const dialogMeta = await c.eval(`(() => {
        const d = document.getElementById('app-dialog');
        const active = document.activeElement;
        const labelId = d.getAttribute('aria-labelledby');
        return {
          inDialog: d.contains(active),
          labelledby: labelId,
          title: labelId ? (document.getElementById(labelId)?.innerText || '') : ''
        };
      })()`);
      assert.equal(dialogMeta.inDialog, true, 'dialog moves focus inside');
      assert.ok(dialogMeta.title.trim().length > 0, 'dialog aria-labelledby resolves to visible title');
      const a11yDialog = await scanA11y('#app-dialog');
      assert.ok(a11yDialog.total >= 6, `dialog controls present: ${a11yDialog.total}`);
      assert.deepEqual(a11yDialog.unnamed, [], `unnamed controls inside dialog: ${JSON.stringify(a11yDialog.unnamed)}`);
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'Escape closes dialog');
      const focusAfterDialog = await c.eval(`(() => ({
        restored: document.activeElement === window.__dialogTrigger,
        tag: document.activeElement ? document.activeElement.tagName : '',
        text: document.activeElement ? (document.activeElement.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 30) : ''
      }))()`);
      assert.equal(focusAfterDialog.restored, true, `focus returns to trigger after dialog Esc: ${JSON.stringify(focusAfterDialog)}`);

      // 4) Session menu: opens with first item focused, Escape closes and returns focus to trigger.
      const menuBtnSelector = '.tile.active button[aria-label="会话操作"]';
      await mob_test_menu();
      async function mob_test_menu() {
        await click(c, menuBtnSelector);
        await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 3000, 50, 'session menu open');
        const menuState = await c.eval(`(() => {
          const pop = document.querySelector('#popover-root .popover');
          return {
            role: pop.getAttribute('role'),
            items: pop.querySelectorAll('button[role="menuitem"], button[role="menuitemradio"]').length,
            focusInside: pop.contains(document.activeElement),
            firstText: document.activeElement ? document.activeElement.innerText.trim() : ''
          };
        })()`);
        assert.equal(menuState.role, 'menu');
        assert.ok(menuState.items >= 5, `menu items: ${menuState.items}`);
        assert.equal(menuState.focusInside, true, 'menu focuses first item on open');
        await pressKey(c, 'Escape');
        await waitFor(async () => !(await c.eval("!!document.querySelector('#popover-root .popover')")), 3000, 50, 'menu Esc closed');
        const menuFocus = await c.eval(`(() => {
          const trigger = document.querySelector(${JSON.stringify(menuBtnSelector)});
          return trigger ? document.activeElement === trigger : false;
        })()`);
        assert.equal(menuFocus, true, 'focus returns to session menu trigger after Esc');
      }

      // 5) Chinese input via CDP IME composition + commit (synthetic IME; not a physical IME test).
      await nav(c, 'workflows');
      await openNewWorkflow(c);
      await c.eval(`(() => {
        window.__imeEvents = [];
        const el = document.getElementById('wf-objective');
        if (!el) throw new Error('objective textarea missing');
        for (const type of ['compositionstart', 'compositionupdate', 'compositionend', 'input']) {
          el.addEventListener(type, (event) => {
            window.__imeEvents.push({ type, data: event.data || '', value: el.value });
          });
        }
        el.focus();
        el.value = '';
        return document.activeElement === el;
      })()`);
      await c.send('Input.imeSetComposition', { text: '中文输入测试', selectionStart: 6, selectionEnd: 6 });
      await sleep(180);
      const composing = await c.eval(`(() => ({
        value: document.getElementById('wf-objective').value,
        events: window.__imeEvents.map((e) => e.type)
      }))()`);
      assert.ok(composing.events.includes('compositionstart'), `compositionstart fired: ${JSON.stringify(composing)}`);
      assert.ok(composing.value.includes('中文输入测试'), `composing text visible in textarea: ${JSON.stringify(composing)}`);
      await c.send('Input.insertText', { text: '中文输入测试' });
      await sleep(220);
      const committed = await c.eval(`(() => ({
        value: document.getElementById('wf-objective').value,
        events: window.__imeEvents.map((e) => e.type)
      }))()`);
      assert.ok(committed.value.includes('中文输入测试'), `committed Chinese text present: ${JSON.stringify(committed)}`);
      assert.ok(committed.events.includes('compositionend') || committed.events.includes('input'), `commit events: ${JSON.stringify(committed)}`);
      const occurrences = committed.value.split('中文输入测试').length - 1;
      assert.equal(occurrences, 1, `Chinese text committed once (got ${JSON.stringify(committed.value)})`);
      // Escape on the composer does not clear the draft or close anything else.
      await pressKey(c, 'Escape');
      await sleep(120);
      assert.equal(await c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), true, 'Esc keeps composer open');
      assert.equal(await c.eval("document.getElementById('wf-objective').value.includes('中文输入测试')"), true, 'Esc keeps draft text');
      assert.equal(await c.eval("document.getElementById('app-dialog').open"), false);

      // 6) Selection copy in the real xterm terminal (mouse drag + Ctrl+C).
      await nav(c, 'terminals');
      await waitFor(
        async () => c.eval("!!document.querySelector('.tile.active .xterm-screen') && document.querySelector('.tile.active .xterm-screen').getBoundingClientRect().width > 100"),
        5000,
        60,
        'active xterm screen'
      );
      const screenRect = await c.eval(`(() => {
        const r = document.querySelector('.tile.active .xterm-screen').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      })()`);
      const startX = screenRect.left + 3;
      const startY = screenRect.top + 9;
      const endX = Math.min(screenRect.left + screenRect.width - 12, screenRect.left + 300);
      const endY = startY;
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: startX, y: startY });
      await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: startX, y: startY, button: 'left', buttons: 1, clickCount: 1 });
      await sleep(60);
      for (let step = 1; step <= 4; step += 1) {
        const x = startX + ((endX - startX) * step) / 4;
        await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: startY, button: 'left', buttons: 1 });
        await sleep(40);
      }
      await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: endX, y: endY, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(150);
      const selectionDiag = await c.eval(`(() => {
        const st = window.cliDeckUI.getState();
        const s = [...st.sessions.values()][0];
        const ta = document.querySelector('.tile.active .xterm-helper-textarea');
        const atPoint = document.elementFromPoint(${startX}, ${startY});
        return {
          selection: s && s.term ? s.term.getSelection() : null,
          activeTag: document.activeElement ? document.activeElement.tagName : '',
          activeCls: document.activeElement ? String(document.activeElement.className) : '',
          atPoint: atPoint ? (atPoint.tagName + '.' + String(atPoint.className || '')) : '',
          taRect: ta ? ta.getBoundingClientRect().toJSON() : null,
          screenRect: ${JSON.stringify(screenRect)}
        };
      })()`);
      await pressKey(c, 'c', { ctrl: true });
      await sleep(150);
      const copiedTerminalText = await c.eval('window.cliDeck.readClipboardText()');
      assert.ok(
        typeof copiedTerminalText === 'string' &&
          copiedTerminalText.includes('READY') &&
          copiedTerminalText === selectionDiag.selection,
        `expected selected terminal text copied to clipboard, got: ${JSON.stringify(String(copiedTerminalText).slice(0, 120))}; diag=${JSON.stringify(selectionDiag)}`
      );

      // 7) Reduced motion media query removes transitions/animations.
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await sleep(150);
      const reduced = await c.eval(`(() => {
        const dur = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const s = getComputedStyle(el);
          return { transition: s.transitionDuration, animation: s.animationDuration };
        };
        const parseMs = (v) => {
          const first = String(v || '').split(',')[0].trim();
          if (first.endsWith('ms')) return parseFloat(first);
          if (first.endsWith('s')) return parseFloat(first) * 1000;
          return 9999;
        };
        const button = dur('#topbar-actions button.primary');
        const side = dur('#sidebar .side-action');
        return {
          matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          button,
          side,
          buttonMs: button ? parseMs(button.transition) : 9999,
          animationMs: button ? parseMs(button.animation) : 9999
        };
      })()`);
      assert.equal(reduced.matches, true, 'reduced-motion media emulation active');
      assert.ok(reduced.buttonMs <= 1, `button transition reduced: ${JSON.stringify(reduced)}`);
      assert.ok(reduced.animationMs <= 1, `button animation duration reduced: ${JSON.stringify(reduced)}`);
      await c.send('Emulation.setEmulatedMedia', { features: [] });
      await sleep(100);

      // 8) Accessible names inside the task composer too.
      await nav(c, 'workflows');
      await openNewWorkflow(c);
      const a11yWorkflowComposer = await scanA11y('#view-workflows');
      assert.ok(a11yWorkflowComposer.total >= 6, `composer controls: ${JSON.stringify(a11yWorkflowComposer)}`);
      assert.deepEqual(a11yWorkflowComposer.unnamed, [], `unnamed composer controls: ${JSON.stringify(a11yWorkflowComposer.unnamed)}`);
      const draftBeforeEsc = await c.eval("document.getElementById('wf-objective').value");
      await pressKey(c, 'Escape');
      await sleep(120);
      assert.equal(await c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"]')"), true, 'composer stays open after Esc');
      assert.equal(await c.eval("document.getElementById('app-dialog').open"), false, 'no dialog opened by Esc');
      assert.equal(await c.eval("document.getElementById('wf-objective').value"), draftBeforeEsc, 'draft preserved after Esc');

      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      try {
        await c.eval(`window.cliDeck.writeClipboardText(${JSON.stringify(originalClipboard)})`);
      } catch {
        // ignore clipboard restore failures in tests
      }
      await app.close();
    }
  });

  // -------------------------------------------------------------------------
  // Launch v2 · U01–U05 terminal launch acceptance
  // -------------------------------------------------------------------------
  await test('U01: append in same folder keeps cwd for draft, request and real PTY', async () => {
    const root = makeTempDir('cli-deck-e2e-u01-');
    const { env } = setupTestEnvironment(root);
    const dirA = path.join(root, 'default-a');
    const dirB = path.join(root, 'project-b');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      assert.equal(await c.eval('window.cliDeckUI.getTerminalDraft().cwd'), dirA, 'home draft starts at default A');
      await click(c, '[data-term-change-dir]');
      await setValue(c, '#terminal-home [data-term-cwd]', dirB);
      await click(c, '#terminal-home [data-cli-option="custom"]');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'pid=U01A'],
        name: 'U01A',
        memory: false
      });
      await clickDialogPrimary(c);
      const s1 = await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 80, 'U01 first READY');
      const first = (await sessions(c)).sessions[0];
      assert.equal(first.cwd, dirB, 'first session started in B');
      assert.ok(first.buffer.replace(/\r?\n/g, '').includes(`CWD=${dirB}`), first.buffer.slice(0, 300));
      const pid1 = Number(/PID=(\d+)/.exec(first.buffer)[1]);

      // New session from the topbar must inherit the active session cwd B and memory off.
      await openNewSessionDialog(c);
      const appendDraft = await readTerminalForm(c);
      assert.equal(await c.eval("document.getElementById('app-dialog-title').innerText"), '追加会话');
      assert.equal(appendDraft.cwd, dirB, 'append draft opens with session cwd B');
      assert.equal(appendDraft.memory, false, 'append inherits memory off from session');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'pid=U01B'],
        name: 'U01B'
      });
      assert.equal((await readTerminalForm(c)).cwd, dirB, 'cwd still B before submit');
      await clickDialogPrimary(c);
      const s2 = await waitSessionCount(c, 2, 15000);
      await waitFor(async () => (await sessions(c)).sessions[1].buffer.includes('READY echo'), 8000, 80, 'U01 second READY');
      const second = (await sessions(c)).sessions[1];
      assert.equal(s2.sessions[1].cwd, dirB, 'second session cwd B');
      assert.ok(second.buffer.replace(/\r?\n/g, '').includes(`CWD=${dirB}`), second.buffer.slice(0, 300));
      const pid2 = Number(/PID=(\d+)/.exec(second.buffer)[1]);
      assert.notEqual(pid1, pid2);
      assert.equal(isPidAlive(pid1), true, 'first PTY still alive');
      assert.equal((await sessions(c)).sessions[0].id, first.id);
      const cfg = await c.eval('window.cliDeck.getConfig()');
      assert.equal(cfg.defaultCwd, dirA, 'global default dir stays A');
      await shot(c, 'u01-append-same-cwd.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('U02: source table for memory detail, duplicate/restart, missing dirs and picker cancel', async () => {
    const root = makeTempDir('cli-deck-e2e-u02-');
    const { env } = setupTestEnvironment(root);
    const dirDefault = path.join(root, 'default');
    const dirB = path.join(root, 'one', 'app');
    const dirC = path.join(root, 'two', 'app');
    const dirMissing = path.join(root, 'gone', 'deleted-project');
    for (const dir of [dirDefault, dirB, dirC]) fs.mkdirSync(dir, { recursive: true });
    const userData = path.join(root, 'userdata');
    const now = Date.now();
    writeProjectMemory(userData, dirB, { lastSeen: now - 10000 });
    writeProjectMemory(userData, dirC, { lastSeen: now - 2000 });
    const missingKey = writeProjectMemory(userData, dirMissing, { lastSeen: now - 20000 });
    const appEnv = { ...env, CLI_DECK_TEST_CANCEL_DIRECTORY: '1' };
    const app = await launchElectron({
      userData,
      env: appEnv,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirDefault, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      await click(c, '[data-term-change-dir]');
      await setValue(c, '#terminal-home [data-term-cwd]', dirB);
      await click(c, '#terminal-home [data-cli-option="custom"]');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'pid=U02B'],
        name: 'U02B',
        memory: false
      });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 80, 'U02 session READY');
      const source = (await sessions(c)).sessions[0];
      assert.equal(source.cwd, dirB);
      const sourcePid = Number(/PID=(\d+)/.exec(source.buffer)[1]);

      // Memory detail C → new session uses C and does not replay history command.
      await nav(c, 'memory');
      await waitFor(async () => c.eval("!!document.querySelector('#sidebar-context .context-history-btn')"), 6000, 60, 'memory context');
      await click(c, '#sidebar-context .context-history-btn');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 8000, 80, 'memory history rows');
      const historyTexts = await c.eval("[...document.querySelectorAll('#view-memory .memory-project-row')].map(r=>r.innerText)");
      assert.ok(historyTexts.some((t) => t.includes(dirB)), `history lists B path: ${JSON.stringify(historyTexts)}`);
      assert.ok(historyTexts.some((t) => t.includes(dirC)), `history lists C path: ${JSON.stringify(historyTexts)}`);
      await c.eval(`(() => {
        const row = [...document.querySelectorAll('#view-memory .memory-project-row')].find((r) => r.innerText.includes(${JSON.stringify(dirC)}));
        if (!row) throw new Error('C row missing');
        row.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('[data-memory-new-session]')"), 8000, 80, 'memory detail new session');
      await click(c, '[data-memory-new-session]');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open"), 4000, 60, 'memory detail new session dialog');
      const fromDetail = await readTerminalForm(c);
      assert.equal(fromDetail.cwd, dirC, 'memory detail new session uses detail cwd C');
      assert.equal(fromDetail.selected, 'cli:codex', 'new session does not replay historical command');
      assert.equal(fromDetail.args.length, 0);
      assert.equal(fromDetail.command, 'codex');
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'detail dialog closed');

      // Missing directory history requires reselect and never falls back to home/default.
      await click(c, '#sidebar-context .context-history-btn');
      await waitFor(async () => c.eval("document.querySelectorAll('#view-memory .memory-project-row').length === 3"), 8000, 80, 'history back');
      await c.eval(`(() => {
        const row = [...document.querySelectorAll('#view-memory .memory-project-row')].find((r) => r.innerText.includes(${JSON.stringify(dirMissing)}));
        if (!row) throw new Error('missing project row missing');
        row.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('[data-memory-new-session]') && document.getElementById('view-memory').innerText.includes('deleted-project')"), 8000, 80, 'missing detail');
      await click(c, '[data-memory-new-session]');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open"), 4000, 60, 'missing dir dialog');
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'U02MISS'] });
      assert.equal((await readTerminalForm(c)).cwd, dirMissing, 'draft keeps missing path and does not silently change it');
      await clickDialogPrimary(c);
      await waitFor(async () => /不存在|重新选择/.test((await c.eval("document.querySelector('#app-dialog .notice.bad').innerText")) || ''), 4000, 60, 'missing cwd error');
      const missingDraft = await readTerminalForm(c);
      assert.equal(missingDraft.cwd, dirMissing, 'failed start keeps draft path');
      assert.ok((await sessions(c)).sessions.length === 1, 'no session created for missing path');
      await setValue(c, '#app-dialog [data-term-cwd]', dirC);
      assert.equal((await readTerminalForm(c)).cwd, dirC, 'user can reselect a valid dir');
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'missing dir dialog closed');

      // Back to terminal: duplicate/restart source B and canceled browse keep B.
      await nav(c, 'terminals');
      await waitFor(async () => (await sessions(c)).activeId === source.id, 4000, 60, 'source active');
      await click(c, `.tile[data-session-id="${source.id}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'menu open');
      await c.eval(`(() => { const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes('复制会话')); btn.click(); return true; })()`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open"), 4000, 60, 'duplicate dialog');
      const dup = await readTerminalForm(c);
      assert.equal(dup.cwd, dirB, 'duplicate uses B session cwd');
      assert.equal(dup.command, process.execPath);
      assert.deepEqual(dup.args, [ECHO_CLI, 'echo', 'pid=U02B']);
      assert.equal(dup.memory, false, 'duplicate inherits memory off');
      // Recent projects list shows distinguishable same-named C path; canceled system picker keeps B.
      await click(c, '#app-dialog [data-term-change-dir]');
      const recent = await c.eval(`[...document.querySelectorAll('#app-dialog .term-recent-row')].map(r => r.innerText)`);
      assert.ok(recent.some((t) => t.includes(dirC)), `recent shows full C path: ${JSON.stringify(recent)}`);
      await click(c, '#app-dialog [data-term-browse]');
      await sleep(200);
      assert.equal((await readTerminalForm(c)).cwd, dirB, 'canceled directory picker keeps old cwd');
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'duplicate closed');
      assert.equal((await sessions(c)).sessions.length, 1, 'cancel creates no duplicate');

      await click(c, `.tile[data-session-id="${source.id}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'menu open restart');
      await c.eval(`(() => { const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes('重启')); btn.click(); return true; })()`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog button.primary')"), 4000, 60, 'restart confirm');
      await clickDialogPrimary(c);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog [data-term-start]')"), 4000, 60, 'restart dialog');
      const restartDraft = await readTerminalForm(c);
      assert.equal(restartDraft.cwd, dirB, 'restart uses B session cwd');
      assert.equal(restartDraft.memory, false);
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'restart dialog closed');
      assert.equal((await sessions(c)).sessions.length, 1);
      assert.equal(isPidAlive(sourcePid), true, 'cancel restart keeps original process');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
      void missingKey;
    } finally {
      await app.close();
    }
  });

  await test('U03: workflow default cwd from terminal context and historical reuse cwd', async () => {
    const root = makeTempDir('cli-deck-e2e-u03-');
    const { env } = setupTestEnvironment(root);
    const dirA = path.join(root, 'default-a');
    const dirB = path.join(root, 'project-b');
    const dirC = path.join(root, 'repo-c');
    fs.mkdirSync(dirA, { recursive: true });
    initGitRepo(dirB, { 'README.md': '# U03 project B\n' });
    const userData = path.join(root, 'userdata');
    initGitRepo(dirC, { 'README.md': '# U03 history C\n' });
    const runC = await createColdFixtureRun(userData, dirC, {
      objective: 'U03-HISTORY 历史任务 C',
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: '',
      maxFixRounds: 0
    });
    assert.ok(runC && runC.id);

    // App 1: no workflow records, terminal empty draft selects B and enters orchestration.
    const app = await launchElectron({
      userData: path.join(root, 'ud1'),
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      await click(c, '[data-term-change-dir]');
      await setValue(c, '#terminal-home [data-term-cwd]', dirB);
      await click(c, '[data-term-orchestrate]');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer opened from terminal');
      await waitProbesSettled(c);
      const draft = await c.eval('window.CliDeckWorkflow.getDraft()');
      assert.equal(draft.cwd, dirB, 'new workflow draft uses terminal empty selected folder B');
      assert.match(await textOf(c, '.wf-composer-source'), /工作流记录/);
      assert.match(await textOf(c, '#topbar-crumb'), /project-b/);
      assert.match(await textOf(c, '#footer-context'), /project-b/);
      assert.equal(await c.eval("document.querySelector('#wf-cwd').value"), dirB);
      await setValue(c, '#wf-objective', 'U03 无记录默认项目核对');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      assert.match(await textOf(c, '#app-dialog'), new RegExp(dirB.replace(/\\/g, '\\\\')));
      await click(c, '[data-preview-back]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'review closed');
      const wfState = await c.eval('window.cliDeck.getWorkflowState()');
      assert.equal(wfState.runs.length, 0, 'no workflow run created from review');
      assert.equal(fs.existsSync(path.join(root, 'ud1', 'workflows', 'worktrees')), false, 'no worktree created before confirm');
      await shot(c, 'u03-workflow-default-b.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }

    // App 2: reuse history C shows C without inheriting old direct mode.
    const app2 = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'workflows');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows .wf-title')"), 8000, 80, 'cold detail');
      await click(c2, '[data-wf-action="reuse"]');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 5000, 60, 'reuse composer');
      await waitProbesSettled(c2);
      const draft2 = await c2.eval('window.CliDeckWorkflow.getDraft()');
      assert.equal(draft2.cwd, dirC, 'reuse draft uses historical run cwd C');
      assert.equal(draft2.reused, true);
      assert.equal(draft2.useWorktree, true, 'reuse restores worktree isolation');
      assert.match(await textOf(c2, '.wf-composer-source'), new RegExp(runC.id));
      assert.match(await textOf(c2, '#topbar-crumb'), /repo-c/);
      assert.match(await textOf(c2, '#footer-context'), /repo-c/);
      assert.equal(await c2.eval("document.querySelector('#wf-cwd').value"), dirC);
      await shot(c2, 'u03-reuse-history-c.png');
      assert.equal(pageErrors(c2).length, 0, `page errors app2: ${pageErrors(c2).join('\n')}`);
    } finally {
      await app2.close();
    }
  });

  await test('U04: switching CLI keeps auto/manual name and updates command, label and title', async () => {
    const root = makeTempDir('cli-deck-e2e-u04-');
    const { env } = setupTestEnvironment(root);
    const dir = path.join(root, 'project');
    fs.mkdirSync(dir, { recursive: true });
    const app = await launchElectron({
      env,
      preConfig: {
        language: 'zh',
        theme: 'light',
        defaultCwd: dir,
        presets: [{ name: 'Claude 预设', command: 'claude', args: ['--plan'] }]
      }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      let form = await readTerminalForm(c);
      assert.equal(form.selected, 'cli:codex');
      assert.equal(form.command, 'codex');
      assert.equal(form.name, 'Codex');
      assert.match(form.startText, /启动 Codex/);
      // Repeated click is idempotent.
      await selectTerminalOption(c, 'cli:codex');
      assert.deepEqual(await readTerminalForm(c), form);

      await selectTerminalOption(c, 'cli:claude');
      form = await readTerminalForm(c);
      assert.equal(form.selected, 'cli:claude');
      assert.equal(form.command, 'claude');
      assert.equal(form.name, 'Claude Code');
      assert.match(form.startText, /启动 Claude Code/);

      await selectTerminalOption(c, 'preset:0');
      form = await readTerminalForm(c);
      assert.equal(form.selected, 'preset:0');
      assert.equal(form.command, 'claude');
      assert.deepEqual(form.args, ['--plan']);
      assert.equal(form.name, 'Claude 预设');
      assert.match(form.startText, /启动 Claude 预设/);

      await selectTerminalOption(c, 'cli:codex');
      form = await readTerminalForm(c);
      assert.equal(form.name, 'Codex');
      assert.deepEqual(form.args, []);

      // Manual name survives CLI switches; command and button still track the real CLI.
      await setValue(c, '#terminal-home [data-term-name]', '交叉评审');
      await selectTerminalOption(c, 'cli:claude');
      form = await readTerminalForm(c);
      assert.equal(form.name, '交叉评审', 'manual name preserved across CLI switch');
      assert.equal(form.command, 'claude');
      assert.match(form.startText, /启动 Claude Code/);
      // Memory off for this interactive fake CLI session.
      await c.eval(`(() => { const label=[...document.querySelectorAll('#terminal-home label.check-row')].find(l=>/记忆|memory/i.test(l.innerText)); const cb=label.querySelector('input'); if(cb.checked) cb.click(); return cb.checked; })()`);
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('fake-claude interactive ready'), 8000, 90, 'fake claude PTY ready');
      const s = (await sessions(c)).sessions[0];
      assert.equal(s.command, 'claude');
      assert.ok(s.title.includes('交叉评审'), `session title uses manual name: ${s.title}`);
      const tileAgent = await c.eval("(document.querySelector('.tile.active .tile-agent')?.innerText || '').trim()");
      assert.ok(tileAgent.includes('Claude Code'), `tile shows real CLI identity: ${tileAgent}`);
      await shot(c, 'u04-manual-name-session.png');

      // Append dialog shares the draft selector; manual name survives switches and clearing restores auto.
      await openNewSessionDialog(c);
      form = await readTerminalForm(c);
      assert.equal(form.cwd, dir, 'append starts from active session folder');
      assert.equal(form.selected, 'cli:codex');
      assert.equal(form.name, 'Codex');
      await setValue(c, '#app-dialog [data-term-name]', '交叉评审');
      await selectTerminalOption(c, 'cli:claude');
      form = await readTerminalForm(c);
      assert.equal(form.name, '交叉评审', 'manual name preserved after switching CLI');
      assert.equal(form.command, 'claude');
      assert.match(form.startText, /启动 Claude Code/);
      await selectTerminalOption(c, 'cli:codex');
      assert.equal((await readTerminalForm(c)).name, '交叉评审');
      await c.eval(`(() => {
        const el = document.querySelector('#app-dialog [data-term-name]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('blur'));
        return true;
      })()`);
      form = await readTerminalForm(c);
      assert.equal(form.name, 'Codex', 'clearing manual name restores automatic name');
      await selectTerminalOption(c, 'cli:claude');
      form = await readTerminalForm(c);
      assert.equal(form.name, 'Claude Code', 'auto name follows CLI after clearing');
      assert.equal(form.command, 'claude');
      assert.match(form.startText, /启动 Claude Code/);
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'append dialog closed');
      assert.equal((await sessions(c)).sessions.length, 1, 'switching cards never starts processes');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('U05: per-option draft preserves exact structured args across switches and real argv', async () => {
    const root = makeTempDir('cli-deck-e2e-u05-');
    const { env, stateDir } = setupTestEnvironment(root);
    const dir = path.join(root, 'project');
    fs.mkdirSync(dir, { recursive: true });
    const reportPath = path.join(stateDir, 'u05-argv.jsonl');
    const special = ['', '中文 空格', '"nested quotes"', "it's", '  lead-trail  '];
    const presetArgs = [ECHO_CLI, 'echo', 'U05', ...special];
    const app = await launchElectron({
      env: { ...env, FAKE_CLI_ARGV_REPORT: reportPath },
      preConfig: {
        language: 'zh',
        theme: 'light',
        defaultCwd: dir,
        presets: [{ name: '特殊参数预设', command: process.execPath, args: presetArgs }]
      }
    });
    const c = app.cdp;
    const readReport = () => {
      if (!fs.existsSync(reportPath)) return [];
      return fs.readFileSync(reportPath, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    };
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      await click(c, '#terminal-home [data-cli-option="preset:0"]');
      let form = await readTerminalForm(c);
      assert.equal(form.command, process.execPath);
      assert.deepEqual(form.args, presetArgs, 'preset args prefilled exactly including empty string and quotes');
      assert.equal(form.name, '特殊参数预设');
      // Repeated selection is idempotent and keeps focus in an argument field.
      await c.eval("document.querySelector('#terminal-home [data-arg-index=\"1\"]').focus(); true");
      for (let i = 0; i < 3; i += 1) await click(c, '#terminal-home [data-cli-option="preset:0"]');
      form = await readTerminalForm(c);
      assert.deepEqual(form.args, presetArgs);
      assert.equal(await c.eval("document.activeElement && document.activeElement.getAttribute('data-arg-index')"), '1', 'focus retained on repeat click');

      await click(c, '#terminal-home [data-cli-option="cli:codex"]');
      form = await readTerminalForm(c);
      assert.equal(form.command, 'codex');
      assert.deepEqual(form.args, [], 'switching away does not carry preset args');
      await click(c, '#terminal-home [data-cli-option="preset:0"]');
      form = await readTerminalForm(c);
      assert.equal(form.command, process.execPath);
      assert.deepEqual(form.args, presetArgs, 'switching back restores original args array');
      assert.equal(form.name, '特殊参数预设');
      assert.equal(readReport().length, 0, 'selecting custom preset never executes it');
      await c.eval(`(() => { const label=[...document.querySelectorAll('#terminal-home label.check-row')].find(l=>/记忆|memory/i.test(l.innerText)); const cb=label.querySelector('input'); if(cb.checked) cb.click(); return cb.checked; })()`);
      await clickDialogPrimary(c);
      const snap = await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 90, 'U05 session READY');
      assert.deepEqual(snap.sessions[0].args, presetArgs, 'session args stored as exact array');
      const report = await waitFor(() => (readReport().length >= 1 ? readReport() : null), 5000, 80, 'argv report');
      assert.deepEqual(report[0].argv, ['echo', 'U05', ...special], 'real child argv matches item by item');
      assert.equal(report[0].cwd.toLowerCase(), dir.toLowerCase());
      await shot(c, 'u05-exact-argv.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('U06: missing CLI, probe timeout, retry, late stale probe and custom path', async () => {
    const root = makeTempDir('cli-deck-e2e-u06a-');
    const { env } = setupTestEnvironment(root);
    const dir = path.join(root, 'project');
    fs.mkdirSync(dir, { recursive: true });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dir, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      await selectTerminalOption(c, 'cli:kimi');
      let form = await readTerminalForm(c);
      assert.equal(form.selected, 'cli:kimi');
      assert.equal(form.startDisabled, true, 'missing CLI is not launchable');
      assert.match(form.notice, /未找到 Kimi Code/);
      const kimiStatus = await c.eval("document.querySelector('#terminal-home [data-cli-option=\"cli:kimi\"] .term-cli-status')?.innerText || ''");
      assert.match(kimiStatus, /未找到命令|not found/i);
      assert.equal(await c.eval("!!document.querySelector('#terminal-home [data-term-reprobe]')"), true, 're-detect action available');
      assert.equal(await c.eval("!!document.querySelector('#terminal-home [data-term-use-custom]')"), true, 'custom path action available');
      await click(c, '#terminal-home [data-term-use-custom]');
      form = await readTerminalForm(c);
      assert.equal(form.selected, 'custom');
      assert.equal(form.command, '', 'custom path starts empty');
      await c.eval(`(() => {
        const el = document.querySelector('#terminal-home [data-term-command]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(process.execPath)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      const reportPath = path.join(root, 'u06-report.jsonl');
      // Reconfigure env report is not inherited after launch; verify no process spawned via session count instead.
      assert.equal((await sessions(c)).sessions.length, 0, 'selecting custom path does not execute it');
      await fillSessionDialog(c, { args: [ECHO_CLI, 'echo', 'U06'] });
      await c.eval(`(() => { const label=[...document.querySelectorAll('#terminal-home label.check-row')].find(l=>/记忆|memory/i.test(l.innerText)); const cb=label.querySelector('input'); if(cb.checked) cb.click(); return cb.checked; })()`);
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 90, 'U06 custom path session');
      assert.equal((await sessions(c)).sessions[0].command, process.execPath);
      await shot(c, 'u06-missing-and-custom-path.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
      void reportPath;
    } finally {
      await app.close();
    }

    // Version timeout → probe error (not missing), then retry succeeds and keeps user selection.
    const root2 = makeTempDir('cli-deck-e2e-u06b-');
    const envBundle = setupTestEnvironment(root2, { hangingAgents: ['kimi'] });
    const dir2 = path.join(root2, 'project');
    fs.mkdirSync(dir2, { recursive: true });
    const app2 = await launchElectron({
      env: { ...envBundle.env, CLI_DECK_TEST_PROBE_TIMEOUT_MS: '1200' },
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dir2, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'terminals');
      await waitFor(async () => c2.eval("!!document.querySelector('#terminal-home [data-term-start]')"), 6000, 50, 'home form');
      const probeState = await waitProbesSettled(c2);
      const kimiProbe = probeState.list.find((p) => p.id === 'kimi');
      assert.ok(kimiProbe, 'kimi probe reported');
      assert.equal(kimiProbe.available, false);
      assert.match(String(kimiProbe.error || ''), /timed out/i, `timeout error: ${JSON.stringify(kimiProbe)}`);
      await selectTerminalOption(c2, 'cli:kimi');
      let form2 = await readTerminalForm(c2);
      assert.equal(form2.selected, 'cli:kimi');
      assert.match(form2.notice, /检测异常|探测异常/);
      assert.equal(form2.startDisabled, false, 'probe error is not treated as missing; explicit attempt allowed');
      const status2 = await c2.eval("document.querySelector('#terminal-home [data-cli-option=\"cli:kimi\"] .term-cli-status')?.innerText || ''");
      assert.match(status2, /探测异常/);
      // Replace hanging shim with working fake CLI and retry without changing user's selection.
      fs.writeFileSync(
        path.join(envBundle.fakeBin, 'kimi.cmd'),
        `@echo off\r\n"${process.execPath}" "${FAKE_CLI}" kimi %*\r\n`,
        'utf8'
      );
      await click(c2, '#terminal-home [data-term-reprobe]');
      await waitFor(async () => {
        const st = await c2.eval('window.cliDeckUI.getAgentProbeState()');
        return st.status === 'ready' && st.list.some((p) => p.id === 'kimi' && p.available === true);
      }, 8000, 100, 'retry probe succeeds');
      form2 = await readTerminalForm(c2);
      assert.equal(form2.selected, 'cli:kimi', 'probe return must not change user selection');
      assert.equal(form2.startDisabled, false);
      const status2b = await c2.eval("document.querySelector('#terminal-home [data-cli-option=\"cli:kimi\"] .term-cli-status')?.innerText || ''");
      assert.match(status2b, /可用/);
      await shot(c2, 'u06-timeout-retry.png');
      assert.equal(pageErrors(c2).length, 0, `page errors app2: ${pageErrors(c2).join('\n')}`);
    } finally {
      await app2.close();
    }

    // Late first probe must not overwrite the user's selection or the newer result.
    const root3 = makeTempDir('cli-deck-e2e-u06c-');
    const env3 = setupTestEnvironment(root3);
    const dir3 = path.join(root3, 'project');
    fs.mkdirSync(dir3, { recursive: true });
    const app3 = await launchElectron({
      env: { ...env3.env, CLI_DECK_TEST_PROBE_DELAY_FIRST_MS: '3500' },
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dir3, presets: [] }
    });
    const c3 = app3.cdp;
    try {
      await nav(c3, 'terminals');
      await waitFor(async () => c3.eval("!!document.querySelector('#terminal-home [data-term-start]')"), 6000, 50, 'home form delayed');
      assert.equal(await c3.eval('window.cliDeckUI.getAgentProbeState().status'), 'probing', 'first probe still pending');
      await selectTerminalOption(c3, 'cli:claude');
      assert.equal((await readTerminalForm(c3)).selected, 'cli:claude');
      await click(c3, '#terminal-home [data-term-reprobe]');
      await waitProbesSettled(c3, 6000);
      assert.equal((await readTerminalForm(c3)).selected, 'cli:claude');
      await sleep(3700);
      const lateForm = await readTerminalForm(c3);
      assert.equal(lateForm.selected, 'cli:claude', 'late probe result did not overwrite selection');
      assert.equal(lateForm.command, 'claude');
      assert.equal(lateForm.name, 'Claude Code');
      assert.equal(await c3.eval('window.cliDeckUI.getAgentProbeState().status'), 'ready');
      await shot(c3, 'u06-late-probe-kept-selection.png');
      assert.equal(pageErrors(c3).length, 0, `page errors app3: ${pageErrors(c3).join('\n')}`);
    } finally {
      await app3.close();
    }
  });

  await test('U07: cold start, recent projects, delete refresh, invalid dir and last terminal close', async () => {
    const root = makeTempDir('cli-deck-e2e-u07-');
    const { env } = setupTestEnvironment(root);
    const dirA = path.join(root, 'default-a');
    const dirs = [];
    for (let i = 1; i <= 6; i += 1) {
      const dir = i <= 2 ? path.join(root, `branch-${i}`, 'app') : path.join(root, `project-${i}`);
      fs.mkdirSync(dir, { recursive: true });
      dirs.push(dir);
    }
    fs.mkdirSync(dirA, { recursive: true });
    const userData = path.join(root, 'userdata');
    const now = Date.now();
    writeProjectMemory(userData, dirA, { lastSeen: now - 200 });
    dirs.forEach((dir, index) => writeProjectMemory(userData, dir, { lastSeen: now - 1000 * (index + 1) }));
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      await waitFor(async () => c.eval("document.querySelectorAll('#terminal-home .term-recent-card .term-recent-row').length === 5"), 8000, 80, 'recent projects rendered');
      const rows = await c.eval(`[...document.querySelectorAll('#terminal-home .term-recent-card .term-recent-row')].map(r => ({ cwd: r.dataset.recentCwd, text: r.innerText, title: r.title }))`);
      assert.deepEqual(rows.map((r) => r.cwd), dirs.slice(0, 5), 'recent projects sorted by lastSeen desc, exclude current, cap 5');
      assert.ok(rows[0].text.includes(dirs[0]) && rows[1].text.includes(dirs[1]), 'full paths shown for same-named folders');
      assert.notEqual(rows[0].cwd.toLowerCase(), rows[1].cwd.toLowerCase());

      // Selecting recent project only changes cwd and keeps CLI/memory draft values.
      await selectTerminalOption(c, 'cli:claude');
      await c.eval(`(() => { const label=[...document.querySelectorAll('#terminal-home label.check-row')].find(l=>/记忆|memory/i.test(l.innerText)); const cb=label.querySelector('input'); if(cb.checked) cb.click(); return cb.checked; })()`);
      await click(c, `#terminal-home .term-recent-card .term-recent-row[data-recent-cwd="${dirs[0].replace(/\\/g, '\\\\')}"]`).catch(async () => {
        await click(c, '#terminal-home .term-recent-card .term-recent-row');
      });
      let form = await readTerminalForm(c);
      assert.equal(form.cwd, dirs[0], 'recent click selects folder');
      assert.equal(form.selected, 'cli:claude', 'recent click keeps CLI choice');
      assert.equal(form.memory, false, 'recent click keeps memory choice');
      assert.equal((await sessions(c)).sessions.length, 0, 'recent click does not run anything');
      const cfg = await c.eval('window.cliDeck.getConfig()');
      assert.equal(cfg.defaultCwd, dirA, 'global default A never rewritten');

      // Delete one memory record → recent list refreshes to include the 6th project.
      const deletedKey = projectKeyFor(dirs[1]);
      await c.eval(`window.cliDeck.deleteProjectMemory(${JSON.stringify(deletedKey)}, false)`);
      await nav(c, 'memory');
      await nav(c, 'terminals');
      await waitFor(async () => c.eval(`document.querySelectorAll('#terminal-home .term-recent-card .term-recent-row').length === 5 && !document.querySelector('#terminal-home .term-recent-card .term-recent-card .term-recent-row[data-recent-cwd="${dirs[1].replace(/\\/g, '\\\\')}"]')`), 8000, 80, 'recent refreshed after delete');
      const rowsAfter = await c.eval(`[...document.querySelectorAll('#terminal-home .term-recent-card .term-recent-row')].map(r => r.dataset.recentCwd)`);
      assert.ok(rowsAfter.includes(dirs[5]), '6th project appears after delete refresh');

      // Invalid directory keeps draft and allows reselect.
      const invalid = path.join(root, 'no-such-folder');
      await click(c, '#terminal-home [data-term-change-dir]');
      await setValue(c, '#terminal-home [data-term-cwd]', invalid);
      assert.equal((await readTerminalForm(c)).cwd, invalid);
      await clickDialogPrimary(c);
      await waitFor(async () => /不存在|重新选择/.test((await c.eval("document.querySelector('#terminal-home .notice.bad').innerText")) || ''), 4000, 60, 'invalid cwd error inline');
      assert.equal((await readTerminalForm(c)).cwd, invalid, 'missing dir retained for correction');
      assert.equal((await sessions(c)).sessions.length, 0);
      await setValue(c, '#terminal-home [data-term-cwd]', dirs[2]);
      assert.equal((await readTerminalForm(c)).cwd, dirs[2]);
      assert.equal(await c.eval("document.querySelector('#terminal-home .notice.bad').hidden"), true, 'error cleared after correction');

      // Start one real session then close it → empty state restored with one primary action.
      await selectTerminalOption(c, 'cli:claude');
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('fake-claude interactive ready'), 8000, 90, 'U07 session ready');
      const id = (await sessions(c)).sessions[0].id;
      await click(c, `.tile[data-session-id="${id}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'menu');
      await c.eval(`(() => { const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes('关闭会话')); btn.click(); return true; })()`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog .danger-fill')"), 4000, 60, 'close confirm');
      await c.eval("document.querySelector('#app-dialog .danger-fill').click(); true");
      await waitFor(async () => (await sessions(c)).sessions.length === 0, 5000, 70, 'last closed');
      await waitFor(async () => c.eval("!!document.querySelector('#terminal-home [data-term-start]')"), 5000, 60, 'home restored');
      const after = await c.eval(`(() => ({
        topbarButtons: document.querySelectorAll('#topbar-actions button').length,
        headHidden: getComputedStyle(document.getElementById('term-head')).display === 'none',
        startCount: document.querySelectorAll('#terminal-home [data-term-start]').length,
        draftCwd: window.cliDeckUI.getTerminalDraft().cwd,
        recent: document.querySelectorAll('#terminal-home .term-recent-card .term-recent-row').length,
        context: document.getElementById('sidebar-context').innerText
      }))()`);
      assert.equal(after.topbarButtons, 0, 'no duplicate topbar new buttons');
      assert.equal(after.headHidden, true, 'input target header hidden in empty state');
      assert.equal(after.startCount, 1, 'one primary start action');
      assert.equal(after.draftCwd, dirA, 'empty draft resets to settings default A');
      assert.equal(after.recent, 5);
      assert.match(after.context, /启动目录/);
      await shot(c, 'u07-empty-restored.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }

    // Brand-new history-less cold start: no empty recent table, single start action.
    const root2 = makeTempDir('cli-deck-e2e-u07b-');
    const env2 = setupTestEnvironment(root2);
    const dir2 = path.join(root2, 'fresh');
    fs.mkdirSync(dir2, { recursive: true });
    const app2 = await launchElectron({
      env: env2.env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dir2, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'terminals');
      await waitTerminalHome(c2);
      const fresh = await c2.eval(`(() => ({
        rows: document.querySelectorAll('#terminal-home .term-recent-card .term-recent-row').length,
        recentHidden: document.querySelector('#terminal-home .term-recent-section').hidden,
        startCount: document.querySelectorAll('#terminal-home [data-term-start]').length,
        cards: document.querySelectorAll('#terminal-home .term-cli-card').length,
        topbarButtons: document.querySelectorAll('#topbar-actions button').length
      }))()`);
      assert.equal(fresh.rows, 0, 'no recent rows with empty history');
      assert.equal(fresh.recentHidden, true, 'empty recent section not rendered');
      assert.equal(fresh.startCount, 1);
      assert.equal(fresh.cards, 4, 'four built-in CLI cards only when no custom presets');
      assert.equal(fresh.topbarButtons, 0);
      assert.equal(pageErrors(c2).length, 0, `page errors fresh: ${pageErrors(c2).join('\n')}`);
    } finally {
      await app2.close();
    }
  });

  await test('U08: memory-off inheritance across append/duplicate/restart and explicit opt-in', async () => {
    const root = makeTempDir('cli-deck-e2e-u08-');
    const { env } = setupTestEnvironment(root);
    const dirA = path.join(root, 'default-a');
    const dirB = path.join(root, 'project-b');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    const userData = path.join(root, 'userdata');
    const memoryRoot = path.join(userData, 'memory');
    writeProjectMemory(userData, dirB, { lastSeen: Date.now() - 60000, sessionCount: 2 });
    const listFiles = () => {
      const out = [];
      const walk = (dir) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const abs = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(abs);
          else out.push(abs);
        }
      };
      walk(memoryRoot);
      return out.sort();
    };
    const snapshotFiles = () => {
      const map = {};
      for (const file of listFiles()) map[file] = sha256(fs.readFileSync(file));
      return map;
    };
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      const before = snapshotFiles();
      await click(c, '#terminal-home [data-term-change-dir]');
      await setValue(c, '#terminal-home [data-term-cwd]', dirB);
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'pid=U08A'],
        name: 'OffMain',
        memory: false
      });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 80, 'U08 session1');
      let snap = await sessions(c);
      const id1 = snap.sessions[0].id;
      assert.equal(snap.sessions[0].memoryEnabled, false);
      const pid1 = Number(/PID=(\d+)/.exec(snap.sessions[0].buffer)[1]);

      // Append inherits off.
      await openNewSessionDialog(c);
      assert.equal((await readTerminalForm(c)).memory, false, 'append inherits memory off');
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'pid=U08B'], name: 'OffAppend' });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 2, 15000);
      await waitFor(async () => (await sessions(c)).sessions[1].buffer.includes('READY echo'), 8000, 80, 'U08 session2');
      snap = await sessions(c);
      const id2 = snap.sessions[1].id;
      assert.equal(snap.sessions[1].memoryEnabled, false);

      // Duplicate inherits off.
      await click(c, `.tile[data-session-id="${id2}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'menu dup');
      await c.eval(`(() => { const btn=[...document.querySelectorAll('#popover-root .popover button')].find(b=>(b.innerText||'').includes('复制会话')); btn.click(); return true; })()`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open"), 4000, 60, 'dup dialog');
      assert.equal((await readTerminalForm(c)).memory, false, 'duplicate inherits memory off');
      await clickDialogPrimary(c);
      await waitSessionCount(c, 3, 15000);
      await waitFor(async () => (await sessions(c)).sessions[2].buffer.includes('READY echo'), 8000, 80, 'U08 session3');
      const id3 = (await sessions(c)).sessions[2].id;
      assert.equal((await sessions(c)).sessions[2].memoryEnabled, false);

      // Restart inherits off.
      await click(c, `.tile[data-session-id="${id3}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'menu restart');
      await c.eval(`(() => { const btn=[...document.querySelectorAll('#popover-root .popover button')].find(b=>(b.innerText||'').includes('重启')); btn.click(); return true; })()`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog button.primary')"), 4000, 60, 'restart confirm');
      await clickDialogPrimary(c);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog [data-term-start]')"), 4000, 60, 'restart form');
      assert.equal((await readTerminalForm(c)).memory, false, 'restart inherits memory off');
      await clickDialogPrimary(c);
      await waitFor(async () => {
        const data = await sessions(c);
        return data.sessions.length === 3 && !data.sessions.some((s) => s.id === id3) && data.sessions.some((s) => s.buffer.includes('READY echo'));
      }, 10000, 90, 'U08 restarted');
      const snapAfterRestart = await sessions(c);
      const id4 = snapAfterRestart.sessions.find((s) => s.id !== id1 && s.id !== id2).id;
      assert.equal(snapAfterRestart.sessions.find((s) => s.id === id4).memoryEnabled, false);
      assert.equal(isPidAlive(pid1), true);

      // Real input then quit all; no logs, summaries, project updates or extra recent paths.
      for (const id of [id1, id2, id4]) {
        await c.eval(`window.cliDeck.writeTerminal(${JSON.stringify(id)}, 'secret-off-${id.slice(0, 4)}\\r'); true`);
        await c.eval(`window.cliDeck.writeTerminal(${JSON.stringify(id)}, 'quit\\r'); true`);
      }
      await waitFor(async () => (await sessions(c)).sessions.every((s) => s.exited), 8000, 80, 'U08 all off exited');
      await sleep(800);
      assert.deepEqual(snapshotFiles(), before, 'memory-off sessions created or modified no files');
      const listOff = await c.eval('window.cliDeck.listProjectMemories(30)');
      assert.equal(listOff.length, 1, 'recent projects unchanged');
      assert.equal(listOff[0].cwd.toLowerCase(), dirB.toLowerCase());
      const projectB = await c.eval(`window.cliDeck.getProjectMemory(${JSON.stringify(dirB)})`);
      assert.equal(projectB.sessionCount, 2, 'project memory count unchanged');

      // Explicitly enabling memory affects only the new session.
      await openNewSessionDialog(c);
      assert.equal((await readTerminalForm(c)).memory, false);
      await c.eval(`(() => { const label=[...document.querySelectorAll('#app-dialog label.check-row')].find(l=>/记忆|memory/i.test(l.innerText)); const cb=label.querySelector('input'); if(!cb.checked) cb.click(); return cb.checked; })()`);
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'pid=U08ON'], name: 'OnSession' });
      await clickDialogPrimary(c);
      await waitFor(async () => (await sessions(c)).sessions.length === 4, 10000, 90, 'U08 on session created');
      await waitFor(async () => (await sessions(c)).sessions.some((s) => s.title.includes('OnSession') && s.buffer.includes('READY echo')), 8000, 80, 'U08 on ready');
      const onSnap = (await sessions(c)).sessions.find((s) => !s.exited && s.memoryEnabled);
      assert.ok(onSnap, 'explicit memory-on session exists');
      assert.equal(onSnap.memoryEnabled, true);
      await c.eval(`window.cliDeck.writeTerminal(${JSON.stringify(onSnap.id)}, 'secret-on\\r'); true`);
      await c.eval(`window.cliDeck.writeTerminal(${JSON.stringify(onSnap.id)}, 'quit\\r'); true`);
      await waitFor(async () => (await sessions(c)).sessions.find((s) => s.id === onSnap.id).exited === true, 8000, 80, 'U08 on exited');
      await sleep(900);
      const after = snapshotFiles();
      assert.ok(Object.keys(after).length > Object.keys(before).length, 'memory-on session wrote new files');
      const projectB2 = await c.eval(`window.cliDeck.getProjectMemory(${JSON.stringify(dirB)})`);
      assert.equal(projectB2.sessionCount, 3, 'only explicit memory-on session was recorded');
      const listOn = await c.eval('window.cliDeck.listProjectMemories(30)');
      assert.equal(listOn.length, 1, 'no extra recent project paths added');
      await shot(c, 'u08-memory-on-off.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('U09: invalid dir, double submit, submit during submitting and immediate non-zero exit', async () => {
    const root = makeTempDir('cli-deck-e2e-u09-');
    const { env } = setupTestEnvironment(root);
    const dirA = path.join(root, 'default-a');
    const dirB = path.join(root, 'valid-b');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'pid=U09MAIN'],
        name: 'U09Main',
        memory: false
      });
      const bad = path.join(root, 'does-not-exist');
      await click(c, '#terminal-home [data-term-change-dir]');
      await setValue(c, '#terminal-home [data-term-cwd]', bad);
      await clickDialogPrimary(c);
      await waitFor(async () => /不存在|重新选择/.test((await c.eval("document.querySelector('#terminal-home .notice.bad').innerText")) || ''), 4000, 60, 'invalid cwd error');
      assert.equal((await sessions(c)).sessions.length, 0, 'invalid cwd never spawns');
      assert.equal((await readTerminalForm(c)).cwd, bad, 'draft preserved for correction');
      await setValue(c, '#terminal-home [data-term-cwd]', dirB);
      assert.equal(await c.eval("document.querySelector('#terminal-home .notice.bad').hidden"), true);

      // Synchronous double click and submit while starting create at most one process.
      await c.eval(`(() => {
        const b = document.querySelector('#terminal-home [data-term-start]');
        b.click(); b.click();
        const form = document.querySelector('#terminal-home form.term-form');
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return true;
      })()`);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 80, 'U09 main READY');
      await sleep(400);
      const one = await sessions(c);
      assert.equal(one.sessions.length, 1, 'at most one session created');
      const main = one.sessions[0];
      const pidMain = Number(/PID=(\d+)/.exec(main.buffer)[1]);
      assert.equal(isPidAlive(pidMain), true);

      // Append a oneshot process that exits immediately with non-zero code.
      await openNewSessionDialog(c);
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'fail', 'U09FAIL'],
        name: 'U09Fail'
      });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 2, 15000);
      await waitFor(async () => {
        const data = await sessions(c);
        const s = data.sessions.find((x) => x.title.includes('U09Fail'));
        return s && s.exited === true ? s : null;
      }, 8000, 80, 'immediate failed exit');
      const failed = (await sessions(c)).sessions.find((x) => x.title.includes('U09Fail'));
      assert.equal(failed.exitCode, 3, 'real non-zero exit code retained');
      await waitFor(async () => {
        return c.eval(`(() => {
          const bar = document.querySelector('.tile[data-session-id="${failed.id}"] .tile-exitbar');
          return Boolean(bar && bar.innerText.includes('退出码 3'));
        })()`);
      }, 4000, 60, 'exit bar shows code 3');
      const afterFail = await sessions(c);
      assert.equal(afterFail.sessions.length, 2, 'old session kept alongside failed session');
      assert.equal(afterFail.sessions.find((s) => s.id === main.id).exited, false);
      assert.equal(isPidAlive(pidMain), true, 'old PTY unchanged');
      const bodyText = await textOf(c, '#view-terminals');
      assert.equal(/AI 已连接|connected to AI/i.test(bodyText), false, 'does not claim AI connected');
      await c.eval(`document.querySelector('.tile[data-session-id="${failed.id}"] .tile-exitbar .restart-mini').click(); true`);
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog [data-term-start]')"), 4000, 60, 'failed session restart form');
      const restartForm = await readTerminalForm(c);
      assert.equal(restartForm.command, process.execPath);
      assert.deepEqual(restartForm.args, [ECHO_CLI, 'fail', 'U09FAIL']);
      assert.equal(restartForm.cwd, dirB, 'exit keeps correctable configuration');
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'restart form closed');

      // Submit twice while starting from append dialog → still exactly one new session.
      await openNewSessionDialog(c);
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'U09ENTER'], name: 'U09Enter' });
      await c.eval(`(() => {
        const form = document.querySelector('#app-dialog form.term-form');
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return true;
      })()`);
      await waitFor(async () => (await sessions(c)).sessions.length === 3, 10000, 90, 'U09 enter session created');
      await sleep(400);
      assert.equal((await sessions(c)).sessions.length, 3, 'duplicate submit ignored while starting');
      await shot(c, 'u09-fail-and-double-submit.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('U10: viewports, languages, themes, long path and keyboard on terminal home/dialog', async () => {
    const root = makeTempDir('cli-deck-e2e-u10-');
    const { env } = setupTestEnvironment(root);
    const longPath = path.join(root, `project-${'a'.repeat(32)}`, `segment-${'b'.repeat(28)}`, 'leaf 中文');
    fs.mkdirSync(longPath, { recursive: true });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: longPath, presets: [] }
    });
    const c = app.cdp;
    const metrics = { screens: [] };
    const homeMetrics = async () =>
      c.eval(`(() => {
        const scroller = document.getElementById('terminal-empty');
        const sr = scroller.getBoundingClientRect();
        const rectOf = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
        };
        const visible = (r) => r && r.width > 0 && r.height > 0 && r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1;
        const cards = [...document.querySelectorAll('#terminal-home .term-cli-card')].map((el) => el.getBoundingClientRect());
        const cols = new Set(cards.map((r) => Math.round(r.left))).size;
        const start = rectOf('#terminal-home [data-term-start]');
        const path = rectOf('#terminal-home .term-project-path');
        const activeCli = rectOf('#terminal-home .term-cli-card.active');
        const memory = rectOf('#terminal-home .term-memory-block .check-row');
        const statusbar = rectOf('.statusbar');
        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          dpr: window.devicePixelRatio,
          theme: document.documentElement.dataset.theme,
          lang: document.documentElement.lang,
          docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
          scroller: { top: Math.round(sr.top), bottom: Math.round(sr.bottom), scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight },
          start, path, activeCli, memory, statusbar,
          startVisible: visible(start),
          pathVisible: visible(path),
          cliVisible: visible(activeCli),
          memoryVisible: visible(memory),
          cols,
          pathTitle: document.querySelector('#terminal-home .term-project-path')?.title || '',
          copyPathVisible: !!document.querySelector('#terminal-home .term-copy-path'),
          startText: (document.querySelector('#terminal-home [data-term-start]')?.innerText || '').trim()
        };
      })()`);
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      for (const [width, height] of [[900, 560], [1240, 780], [1440, 900]]) {
        await setViewport(c, width, height);
        await sleep(220);
        const m = await homeMetrics();
        metrics.screens.push({ name: `zh-light-${width}x${height}-home`, ...m });
        assert.ok(m.innerWidth === width && m.innerHeight === height, `viewport ${width}x${height} actual ${m.innerWidth}x${m.innerHeight}`);
        assert.ok(m.docOverflowX <= 1, `no horizontal overflow at ${width}`);
        assert.equal(m.startVisible, true, `start visible at ${width}x${height}`);
        assert.equal(m.pathVisible, true, `path visible at ${width}x${height}`);
        assert.equal(m.cliVisible, true, `selected CLI visible at ${width}x${height}`);
        assert.equal(m.memoryVisible, true, `memory toggle visible at ${width}x${height}`);
        assert.ok(m.scroller.scrollHeight <= m.scroller.clientHeight + 4, `default home needs no scroll at ${width}x${height}: ${JSON.stringify(m.scroller)}`);
        assert.equal(m.cols, width <= 1100 ? 2 : 4, `CLI columns at ${width}`);
        assert.equal(m.pathTitle, longPath, 'full long path available via title/copy');
        assert.equal(m.copyPathVisible, true);
        assert.ok(m.start.bottom <= m.statusbar.top + 1, 'start not covered by status bar');
        await shot(c, `u10-zh-light-${width}-home.png`);
      }

      // Keyboard tab navigation reaches home controls with visible focus.
      await setViewport(c, 1240, 780);
      await c.eval(`(() => {
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        return true;
      })()`);
      const stops = [];
      for (let i = 0; i < 18; i += 1) {
        await pressKey(c, 'Tab');
        const info = await c.eval(`(() => {
          const el = document.activeElement;
          if (!el) return null;
          const s = getComputedStyle(el);
          return {
            id: el.id || '',
            cls: String(el.className || '').slice(0, 60),
            option: el.dataset ? el.dataset.cliOption || '' : '',
            start: el.dataset ? el.dataset.termStart || '' : '',
            focusVisible: el.matches(':focus-visible'),
            outline: s.outlineStyle + ' ' + s.outlineWidth
          };
        })()`);
        if (info) stops.push(info);
      }
      assert.ok(stops.some((s) => s.option), `Tab reaches CLI cards: ${JSON.stringify(stops)}`);
      assert.ok(stops.some((s) => s.start), 'Tab reaches start button');
      assert.ok(stops.some((s) => s.focusVisible && /solid/.test(s.outline)), 'keyboard focus outline visible');

      // Theme switch via UI keeps draft and layout; capture dark.
      await click(c, '#theme-toggle-button');
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 3000, 50, 'theme popover');
      await c.eval(`(() => { const btn=[...document.querySelectorAll('#popover-root .popover button')].find(b=>(b.innerText||'').includes('深色')); if(!btn) throw new Error('dark item missing'); btn.click(); return true; })()`);
      await waitFor(async () => (await c.eval("document.documentElement.dataset.theme")) === 'dark', 4000, 60, 'dark theme applied');
      await sleep(200);
      assert.equal((await readTerminalForm(c)).name, 'Codex', 'theme switch keeps draft');
      const darkM = await homeMetrics();
      assert.equal(darkM.startVisible, true);
      await shot(c, 'u10-zh-dark-1240-home.png');

      // Language switch via UI rebuilds labels without losing draft.
      await click(c, '#language-button');
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 3000, 50, 'language popover');
      await c.eval(`(() => { const btn=[...document.querySelectorAll('#popover-root .popover button')].find(b=>(b.innerText||'').trim().includes('English')); if(!btn) throw new Error('English item missing'); btn.click(); return true; })()`);
      await waitFor(async () => (await c.eval("window.i18n.current()")) === 'en', 4000, 60, 'english applied');
      await waitFor(async () => /Start/i.test((await c.eval("document.querySelector('#terminal-home [data-term-start]').innerText")) || ''), 4000, 60, 'localized start button');
      await sleep(200);
      const enForm = await readTerminalForm(c);
      assert.equal(enForm.selected, 'cli:codex');
      assert.equal(enForm.name, 'Codex');
      await shot(c, 'u10-en-dark-1240-home.png');
      await setViewport(c, 900, 560);
      await sleep(220);
      const en900 = await homeMetrics();
      assert.equal(en900.innerWidth, 900);
      assert.equal(en900.startVisible, true);
      assert.equal(en900.lang, 'en');
      await shot(c, 'u10-en-dark-900-home.png');
      metrics.screens.push({ name: 'en-dark-900x560-home', ...en900 });

      // Append dialog at 900x560 shows folder, CLI cards, memory and single start without scrolling.
      await setViewport(c, 900, 560);
      await sleep(150);
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'U10'],
        name: 'U10',
        memory: false
      });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 80, 'U10 session ready');
      await click(c, '#topbar-actions button.primary');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('#app-dialog [data-term-start]')"), 4000, 60, 'U10 append dialog');
      await sleep(150);
      const dlgMetrics = await c.eval(`(() => {
        const d = document.getElementById('app-dialog');
        const body = d.querySelector('.modal-body');
        const dr = d.getBoundingClientRect();
        const br = body.getBoundingClientRect();
        const rectOf = (sel) => { const el = d.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; };
        const inside = (r) => r && r.w > 0 && r.h > 0 && r.top >= Math.max(dr.top, br.top) - 1 && r.bottom <= Math.min(dr.bottom, br.bottom) + 1 && r.left >= dr.left - 1 && r.right <= dr.right + 1;
        return {
          dialog: { top: Math.round(dr.top), bottom: Math.round(dr.bottom), left: Math.round(dr.left), right: Math.round(dr.right) },
          dialogWithinViewport: dr.top >= -1 && dr.left >= -1 && dr.bottom <= window.innerHeight + 1 && dr.right <= window.innerWidth + 1,
          bodyScroll: { scrollTop: body.scrollTop, scrollHeight: body.scrollHeight, clientHeight: body.clientHeight },
          path: rectOf('.term-project-path'),
          activeCli: rectOf('.term-cli-card.active, [data-cli-option="custom"].active'),
          memory: rectOf('.term-memory-block .check-row'),
          start: rectOf('[data-term-start]'),
          pathInside: inside(rectOf('.term-project-path')),
          cliInside: inside(rectOf('.term-cli-card.active, [data-cli-option="custom"].active')),
          memoryInside: inside(rectOf('.term-memory-block .check-row')),
          startInside: inside(rectOf('[data-term-start]'))
        };
      })()`);
      assert.equal(dlgMetrics.dialogWithinViewport, true, `dialog fits 900x560: ${JSON.stringify(dlgMetrics)}`);
      assert.equal(dlgMetrics.pathInside, true, 'append folder path visible');
      assert.equal(dlgMetrics.cliInside, true, 'append CLI active visible');
      assert.equal(dlgMetrics.memoryInside, true, 'append memory toggle visible');
      assert.equal(dlgMetrics.startInside, true, 'append single start visible');
      assert.equal(dlgMetrics.bodyScroll.scrollTop, 0);
      assert.ok(dlgMetrics.bodyScroll.scrollHeight <= dlgMetrics.bodyScroll.clientHeight + 4, `append dialog default needs no scroll: ${JSON.stringify(dlgMetrics.bodyScroll)}`);
      await shot(c, 'u10-en-dark-900-append-dialog.png');
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'append closed');
      metrics.screens.push({ name: 'en-dark-900x560-append-dialog', ...dlgMetrics });
      fs.mkdirSync(EVIDENCE, { recursive: true });
      fs.writeFileSync(path.join(EVIDENCE, 'u10-metrics.json'), JSON.stringify(metrics, null, 2), 'utf8');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('U11: async probe/theme/panel switches and other terminal exit never overwrite draft or PTYs', async () => {
    const root = makeTempDir('cli-deck-e2e-u11-');
    const { env, stateDir } = setupTestEnvironment(root);
    const dir = path.join(root, 'project');
    fs.mkdirSync(dir, { recursive: true });
    const reportPath = path.join(stateDir, 'u11-argv.jsonl');
    const app = await launchElectron({
      env: { ...env, CLI_DECK_TEST_PROBE_DELAY_FIRST_MS: '2200', FAKE_CLI_ARGV_REPORT: reportPath },
      preConfig: { language: 'zh', theme: 'auto', defaultCwd: dir, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitFor(async () => c.eval("!!document.querySelector('#terminal-home [data-term-start]')"), 6000, 50, 'home form');
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, {
        command: process.execPath,
        args: [ECHO_CLI, 'echo', 'pid=U11A'],
        name: '草稿U11',
        memory: false
      });
      await fillSessionDialog(c, { args: [ECHO_CLI, 'echo', 'pid=U11A', 'keep-me'] });
      await c.eval("document.querySelector('#terminal-home [data-arg-index=\"1\"]').focus(); true");
      await waitProbesSettled(c);
      let form = await readTerminalForm(c);
      assert.equal(form.name, '草稿U11');
      assert.deepEqual(form.args, [ECHO_CLI, 'echo', 'pid=U11A', 'keep-me']);
      assert.equal(await c.eval("document.activeElement && document.activeElement.getAttribute('data-arg-index')"), '1', 'late probe keeps focus in arg input');

      // System theme change while editing: rebuild must preserve focus/draft.
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await waitFor(async () => (await c.eval("document.documentElement.dataset.theme")) === 'dark', 4000, 60, 'auto theme follows dark');
      await sleep(150);
      form = await readTerminalForm(c);
      assert.equal(form.name, '草稿U11');
      assert.deepEqual(form.args, [ECHO_CLI, 'echo', 'pid=U11A', 'keep-me']);
      assert.equal(await c.eval("document.activeElement && (document.activeElement.getAttribute('data-term-name') !== null ? 'name' : document.activeElement.getAttribute('data-arg-index'))"), '1', 'theme rebuild preserves input focus');
      await c.send('Emulation.setEmulatedMedia', { features: [] });

      // Multi-panel switch keeps terminal draft.
      await nav(c, 'memory');
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows #wf-objective')"), 6000, 60, 'composer loaded');
      await nav(c, 'terminals');
      await waitFor(async () => c.eval("!!document.querySelector('#terminal-home [data-term-start]')"), 5000, 60, 'home again');
      form = await readTerminalForm(c);
      assert.equal(form.name, '草稿U11');
      assert.deepEqual(form.args, [ECHO_CLI, 'echo', 'pid=U11A', 'keep-me']);
      assert.equal(form.selected, 'custom');
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 80, 'U11 first ready');
      const first = (await sessions(c)).sessions[0];
      const pid1 = Number(/PID=(\d+)/.exec(first.buffer)[1]);

      // Second session then edit append dialog while second exits and probes refresh.
      await openNewSessionDialog(c);
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'pid=U11B'], name: 'U11Second' });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 2, 15000);
      await waitFor(async () => (await sessions(c)).sessions[1].buffer.includes('READY echo'), 8000, 80, 'U11 second ready');
      const second = (await sessions(c)).sessions[1];
      const pid2 = Number(/PID=(\d+)/.exec(second.buffer)[1]);
      // Select first as active.
      await c.eval(`(() => { const el = document.querySelector('.tile[data-session-id="${first.id}"]'); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true; })()`);
      await sleep(100);
      await openNewSessionDialog(c);
      await click(c, '#app-dialog [data-term-advanced-toggle]');
      await fillSessionDialog(c, { name: 'U11Draft' });
      await c.eval(`(() => {
        const b = [...document.querySelectorAll('#app-dialog button')].find(x => /添加参数|Add argument/.test(x.innerText));
        if (b) b.click();
        return true;
      })()`);
      await setValue(c, '#app-dialog [data-arg-index="0"]', 'held-value');
      await sleep(140);
      await c.eval("document.querySelector('#app-dialog [data-term-name]').focus(); true");
      // Other terminal exits and a forced probe refresh happen while editing the draft.
      await c.eval(`window.cliDeck.writeTerminal(${JSON.stringify(second.id)}, 'quit\\r'); true`);
      await waitFor(async () => (await sessions(c)).sessions.find((s) => s.id === second.id).exited === true, 8000, 80, 'other terminal exited');
      await c.eval("window.cliDeckUI.refreshAgentProbes({ force: true }); true");
      await waitProbesSettled(c);
      const dlg = await readTerminalForm(c);
      assert.equal(dlg.name, 'U11Draft', 'draft survives other terminal exit and probe refresh');
      assert.deepEqual(dlg.args, ['held-value']);
      assert.equal(await c.eval("document.activeElement && document.activeElement.getAttribute('data-term-name') !== null"), true, 'focus kept in dialog input');
      assert.equal(isPidAlive(pid1), true, 'first PTY not restarted');
      assert.equal((await sessions(c)).sessions.find((s) => s.id === first.id).cols > 0, true);
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'append closed');
      // Existing PTY still routes input to the right session and is not restarted.
      await c.eval(`(() => { const el = document.querySelector('.tile[data-session-id="${first.id}"]'); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true; })()`);
      await waitFor(async () => (await sessions(c)).activeId === first.id, 4000, 60, 'first active');
      await typeInTerminal(c, 'u11-token');
      await waitFor(async () => (await sessions(c)).sessions.find((s) => s.id === first.id).buffer.includes('ECHO pid=U11A "u11-token'), 5000, 80, 'first session echo');
      assert.equal((await sessions(c)).sessions.find((s) => s.id === first.id).buffer.includes('ECHO pid=U11B "u11-token'), false, 'no crosstalk to other session');
      assert.equal(isPidAlive(pid1), true);
      assert.equal(isPidAlive(pid2), false);
      await shot(c, 'u11-draft-preserved.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  // -------------------------------------------------------------------------
  // Launch v2 · OX01–OX06 orchestrator acceptance
  // -------------------------------------------------------------------------
  await test('OX01: fresh orchestrator opens editor directly with two-step review/start', async () => {
    const root = makeTempDir('cli-deck-e2e-ox01-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# OX01\n',
      'test.js': 'console.log("OX01 TEST OK"); process.exit(0);\n'
    });
    const userData = path.join(root, 'userdata');
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer mounted');
      await waitProbesSettled(c);
      assert.equal(await c.eval("window.CliDeckWorkflow.getPage()"), 'compose');
      assert.equal(await c.eval("document.querySelectorAll('.wf-empty-card, .wf-empty').length"), 0, 'no tutorial page');
      assert.equal(await c.eval("document.querySelectorAll('#topbar-actions button').length"), 0, 'no duplicate new button');
      assert.equal(await c.eval("document.activeElement && document.activeElement.id"), 'wf-objective', 'goal textarea focused on entry');
      assert.equal(await c.eval("document.querySelectorAll('#view-workflows [data-wf-page=\"compose\"] textarea#wf-objective').length"), 1, 'single starting input');
      const draft0 = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft0.cwd, repo);
      assert.equal(draft0.roles.planner, 'claude');
      assert.equal(draft0.roles.implementer, 'codex');
      assert.equal(draft0.roles.reviewer, 'claude');
      assert.equal(draft0.useWorktree, true);
      await waitComposerInspectState(c, ['ok']);
      await setValue(c, '#wf-objective', 'OX01 直接输入目标');
      await waitComposerReady(c);
      const runsBefore = (await c.eval('window.cliDeck.getWorkflowState()')).runs.length;
      assert.equal(runsBefore, 0, 'no run before review');
      assert.equal(fs.existsSync(path.join(userData, 'workflows', 'worktrees')), false, 'no worktree before confirm');
      await openWorkflowReview(c);
      assert.equal((await c.eval('window.cliDeck.getWorkflowState()')).runs.length, 0, 'review creates no run');
      await shot(c, 'ox01-compose.png');
      await click(c, '[data-preview-back]');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'review closed');
      await click(c, '[data-wf-preview]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-preview-start]')"), 6000, 60, 'review reopened');
      await shot(c, 'ox01-review.png');
      await confirmWorkflowStart(c);
      const state = await c.eval('window.cliDeck.getWorkflowState()');
      assert.equal(state.runs.length, 1);
      const run = state.runs[0];
      assert.equal(run.objective, 'OX01 直接输入目标');
      assert.deepEqual(run.roles, { planner: 'claude', implementer: 'codex', reviewer: 'claude' });
      assert.equal(run.useWorktree, true);
      assert.equal(await c.eval('window.CliDeckWorkflow.getDraft() === null'), true);
      assert.equal(await c.eval("document.querySelectorAll('#topbar-actions button').length"), 1, 'one new task button on detail');
      await waitRunTerminal(c, run.id, 30000);
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('OX02: terminal session menu, empty-state entry and history reuse cwd sources', async () => {
    const root = makeTempDir('cli-deck-e2e-ox02-');
    const { env } = setupTestEnvironment(root);
    const dirA = path.join(root, 'dir-a');
    const dirB = path.join(root, 'dir-b');
    const dirC = path.join(root, 'dir-c');
    const dirD = path.join(root, 'repo-d');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    fs.mkdirSync(dirC, { recursive: true });
    initGitRepo(dirD, { 'README.md': '# OX02 D\n' });
    const app = await launchElectron({
      userData: path.join(root, 'ud1'),
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'terminals');
      await waitTerminalHome(c);
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'pid=OX02A'], name: 'OX02A', memory: false });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 1, 15000);
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('READY echo'), 8000, 80, 'OX02 A ready');
      const idA = (await sessions(c)).sessions[0].id;
      await typeInTerminal(c, 'secret-terminal-input');
      await waitFor(async () => (await sessions(c)).sessions[0].buffer.includes('secret-terminal-input'), 4000, 80, 'terminal input shown');

      await openNewSessionDialog(c);
      await click(c, '#app-dialog [data-term-change-dir]');
      await setValue(c, '#app-dialog [data-term-cwd]', dirB);
      await selectTerminalOption(c, 'custom');
      await fillSessionDialog(c, { command: process.execPath, args: [ECHO_CLI, 'echo', 'pid=OX02B'], name: 'OX02B' });
      await clickDialogPrimary(c);
      await waitSessionCount(c, 2, 15000);
      await waitFor(async () => (await sessions(c)).sessions[1].buffer.includes('READY echo'), 8000, 80, 'OX02 B ready');
      const idB = (await sessions(c)).sessions[1].id;
      assert.equal((await sessions(c)).sessions[1].cwd, dirB);
      await typeInTerminal(c, 'secret-b-input');

      // Active session A; use B's tile menu to enter orchestration.
      await c.eval(`(() => { const el = document.querySelector('.tile[data-session-id="${idA}"]'); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true; })()`);
      await waitFor(async () => (await sessions(c)).activeId === idA, 4000, 60, 'A active');
      await click(c, `.tile[data-session-id="${idB}"] button[aria-label="会话操作"]`);
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 4000, 60, 'B menu open');
      await c.eval(`(() => {
        const btn = [...document.querySelectorAll('#popover-root .popover button')].find((b) => (b.innerText || '').includes('在此项目编排任务'));
        if (!btn) throw new Error('orchestrate menu item missing');
        btn.click();
        return true;
      })()`);
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer from B menu');
      await waitProbesSettled(c);
      let draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft.cwd, dirB, 'session menu entry binds operated session cwd B');
      assert.equal(draft.source, 'terminal-session');
      assert.equal(draft.objective, '');
      assert.equal(draft.testCommand, '');
      assert.match(await textOf(c, '.wf-composer-source'), /工作流记录/);
      assert.equal((await textOf(c, '#view-workflows')).includes('secret-b-input'), false, 'terminal input not captured');
      assert.equal((await textOf(c, '#view-workflows')).includes('OX02B'), false, 'session name/args not captured');
      assert.equal((await sessions(c)).sessions.length, 2, 'PTYs remain running');
      await setValue(c, '#wf-objective', 'OX02-B-EDIT');
      await sleep(100);
      assert.equal(JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).objective, 'OX02-B-EDIT');
      assert.equal(pageErrors(c).length, 0, `page errors app1: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }

    // App 2: empty terminal selects C, then explicit replace with history D.
    const userData2 = path.join(root, 'ud2');
    const runD = await createColdFixtureRun(userData2, dirD, {
      objective: 'OX02-D-HISTORY 历史 D',
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: '',
      maxFixRounds: 0
    });
    const app2 = await launchElectron({
      userData: userData2,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: dirA, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'terminals');
      await waitTerminalHome(c2);
      await click(c2, '[data-term-change-dir]');
      await setValue(c2, '#terminal-home [data-term-cwd]', dirC);
      await click(c2, '[data-term-orchestrate]');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer from empty terminal');
      await waitProbesSettled(c2);
      let draft2 = JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft2.cwd, dirC, 'terminal empty entry carries selected cwd C');
      assert.equal(draft2.source, 'terminal-empty');
      assert.match(await textOf(c2, '.wf-composer-source'), /工作流记录/);
      await setValue(c2, '#wf-objective', 'OX02-C-EDIT');
      await setValue(c2, '#wf-test-command', 'node test.js');
      // History exists in sidebar: switch to detail D and attempt reuse while draft is edited.
      await waitFor(async () => c2.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${runD.id}"]')`), 6000, 60, 'sidebar D');
      await click(c2, `#sidebar-context .context-item[data-run-id="${runD.id}"]`);
      await waitFor(async () => c2.eval(`window.CliDeckWorkflow.getPage() === 'detail' && window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(runD.id)}`), 5000, 60, 'detail D');
      await click(c2, '[data-wf-action="reuse"]');
      await waitFor(async () => c2.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-wf-draft-continue]')"), 4000, 60, 'replace confirm shown');
      const preserved = JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(preserved.objective, 'OX02-C-EDIT', 'edits preserved while confirm is open');
      assert.equal(preserved.cwd, dirC);
      await click(c2, '[data-wf-draft-continue]');
      await waitFor(async () => c2.eval("window.CliDeckWorkflow.getPage() === 'compose' && !document.getElementById('app-dialog').open"), 5000, 60, 'continue editing old draft');
      draft2 = JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft2.objective, 'OX02-C-EDIT', 'continue keeps old draft');
      assert.equal(draft2.cwd, dirC);
      assert.equal(draft2.testCommand, 'node test.js');
      await click(c2, `#sidebar-context .context-item[data-run-id="${runD.id}"]`);
      await waitFor(async () => c2.eval("window.CliDeckWorkflow.getPage() === 'detail'"), 4000, 60, 'detail D again');
      await click(c2, '[data-wf-action="reuse"]');
      await waitFor(async () => c2.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-wf-draft-replace]')"), 4000, 60, 'replace confirm again');
      await click(c2, '[data-wf-draft-replace]');
      await waitFor(async () => c2.eval("window.CliDeckWorkflow.getPage() === 'compose' && !document.getElementById('app-dialog').open"), 5000, 60, 'replaced with history draft');
      draft2 = JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft2.cwd, dirD, 'reuse uses historical run cwd D');
      assert.equal(draft2.objective, 'OX02-D-HISTORY 历史 D');
      assert.equal(draft2.reused, true);
      assert.equal(draft2.useWorktree, true);
      assert.match(await textOf(c2, '.wf-composer-source'), new RegExp(runD.id));
      await shot(c2, 'ox02-history-reuse.png');
      assert.equal(pageErrors(c2).length, 0, `page errors app2: ${pageErrors(c2).join('\n')}`);
    } finally {
      await app2.close();
    }
  });

  await test('OX03: non-git, no HEAD, missing path, explicit direct and late inspect A vs B', async () => {
    const root = makeTempDir('cli-deck-e2e-ox03-');
    const { env } = setupTestEnvironment(root);
    const nonGit = path.join(root, 'plain-folder');
    const noHead = path.join(root, 'empty-git');
    const invalid = path.join(root, 'missing-folder');
    fs.mkdirSync(nonGit, { recursive: true });
    fs.mkdirSync(noHead, { recursive: true });
    git(['init', '-q'], noHead);
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: nonGit, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer');
      await waitProbesSettled(c);
      await setValue(c, '#wf-objective', 'OX03 项目阻断');
      await waitComposerInspectState(c, ['blocked']);
      assert.match(await textOf(c, '.wf-composer-project-alert'), /非 Git|Git|无法创建独立工作树/);
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true);
      assert.match(await textOf(c, '[data-wf-block-reason]'), /Git|独立|隔离|项目/);
      assert.equal(JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).useWorktree, true, 'no silent direct fallback');
      assert.equal(await c.eval("!!document.querySelector('[data-wf-project-choose]')"), true, 'choose project action present');
      assert.equal(await c.eval("!!document.querySelector('[data-wf-use-direct]')"), true, 'explicit direct action present');

      await click(c, '[data-wf-project-toggle]');
      await setValue(c, '#wf-cwd', invalid);
      await sleep(420);
      await waitComposerInspectState(c, ['blocked']);
      assert.match(await textOf(c, '.wf-composer-project-alert'), /不存在|unavailable|missing/i);
      assert.equal(await c.eval("document.querySelector('#wf-cwd').value"), invalid);
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true);
      assert.equal(await c.eval("!!document.querySelector('[data-wf-use-direct]')"), false, 'missing path cannot direct-run');

      await setValue(c, '#wf-cwd', noHead);
      await sleep(420);
      await waitComposerInspectState(c, ['blocked']);
      const noHeadText = await textOf(c, '.wf-composer-project-alert');
      assert.match(noHeadText, /提交|HEAD|Git/i);
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true);

      // Explicit direct mode on non-git folder works but requires confirmation at review.
      await setValue(c, '#wf-cwd', nonGit);
      await sleep(420);
      await waitComposerInspectState(c, ['blocked']);
      await click(c, '[data-wf-use-direct]');
      await waitComposerInspectState(c, ['ok']);
      assert.equal(JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).useWorktree, false);
      await setValue(c, '#wf-objective', 'OX03 direct explicit');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      assert.match(await textOf(c, '#app-dialog'), /直接|Direct/);
      assert.equal(await c.eval("document.querySelector('[data-preview-start]').disabled"), true, 'direct start needs checkbox');
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'review closed');
      assert.equal((await c.eval('window.cliDeck.getWorkflowState()')).runs.length, 0);
      assert.equal(pageErrors(c).length, 0, `page errors app1: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }

    // Delayed inspect for A must not overwrite later B result or let B start with A preview.
    const root2 = makeTempDir('cli-deck-e2e-ox03b-');
    const env2 = setupTestEnvironment(root2);
    const repoA = path.join(root2, 'repo-a');
    const repoB = path.join(root2, 'repo-b');
    const headA = initGitRepo(repoA, { 'README.md': '# A\n', 'a.txt': 'a\n' });
    const headB = initGitRepo(repoB, { 'README.md': '# B\n', 'b.txt': 'b\n' });
    const app2 = await launchElectron({
      env: { ...env2.env, CLI_DECK_TEST_INSPECT_DELAY_FIRST_MS: '2400' },
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repoA, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'workflows');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer A');
      await waitProbesSettled(c2);
      await click(c2, '[data-wf-project-toggle]');
      await setValue(c2, '#wf-cwd', repoB);
      await sleep(420);
      await waitComposerInspectState(c2, ['ok'], 7000);
      assert.equal(await c2.eval("document.querySelector('#wf-cwd').value"), repoB);
      await sleep(2600);
      assert.equal(await c2.eval("document.querySelector('#wf-cwd').value"), repoB, 'late A inspect did not overwrite B');
      assert.equal(JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).cwd, repoB);
      assert.equal(await c2.eval("document.querySelector('#view-workflows [data-wf-page=\"compose\"]').dataset.inspectState"), 'ok');
      await setValue(c2, '#wf-objective', 'OX03 A晚于B');
      await waitComposerReady(c2);
      await openWorkflowReview(c2);
      const reviewText = await textOf(c2, '#app-dialog');
      assert.ok(reviewText.includes(repoB), `review points at B: ${reviewText.slice(0, 200)}`);
      assert.ok(reviewText.includes(headB.slice(0, 7)), 'review uses B HEAD');
      assert.equal(reviewText.includes(headA.slice(0, 7)), false, 'review does not use A HEAD');
      await click(c2, '[data-preview-back]');
      await waitFor(async () => !(await c2.eval("document.getElementById('app-dialog').open")), 4000, 60, 'review closed B');
      assert.equal((await c2.eval('window.cliDeck.getWorkflowState()')).runs.length, 0);
      await shot(c2, 'ox03-late-inspect-kept-b.png');
      assert.equal(pageErrors(c2).length, 0, `page errors app2: ${pageErrors(c2).join('\n')}`);
    } finally {
      await app2.close();
    }
  });

  await test('OX04: single Codex/Claude, no CLI, probe timeout and later-unavailable role', async () => {
    // Only Codex: same tool handles all stages and can execute a run.
    const root1 = makeTempDir('cli-deck-e2e-ox04-codex-');
    const env1 = setupTestEnvironment(root1, { agents: ['codex'] });
    const repo1 = path.join(root1, 'repo');
    initGitRepo(repo1, { 'README.md': '# OX04 codex\n', 'test.js': 'console.log("OK"); process.exit(0);\n' });
    const app1 = await launchElectron({
      env: env1.env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo1, presets: [] }
    });
    const c1 = app1.cdp;
    try {
      await nav(c1, 'workflows');
      await waitFor(async () => c1.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer codex');
      await waitProbesSettled(c1);
      await waitComposerInspectState(c1, ['ok']);
      const draft1 = JSON.parse(await c1.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.deepEqual(draft1.roles, { planner: 'codex', implementer: 'codex', reviewer: 'codex' });
      assert.match(await textOf(c1, '.wf-composer-roles-area'), /只有 Codex|同一工具/);
      await setValue(c1, '#wf-objective', 'OX04 仅 Codex 分阶段');
      await setValue(c1, '#wf-test-command', 'node test.js');
      await waitComposerReady(c1);
      await openWorkflowReview(c1);
      const review1 = await textOf(c1, '#app-dialog');
      assert.match(review1, /规划 Codex/);
      assert.match(review1, /实现 Codex/);
      assert.match(review1, /评审 Codex/);
      await shot(c1, 'ox04-only-codex.png');
      await confirmWorkflowStart(c1);
      const run1 = (await c1.eval('window.cliDeck.getWorkflowState()')).runs[0];
      assert.deepEqual(run1.roles, { planner: 'codex', implementer: 'codex', reviewer: 'codex' });
      const finished1 = await waitRunTerminal(c1, run1.id, 30000);
      assert.equal(finished1.status, 'completed');
      assert.equal(finished1.decision.kind, 'ready');
      const kinds1 = finished1.stages.map((s) => s.kind);
      assert.ok(kinds1.includes('plan') && kinds1.includes('implement') && kinds1.includes('review') && kinds1.includes('test'), JSON.stringify(kinds1));
      assert.equal(pageErrors(c1).length, 0, `page errors codex: ${pageErrors(c1).join('\n')}`);
    } finally {
      await app1.close();
    }

    // Only Claude: same-tool stages selected in editor/preview.
    const root2 = makeTempDir('cli-deck-e2e-ox04-claude-');
    const env2 = setupTestEnvironment(root2, { agents: ['claude'] });
    const repo2 = path.join(root2, 'repo');
    initGitRepo(repo2, { 'README.md': '# OX04 claude\n' });
    const app2 = await launchElectron({
      env: env2.env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo2, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'workflows');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer claude');
      await waitProbesSettled(c2);
      await waitComposerInspectState(c2, ['ok']);
      const draft2 = JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.deepEqual(draft2.roles, { planner: 'claude', implementer: 'claude', reviewer: 'claude' });
      assert.match(await textOf(c2, '.wf-composer-roles-area'), /只有 Claude Code|同一工具/);
      await setValue(c2, '#wf-objective', 'OX04 仅 Claude');
      await waitComposerReady(c2);
      await openWorkflowReview(c2);
      const review2 = await textOf(c2, '#app-dialog');
      assert.match(review2, /规划 Claude Code/);
      assert.match(review2, /实现 Claude Code/);
      assert.match(review2, /评审 Claude Code/);
      await shot(c2, 'ox04-only-claude.png');
      await pressKey(c2, 'Escape');
      await waitFor(async () => !(await c2.eval("document.getElementById('app-dialog').open")), 4000, 60, 'claude review closed');
      assert.equal((await c2.eval('window.cliDeck.getWorkflowState()')).runs.length, 0);
    } finally {
      await app2.close();
    }

    // None available: editable but not runnable.
    const root3 = makeTempDir('cli-deck-e2e-ox04-none-');
    const env3 = setupTestEnvironment(root3, { agents: [] });
    const repo3 = path.join(root3, 'repo');
    initGitRepo(repo3, { 'README.md': '# OX04 none\n' });
    const app3 = await launchElectron({
      env: env3.env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo3, presets: [] }
    });
    const c3 = app3.cdp;
    try {
      await nav(c3, 'workflows');
      await waitFor(async () => c3.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer none');
      await waitProbesSettled(c3);
      await waitComposerInspectState(c3, ['ok']);
      const draft3 = JSON.parse(await c3.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft3.roles.implementer, '', 'no missing preferred[0] selected');
      assert.match(await textOf(c3, '.wf-composer-roles-area'), /没有可用 CLI|No supported CLI/);
      assert.equal(await c3.eval("document.querySelector('[data-wf-preview]').disabled"), true);
      await setValue(c3, '#wf-objective', 'OX04 无可用 CLI 仍可编辑');
      assert.equal(JSON.parse(await c3.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).objective, 'OX04 无可用 CLI 仍可编辑');
      assert.equal(await c3.eval("document.querySelector('[data-wf-preview]').disabled"), true);
      await shot(c3, 'ox04-no-cli.png');
    } finally {
      await app3.close();
    }

    // Version timeout: probe error is not silently treated as available or missing, other tools remain usable.
    const root4 = makeTempDir('cli-deck-e2e-ox04-timeout-');
    const env4 = setupTestEnvironment(root4, { hangingAgents: ['kimi'] });
    const repo4 = path.join(root4, 'repo');
    initGitRepo(repo4, { 'README.md': '# OX04 timeout\n' });
    const app4 = await launchElectron({
      env: { ...env4.env, CLI_DECK_TEST_PROBE_TIMEOUT_MS: '1200' },
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo4, presets: [] }
    });
    const c4 = app4.cdp;
    try {
      await nav(c4, 'workflows');
      await waitFor(async () => c4.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer timeout');
      const probeState = await waitProbesSettled(c4);
      const kimi = probeState.list.find((p) => p.id === 'kimi');
      assert.match(String(kimi && kimi.error), /timed out/i);
      await waitComposerInspectState(c4, ['ok']);
      const draft4 = JSON.parse(await c4.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft4.roles.implementer, 'codex');
      assert.notEqual(draft4.roles.reviewer, 'kimi');
      const kimiOpt = await c4.eval(`(() => { const sel = document.querySelector('#wf-role-reviewer'); const opt = [...sel.options].find(o => o.value === 'kimi'); return opt ? { text: opt.textContent, disabled: opt.disabled } : null; })()`);
      assert.ok(kimiOpt && kimiOpt.disabled, 'timed out tool is not selectable');
      await setValue(c4, '#wf-objective', 'OX04 超时仍可用其他工具');
      await waitComposerReady(c4);
      await shot(c4, 'ox04-timeout.png');
    } finally {
      await app4.close();
    }

    // User-selected role becomes unavailable later: kept, flagged, explicit replacement only.
    const root5 = makeTempDir('cli-deck-e2e-ox04-later-');
    const env5 = setupTestEnvironment(root5);
    const repo5 = path.join(root5, 'repo');
    initGitRepo(repo5, { 'README.md': '# OX04 later\n' });
    const app5 = await launchElectron({
      env: env5.env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo5, presets: [] }
    });
    const c5 = app5.cdp;
    try {
      await nav(c5, 'workflows');
      await waitFor(async () => c5.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer later');
      await waitProbesSettled(c5);
      await waitComposerInspectState(c5, ['ok']);
      await setValue(c5, '#wf-objective', 'OX04 角色后来不可用');
      await selectValue(c5, '#wf-role-reviewer', 'opencode');
      await waitFor(async () => !(await c5.eval("document.querySelector('[data-wf-preview]').disabled")), 4000, 60, 'preview ready before break');
      fs.unlinkSync(path.join(env5.fakeBin, 'opencode.cmd'));
      await c5.eval("window.cliDeckUI.refreshAgentProbes({ force: true }); true");
      await waitFor(async () => {
        const st = await c5.eval('window.cliDeckUI.getAgentProbeState()');
        return st.status === 'ready' && st.list.some((p) => p.id === 'opencode' && p.available === false);
      }, 8000, 100, 'probe reflects removed opencode');
      const draft5 = JSON.parse(await c5.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft5.roles.reviewer, 'opencode', 'user role not silently replaced');
      assert.equal(await c5.eval("document.querySelector('#wf-role-reviewer').value"), 'opencode');
      const alert5 = await textOf(c5, '.wf-composer-roles-alert');
      assert.match(alert5, /OpenCode.*不可用|不可用.*OpenCode|unavailable/i);
      assert.equal(await c5.eval("!!document.querySelector('[data-wf-replace-role=\"reviewer\"]')"), true, 'explicit replacement button shown');
      assert.equal(await c5.eval("document.querySelector('[data-wf-preview]').disabled"), true, 'unavailable role blocks preview');
      await click(c5, '[data-wf-replace-role="reviewer"]');
      await waitFor(async () => {
        const d = JSON.parse(await c5.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
        return d.roles.reviewer && d.roles.reviewer !== 'opencode';
      }, 4000, 60, 'explicit replacement applied');
      await waitFor(async () => !(await c5.eval("document.querySelector('[data-wf-preview]').disabled")), 4000, 60, 'preview ready after replacement');
      await shot(c5, 'ox04-role-later-unavailable.png');
      assert.equal(pageErrors(c5).length, 0, `page errors later: ${pageErrors(c5).join('\n')}`);
    } finally {
      await app5.close();
    }
  });

  await test('OX05: template switch undo, manual confirmation and preview/start consistency', async () => {
    const root = makeTempDir('cli-deck-e2e-ox05-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo');
    initGitRepo(repo, { 'README.md': '# OX05\n', 'test.js': 'console.log("OX05 TEST OK"); process.exit(0);\n' });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
      await setValue(c, '#wf-objective', 'OX05 切换与核对');
      await setValue(c, '#wf-test-command', 'node test.js');
      let draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.deepEqual(draft.roles, { planner: 'claude', implementer: 'codex', reviewer: 'claude' });
      assert.equal(draft.mode, 'full');
      assert.equal(draft.maxFixRounds, 1);

      // Default template switch applies directly and can be undone.
      await click(c, '[data-wf-mode="implement"]');
      await sleep(120);
      assert.equal(await c.eval("!!document.querySelector('[data-wf-template-apply]')"), false, 'default switch needs no confirm');
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.deepEqual(draft.roles, { planner: 'none', implementer: 'codex', reviewer: 'none' });
      assert.equal(draft.mode, 'implement');
      assert.equal(draft.maxFixRounds, 0);
      assert.equal(draft.objective, 'OX05 切换与核对');
      assert.equal(draft.testCommand, 'node test.js');
      assert.equal(await c.eval("!document.querySelector('[data-wf-undo]').hidden"), true, 'undo available');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').disabled"), true);
      await click(c, '[data-wf-undo]');
      await sleep(100);
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.deepEqual(draft.roles, { planner: 'claude', implementer: 'codex', reviewer: 'claude' });
      assert.equal(draft.mode, 'full');
      assert.equal(draft.maxFixRounds, 1);
      assert.equal(draft.objective, 'OX05 切换与核对');
      assert.equal(draft.testCommand, 'node test.js');
      assert.equal(await c.eval("document.querySelector('[data-wf-undo]').hidden"), true);

      // Manual edits require confirmation, show diff, and block preview of stale roles.
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await waitFor(async () => !(await c.eval("document.querySelector('[data-wf-preview]').disabled")), 4000, 60, 'preview ready after manual');
      await click(c, '[data-wf-mode="full"]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-wf-template-confirm-area] [data-wf-template-apply]')"), 3000, 60, 'confirm shown');
      const confirmText = await textOf(c, '[data-wf-template-confirm-area]');
      assert.match(confirmText, /规划|评审/);
      assert.match(confirmText, /保留/);
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true, 'preview blocked while candidate pending');
      await c.eval("document.querySelector('[data-wf-preview]').click(); true");
      await sleep(250);
      assert.equal(await c.eval("!!document.querySelector('[data-preview-start]')"), false, 'cannot preview old assignment');
      await click(c, '[data-wf-template-cancel]');
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft.roles.planner, 'none');
      assert.equal(draft.roles.reviewer, 'codex');
      assert.equal(draft.objective, 'OX05 切换与核对');
      assert.equal(draft.testCommand, 'node test.js');
      assert.equal(await c.eval("document.querySelector('[data-wf-template-apply]') === null"), true);
      // Confirm implement-only replacement with diff.
      await click(c, '[data-wf-mode="implement"]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-wf-template-confirm-area] [data-wf-template-apply]')"), 3000, 60, 'confirm implement');
      assert.match(await textOf(c, '[data-wf-template-confirm-area]'), /仅实现/);
      await click(c, '[data-wf-template-apply]');
      await sleep(100);
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.deepEqual(draft.roles, { planner: 'none', implementer: 'codex', reviewer: 'none' });
      assert.equal(draft.maxFixRounds, 0);
      assert.equal(draft.objective, 'OX05 切换与核对');
      assert.equal(draft.cwd, repo);
      assert.equal(draft.testCommand, 'node test.js');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      const reviewText = await textOf(c, '#app-dialog');
      assert.match(reviewText, /OX05 切换与核对/);
      assert.match(reviewText, /node test\.js/);
      assert.match(reviewText, /实现 Codex/);
      assert.match(reviewText, /已跳过/);
      assert.match(reviewText, /未启用评审/);
      await shot(c, 'ox05-review.png');
      await confirmWorkflowStart(c);
      const run = (await c.eval('window.cliDeck.getWorkflowState()')).runs[0];
      assert.equal(run.objective, 'OX05 切换与核对');
      assert.deepEqual(run.roles, { planner: 'none', implementer: 'codex', reviewer: 'none' });
      assert.equal(run.maxFixRounds, 0);
      assert.equal(run.testCommand, 'node test.js');
      const finished = await waitRunTerminal(c, run.id, 30000);
      assert.equal(finished.status, 'completed');
      assert.ok(!finished.stages.some((s) => s.kind === 'review'), 'no review stage when skipped');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('OX06: skip plan/review, zero/5 rounds, empty/configured test and no fabricated checks', async () => {
    const root = makeTempDir('cli-deck-e2e-ox06-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# OX06\n',
      'test.js': 'console.log("OX06 TEST OK"); process.exit(0);\n'
    });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    const openFresh = async () => {
      const inDetail = await c.eval("window.CliDeckWorkflow.getPage() === 'detail'");
      if (inDetail) await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 5000, 60, 'fresh composer');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
    };
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);

      // A: skip plan + close review + empty test.
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'none');
      await waitFor(async () => !(await c.eval("document.querySelector('#wf-max-fix-rounds').disabled") === false), 2000, 50, 'rounds disabled');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').value"), '0');
      assert.equal(await c.eval("document.querySelector('#wf-max-fix-rounds').disabled"), true);
      assert.match(await textOf(c, '.wf-composer-loop-skipped'), /跳过评审|自动修复/);
      assert.equal(await c.eval("!document.querySelector('.wf-test-hint').hidden"), true);
      assert.match(await textOf(c, '.wf-test-hint'), /未配置测试/);
      await setValue(c, '#wf-objective', 'OX06-A 跳过规划评审无测试');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      const reviewA = await textOf(c, '#app-dialog');
      assert.match(reviewA, /未配置测试/);
      assert.match(reviewA, /未启用评审/);
      assert.match(reviewA, /人工核对|人工确认/);
      assert.equal(/检查通过|checks passed/i.test(reviewA), false, 'no passed checks before execution');
      await confirmWorkflowStart(c);
      const runA = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective.includes('OX06-A'));
      assert.ok(runA);
      const doneA = await waitRunTerminal(c, runA.id, 20000);
      assert.equal(doneA.status, 'completed');
      assert.equal(doneA.maxFixRounds, 0);
      assert.equal(doneA.testCommand, '');
      const kindsA = doneA.stages.map((s) => s.kind);
      assert.equal(kindsA.includes('plan'), false);
      assert.equal(kindsA.includes('review'), false);
      assert.equal(kindsA.includes('test'), false);
      assert.equal(kindsA.includes('fix'), false);
      assert.equal(doneA.decision.kind, 'manual');

      // B: max rounds 0 still performs initial review, no fix stage.
      await openFresh();
      await setValue(c, '#wf-objective', '[fix-first] OX06-B 零轮初审');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await selectValue(c, '#wf-max-fix-rounds', '0');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      assert.match(await textOf(c, '#app-dialog'), /0 轮/);
      await confirmWorkflowStart(c);
      const runB = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective.includes('OX06-B'));
      const doneB = await waitRunTerminal(c, runB.id, 25000);
      assert.equal(doneB.status, 'needs_review');
      assert.equal(doneB.maxFixRounds, 0);
      assert.deepEqual(doneB.stages.map((s) => s.kind), ['implement', 'review']);
      assert.equal(doneB.stages[1].verdict, 'FAIL', 'zero rounds still runs initial review once');

      // C: max rounds 5 accepted and used; tests configured and executed.
      await openFresh();
      await setValue(c, '#wf-objective', 'OX06-C 五轮上限与测试');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await selectValue(c, '#wf-max-fix-rounds', '5');
      await setValue(c, '#wf-test-command', 'node test.js');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      const reviewC = await textOf(c, '#app-dialog');
      assert.match(reviewC, /5 轮/);
      assert.match(reviewC, /node test\.js/);
      assert.match(reviewC, /包含评审|评审/);
      await confirmWorkflowStart(c);
      const runC = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective.includes('OX06-C'));
      assert.equal(runC.maxFixRounds, 5);
      const doneC = await waitRunTerminal(c, runC.id, 25000);
      assert.equal(doneC.status, 'completed');
      assert.equal(doneC.maxFixRounds, 5);
      const testStageC = doneC.stages.find((s) => s.kind === 'test');
      assert.ok(testStageC && testStageC.status === 'completed' && testStageC.exitCode === 0);
      assert.ok(doneC.decision.kind === 'ready');
      await shot(c, 'ox06-rounds-tests.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('OX07: draft survives Esc, views, history, theme/language, background events; replace cancel; memory-only', async () => {
    const root = makeTempDir('cli-deck-e2e-ox07-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# OX07\n',
      'test.js': 'console.log("OX07 TEST OK"); process.exit(0);\n'
    });
    const userData = path.join(root, 'userdata');
    const historyRun = await createColdFixtureRun(userData, repo, {
      objective: 'OX07-HISTORY 历史任务',
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: '',
      maxFixRounds: 0
    });
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'auto', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows .wf-title')"), 8000, 80, 'cold history detail');
      await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'fresh composer');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
      await setValue(c, '#wf-objective', 'OX07 第一行\nOX07 第二行');
      await setValue(c, '#wf-test-command', 'node test.js');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await c.eval(`(() => {
        const el = document.getElementById('wf-objective');
        el.focus();
        el.setSelectionRange(3, 8);
        return true;
      })()`);
      const draftBefore = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftBefore.objective, 'OX07 第一行\nOX07 第二行');
      assert.equal(draftBefore.testCommand, 'node test.js');
      assert.deepEqual(draftBefore.roles, { planner: 'none', implementer: 'codex', reviewer: 'codex' });
      await pressKey(c, 'Escape');
      await sleep(120);
      assert.equal(JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).objective, draftBefore.objective);
      assert.equal(await c.eval("document.getElementById('app-dialog').open"), false);
      assert.equal(await c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), true);

      // Auto theme change rebuilds localized DOM without losing values or focus/selection.
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await waitFor(async () => (await c.eval("document.documentElement.dataset.theme")) === 'dark', 4000, 60, 'auto dark');
      await sleep(150);
      let draftNow = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftNow.objective, draftBefore.objective);
      assert.equal(draftNow.testCommand, 'node test.js');
      assert.deepEqual(draftNow.roles, draftBefore.roles);
      assert.equal(await c.eval("document.activeElement && document.activeElement.id"), 'wf-objective', 'theme switch keeps composer focus');
      await c.send('Emulation.setEmulatedMedia', { features: [] });

      // Language switch through UI keeps values/config.
      await click(c, '#language-button');
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 3000, 50, 'language popover');
      await c.eval(`(() => { const btn=[...document.querySelectorAll('#popover-root .popover button')].find(b=>(b.innerText||'').trim().includes('English')); if(!btn) throw new Error('English missing'); btn.click(); return true; })()`);
      await waitFor(async () => (await c.eval("window.i18n.current()")) === 'en', 4000, 60, 'english');
      await sleep(150);
      draftNow = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftNow.objective, draftBefore.objective);
      assert.equal(draftNow.testCommand, 'node test.js');
      assert.deepEqual(draftNow.roles, draftBefore.roles);
      assert.equal(await c.eval("document.getElementById('wf-objective').value"), draftBefore.objective);

      // Switch to terminal/memory/workflow views and back.
      await nav(c, 'terminals');
      await nav(c, 'memory');
      await nav(c, 'workflows');
      await sleep(150);
      draftNow = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftNow.objective, draftBefore.objective);
      assert.equal(draftNow.testCommand, 'node test.js');
      assert.deepEqual(draftNow.roles, draftBefore.roles);
      assert.equal(await c.eval("document.getElementById('wf-objective').value"), draftBefore.objective);
      assert.equal(await c.eval("document.activeElement && document.activeElement.id"), 'wf-objective', 'returned draft focuses goal');

      // View historical detail and return to draft with selection preserved.
      await c.eval(`(() => { const el = document.getElementById('wf-objective'); el.focus(); el.setSelectionRange(2, 6); return true; })()`);
      await click(c, `#sidebar-context .context-item[data-run-id="${historyRun.id}"]`);
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'detail'"), 5000, 60, 'history detail');
      await click(c, '#sidebar-context [data-wf-draft]');
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'compose' && !!document.getElementById('wf-objective')"), 5000, 60, 'draft restored');
      draftNow = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftNow.objective, draftBefore.objective);
      assert.equal(draftNow.testCommand, 'node test.js');
      assert.deepEqual(draftNow.roles, draftBefore.roles);

      // Background workflow events from another run do not overwrite the draft or steal focus.
      await c.eval(`(() => { const el = document.getElementById('wf-objective'); el.focus(); el.setSelectionRange(1, 4); return true; })()`);
      const inspRes = await c.eval(`window.cliDeck.inspectWorkspace({ cwd: ${JSON.stringify(repo)}, useWorktree: true })`);
      assert.equal(inspRes.ok, true, JSON.stringify(inspRes));
      const previewId = inspRes.data && inspRes.data.previewId;
      assert.ok(previewId);
      const bgPayload = {
        objective: 'OX07 后台任务 C',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        testCommand: '',
        useWorktree: true,
        maxFixRounds: 0,
        previewId
      };
      const bgStart = await c.eval(`window.cliDeck.startWorkflow(${JSON.stringify(bgPayload)})`);
      assert.ok(bgStart && bgStart.id, JSON.stringify(bgStart));
      const bgDone = await waitRunTerminal(c, bgStart.id, 25000);
      assert.equal(bgDone.status, 'completed');
      await sleep(200);
      draftNow = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftNow.objective, draftBefore.objective, 'background run events keep draft');
      assert.equal(draftNow.testCommand, 'node test.js');
      assert.deepEqual(draftNow.roles, draftBefore.roles);
      assert.equal(await c.eval("document.activeElement && document.activeElement.id"), 'wf-objective', 'background events keep focus');
      assert.equal(await c.eval("!!document.querySelector('#sidebar-context [data-wf-draft]')"), true);
      assert.equal(await c.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${bgStart.id}"]')`), true);

      // New/reuse replacement can be cancelled and keeps old draft.
      await click(c, `#sidebar-context .context-item[data-run-id="${historyRun.id}"]`);
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'detail'"), 5000, 60, 'detail before replace');
      await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-wf-draft-continue]')"), 4000, 60, 'replace confirm');
      await click(c, '[data-wf-draft-continue]');
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'compose' && !document.getElementById('app-dialog').open"), 5000, 60, 'continue old draft');
      assert.equal(JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).objective, draftBefore.objective);
      await click(c, `#sidebar-context .context-item[data-run-id="${historyRun.id}"]`);
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'detail'"), 5000, 60, 'detail again');
      await click(c, '[data-wf-action="reuse"]');
      await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-wf-draft-replace]')"), 4000, 60, 'reuse replace confirm');
      await pressKey(c, 'Escape');
      await waitFor(async () => !(await c.eval("document.getElementById('app-dialog').open")), 4000, 60, 'replace confirm dismissed');
      assert.equal(JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).objective, draftBefore.objective);

      // Draft exists only in window memory, never in storage/config/run data.
      assert.equal(await c.eval("localStorage.length === 0 && sessionStorage.length === 0"), true, 'no web storage written');
      const configRaw = fs.existsSync(path.join(userData, 'config.json')) ? fs.readFileSync(path.join(userData, 'config.json'), 'utf8') : '';
      assert.equal(configRaw.includes('OX07 第一行'), false, 'draft not saved in config');
      const runDirs = path.join(userData, 'workflows', 'runs');
      if (fs.existsSync(runDirs)) {
        for (const id of fs.readdirSync(runDirs)) {
          const file = path.join(runDirs, id, 'run.json');
          if (fs.existsSync(file)) assert.equal(fs.readFileSync(file, 'utf8').includes('OX07 第一行'), false);
        }
      }
    } finally {
      await app.close();
    }

    // Reopen the window: draft must not be restored.
    const app2 = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'workflows');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows .wf-title')"), 8000, 80, 'reopen detail');
      await click(c2, '#topbar-actions button');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'fresh composer after reopen');
      const freshDraft = JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(freshDraft.objective, '', 'no draft restored after window reopen');
      assert.equal(await c2.eval("document.getElementById('wf-objective').value"), '');
      await shot(c2, 'ox07-draft-memory-only.png');
      assert.equal(pageErrors(c2).length, 0, `page errors: ${pageErrors(c2).join('\n')}`);
    } finally {
      await app2.close();
    }
  });

  await test('OX08: review back/edit, stale ticket, direct re-confirm and double start', async () => {
    const root1 = makeTempDir('cli-deck-e2e-ox08a-');
    const env1 = setupTestEnvironment(root1);
    const repo1 = path.join(root1, 'repo');
    initGitRepo(repo1, { 'README.md': '# OX08\n', 'test.js': 'console.log("OX08 TEST OK"); process.exit(0);\n' });
    const app1 = await launchElectron({
      env: env1.env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo1, presets: [] }
    });
    const c1 = app1.cdp;
    try {
      await nav(c1, 'workflows');
      await waitFor(async () => c1.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer');
      await waitProbesSettled(c1);
      await waitComposerInspectState(c1, ['ok']);
      await setValue(c1, '#wf-objective', 'OX08 初始目标');
      await selectValue(c1, '#wf-role-planner', 'none');
      await selectValue(c1, '#wf-role-reviewer', 'codex');
      await setValue(c1, '#wf-test-command', 'node test.js');
      await waitComposerReady(c1);
      await openWorkflowReview(c1);
      assert.match(await textOf(c1, '#app-dialog'), /OX08 初始目标/);
      await click(c1, '[data-preview-back]');
      await waitFor(async () => !(await c1.eval("document.getElementById('app-dialog').open")), 4000, 60, 'back to edit');
      assert.equal(JSON.parse(await c1.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).objective, 'OX08 初始目标');
      assert.equal((await c1.eval('window.cliDeck.getWorkflowState()')).runs.length, 0, 'back creates no run');
      await setValue(c1, '#wf-objective', 'OX08 修改后的目标');
      await waitComposerReady(c1);
      await openWorkflowReview(c1);
      const review2 = await textOf(c1, '#app-dialog');
      assert.match(review2, /OX08 修改后的目标/);
      assert.equal(review2.includes('OX08 初始目标'), false, 'old snapshot/objective not reused');
      await pressKey(c1, 'Escape');
      await waitFor(async () => !(await c1.eval("document.getElementById('app-dialog').open")), 4000, 60, 'Esc closes review only');
      assert.equal(JSON.parse(await c1.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).objective, 'OX08 修改后的目标');
      await waitComposerReady(c1);
      await openWorkflowReview(c1);
      const beforeStart = (await c1.eval('window.cliDeck.getWorkflowState()')).runs.length;
      await c1.eval(`(() => { const b = document.querySelector('[data-preview-start]'); b.click(); b.click(); return true; })()`);
      await waitFor(async () => !(await c1.eval("document.getElementById('app-dialog').open")) && (await c1.eval("!!document.querySelector('#view-workflows .wf-title')")), 10000, 80, 'started once');
      await waitFor(async () => (await c1.eval('window.cliDeck.getWorkflowState()')).runs.length === beforeStart + 1, 5000, 80, 'exactly one run');
      const state1 = await c1.eval('window.cliDeck.getWorkflowState()');
      assert.equal(state1.runs.length, beforeStart + 1);
      const run1 = state1.runs.find((r) => r.objective === 'OX08 修改后的目标');
      assert.ok(run1, 'started run uses confirmed objective');
      assert.deepEqual(run1.roles, { planner: 'none', implementer: 'codex', reviewer: 'codex' });
      assert.equal(run1.testCommand, 'node test.js');
      await waitRunTerminal(c1, run1.id, 25000);
      assert.equal(pageErrors(c1).length, 0, `page errors app1: ${pageErrors(c1).join('\n')}`);
    } finally {
      await app1.close();
    }

    // Direct mode authorization must be re-granted after Esc and reopening.
    const root2 = makeTempDir('cli-deck-e2e-ox08b-');
    const env2 = setupTestEnvironment(root2);
    const plain = path.join(root2, 'plain-direct');
    fs.mkdirSync(plain, { recursive: true });
    const app2 = await launchElectron({
      env: env2.env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: plain, presets: [] }
    });
    const c2 = app2.cdp;
    try {
      await nav(c2, 'workflows');
      await waitFor(async () => c2.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'direct composer');
      await waitProbesSettled(c2);
      await setValue(c2, '#wf-objective', 'OX08 直接写入授权');
      await selectValue(c2, '#wf-role-planner', 'none');
      await selectValue(c2, '#wf-role-reviewer', 'none');
      await waitComposerInspectState(c2, ['blocked']);
      await click(c2, '[data-wf-use-direct]');
      await waitComposerInspectState(c2, ['ok']);
      assert.equal(JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).useWorktree, false);
      await waitComposerReady(c2);
      await openWorkflowReview(c2);
      assert.equal(await c2.eval("document.querySelector('[data-preview-direct-confirm]').checked"), false, 'direct authorization unchecked by default');
      assert.equal(await c2.eval("document.querySelector('[data-preview-start]').disabled"), true);
      await c2.eval("document.querySelector('[data-preview-direct-confirm]').click(); true");
      assert.equal(await c2.eval("document.querySelector('[data-preview-direct-confirm]').checked"), true);
      assert.equal(await c2.eval("document.querySelector('[data-preview-start]').disabled"), false);
      await pressKey(c2, 'Escape');
      await waitFor(async () => !(await c2.eval("document.getElementById('app-dialog').open")), 4000, 60, 'direct review Esc');
      assert.equal(JSON.parse(await c2.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).useWorktree, false, 'draft keeps direct selection');
      await waitComposerReady(c2);
      await openWorkflowReview(c2);
      assert.equal(await c2.eval("document.querySelector('[data-preview-direct-confirm]').checked"), false, 'authorization reset after Esc');
      assert.equal(await c2.eval("document.querySelector('[data-preview-start]').disabled"), true);
      assert.equal((await c2.eval('window.cliDeck.getWorkflowState()')).runs.length, 0);
      await shot(c2, 'ox08-direct-reconfirm.png');
    } finally {
      await app2.close();
    }

    // Expired preview ticket: error retained, no run, draft editable again.
    const root3 = makeTempDir('cli-deck-e2e-ox08c-');
    const env3 = setupTestEnvironment(root3);
    const repo3 = path.join(root3, 'repo');
    initGitRepo(repo3, { 'README.md': '# OX08 expiry\n' });
    const app3 = await launchElectron({
      env: { ...env3.env, CLI_DECK_TEST_PREVIEW_TTL_MS: '750' },
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo3, presets: [] }
    });
    const c3 = app3.cdp;
    try {
      await nav(c3, 'workflows');
      await waitFor(async () => c3.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'expiry composer');
      await waitProbesSettled(c3);
      await waitComposerInspectState(c3, ['ok']);
      await setValue(c3, '#wf-objective', 'OX08 票据过期目标');
      await selectValue(c3, '#wf-role-planner', 'none');
      await selectValue(c3, '#wf-role-reviewer', 'none');
      await waitComposerReady(c3);
      await openWorkflowReview(c3);
      await sleep(1100);
      await click(c3, '[data-preview-start]');
      await waitFor(async () => c3.eval("!!document.querySelector('#app-dialog [data-review-error]')"), 6000, 70, 'stale error shown');
      assert.match(await textOf(c3, '#app-dialog'), /过期|重新|expired|Preview again/i);
      assert.equal((await c3.eval('window.cliDeck.getWorkflowState()')).runs.length, 0, 'expired ticket creates no run');
      assert.equal(await c3.eval("document.querySelector('[data-preview-start]').disabled"), true, 'expired review start disabled');
      const draftExpired = JSON.parse(await c3.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftExpired.objective, 'OX08 票据过期目标');
      await shot(c3, 'ox08-expired-ticket.png');
      await click(c3, '[data-preview-back]');
      await waitFor(async () => !(await c3.eval("document.getElementById('app-dialog').open")), 4000, 60, 'expired review closed');
      await waitFor(async () => c3.eval("!!document.getElementById('wf-objective')"), 4000, 60, 'back to composer');
      assert.equal(await c3.eval("document.getElementById('wf-objective').value"), 'OX08 票据过期目标');
      assert.equal((await c3.eval('window.cliDeck.getWorkflowState()')).runs.length, 0);
      assert.equal(pageErrors(c3).length, 0, `page errors app3: ${pageErrors(c3).join('\n')}`);
    } finally {
      await app3.close();
    }
  });

  await test('OX09: real temporary Git subproject runs PASS, FAIL→fix, test failure and cancel', async () => {
    const root = makeTempDir('cli-deck-e2e-ox09-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# OX09 repo\n',
      'packages/app/test.js': 'console.log("SUB TEST OK"); process.exit(0);\n',
      'packages/app/fail-test.js': 'console.log("SUB TEST FAIL"); process.exit(2);\n'
    });
    const sub = path.join(repo, 'packages', 'app');
    const beforeRepo = snapshotRepo(repo);
    const userData = path.join(root, 'userdata');
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: sub, presets: [] }
    });
    const c = app.cdp;
    const openFresh = async () => {
      if ((await c.eval("window.CliDeckWorkflow.getPage()")) === 'detail') await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 5000, 60, 'composer fresh');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
    };
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
      const d0 = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(d0.cwd, sub, 'draft cwd is git subproject');
      await click(c, '[data-wf-project-details]');
      await waitFor(async () => c.eval("!document.querySelector('.wf-composer-project-details').hidden && document.querySelector('.wf-composer-project-details').innerText.includes('packages')"), 4000, 60, 'project details expanded');
      const detailsText = await textOf(c, '.wf-composer-project-details');
      assert.match(detailsText, /Git 根目录/);
      assert.match(detailsText, /packages[\\/]app|packages\/app/);
      assert.match(detailsText, /提交|HEAD/);
      assert.match(detailsText, /无本地改动/);
      await click(c, '[data-wf-project-details]');

      // 1) PASS run in isolated worktree with real local test process.
      await setValue(c, '#wf-objective', 'OX09 PASS 子项目');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await selectValue(c, '#wf-max-fix-rounds', '0');
      await setValue(c, '#wf-test-command', 'node test.js');
      await waitComposerReady(c);
      const worktreesDir = path.join(userData, 'workflows', 'worktrees');
      assert.equal(fs.existsSync(worktreesDir), false, 'no worktree before confirm');
      await openWorkflowReview(c);
      const review1 = await textOf(c, '#app-dialog');
      assert.match(review1, /OX09 PASS 子项目/);
      assert.match(review1, /node test\.js/);
      assert.match(review1, /独立工作树|isolated worktree/i);
      await confirmWorkflowStart(c);
      const run1 = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective === 'OX09 PASS 子项目');
      assert.ok(run1 && run1.useWorktree === true);
      const done1 = await waitRunTerminal(c, run1.id, 30000);
      assert.equal(done1.status, 'completed');
      assert.equal(done1.decision.kind, 'ready');
      const kinds1 = done1.stages.map((s) => s.kind);
      assert.deepEqual(kinds1, ['implement', 'review', 'test']);
      assert.equal(done1.stages[1].verdict, 'PASS');
      assert.equal(done1.stages[2].exitCode, 0);
      assert.ok(String(done1.workspaceDir || '').toLowerCase().endsWith(path.join('packages', 'app').toLowerCase()), `workspaceDir ${done1.workspaceDir}`);
      assert.ok(fs.existsSync(path.join(done1.workspaceDir, 'test.js')), 'test file present in worktree subproject');
      assert.equal(fs.existsSync(path.join(sub, 'feature.txt')), false, 'original subproject not modified by isolated flow');
      assert.deepEqual(snapshotRepo(repo), beforeRepo, 'original repo unchanged after PASS run');
      assert.equal(await c.eval("!!document.querySelector('[data-wf-action=\"apply\"]')"), true, 'apply available but not automatic');
      assert.ok(!done1.appliedAt, 'success not auto-applied');
      await shot(c, 'ox09-pass-result.png');

      // 2) FAIL → fix → PASS.
      await openFresh();
      await setValue(c, '#wf-objective', '[fix-first] OX09 修复闭环');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'codex');
      await selectValue(c, '#wf-max-fix-rounds', '1');
      await setValue(c, '#wf-test-command', '');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      await confirmWorkflowStart(c);
      const run2 = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective.includes('OX09 修复闭环'));
      const done2 = await waitRunTerminal(c, run2.id, 30000);
      assert.equal(done2.status, 'completed');
      assert.deepEqual(done2.stages.map((s) => s.kind), ['implement', 'review', 'fix', 'review']);
      assert.deepEqual(done2.stages.filter((s) => s.kind === 'review').map((s) => s.verdict), ['FAIL', 'PASS']);
      assert.deepEqual(snapshotRepo(repo), beforeRepo, 'original repo unchanged after fix loop');
      assert.equal(fs.existsSync(path.join(sub, 'notes.txt')), false);

      // 3) Test failure cannot be applied.
      await openFresh();
      await setValue(c, '#wf-objective', 'OX09 测试失败');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'none');
      await setValue(c, '#wf-test-command', 'node fail-test.js');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      await confirmWorkflowStart(c);
      const run3 = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective === 'OX09 测试失败');
      const done3 = await waitRunTerminal(c, run3.id, 30000);
      assert.equal(done3.status, 'failed');
      const testStage3 = done3.stages.find((s) => s.kind === 'test');
      assert.ok(testStage3 && testStage3.status === 'failed' && testStage3.exitCode === 2);
      assert.ok(done3.decision && done3.decision.kind !== 'ready' && done3.decision.kind !== 'manual');
      assert.equal(await c.eval("!!document.querySelector('#view-workflows [data-wf-action=\"apply\"]')"), false, 'failed run cannot apply');
      assert.deepEqual(snapshotRepo(repo), beforeRepo, 'original repo unchanged after test failure');
      const directApply = await c.eval(`window.cliDeck.applyWorkflow({ runId: ${JSON.stringify(run3.id)}, ticketId: 'forged', acks: [], confirmed: true })`);
      assert.equal(directApply.ok, false, 'main rejects applying failed run');
      assert.equal(directApply.error && directApply.error.code, 'TICKET_INVALID');

      // 4) Cancel a real long running task.
      await openFresh();
      await setValue(c, '#wf-objective', '[longstream] [stream-count:120] [stream-interval:100] OX09 取消');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'none');
      await setValue(c, '#wf-test-command', '');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      await confirmWorkflowStart(c);
      const run4 = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective.includes('OX09 取消'));
      await waitFor(async () => {
        const state = await c.eval('window.cliDeck.getWorkflowState()');
        const r = state.runs.find((x) => x.id === run4.id);
        return r && r.status === 'running';
      }, 6000, 80, 'cancel run active');
      await click(c, '[data-wf-action="stop"]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-wf-stop-confirm]')"), 4000, 60, 'stop confirm');
      await click(c, '[data-wf-stop-confirm]');
      const done4 = await waitRunTerminal(c, run4.id, 15000);
      assert.equal(done4.status, 'cancelled');
      assert.equal(await c.eval("!!document.querySelector('#view-workflows [data-wf-action=\"apply\"]')"), false, 'cancelled run cannot apply');
      assert.deepEqual(snapshotRepo(repo), beforeRepo, 'original repo unchanged after cancel');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('OX10: composer viewports, dark/light, zh/en, huge objective/path, keyboard and newline', async () => {
    const root = makeTempDir('cli-deck-e2e-ox10-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, `repo-${'x'.repeat(30)}`, `segment-${'y'.repeat(28)}`, 'leaf 中文');
    initGitRepo(repo, { 'README.md': '# OX10\n', 'test.js': 'console.log("OX10 TEST OK"); process.exit(0);\n' });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    const metrics = { screens: [] };
    const measure = async () =>
      c.eval(`(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const scroll = document.querySelector('.wf-composer-scroll');
        const foot = document.querySelector('.wf-composer-foot');
        const sb = document.querySelector('.statusbar');
        const sr = scroll.getBoundingClientRect();
        const fr = foot.getBoundingClientRect();
        const sbr = sb.getBoundingClientRect();
        const rectOf = (sel) => {
          const el = document.querySelector(sel);
          if (!el || el.hidden || getComputedStyle(el).display === 'none') return null;
          const r = el.getBoundingClientRect();
          return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
        };
        const visibleInScroll = (r) => Boolean(r && r.width > 0 && r.height > 0 && r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1);
        const insideViewport = (r) => Boolean(r && r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= vw + 1 && r.top >= -1 && r.bottom <= vh + 1);
        const rects = {
          objective: rectOf('#wf-objective'),
          project: rectOf('.wf-composer-project-row'),
          trace: rectOf('.wf-composer-trace'),
          planner: rectOf('#wf-role-planner'),
          implementer: rectOf('#wf-role-implementer'),
          reviewer: rectOf('#wf-role-reviewer'),
          test: rectOf('#wf-test-command'),
          isolation: rectOf('[data-wf-isolation-open]'),
          preview: rectOf('[data-wf-preview]'),
          summary: rectOf('[data-wf-block-reason]')
        };
        const nodes = [...document.querySelectorAll('.wf-composer-node')].map((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
        const nodesInsideCard = nodes.every((n) => n.left >= sr.left - 1 && n.right <= sr.right + 1 && n.left >= sr.left - 1);
        return {
          vw,
          vh,
          dpr: window.devicePixelRatio,
          theme: document.documentElement.dataset.theme,
          lang: document.documentElement.lang,
          docOverflowX: document.documentElement.scrollWidth - vw,
          scroll: { top: Math.round(sr.top), bottom: Math.round(sr.bottom), scrollTop: scroll.scrollTop, scrollHeight: scroll.scrollHeight, clientHeight: scroll.clientHeight },
          foot: { top: Math.round(fr.top), bottom: Math.round(fr.bottom), left: Math.round(fr.left), right: Math.round(fr.right) },
          statusbarTop: Math.round(sbr.top),
          rects,
          footerInsideViewport: insideViewport(fr) && fr.bottom <= sbr.top + 1,
          footerNotOverlapScroll: fr.top >= sr.bottom - 1,
          footerOverlapScroll: fr.top < sr.bottom - 1,
          previewInsideViewport: insideViewport(rects.preview),
          nodesInsideCard,
          allKeyVisibleInScroll: ['objective', 'project', 'planner', 'implementer', 'reviewer', 'test'].every((k) => visibleInScroll(rects[k])),
          footerVisible: insideViewport(fr) && insideViewport(rects.preview),
          pathTitle: document.querySelector('.wf-composer-project-path')?.title || '',
          projectCardVisible: visibleInScroll(rects.project)
        };
      })()`);
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
      const hugeObjective = `OX10 超长目标\n${'需要验证验收条件与边界。'.repeat(40)}`;
      await setValue(c, '#wf-objective', hugeObjective);
      await setValue(c, '#wf-test-command', 'node test.js');
      // Enter inside textarea inserts a newline and never starts execution.
      await c.eval(`(() => { const el = document.getElementById('wf-objective'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); return true; })()`);
      await pressKey(c, 'Enter');
      await sleep(150);
      const afterEnter = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.ok(afterEnter.objective.endsWith('\n'), 'Enter inserts newline into objective');
      assert.equal((await c.eval('window.cliDeck.getWorkflowState()')).runs.length, 0, 'Enter never starts a run');
      assert.equal(await c.eval("document.getElementById('app-dialog').open"), false);
      await setValue(c, '#wf-objective', hugeObjective);
      await waitComposerReady(c);
      for (const [width, height] of [[1440, 900], [1240, 780], [900, 560]]) {
        await setViewport(c, width, height);
        await sleep(240);
        const m = await measure();
        metrics.screens.push({ name: `zh-light-${width}x${height}`, ...m });
        assert.equal(m.vw, width);
        assert.equal(m.vh, height);
        assert.ok(m.docOverflowX <= 1, `no horizontal overflow at ${width}: ${m.docOverflowX}`);
        assert.equal(m.footerInsideViewport, true, `footer visible at ${width}x${height}: ${JSON.stringify(m.foot)}`);
        assert.equal(m.previewInsideViewport, true, `preview button visible at ${width}x${height}`);
        assert.equal(m.footerOverlapScroll, false, `footer not overlapping content at ${width}x${height}`);
        assert.equal(m.nodesInsideCard, true, `team nodes fit at ${width}`);
        if (width >= 1240) {
          assert.equal(m.allKeyVisibleInScroll, true, `1240+ first screen shows objective/project/roles/test: ${JSON.stringify(m)}`);
          assert.equal(m.footerVisible, true);
          assert.equal(m.scroll.scrollTop, 0);
        } else {
          assert.equal(m.projectCardVisible, true, 'small window keeps project/objective visible');
        }
        assert.equal(m.pathTitle, repo, 'full long path available');
        await shot(c, `ox10-zh-light-${width}.png`);
      }

      // Keyboard: Tab from objective reaches every editable field and preview.
      await setViewport(c, 1240, 780);
      await click(c, '[data-wf-project-toggle]');
      await waitFor(async () => c.eval("!!document.querySelector('#wf-cwd') && document.querySelector('#wf-cwd').getClientRects().length > 0"), 3000, 50, 'project picker open');
      await c.eval(`(() => { const el = document.getElementById('wf-objective'); el.focus(); return true; })()`);
      const stops = [{ id: 'wf-objective', preview: false }];
      for (let i = 0; i < 26; i += 1) {
        await pressKey(c, 'Tab');
        const info = await c.eval(`(() => {
          const el = document.activeElement;
          if (!el) return null;
          const s = getComputedStyle(el);
          return {
            id: el.id || '',
            preview: Boolean(el.dataset && el.dataset.wfPreview),
            role: el.dataset ? el.dataset.wfRole || '' : '',
            focusVisible: el.matches(':focus-visible'),
            outline: s.outlineStyle + ' ' + s.outlineWidth,
            visible: el.getClientRects().length > 0
          };
        })()`);
        if (info && info.visible) stops.push(info);
      }
      const reached = new Set();
      for (const s of stops) {
        if (s.id) reached.add(s.id);
        if (s.preview) reached.add('preview');
        if (s.role) reached.add(`role:${s.role}`);
      }
      for (const need of ['wf-objective', 'wf-cwd', 'wf-test-command', 'role:planner', 'role:implementer', 'role:reviewer', 'preview']) {
        assert.equal(reached.has(need), true, `Tab reaches ${need}: ${JSON.stringify([...reached])}`);
      }
      assert.ok(stops.some((s) => s.focusVisible && /solid/.test(s.outline)), 'keyboard focus outline visible in composer');
      await click(c, '[data-wf-project-toggle]');

      // Dark + English switch keeps draft and layout.
      await click(c, '#theme-toggle-button');
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 3000, 50, 'theme popover');
      await c.eval(`(() => { const btn=[...document.querySelectorAll('#popover-root .popover button')].find(b=>(b.innerText||'').includes('深色')); if(!btn) throw new Error('dark missing'); btn.click(); return true; })()`);
      await waitFor(async () => (await c.eval("document.documentElement.dataset.theme")) === 'dark', 4000, 60, 'dark theme');
      await click(c, '#language-button');
      await waitFor(async () => c.eval("!!document.querySelector('#popover-root .popover')"), 3000, 50, 'lang popover');
      await c.eval(`(() => { const btn=[...document.querySelectorAll('#popover-root .popover button')].find(b=>(b.innerText||'').trim().includes('English')); if(!btn) throw new Error('English missing'); btn.click(); return true; })()`);
      await waitFor(async () => (await c.eval("window.i18n.current()")) === 'en', 4000, 60, 'english');
      await sleep(220);
      assert.equal(await c.eval("document.getElementById('wf-objective').value"), hugeObjective, 'huge objective preserved across theme/language');
      assert.equal(JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())')).testCommand, 'node test.js');
      assert.match(await textOf(c, '[data-wf-preview]'), /Review execution plan/i);
      for (const [width, height] of [[1240, 780], [900, 560]]) {
        await setViewport(c, width, height);
        await sleep(240);
        const m = await measure();
        metrics.screens.push({ name: `en-dark-${width}x${height}`, ...m });
        assert.equal(m.theme, 'dark');
        assert.equal(m.lang, 'en');
        assert.equal(m.footerInsideViewport, true, `en dark footer visible at ${width}`);
        assert.equal(m.docOverflowX, 0);
        await shot(c, `ox10-en-dark-${width}.png`);
      }
      fs.mkdirSync(EVIDENCE, { recursive: true });
      fs.writeFileSync(path.join(EVIDENCE, 'ox10-metrics.json'), JSON.stringify(metrics, null, 2), 'utf8');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('OX11: running task + new draft + other task completion isolate state and clear only matching draft', async () => {
    const root = makeTempDir('cli-deck-e2e-ox11-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# OX11\n',
      'test.js': 'console.log("OX11 TEST OK"); process.exit(0);\n'
    });
    const app = await launchElectron({
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("!!document.querySelector('#view-workflows [data-wf-page=\"compose\"] #wf-objective')"), 6000, 60, 'composer');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
      await setValue(c, '#wf-objective', '[longstream] [stream-count:80] [stream-interval:120] OX11 A 长任务');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'none');
      await setValue(c, '#wf-test-command', '');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      await confirmWorkflowStart(c);
      const runA = (await c.eval('window.cliDeck.getWorkflowState()')).runs.find((r) => r.objective.includes('OX11 A'));
      assert.ok(runA);
      await waitFor(async () => {
        const state = await c.eval('window.cliDeck.getWorkflowState()');
        const r = state.runs.find((x) => x.id === runA.id);
        return r && r.status === 'running';
      }, 6000, 80, 'run A running');

      // Open a new draft while A keeps running.
      await click(c, '#topbar-actions button');
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'compose' && !!document.getElementById('wf-objective')"), 6000, 60, 'draft composer while A runs');
      await waitProbesSettled(c);
      await waitComposerInspectState(c, ['ok']);
      await setValue(c, '#wf-objective', 'OX11 草稿 B');
      await setValue(c, '#wf-test-command', 'node test.js');
      await selectValue(c, '#wf-role-planner', 'none');
      await selectValue(c, '#wf-role-reviewer', 'none');
      await c.eval(`(() => { const el = document.getElementById('wf-objective'); el.focus(); el.setSelectionRange(2, 6); return true; })()`);
      const draftB = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draftB.objective, 'OX11 草稿 B');

      // Another task C runs and completes via main while draft is being edited.
      const inspRes = await c.eval(`window.cliDeck.inspectWorkspace({ cwd: ${JSON.stringify(repo)}, useWorktree: true })`);
      assert.equal(inspRes.ok, true, JSON.stringify(inspRes));
      const previewIdC = inspRes.data && inspRes.data.previewId;
      assert.ok(previewIdC);
      const payloadC = {
        objective: 'OX11 快速任务 C',
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        testCommand: '',
        useWorktree: true,
        maxFixRounds: 0,
        previewId: previewIdC
      };
      const startedC = await c.eval(`window.cliDeck.startWorkflow(${JSON.stringify(payloadC)})`);
      assert.ok(startedC && startedC.id, JSON.stringify(startedC));
      const doneC = await waitRunTerminal(c, startedC.id, 25000);
      assert.equal(doneC.status, 'completed');
      await sleep(200);
      const afterC = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(afterC.objective, draftB.objective, 'background completion does not overwrite draft');
      assert.equal(afterC.testCommand, draftB.testCommand);
      assert.deepEqual(afterC.roles, draftB.roles);
      assert.equal(await c.eval("document.activeElement && document.activeElement.id"), 'wf-objective', 'background completion does not steal focus');
      assert.equal(await c.eval("!document.querySelector('#sidebar-context [data-wf-draft]').innerText.includes('OX11 草稿 B')"), false);
      assert.equal(await c.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${startedC.id}"]')`), true);
      assert.equal(await c.eval("window.CliDeckWorkflow.getPage()"), 'compose');
      const badgeInfo = await c.eval('window.CliDeckWorkflow.getNavBadge()');
      const stateNow = await c.eval('window.cliDeck.getWorkflowState()');
      const runningCount = stateNow.runs.filter((r) => r.status === 'running').length;
      assert.ok(badgeInfo.count >= runningCount && runningCount >= 1 && badgeInfo.count <= stateNow.runs.length, `badge counts real runs only (draft excluded): badge=${JSON.stringify(badgeInfo)} runs=${stateNow.runs.length} running=${runningCount}`);

      // Inspect another task detail (manual tab isolated) then return to draft.
      await click(c, `#sidebar-context .context-item[data-run-id="${startedC.id}"]`);
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'detail'"), 5000, 60, 'detail C');
      await click(c, '[data-wf-tab="summary"]');
      await waitEval(c, "document.querySelector('[data-wf-tab=\"summary\"]')?.getAttribute('aria-selected') === 'true'", 3000, 'C summary tab');
      await sleep(600);
      assert.equal(await c.eval("document.querySelector('[data-wf-tab=\"summary\"]')?.getAttribute('aria-selected')"), 'true', 'manual tab survives background events');
      await click(c, '#sidebar-context [data-wf-draft]');
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'compose' && !!document.getElementById('wf-objective')"), 5000, 60, 'draft restored from detail');
      let restored = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(restored.objective, draftB.objective);
      assert.equal(restored.testCommand, 'node test.js');
      assert.deepEqual(restored.roles, draftB.roles);
      assert.equal(await c.eval("document.getElementById('wf-objective').value"), 'OX11 草稿 B');
      assert.equal(await c.eval("document.activeElement && document.activeElement.id"), 'wf-objective', 'draft focus restored');
      const sel = await c.eval("({ start: document.getElementById('wf-objective').selectionStart, end: document.getElementById('wf-objective').selectionEnd })");
      assert.ok(sel.start === 2 && sel.end === 6, `draft selection restored: ${JSON.stringify(sel)}`);

      // Continue editing and start draft B; only this draft is cleared.
      await setValue(c, '#wf-objective', 'OX11 草稿 B 继续');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      assert.match(await textOf(c, '#app-dialog'), /OX11 草稿 B 继续/);
      await confirmWorkflowStart(c);
      const finalState = await c.eval('window.cliDeck.getWorkflowState()');
      const runB = finalState.runs.find((r) => r.objective === 'OX11 草稿 B 继续');
      assert.ok(runB && runB.id !== runA.id && runB.id !== startedC.id);
      assert.equal(await c.eval('window.CliDeckWorkflow.getDraft() === null'), true, 'created run clears only its draft');
      assert.equal(finalState.runs.some((r) => r.id === startedC.id), true, 'other run kept');
      assert.equal(await c.eval("!!document.querySelector('#sidebar-context [data-wf-draft]')"), false);
      await click(c, `#sidebar-context .context-item[data-run-id="${startedC.id}"]`);
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'detail'"), 5000, 60, 'detail C again');
      assert.equal(await c.eval("document.querySelector('[data-wf-tab=\"summary\"]')?.getAttribute('aria-selected')"), 'true', 'C tab state stays isolated');
      await shot(c, 'ox11-isolated-draft.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await test('OX12: reuse deleted dir, invalid CLI, old direct long command without reusing confirmation', async () => {
    const root = makeTempDir('cli-deck-e2e-ox12-');
    const { env } = setupTestEnvironment(root);
    const repo = path.join(root, 'repo');
    initGitRepo(repo, { 'README.md': '# OX12\n', 'test.js': 'console.log("OX12 TEST OK"); process.exit(0);\n' });
    const beforeRepo = snapshotRepo(repo);
    const deletedDir = path.join(root, 'deleted-project');
    const userData = path.join(root, 'userdata');
    const runsDir = path.join(userData, 'workflows', 'runs');
    const now = Date.now();
    const head = git(['rev-parse', 'HEAD'], repo).trim();
    const longCommand = 'node test.js -- --case "a very long history command that still executes cleanly"';
    const deletedRun = {
      id: 'run-ox12-deleted-dir',
      objective: 'OX12 已删除目录历史',
      cwd: deletedDir,
      workspaceDir: deletedDir,
      repoRoot: deletedDir,
      isolation: 'worktree',
      useWorktree: true,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node test.js',
      maxFixRounds: 0,
      status: 'completed',
      phase: 'done',
      startedAt: now - 90000,
      endedAt: now - 85000,
      hasDiff: false,
      diffStat: '',
      stages: [{ id: 's1', kind: 'implement', agent: 'codex', status: 'completed', startedAt: now - 89000, endedAt: now - 87000, output: 'deleted history' }],
      artifacts: {},
      revision: 1,
      extension: {
        schemaVersion: 2,
        revision: 1,
        source: { cwd: deletedDir, isGit: true, root: deletedDir, relativeCwd: '', head: 'a'.repeat(40), ref: 'main', worktreeRoot: null },
        checks: { review: 'skipped', test: 'required' }
      }
    };
    const invalidCliRun = {
      id: 'run-ox12-invalid-cli',
      objective: 'OX12 失效 CLI 历史',
      cwd: repo,
      workspaceDir: path.join(userData, 'workflows', 'worktrees', 'run-ox12-invalid-cli'),
      repoRoot: repo,
      isolation: 'worktree',
      useWorktree: true,
      roles: { planner: 'none', implementer: 'kimi', reviewer: 'none' },
      testCommand: 'node test.js',
      maxFixRounds: 0,
      status: 'completed',
      phase: 'done',
      startedAt: now - 60000,
      endedAt: now - 55000,
      hasDiff: false,
      diffStat: '',
      stages: [{ id: 's1', kind: 'implement', agent: 'kimi', status: 'completed', startedAt: now - 59000, endedAt: now - 57000, output: 'kimi history' }],
      artifacts: {},
      revision: 1,
      extension: {
        schemaVersion: 2,
        revision: 1,
        source: { cwd: repo, isGit: true, root: repo, relativeCwd: '', head, ref: 'master', worktreeRoot: null },
        checks: { review: 'skipped', test: 'required' }
      }
    };
    const legacyDirectLong = {
      id: 'run-ox12-direct-long',
      objective: 'OX12 旧直接长命令历史',
      cwd: repo,
      workspaceDir: repo,
      repoRoot: repo,
      isolation: 'none',
      useWorktree: false,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: longCommand,
      maxFixRounds: 1,
      status: 'completed',
      phase: 'done',
      startedAt: now - 30000,
      endedAt: now - 25000,
      hasDiff: false,
      diffStat: '',
      stages: [{ id: 's1', kind: 'implement', agent: 'codex', status: 'completed', startedAt: now - 29000, endedAt: now - 27000, output: 'direct history' }],
      artifacts: {},
      revision: 1
    };
    for (const run of [deletedRun, invalidCliRun, legacyDirectLong]) {
      const dir = path.join(runsDir, run.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run, null, 2), 'utf8');
    }
    const app = await launchElectron({
      userData,
      env,
      preConfig: { language: 'zh', theme: 'light', defaultCwd: repo, presets: [] }
    });
    const c = app.cdp;
    const selectRun = async (run) => {
      await waitFor(async () => c.eval(`!!document.querySelector('#sidebar-context .context-item[data-run-id="${run.id}"]')`), 8000, 80, `sidebar ${run.id}`);
      await click(c, `#sidebar-context .context-item[data-run-id="${run.id}"]`);
      await waitFor(async () => c.eval(`window.CliDeckWorkflow.getSelectedRunId() === ${JSON.stringify(run.id)} && window.CliDeckWorkflow.getPage() === 'detail'`), 5000, 60, `detail ${run.id}`);
    };
    const reuseRun = async (run, expectConfirm) => {
      await selectRun(run);
      await click(c, '[data-wf-action="reuse"]');
      if (expectConfirm) {
        await waitFor(async () => c.eval("document.getElementById('app-dialog').open && !!document.querySelector('[data-wf-draft-replace]')"), 4000, 60, 'replace confirm');
        await click(c, '[data-wf-draft-replace]');
      }
      await waitFor(async () => c.eval("window.CliDeckWorkflow.getPage() === 'compose' && !document.getElementById('app-dialog').open && !!document.getElementById('wf-objective')"), 5000, 60, 'reuse composer');
      await waitProbesSettled(c);
    };
    try {
      await nav(c, 'workflows');
      await waitFor(async () => c.eval("document.querySelectorAll('#sidebar-context .context-item[data-run-id]').length === 3"), 8000, 80, 'three history runs');

      // 1) Deleted directory requires correction, no fallback.
      await reuseRun(deletedRun, false);
      await waitComposerInspectState(c, ['blocked']);
      let draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft.cwd, deletedDir);
      assert.equal(draft.objective, deletedRun.objective);
      assert.equal(draft.testCommand, 'node test.js');
      assert.deepEqual(draft.roles, { planner: 'none', implementer: 'codex', reviewer: 'none' });
      assert.equal(draft.useWorktree, true);
      assert.notEqual(draft.id, deletedRun.id);
      assert.match(await textOf(c, '.wf-composer-source'), new RegExp(deletedRun.id));
      assert.match(await textOf(c, '.wf-composer-project-alert'), /不存在|重新|missing/i);
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true, 'deleted cwd blocks preview');
      assert.equal((await c.eval('window.cliDeck.getWorkflowState()')).runs.length, 3, 'reuse does not duplicate run');
      await click(c, '[data-wf-project-choose]');
      await setValue(c, '#wf-cwd', repo);
      await sleep(420);
      await waitComposerInspectState(c, ['ok']);
      await waitComposerReady(c);
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft.cwd, repo);
      assert.equal(draft.objective, deletedRun.objective);
      assert.equal(draft.testCommand, 'node test.js');
      await shot(c, 'ox12-deleted-dir-fixed.png');

      // 2) Invalid CLI in reused roles stays flagged; explicit template/replacement fixes it.
      await reuseRun(invalidCliRun, true);
      await waitComposerInspectState(c, ['ok']);
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft.objective, invalidCliRun.objective);
      assert.equal(draft.roles.implementer, 'kimi', 'invalid reused role not silently replaced');
      assert.equal(await c.eval("document.querySelector('#wf-role-implementer').value"), 'kimi');
      assert.match(await textOf(c, '.wf-composer-roles-alert'), /Kimi Code.*(不可用|未安装)|unavailable/i);
      assert.equal(await c.eval("!!document.querySelector('[data-wf-replace-role=\"implementer\"]')"), true);
      assert.equal(await c.eval("document.querySelector('[data-wf-preview]').disabled"), true);
      assert.equal(draft.testCommand, 'node test.js');
      await click(c, '[data-wf-mode="full"]');
      await waitFor(async () => c.eval("!!document.querySelector('[data-wf-template-confirm-area] [data-wf-template-apply]')"), 3000, 60, 'template confirm for invalid CLI');
      await click(c, '[data-wf-template-apply]');
      await sleep(100);
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft.roles.implementer, 'codex');
      assert.equal(draft.objective, invalidCliRun.objective);
      assert.equal(draft.testCommand, 'node test.js');
      assert.equal(draft.useWorktree, true);
      await waitComposerReady(c);
      await shot(c, 'ox12-invalid-cli-fixed.png');

      // 3) Old direct run: restore isolation, prefill long command, no old authorization or run id reuse.
      await reuseRun(legacyDirectLong, true);
      await waitComposerInspectState(c, ['ok']);
      draft = JSON.parse(await c.eval('JSON.stringify(window.CliDeckWorkflow.getDraft())'));
      assert.equal(draft.objective, legacyDirectLong.objective);
      assert.equal(draft.cwd, repo);
      assert.equal(draft.testCommand, longCommand);
      assert.equal(draft.useWorktree, true, 'old direct run restores worktree isolation');
      assert.notEqual(draft.id, legacyDirectLong.id);
      assert.match(await textOf(c, '.wf-composer-source'), new RegExp(legacyDirectLong.id));
      assert.match(await textOf(c, '.wf-composer-source'), /直接|Direct/);
      assert.equal(await c.eval("document.querySelector('#wf-test-command').value"), longCommand);
      assert.equal(await c.eval("!document.querySelector('[data-wf-test-expand]').hidden"), true, 'long test command exposes expand editor');
      await click(c, '[data-wf-test-expand]');
      await waitFor(async () => c.eval("!document.querySelector('#wf-test-command-expanded').hidden"), 3000, 50, 'expanded test editor');
      assert.equal(await c.eval("document.querySelector('#wf-test-command-expanded').value"), longCommand, 'expanded editor keeps long command');
      await click(c, '[data-wf-test-expand]');
      await waitComposerReady(c);
      await openWorkflowReview(c);
      const review = await textOf(c, '#app-dialog');
      assert.match(review, /独立工作树|isolated worktree/i);
      assert.equal(review.includes('直接写入原目录'), false, 'reused old direct run does not reuse direct mode');
      assert.equal(await c.eval("!!document.querySelector('[data-preview-direct-confirm]')"), false, 'no old direct authorization reused');
      assert.match(review, new RegExp(longCommand.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      await confirmWorkflowStart(c);
      const state = await c.eval('window.cliDeck.getWorkflowState()');
      const newRun = state.runs.find((r) => r.objective === legacyDirectLong.objective && r.id !== legacyDirectLong.id && r.id !== deletedRun.id && r.id !== invalidCliRun.id);
      assert.ok(newRun, 'new run created from reused history');
      assert.notEqual(newRun.id, legacyDirectLong.id, 'new run uses a fresh run id');
      assert.equal(newRun.useWorktree, true);
      assert.equal(newRun.isolation, 'worktree');
      assert.equal(newRun.testCommand, longCommand);
      assert.deepEqual(newRun.roles, { planner: 'none', implementer: 'codex', reviewer: 'none' });
      const done = await waitRunTerminal(c, newRun.id, 30000);
      assert.equal(done.status, 'completed');
      assert.ok(!done.appliedAt, 'reused run success not auto-applied');
      assert.deepEqual(snapshotRepo(repo), beforeRepo, 'original repo unchanged after reused run');
      const old = state.runs.find((r) => r.id === legacyDirectLong.id);
      assert.equal(old.isolation, 'none');
      assert.equal(old.useWorktree, false);
      assert.equal(old.testCommand, longCommand);
      await shot(c, 'ox12-reuse-direct-worktree.png');
      assert.equal(pageErrors(c).length, 0, `page errors: ${pageErrors(c).join('\n')}`);
    } finally {
      await app.close();
    }
  });

  console.log(`e2e-tests-ok (${passed} tests)`);
}

runTests()
  .catch((error) => {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (!KEEP_TEMP) {
      for (const dir of tempRoots) {
        try {
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 });
        } catch {
          // leave best-effort temp cleanup
        }
      }
    } else {
      console.log(`kept temp roots:\n${tempRoots.join('\n')}`);
    }
  });