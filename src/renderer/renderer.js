(() => {
  'use strict';

  const api = window.cliDeck;
  const i18n = window.i18n;
  const tr = (key, vars) => i18n.t(key, vars);
  const TerminalCtor = window.Terminal;
  const FitAddonCtor = window.FitAddon && window.FitAddon.FitAddon;
  const themeMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  const AGENTS = {
    claude: { id: 'claude', label: 'Claude Code', command: 'claude', avatar: 'CL', descKey: 'terminals.quickClaudeDesc' },
    codex: { id: 'codex', label: 'Codex', command: 'codex', avatar: 'CX', descKey: 'terminals.quickCodexDesc' },
    kimi: { id: 'kimi', label: 'Kimi Code', command: 'kimi', avatar: 'KM', descKey: 'terminals.quickKimiDesc' },
    opencode: { id: 'opencode', label: 'OpenCode', command: 'opencode', avatar: 'OC', descKey: 'terminals.quickOpenCodeDesc' },
    custom: { id: 'custom', label: 'Custom', command: '', avatar: '>_', descKey: 'terminals.quickCustomDesc' }
  };
  const CLI_ORDER = ['claude', 'codex', 'kimi', 'opencode', 'custom'];

  const TERMINAL_THEMES = {
    dark: {
      background: '#141b28',
      foreground: '#d6e0ef',
      cursor: '#8ab1ff',
      cursorAccent: '#141b28',
      selectionBackground: '#2a4a7c',
      black: '#1b2535',
      red: '#ff8b95',
      green: '#6fd6ad',
      yellow: '#f0c36a',
      blue: '#7fb0ff',
      magenta: '#c79bff',
      cyan: '#6fd6e8',
      white: '#d6e0ef',
      brightBlack: '#7f91ad',
      brightRed: '#ffa6ae',
      brightGreen: '#8be8c4',
      brightYellow: '#ffd487',
      brightBlue: '#a3c6ff',
      brightMagenta: '#dcbcff',
      brightCyan: '#8fe6f3',
      brightWhite: '#ffffff'
    },
    light: {
      background: '#141b28',
      foreground: '#e8eef9',
      cursor: '#a3c6ff',
      cursorAccent: '#141b28',
      selectionBackground: '#33599b',
      black: '#26344d',
      red: '#ff7c8a',
      green: '#5fe0b2',
      yellow: '#ffd166',
      blue: '#8ab1ff',
      magenta: '#c9a3ff',
      cyan: '#6ee7f2',
      white: '#e8eef9',
      brightBlack: '#93a6c4',
      brightRed: '#ff9aa5',
      brightGreen: '#8ef0ca',
      brightYellow: '#ffe08a',
      brightBlue: '#aecbff',
      brightMagenta: '#e0c6ff',
      brightCyan: '#9af2fb',
      brightWhite: '#ffffff'
    }
  };

  const ERROR_CODE_KEYS = {
    OBJECTIVE_REQUIRED: 'error.objectiveRequired',
    CWD_REQUIRED: 'error.cwdRequired',
    CWD_UNAVAILABLE: 'error.cwdUnavailable',
    VALIDATION_ERROR: 'error.validation',
    PREVIEW_STALE: 'error.previewStale',
    DIRECT_CONFIRM_REQUIRED: 'error.directConfirm',
    NOT_GIT: 'error.notGit',
    NO_HEAD: 'error.noHead',
    GIT_PROBE_FAILED: 'error.gitProbeFailed',
    GIT_TIMEOUT: 'error.gitTimeout',
    GIT_SIGNAL: 'error.gitSignal',
    GIT_SPAWN_FAILED: 'error.gitSpawnFailed',
    AGENT_UNAVAILABLE: 'error.agentUnavailable',
    ISOLATION_FAILED: 'error.isolationFailed',
    PATCH_CONFLICT: 'error.patchConflict',
    TARGET_CHANGED: 'error.targetChanged',
    PATCH_CHANGED: 'error.patchChanged',
    PATCH_INCOMPLETE: 'error.patchIncomplete',
    PATCH_MISSING: 'error.noPatch',
    NO_PATCH: 'error.noPatch',
    HISTORY_UNAVAILABLE: 'error.historyUnavailable',
    CHECK_EVIDENCE_MISSING: 'error.checkEvidenceMissing',
    TICKET_INVALID: 'error.ticketInvalid',
    ACK_REQUIRED: 'error.ackRequired',
    APPLY_BUSY: 'error.applyBusy',
    APPLY_UNCERTAIN: 'error.applyUncertain',
    SAVE_FAILED: 'error.saveFailed',
    RESULT_SAVE_FAILED: 'error.saveFailed',
    RUN_NOT_FOUND: 'error.runNotFound',
    ALREADY_APPLIED: 'error.alreadyApplied',
    COMMAND_REQUIRED: 'error.commandRequired',
    PATH_NOT_FOUND: 'error.pathNotFound',
    OPEN_PATH_FAILED: 'error.openPathFailed',
    FORBIDDEN_SENDER: 'error.forbiddenSender',
    PATCH_APPLY_FAILED: 'error.patchApplyFailed',
    APPLY_INTERRUPTED: 'error.applyInterrupted',
    NOT_ELIGIBLE: 'error.notEligible'
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function svgIcon(name, cls) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', `icon${cls ? ` ${cls}` : ''}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    let rest = children;
    if (props && typeof props === 'object' && !(props instanceof Node) && !Array.isArray(props)) {
      for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null) continue;
        if (key === 'class') {
          el.className = value;
        } else if (key === 'text') {
          el.textContent = value;
        } else if (key === 'dataset') {
          for (const [dk, dv] of Object.entries(value)) {
            if (dv === undefined || dv === null) continue;
            el.dataset[dk] = String(dv);
          }
        } else if (key === 'attrs') {
          for (const [ak, av] of Object.entries(value)) {
            if (av === undefined || av === null || av === false) continue;
            if (av === true) el.setAttribute(ak, '');
            else el.setAttribute(ak, String(av));
          }
        } else if (key === 'on') {
          for (const [ev, fn] of Object.entries(value)) {
            if (typeof fn === 'function') el.addEventListener(ev, fn);
          }
        } else if (key === 'style') {
          if (typeof value === 'string') el.style.cssText = value;
          else Object.assign(el.style, value);
        } else if (key in el && key !== 'list' && key !== 'form') {
          try {
            el[key] = value;
          } catch {
            el.setAttribute(key, String(value));
          }
        } else {
          el.setAttribute(key, String(value));
        }
      }
    } else if (props !== undefined && props !== null) {
      rest = [props, ...children];
    }
    const append = (child) => {
      if (child === undefined || child === null || child === false || child === true) return;
      if (Array.isArray(child)) {
        child.forEach(append);
        return;
      }
      if (child instanceof Node) {
        el.append(child);
        return;
      }
      el.append(document.createTextNode(String(child)));
    };
    rest.forEach(append);
    return el;
  }

  function button(label, opts = {}) {
    const {
      icon: iconName,
      cls = 'outline',
      onClick,
      title,
      disabled = false,
      type = 'button',
      iconOnly = false,
      ariaLabel
    } = opts;
    const props = {
      type,
      class: iconOnly ? `icon-btn ${cls}`.trim() : cls,
      disabled,
      title,
      on: onClick ? { click: onClick } : undefined,
      attrs: ariaLabel ? { 'aria-label': ariaLabel } : undefined
    };
    const nodes = [];
    if (iconName) nodes.push(svgIcon(iconName));
    if (!iconOnly) nodes.push(h('span', { text: label }));
    const btn = h('button', props, ...nodes);
    if (!iconOnly && !props.attrs) btn.setAttribute('aria-label', ariaLabel || label);
    return btn;
  }

  function iconButton(iconName, label, opts = {}) {
    return button('', { ...opts, icon: iconName, iconOnly: true, ariaLabel: label, title: opts.title || label, cls: opts.cls || 'ghost' });
  }

  function setIcon(btn, name) {
    if (!btn) return;
    const use = btn.querySelector('use');
    if (use) use.setAttribute('href', `#i-${name}`);
  }

  function rawErrorText(error) {
    if (!error) return '';
    if (typeof error === 'string') return i18n.stripErrorPrefixes ? i18n.stripErrorPrefixes(error) : error;
    const message = error.message || String(error);
    return i18n.stripErrorPrefixes ? i18n.stripErrorPrefixes(message) : message;
  }

  function errorText(error) {
    if (!error) return tr('common.unknown');
    if (typeof error === 'object' && error.code && ERROR_CODE_KEYS[error.code]) {
      return tr(ERROR_CODE_KEYS[error.code]);
    }
    const raw = rawErrorText(error);
    const missingCwd = /^cwd_not_found:(.*)$/.exec(raw);
    if (missingCwd) return tr('terminals.tile.invalidCwd', { cwd: missingCwd[1] });
    return i18n.translateError(raw);
  }

  function normalizePref(value, allowed) {
    return allowed.includes(value) ? value : 'auto';
  }

  function normalizeThemePref(value) {
    return normalizePref(value, ['auto', 'light', 'dark']);
  }

  function normalizeLanguagePref(value) {
    return normalizePref(value, ['auto', 'zh', 'en']);
  }

  function resolveTheme(pref) {
    if (pref === 'light' || pref === 'dark') return pref;
    return themeMedia && themeMedia.matches ? 'dark' : 'light';
  }

  function terminalThemeFor(resolved) {
    return TERMINAL_THEMES[resolved === 'dark' ? 'dark' : 'light'];
  }

  function detectAgent(command) {
    const raw = String(command || '').trim().replace(/^["']|["']$/g, '');
    if (!raw) return 'custom';
    const base = raw
      .split(/[\\/]/)
      .pop()
      .toLowerCase()
      .replace(/\.(exe|cmd|bat|com|ps1)$/i, '');
    if (base === 'claude' || base === 'claude-code') return 'claude';
    if (base === 'codex') return 'codex';
    if (base === 'kimi' || base === 'kimi-cli' || base === 'kimi-code') return 'kimi';
    if (base === 'opencode' || base === 'open-code') return 'opencode';
    return 'custom';
  }

  function agentInfo(agentId) {
    return AGENTS[agentId] || AGENTS.custom;
  }

  function agentLabel(agentId) {
    const info = AGENTS[agentId];
    if (info) return info.label;
    return agentId ? String(agentId) : tr('dialog.customCli');
  }

  function stripCwdSuffix(title) {
    return String(title || '').replace(/\s+[—-]\s+[^\\/—-]+[\\/][^\\/—-]+$/, '').trim();
  }

  function splitArgs(input) {
    const text = String(input || '');
    const args = [];
    let cur = '';
    let tokenStarted = false;
    let quote = '';
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quote) {
        if (ch === quote) {
          quote = '';
        } else {
          cur += ch;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        tokenStarted = true;
        continue;
      }
      if (/\s/.test(ch)) {
        if (tokenStarted) {
          args.push(cur);
          cur = '';
          tokenStarted = false;
        }
        continue;
      }
      cur += ch;
      tokenStarted = true;
    }
    if (tokenStarted) args.push(cur);
    return args;
  }

  function quoteArg(value) {
    const s = String(value);
    if (s === '') return '""';
    if (!/[\s"']/.test(s)) return s;
    if (!s.includes('"')) return `"${s}"`;
    if (!s.includes("'")) return `'${s}'`;
    return `"${s.replace(/"/g, '\\"')}"`;
  }

  function commandLineFromParts(command, args, structured = true) {
    const cmd = String(command || '');
    if (!structured) return cmd;
    const parts = [];
    if (cmd) parts.push(quoteArg(cmd));
    for (const arg of Array.isArray(args) ? args : []) {
      parts.push(quoteArg(arg));
    }
    return parts.join(' ');
  }

  function commandLineFromConfig(config) {
    if (!config) return '';
    if (config.structured === false) return String(config.command || config.commandLine || '');
    return commandLineFromParts(config.command, config.args || [], true);
  }

  function commandLineForSession(session) {
    if (!session) return '';
    if (session.structured === false) return String(session.command || '');
    return commandLineFromParts(session.command, session.args || [], true);
  }

  function folderName(pathValue) {
    const raw = String(pathValue || '').replace(/[\\/]+$/, '');
    if (!raw) return '';
    const parts = raw.split(/[\\/]+/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : raw;
  }

  function pathKey(value) {
    return String(value || '').replace(/[\\/]+$/, '').toLowerCase();
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDate(value) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }

  function formatClock(value) {
    const date = toDate(value);
    if (!date) return '';
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  }

  function formatShortTime(value) {
    const date = toDate(value);
    if (!date) return '';
    const now = new Date();
    const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
    if (diffDays === 0) return formatClock(date).slice(0, 5);
    if (diffDays === 1) return tr('common.yesterday');
    if (diffDays > 1 && diffDays < 7) {
      try {
        return new Intl.DateTimeFormat(i18n.locale ? i18n.locale() : undefined, { weekday: 'short' }).format(date);
      } catch {
        return `${date.getMonth() + 1}/${date.getDate()}`;
      }
    }
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }

  function formatListTime(value) {
    const date = toDate(value);
    if (!date) return '';
    const now = new Date();
    const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
    if (diffDays === 0) return formatClock(date).slice(0, 5);
    if (diffDays === 1) return tr('common.yesterday');
    if (diffDays > 1 && diffDays < 7) {
      try {
        return new Intl.DateTimeFormat(i18n.locale ? i18n.locale() : undefined, { weekday: 'short' }).format(date);
      } catch {
        return `${date.getMonth() + 1}/${date.getDate()}`;
      }
    }
    return `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`;
  }

  function formatDateTime(value) {
    const date = toDate(value);
    if (!date) return '';
    try {
      return new Intl.DateTimeFormat(i18n.locale ? i18n.locale() : undefined, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      }).format(date);
    } catch {
      return date.toLocaleString();
    }
  }

  function formatDurationBetween(startValue, endValue) {
    const start = toDate(startValue);
    const end = toDate(endValue) || new Date();
    if (!start) return '';
    return formatDurationMs(Math.max(0, end.getTime() - start.getTime()));
  }

  function formatDurationMs(ms) {
    const totalSeconds = Math.max(0, Math.round(ms / 1000));
    if (totalSeconds < 60) return tr('duration.seconds', { value: totalSeconds });
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return tr('duration.minutesSeconds', { minutes, seconds });
  }

  let uidCounter = 0;
  function uid(prefix = 'ui') {
    uidCounter += 1;
    return `${prefix}-${uidCounter}`;
  }

  const state = {
    view: 'terminals',
    config: null,
    languagePref: 'auto',
    themePref: 'auto',
    resolvedTheme: resolveTheme('auto'),
    presets: [],
    defaultCwd: '',
    memoryCfg: {
      rawLogsEnabled: true,
      maxLogBytes: 20 * 1024 * 1024,
      rawLogRetentionDays: 30,
      failedRawLogRetentionDays: 60
    },
    sessions: new Map(),
    order: [],
    activeId: null,
    solo: false,
    terminalDraft: null,
    terminalHome: null,
    activeSessionDialog: null,
    agentProbes: { status: 'idle', list: [], error: null, updatedAt: 0, token: 0, inFlight: null },
    agentProbeListeners: new Set(),
    recentProjects: { list: [], loading: false, loaded: false, error: '', token: 0, ui: new Set() },
    langApplied: false,
    fitScheduled: false,
    statusMessage: '',
    statusTimer: null,
    toastTimer: null,
    lastAgent: 'codex',
    pendingData: new Map(),
    pendingExit: new Map(),
    memory: {
      mode: 'current',
      currentCwd: undefined,
      current: null,
      loadingCurrent: false,
      currentError: '',
      filters: { query: '', status: 'all' },
      currentRefs: null,
      currentToken: 0,
      history: { query: '', tool: 'all', status: 'all', failureCategory: 'all' },
      historyProjects: null,
      loadingHistory: false,
      historyError: '',
      historyToken: 0,
      historyTimer: null,
      detailKey: null,
      detail: null,
      detailLoading: false,
      detailError: '',
      detailToken: 0,
      refreshTimer: null,
      focusAfterRender: null,
      scrollTops: { current: 0, history: 0, project: 0 }
    }
  };

  /* ------------------------------------------------------------------ */
  /* Toast / status                                                      */
  /* ------------------------------------------------------------------ */

  function showToast(message, kind = '') {
    const node = byId('toast');
    if (!node) return;
    const text = String(message || '').trim();
    if (!text) {
      node.hidden = true;
      return;
    }
    node.textContent = text;
    node.className = `toast${kind === 'ok' ? ' ok' : kind === 'bad' ? ' bad' : ''}`;
    node.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      node.hidden = true;
      state.toastTimer = null;
    }, kind === 'bad' ? 5200 : 3200);
  }

  function updateFooterStatus() {
    const node = byId('status-text');
    if (!node) return;
    node.textContent = state.statusMessage || tr('sidebar.footerReady');
  }

  function setStatus(message) {
    state.statusMessage = String(message || '');
    updateFooterStatus();
    if (state.statusTimer) {
      clearTimeout(state.statusTimer);
      state.statusTimer = null;
    }
    if (state.statusMessage) {
      state.statusTimer = setTimeout(() => {
        state.statusMessage = '';
        state.statusTimer = null;
        updateFooterStatus();
      }, 6000);
    }
  }

  async function copyText(value, okMessage) {
    const text = String(value == null ? '' : value);
    try {
      await api.writeClipboardText(text);
      if (okMessage) showToast(okMessage, 'ok');
      return true;
    } catch (error) {
      showToast(errorText(error) || tr('status.pasteFailed'), 'bad');
      return false;
    }
  }

  async function openPathSafely(targetPath) {
    if (!targetPath) return false;
    try {
      await api.openPath(targetPath);
      return true;
    } catch (error) {
      showToast(errorText(error) || tr('status.openFailed', { error: errorText(error) }), 'bad');
      return false;
    }
  }

  async function browseDirectory() {
    try {
      const selected = await api.selectDirectory({ title: tr('dialog.selectDirectory') });
      if (typeof selected === 'string' && selected.trim()) return selected;
      return null;
    } catch (error) {
      showToast(tr('status.browseFailed', { error: errorText(error) }), 'bad');
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Popover manager                                                     */
  /* ------------------------------------------------------------------ */

  let popoverState = null;

  function onPopoverOutside(event) {
    if (!popoverState) return;
    if (popoverState.el.contains(event.target)) return;
    if (popoverState.trigger && popoverState.trigger.contains(event.target)) return;
    closePopover();
  }

  function onPopoverViewportChange() {
    if (!popoverState) return;
    positionPopover(popoverState.el, popoverState.trigger);
  }

  function onPopoverScroll(event) {
    if (!popoverState) return;
    if (popoverState.el.contains(event.target)) return;
    closePopover();
  }

  function popoverButtons() {
    if (!popoverState) return [];
    return Array.from(popoverState.el.querySelectorAll('button:not([disabled])'));
  }

  function onPopoverKeydown(event) {
    if (!popoverState) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePopover({ restoreFocus: true });
      return;
    }
    if (event.key === 'Tab') {
      closePopover({ restoreFocus: false });
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') {
      return;
    }
    const items = popoverButtons();
    if (!items.length) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement);
    let next = 0;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    else next = currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
    items[next].focus();
  }

  function positionPopover(el, trigger) {
    if (!el || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const margin = 8;
    let left = rect.right - width;
    if (left < margin) left = margin;
    if (left + width > window.innerWidth - margin) left = Math.max(margin, window.innerWidth - margin - width);
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, rect.top - 6 - height);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function closePopover({ restoreFocus = false } = {}) {
    if (!popoverState) return;
    const { el, trigger } = popoverState;
    popoverState = null;
    document.removeEventListener('pointerdown', onPopoverOutside, true);
    document.removeEventListener('keydown', onPopoverKeydown, true);
    window.removeEventListener('resize', onPopoverViewportChange);
    window.removeEventListener('scroll', onPopoverScroll, true);
    el.remove();
    if (restoreFocus && trigger && document.contains(trigger)) {
      try {
        trigger.focus();
      } catch {
        /* ignore */
      }
    }
  }

  function openPopover(trigger, options = {}) {
    closePopover();
    const root = byId('popover-root');
    if (!root) return;
    const el = h('div', { class: 'popover', attrs: { role: 'menu', 'aria-label': options.heading || '' } });
    if (options.heading) {
      el.append(h('div', { class: 'popover-heading', text: options.heading }));
    }
    const items = Array.isArray(options.items) ? options.items : [];
    for (const item of items) {
      if (!item) continue;
      if (item.separator) {
        el.append(h('hr'));
        continue;
      }
      const labelText = typeof item.label === 'function' ? item.label() : item.label;
      const btn = h(
        'button',
        {
          type: 'button',
          class: item.danger ? 'danger' : '',
          disabled: Boolean(item.disabled),
          title: item.title || undefined,
          attrs: { role: 'menuitem', 'aria-disabled': item.disabled ? 'true' : undefined },
          on: {
            click: () => {
              if (item.disabled) return;
              closePopover({ restoreFocus: true });
              if (typeof item.onSelect === 'function') item.onSelect();
            }
          }
        },
        item.icon ? svgIcon(item.icon) : svgIcon(item.checked ? 'check' : 'minus'),
        h('span', { text: labelText })
      );
      if (item.checked) {
        btn.setAttribute('aria-checked', 'true');
        btn.setAttribute('role', 'menuitemradio');
      }
      el.append(btn);
    }
    root.append(el);
    popoverState = { el, trigger };
    positionPopover(el, trigger);
    document.addEventListener('pointerdown', onPopoverOutside, true);
    document.addEventListener('keydown', onPopoverKeydown, true);
    window.addEventListener('resize', onPopoverViewportChange);
    window.addEventListener('scroll', onPopoverScroll, true);
    const first = popoverButtons()[0];
    if (first) {
      try {
        first.focus();
      } catch {
        /* ignore */
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Modal manager                                                       */
  /* ------------------------------------------------------------------ */

  let modalState = null;

  function getFocusable(container) {
    if (!container) return [];
    const selector = [
      'button:not([disabled])',
      '[href]',
      'input:not([disabled]):not([type="hidden"])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])'
    ].join(',');
    return Array.from(container.querySelectorAll(selector)).filter((el) => {
      if (el.hidden) return false;
      if (el.closest('[hidden]')) return false;
      return el.getClientRects().length > 0;
    });
  }

  function focusFallback() {
    const candidates = [
      '#topbar-actions button:not([disabled])',
      '#view-nav button.active',
      '#view-nav button',
      '.sidebar button:not([disabled])'
    ];
    for (const selector of candidates) {
      const node = document.querySelector(selector);
      if (node && node.getClientRects().length > 0) {
        try {
          node.focus();
          return;
        } catch {
          /* ignore */
        }
      }
    }
  }

  function focusInitial(dialog, initialFocus) {
    let target = null;
    try {
      if (typeof initialFocus === 'function') target = initialFocus(dialog);
      else if (typeof initialFocus === 'string') target = dialog.querySelector(initialFocus);
      else if (initialFocus instanceof Node) target = initialFocus;
    } catch {
      target = null;
    }
    if (!target) {
      const body = dialog.querySelector('.modal-body');
      const candidates = getFocusable(body);
      const auto = dialog.querySelector('[autofocus]');
      target = auto || candidates[0] || null;
    }
    if (target && typeof target.focus === 'function') {
      try {
        target.focus();
      } catch {
        /* ignore */
      }
    }
  }

  function openModal(options = {}) {
    const dialog = byId('app-dialog');
    if (!dialog) return null;
    if (modalState) {
      closeModal('replaced', { restoreFocus: false });
    }
    const trigger = options.trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const m = {
      dialog,
      options,
      closed: false,
      canDismiss: options.canDismiss !== false,
      previousFocus: trigger,
      titleEl: null,
      bodyEl: null,
      footEl: null,
      closeBtn: null,
      keyHandler: null,
      onCancel: options.onCancel || null
    };
    const titleEl = h('h2', { text: options.title || '', attrs: { id: 'app-dialog-title' } });
    const closeBtn = h(
      'button',
      {
        type: 'button',
        class: 'icon-btn modal-close',
        attrs: { 'aria-label': tr('common.close'), title: tr('common.close') },
        on: {
          click: () => {
            if (m.canDismiss) closeModal('dismiss');
          }
        }
      },
      svgIcon('x')
    );
    const head = h('div', { class: 'modal-head' }, titleEl, closeBtn);
    const body = h('div', { class: 'modal-body' });
    const foot = h('div', { class: 'modal-foot' });
    m.titleEl = titleEl;
    m.bodyEl = body;
    m.footEl = foot;
    m.closeBtn = closeBtn;

    function applyContent(content) {
      body.replaceChildren();
      if (content === undefined || content === null) return;
      if (Array.isArray(content)) {
        for (const node of content) {
          if (node === undefined || node === null || node === false) continue;
          body.append(node instanceof Node ? node : document.createTextNode(String(node)));
        }
      } else if (content instanceof Node) {
        body.append(content);
      } else {
        body.append(document.createTextNode(String(content)));
      }
    }

    function applyFooter(footerList, footNote) {
      foot.replaceChildren();
      if (footNote) {
        foot.append(h('span', { class: 'foot-note', text: footNote }));
      }
      if (Array.isArray(footerList)) {
        for (const node of footerList) {
          if (node) foot.append(node);
        }
      }
      foot.hidden = foot.childNodes.length === 0;
    }

    dialog.className = `modal${options.size ? ` ${options.size}` : ''}`;
    dialog.replaceChildren(head, body, foot);
    applyContent(options.content);
    applyFooter(options.footer, options.footNote);
    foot.hidden = !options.footNote && !(Array.isArray(options.footer) && options.footer.length);
    if (options.closeButton === false) closeBtn.hidden = true;

    const keyHandler = (event) => {
      if (!modalState || modalState.dialog !== dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (m.canDismiss) closeModal('dismiss');
        return;
      }
      if (event.key !== 'Tab') return;
      const focusables = getFocusable(dialog);
      if (!focusables.length) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    m.keyHandler = keyHandler;
    document.addEventListener('keydown', keyHandler, true);
    dialog.oncancel = (event) => {
      event.preventDefault();
      if (m.canDismiss) closeModal('dismiss');
    };
    dialog.onclick = (event) => {
      if (event.target === dialog && m.canDismiss) closeModal('dismiss');
    };

    if (modalState && modalState.dialog === dialog) {
      /* replaced */
    }
    modalState = {
      ...m,
      dialog,
      close(reason = 'close', opts = {}) {
        return closeModal(reason, opts);
      },
      update(next = {}) {
        if (m.closed) return;
        if (next.title !== undefined) titleEl.textContent = next.title;
        if (next.size !== undefined) dialog.className = `modal${next.size ? ` ${next.size}` : ''}`;
        if (next.content !== undefined) applyContent(next.content);
        if (next.footer !== undefined || next.footNote !== undefined) {
          applyFooter(next.footer, next.footNote);
        }
        if (next.canDismiss !== undefined) {
          m.canDismiss = Boolean(next.canDismiss);
          modalState.canDismiss = m.canDismiss;
        }
        if (next.closeButton !== undefined) closeBtn.hidden = !next.closeButton;
        if (next.onCancel !== undefined) {
          m.onCancel = next.onCancel;
          modalState.onCancel = next.onCancel;
        }
        if (next.initialFocus !== undefined) focusInitial(dialog, next.initialFocus);
      }
    };

    try {
      if (dialog.open) dialog.close();
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', '');
    }
    focusInitial(dialog, options.initialFocus);
    return modalState;
  }

  function closeModal(reason = 'close', { restoreFocus = true } = {}) {
    const m = modalState;
    if (!m) return;
    modalState = null;
    m.closed = true;
    const dialog = m.dialog;
    document.removeEventListener('keydown', m.keyHandler, true);
    try {
      if (dialog.open) dialog.close();
    } catch {
      dialog.removeAttribute('open');
    }
    dialog.replaceChildren();
    dialog.className = 'modal';
    dialog.oncancel = null;
    dialog.onclick = null;
    if (restoreFocus) {
      const prev = m.previousFocus;
      if (prev && prev !== document.body && document.contains(prev) && typeof prev.focus === 'function' && !prev.disabled) {
        try {
          prev.focus();
        } catch {
          focusFallback();
        }
        if (document.activeElement !== prev) focusFallback();
      } else {
        focusFallback();
      }
    }
    if (m.onCancel && reason === 'dismiss') {
      try {
        m.onCancel(reason);
      } catch (error) {
        console.error(error);
      }
    }
    const onClose = m.options && m.options.onClose;
    if (typeof onClose === 'function') {
      try {
        onClose(reason);
      } catch (error) {
        console.error(error);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Theme & language                                                    */
  /* ------------------------------------------------------------------ */

  function updateThemeButton() {
    const label = byId('theme-label');
    const btn = byId('theme-toggle-button');
    const iconUse = byId('theme-toggle-icon') && byId('theme-toggle-icon').querySelector('use');
    const labels = {
      light: tr('sidebar.themeLight'),
      dark: tr('sidebar.themeDark'),
      auto: tr('sidebar.themeAuto')
    };
    const text = labels[state.themePref] || labels.auto;
    if (label) label.textContent = text;
    if (btn) {
      btn.setAttribute('aria-label', `${tr('sidebar.theme')}: ${text}`);
      btn.title = `${tr('sidebar.theme')}: ${text}`;
    }
    if (iconUse) {
      iconUse.setAttribute('href', state.resolvedTheme === 'dark' ? '#i-moon' : '#i-sun');
    }
  }

  function updateLanguageButton() {
    const label = byId('language-label');
    const btn = byId('language-button');
    const text = i18n.current() === 'zh' ? tr('sidebar.langZh') : tr('sidebar.langEn');
    if (label) label.textContent = text;
    if (btn) {
      btn.setAttribute('aria-label', `${tr('common.language')}: ${i18n.current() === 'zh' ? tr('settings.languageZh') : tr('settings.languageEn')}`);
      btn.title = tr('common.language');
    }
  }

  function applyTheme(pref) {
    state.themePref = normalizeThemePref(pref);
    state.resolvedTheme = resolveTheme(state.themePref);
    const root = document.documentElement;
    root.dataset.theme = state.resolvedTheme;
    root.style.colorScheme = state.resolvedTheme;
    for (const session of state.sessions.values()) {
      try {
        session.term.options.theme = terminalThemeFor(state.resolvedTheme);
      } catch {
        /* ignore */
      }
    }
    updateThemeButton();
  }

  function applyConfig(config) {
    const cfg = config && typeof config === 'object' ? config : {};
    state.config = cfg;
    state.languagePref = normalizeLanguagePref(cfg.language);
    state.themePref = normalizeThemePref(cfg.theme);
    state.presets = Array.isArray(cfg.presets)
      ? cfg.presets
          .filter((preset) => preset && typeof preset.command === 'string' && preset.command.trim())
          .map((preset) => ({
            name: String(preset.name || preset.command).trim() || String(preset.command).trim(),
            command: String(preset.command).trim(),
            args: Array.isArray(preset.args) ? preset.args.map((arg) => String(arg)) : splitArgs(preset.args || '')
          }))
      : [];
    state.defaultCwd = typeof cfg.defaultCwd === 'string' ? cfg.defaultCwd : '';
    const mem = cfg.memory && typeof cfg.memory === 'object' ? cfg.memory : {};
    state.memoryCfg = {
      rawLogsEnabled: mem.rawLogsEnabled !== false,
      maxLogBytes: Number.isFinite(Number(mem.maxLogBytes)) && Number(mem.maxLogBytes) > 0 ? Number(mem.maxLogBytes) : 20 * 1024 * 1024,
      rawLogRetentionDays:
        Number.isFinite(Number(mem.rawLogRetentionDays)) && Number(mem.rawLogRetentionDays) > 0 ? Number(mem.rawLogRetentionDays) : 30,
      failedRawLogRetentionDays:
        Number.isFinite(Number(mem.failedRawLogRetentionDays)) && Number(mem.failedRawLogRetentionDays) > 0
          ? Number(mem.failedRawLogRetentionDays)
          : 60
    };
    applyTheme(state.themePref);
    const resolved = i18n.resolveLanguage ? i18n.resolveLanguage(state.languagePref) : state.languagePref;
    if (!state.langApplied || i18n.current() !== resolved) {
      i18n.setLanguage(state.languagePref);
    }
    state.langApplied = true;
  }

  async function setThemePreference(pref) {
    const next = normalizeThemePref(pref);
    const previous = state.themePref;
    if (next === previous) return;
    applyTheme(next);
    try {
      const saved = await api.saveConfig({ theme: next });
      if (saved && typeof saved === 'object') {
        applyConfig(saved);
        applyTheme(state.themePref);
      }
      refreshLocalizedUI();
    } catch (error) {
      applyTheme(previous);
      refreshLocalizedUI();
      showToast(tr('status.themeSaveFailed', { error: errorText(error) }), 'bad');
    }
  }

  async function setLanguagePreference(pref) {
    const next = normalizeLanguagePref(pref);
    const previous = state.languagePref;
    if (next === previous) return;
    state.languagePref = next;
    i18n.setLanguage(next);
    refreshLocalizedUI();
    try {
      const saved = await api.saveConfig({ language: next });
      if (saved && typeof saved === 'object') {
        applyConfig(saved);
        refreshLocalizedUI();
      }
    } catch (error) {
      state.languagePref = previous;
      i18n.setLanguage(previous);
      refreshLocalizedUI();
      showToast(tr('status.languageSaveFailed', { error: errorText(error) }), 'bad');
    }
  }

  function openLanguagePopover(trigger) {
    const current = state.languagePref;
    openPopover(trigger, {
      heading: tr('common.language'),
      items: [
        { label: tr('settings.languageAuto'), checked: current === 'auto', icon: current === 'auto' ? 'check' : 'spark', onSelect: () => setLanguagePreference('auto') },
        { label: tr('settings.languageZh'), checked: current === 'zh', icon: current === 'zh' ? 'check' : 'message', onSelect: () => setLanguagePreference('zh') },
        { label: tr('settings.languageEn'), checked: current === 'en', icon: current === 'en' ? 'check' : 'message', onSelect: () => setLanguagePreference('en') }
      ]
    });
  }

  function openThemePopover(trigger) {
    const current = state.themePref;
    openPopover(trigger, {
      heading: tr('sidebar.theme'),
      items: [
        { label: tr('sidebar.themeLight'), checked: current === 'light', icon: 'sun', onSelect: () => setThemePreference('light') },
        { label: tr('sidebar.themeDark'), checked: current === 'dark', icon: 'moon', onSelect: () => setThemePreference('dark') },
        { label: tr('sidebar.themeAuto'), checked: current === 'auto', icon: 'spark', onSelect: () => setThemePreference('auto') }
      ]
    });
  }

  function refreshLocalizedUI() {
    updateThemeButton();
    updateLanguageButton();
    if (!state.order.length) renderTerminalHome();
    else updateTerminalHome();
    for (const session of state.sessions.values()) {
      updateTileChrome(session);
      if (session.exited) renderExitBar(session);
      if (session.open && session.exitBar) {
        /* exit bar text already rebuilt above */
      }
    }
    renderChrome();
    renderMemoryView();
    if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.refreshI18n === 'function') {
      try {
        window.CliDeckWorkflow.refreshI18n();
      } catch (error) {
        console.error(error);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Sessions & terminals                                                */
  /* ------------------------------------------------------------------ */

  function getActiveSession() {
    return state.activeId ? state.sessions.get(state.activeId) || null : null;
  }

  function buildTerminal(session) {
    const term = new TerminalCtor({
      theme: terminalThemeFor(state.resolvedTheme),
      fontFamily: "'Cascadia Mono', Consolas, 'Courier New', monospace",
      fontSize: 13,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: 10000,
      convertEol: true
    });
    let fit = null;
    if (FitAddonCtor) {
      fit = new FitAddonCtor();
      try {
        term.loadAddon(fit);
      } catch {
        fit = null;
      }
    }
    return { term, fit };
  }

  function avatarNode(agentId) {
    const info = agentInfo(agentId);
    return h('span', { class: `avatar avatar-${info.id}`, text: info.avatar, attrs: { 'aria-hidden': 'true' } });
  }

  function recomputeDisplayNames() {
    const groups = new Map();
    for (const session of state.sessions.values()) {
      const base = session.baseName || agentLabel(session.agentId) || tr('dialog.untitled');
      if (!groups.has(base)) groups.set(base, []);
      groups.get(base).push(session);
    }
    for (const [base, list] of groups) {
      if (list.length === 1) {
        list[0].displayName = base;
        continue;
      }
      const partsList = list.map((session) => String(session.cwd || '').replace(/[\\/]+$/, '').split(/[\\/]+/).filter(Boolean));
      const maxParts = Math.max(1, ...partsList.map((parts) => parts.length));
      let suffixLen = 1;
      for (; suffixLen <= maxParts; suffixLen += 1) {
        const seen = new Set();
        let unique = true;
        for (const parts of partsList) {
          const key = parts.slice(-suffixLen).join('/').toLowerCase();
          if (seen.has(key)) {
            unique = false;
            break;
          }
          seen.add(key);
        }
        if (unique) break;
      }
      suffixLen = Math.min(suffixLen, maxParts);
      const usedNames = new Map();
      list.forEach((session, index) => {
        const parts = partsList[index];
        const suffix = parts.slice(-suffixLen).join('/');
        let name = suffix ? `${base} — ${suffix}` : base;
        const count = (usedNames.get(name) || 0) + 1;
        usedNames.set(name, count);
        if (count > 1) name = `${name} (${count})`;
        session.displayName = name;
      });
    }
  }

  function updateTileChrome(session) {
    if (!session || !session.tile) return;
    if (session.titleEl) session.titleEl.textContent = session.displayName || session.baseName;
    session.tile.setAttribute('aria-label', session.displayName || session.baseName || tr('terminals.unknownSession'));
    if (session.statusEl) {
      session.statusEl.replaceChildren(
        h('span', { class: `dot ${session.exited ? 'faint' : 'green'}` }),
        h('span', { text: session.exited ? tr('terminals.tile.exited') : tr('terminals.tile.running') })
      );
    }
    if (session.memoryBadgeEl) {
      session.memoryBadgeEl.hidden = session.memoryEnabled !== false;
      session.memoryBadgeEl.textContent = tr('terminals.memoryOffShort');
    }
    if (session.focusBtn) {
      const canSolo = state.order.length > 1;
      session.focusBtn.hidden = !canSolo;
      const soloForThis = state.solo && state.activeId === session.id;
      const label = soloForThis ? tr('terminals.unfocusSession') : tr('terminals.focusSession');
      session.focusBtn.setAttribute('aria-label', label);
      session.focusBtn.title = label;
      setIcon(session.focusBtn, soloForThis ? 'grid' : 'focus');
    }
  }

  function updateAllSessionNames() {
    const active = getActiveSession();
    for (const session of state.sessions.values()) {
      updateTileChrome(session);
      if (session.exited) renderExitBar(session);
    }
    renderChrome();
    if (active) updateTerminalHeader();
  }

  function renderExitBar(session) {
    if (!session || !session.body) return;
    if (session.exitBar) {
      session.exitBar.remove();
      session.exitBar = null;
    }
    if (!session.exited) return;
    let exitText = '';
    if (session.exitCode !== null && session.exitCode !== undefined) {
      exitText = tr('terminals.exitCode', { code: session.exitCode });
    } else if (session.signal) {
      exitText = tr('terminals.exitSignal', { signal: session.signal });
    }
    const info = h(
      'div',
      { class: 'exit-info' },
      h('span', { class: 'pill' }, svgIcon('stop'), h('span', { text: tr('terminals.exitLabel') })),
      exitText ? h('span', { class: 'mono', text: exitText }) : null,
      h('span', { class: 'faint', text: tr('terminals.exitedInputDisabled') })
    );
    const restartBtn = h(
      'button',
      {
        type: 'button',
        class: 'restart-mini',
        on: { click: () => requestRestartSession(session.id) }
      },
      svgIcon('back'),
      h('span', { text: tr('terminals.restartAction') })
    );
    session.exitBar = h('div', { class: 'tile-exitbar' }, info, restartBtn);
    session.body.append(session.exitBar);
  }

  function buildTile(session) {
    const titleEl = h('span', { class: 'tile-title', text: session.displayName || session.baseName });
    const agentEl = h('span', { class: 'tile-agent', text: agentLabel(session.agentId) });
    const memoryBadgeEl = h('span', { class: 'tile-memory-off', text: tr('terminals.memoryOffShort'), hidden: session.memoryEnabled !== false });
    const statusEl = h('span', { class: 'tile-status' });
    const focusBtn = iconButton('focus', tr('terminals.focusSession'), {
      onClick: () => {
        const id = session.id;
        if (!state.sessions.has(id)) return;
        setActiveSession(id, { focus: false });
        setSolo(!state.solo);
      }
    });
    const moreBtn = iconButton('more', tr('terminals.sessionActions'), {
      onClick: (event) => {
        event.stopPropagation();
        openSessionMenu(moreBtn, session.id);
      }
    });
    const head = h(
      'header',
      { class: 'tile-head' },
      h('div', { class: 'tile-head-left' }, avatarNode(session.agentId), titleEl, agentEl),
      h('div', { class: 'tile-head-right' }, memoryBadgeEl, statusEl, focusBtn, moreBtn)
    );
    const host = h('div', { class: 'xterm-host' });
    const body = h('div', { class: 'tile-body' }, host);
    const tile = h('section', { class: `tile${session.id === state.activeId ? ' active' : ''}`, dataset: { sessionId: session.id } }, head, body);
    tile.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      if (state.activeId !== session.id) setActiveSession(session.id, { focus: false });
      else if (!session.exited) {
        try {
          session.term.focus();
        } catch {
          /* ignore */
        }
      }
    });
    tile.addEventListener('paste', (event) => {
      const text = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
      if (!text) return;
      event.preventDefault();
      event.stopPropagation();
      writePastedText(session, text);
    });
    body.addEventListener('contextmenu', (event) => {
      if (!session.term.hasSelection()) return;
      event.preventDefault();
      const selection = session.term.getSelection();
      if (selection) {
        session.term.clearSelection();
        copyText(selection, tr('terminals.status.copiedSelection'));
      }
    });

    session.tile = tile;
    session.body = body;
    session.host = host;
    session.titleEl = titleEl;
    session.statusEl = statusEl;
    session.memoryBadgeEl = memoryBadgeEl;
    session.focusBtn = focusBtn;

    if (session.term) {
      session.term.attachCustomKeyEventHandler((event) => {
        if (event.type === 'keydown' && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'v') {
          event.preventDefault();
          if (event.repeat) return false;
          readAndPaste(session);
          return false;
        }
        if (
          event.type === 'keydown' &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.key.toLowerCase() === 'c'
        ) {
          const selection = session.term.getSelection();
          if (selection) {
            event.preventDefault();
            if (!event.repeat) copyText(selection, tr('terminals.status.copiedSelection'));
            return false;
          }
        }
        return true;
      });
    }
    updateTileChrome(session);
    return tile;
  }

  async function readAndPaste(session) {
    if (!session || session.exited || session.closed) return;
    try {
      const text = await api.readClipboardText();
      if (typeof text === 'string' && text) writePastedText(session, text);
    } catch {
      /* ignore clipboard failures */
    }
  }

  function writePastedText(session, text) {
    if (!session || session.exited || session.closed) return false;
    if (!text) return false;
    try {
      api.writeTerminal(session.id, text);
      return true;
    } catch {
      return false;
    }
  }

  function addSession(created, sourceConfig) {
    if (!created || !created.id) return null;
    const agentId = detectAgent(created.command);
    const { term, fit } = buildTerminal();
    const rawName = sourceConfig && typeof sourceConfig.name === 'string' ? sourceConfig.name.trim() : '';
    const createdTitle = stripCwdSuffix(created.title || '');
    const baseName = rawName ? stripCwdSuffix(rawName) || rawName : createdTitle || agentLabel(agentId);
    const structured = !(sourceConfig && sourceConfig.structured === false);
    const session = {
      id: created.id,
      title: created.title || baseName,
      command: created.command || (sourceConfig && sourceConfig.command) || '',
      args: Array.isArray(created.args) ? created.args.slice() : Array.isArray(sourceConfig && sourceConfig.args) ? sourceConfig.args.slice() : [],
      cwd: created.cwd || (sourceConfig && sourceConfig.cwd) || '',
      memoryEnabled: created.memoryEnabled !== undefined ? created.memoryEnabled !== false : !(sourceConfig && sourceConfig.memoryEnabled === false),
      structured: created.structured !== undefined ? created.structured !== false : structured,
      sourceConfig: {
        ...(sourceConfig || {}),
        command: (sourceConfig && sourceConfig.command) || created.command || '',
        args: Array.isArray(sourceConfig && sourceConfig.args) ? sourceConfig.args.slice() : Array.isArray(created.args) ? created.args.slice() : [],
        cwd: created.cwd || (sourceConfig && sourceConfig.cwd) || '',
        memoryEnabled: created.memoryEnabled !== undefined ? created.memoryEnabled !== false : !(sourceConfig && sourceConfig.memoryEnabled === false),
        structured
      },
      agentId,
      baseName,
      displayName: baseName,
      exited: false,
      exitCode: null,
      signal: null,
      term,
      fit,
      tile: null,
      body: null,
      host: null,
      titleEl: null,
      statusEl: null,
      memoryBadgeEl: null,
      focusBtn: null,
      exitBar: null,
      open: false,
      closed: false,
      lastCols: 0,
      lastRows: 0,
      startedAt: Date.now()
    };
    if (sourceConfig && sourceConfig.structured === false) session.structured = false;
    state.sessions.set(session.id, session);
    state.order.push(session.id);
    session.tile = buildTile(session);
    const grid = byId('terminal-grid');
    if (grid) grid.append(session.tile);
    try {
      term.open(session.host);
      session.open = true;
    } catch (error) {
      console.error('Failed to open terminal', error);
    }
    try {
      term.onData((data) => {
        if (session.exited || session.closed) return;
        try {
          api.writeTerminal(session.id, data);
        } catch {
          /* ignore */
        }
      });
    } catch {
      /* ignore */
    }
    const queuedData = state.pendingData.get(session.id);
    if (queuedData) {
      state.pendingData.delete(session.id);
      for (const chunk of queuedData) {
        try {
          term.write(chunk);
        } catch {
          /* ignore */
        }
      }
    }
    const pendingExit = state.pendingExit.get(session.id);
    if (pendingExit) {
      state.pendingExit.delete(session.id);
      markSessionExited(session.id, pendingExit);
    }
    recomputeDisplayNames();
    renderTerminals();
    renderChrome();
    scheduleFit();
    return session;
  }

  function markSessionExited(id, payload) {
    const session = state.sessions.get(id);
    if (!session) {
      state.pendingExit.set(id, payload || {});
      return;
    }
    if (session.exited) return;
    session.exited = true;
    session.exitCode = payload && payload.exitCode !== undefined && payload.exitCode !== null ? payload.exitCode : null;
    session.signal = payload && payload.signal ? payload.signal : null;
    try {
      session.term.options.disableStdin = true;
    } catch {
      /* ignore */
    }
    updateTileChrome(session);
    renderExitBar(session);
    renderChrome();
    scheduleFit();
  }

  function handleTerminalData(payload) {
    if (!payload || !payload.id) return;
    const session = state.sessions.get(payload.id);
    if (!session) {
      if (!state.pendingData.has(payload.id)) state.pendingData.set(payload.id, []);
      const queue = state.pendingData.get(payload.id);
      queue.push(String(payload.data || ''));
      if (queue.length > 200) queue.shift();
      return;
    }
    if (session.open) {
      try {
        session.term.write(String(payload.data || ''));
      } catch {
        /* ignore */
      }
    } else {
      session.pendingData = session.pendingData || [];
      session.pendingData.push(String(payload.data || ''));
    }
  }

  function handleTerminalExit(payload) {
    if (!payload || !payload.id) return;
    markSessionExited(payload.id, payload);
  }

  function disposeSession(session) {
    if (!session) return;
    session.closed = true;
    try {
      if (session.term && typeof session.term.dispose === 'function') session.term.dispose();
    } catch {
      /* ignore */
    }
    if (session.tile) session.tile.remove();
    state.pendingData.delete(session.id);
    state.pendingExit.delete(session.id);
  }

  function removeSession(id, { render = true, focus = false } = {}) {
    const session = state.sessions.get(id);
    if (!session) return;
    const index = state.order.indexOf(id);
    state.order = state.order.filter((sid) => sid !== id);
    state.sessions.delete(id);
    disposeSession(session);
    if (state.activeId === id) {
      const nextId = state.order[Math.min(index, state.order.length - 1)] || state.order[0] || null;
      state.activeId = nextId;
    }
    if (!state.sessions.size) {
      state.terminalDraft = null;
      state.terminalHome = null;
    }
    recomputeDisplayNames();
    for (const s of state.sessions.values()) updateTileChrome(s);
    if (render) {
      renderTerminals();
      renderChrome();
      scheduleFit();
      if (focus && state.view === 'terminals') {
        const active = getActiveSession();
        if (active && !active.exited) {
          requestAnimationFrame(() => {
            try {
              active.term.focus();
            } catch {
              /* ignore */
            }
          });
        }
      }
    }
  }

  function renderTerminals() {
    const grid = byId('terminal-grid');
    const empty = byId('terminal-empty');
    const content = byId('term-content');
    if (!grid || !empty || !content) return;
    const count = state.order.length;
    grid.classList.toggle('single', count === 1);
    grid.classList.toggle('solo', state.solo && count > 1);
    grid.hidden = count === 0;
    empty.hidden = count !== 0;
    if (content) content.classList.toggle('is-empty', count === 0);
    if (count === 0) {
      if (!state.terminalDraft) {
        const ctx = resolveLaunchContext({ intent: 'terminal-empty', emptyDraft: null });
        state.terminalDraft = createTerminalDraft({
          cwd: ctx.cwd,
          cwdSource: ctx.source,
          memoryEnabled: ctx.memoryEnabled !== false,
          selectedKey: 'cli:codex'
        });
      }
      const draft = state.terminalDraft;
      draft.starting = false;
      renderTerminalHomeIfEmpty();
    } else {
      state.terminalHome = null;
    }
    for (const session of state.sessions.values()) {
      if (!session.tile) continue;
      session.tile.classList.toggle('active', session.id === state.activeId);
      updateTileChrome(session);
    }
    if (state.solo && state.activeId) {
      const active = state.sessions.get(state.activeId);
      if (!active || active.tile === null) {
        /* ignore */
      }
    }
    updateTerminalHeader();
    scheduleFit();
  }

  function updateTerminalHeader() {
    const pill = byId('terminal-running-pill');
    const target = byId('terminal-input-target');
    let running = 0;
    for (const session of state.sessions.values()) {
      if (!session.exited) running += 1;
    }
    if (pill) {
      if (running > 0) {
        pill.hidden = false;
        pill.textContent = tr('terminals.runningCount', { count: running });
      } else {
        pill.hidden = true;
        pill.textContent = '';
      }
    }
    if (target) {
      const active = getActiveSession();
      target.textContent = active ? `${active.displayName || active.baseName} · ${agentLabel(active.agentId)}` : tr('terminals.noTarget');
      target.classList.toggle('faint', !active);
    }
  }

  function fitVisibleSessions() {
    if (state.view !== 'terminals') return;
    for (const session of state.sessions.values()) {
      if (session.closed || !session.open || !session.fit || !session.host) continue;
      const rect = session.host.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 24) continue;
      try {
        session.fit.fit();
        const cols = session.term.cols;
        const rows = session.term.rows;
        if (cols !== session.lastCols || rows !== session.lastRows) {
          session.lastCols = cols;
          session.lastRows = rows;
          api.resizeTerminal(session.id, cols, rows);
        }
      } catch {
        /* ignore */
      }
    }
  }

  function scheduleFit() {
    if (state.fitScheduled) return;
    state.fitScheduled = true;
    requestAnimationFrame(() => {
      state.fitScheduled = false;
      fitVisibleSessions();
    });
  }

  function setActiveSession(id, { focus = true } = {}) {
    if (!id || !state.sessions.has(id)) return;
    state.activeId = id;
    for (const session of state.sessions.values()) {
      if (session.tile) session.tile.classList.toggle('active', session.id === id);
    }
    updateAllSessionNames();
    scheduleFit();
    if (focus && state.view === 'terminals') {
      const session = state.sessions.get(id);
      if (session && !session.exited) {
        requestAnimationFrame(() => {
          try {
            session.term.focus();
          } catch {
            /* ignore */
          }
        });
      }
    }
  }

  function setSolo(value) {
    state.solo = Boolean(value);
    if (state.order.length <= 1) state.solo = false;
    renderTerminals();
    renderChrome();
    const active = getActiveSession();
    if (state.solo && active && state.view === 'terminals' && !active.exited) {
      requestAnimationFrame(() => {
        try {
          active.term.focus();
        } catch {
          /* ignore */
        }
        fitVisibleSessions();
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Shared CLI probes, recent projects and launch context               */
  /* ------------------------------------------------------------------ */

  const HOME_CLI_ORDER = ['codex', 'claude', 'opencode', 'kimi'];

  function agentProbeState(id) {
    const p = state.agentProbes;
    if (!p || p.status === 'idle' || p.status === 'probing') {
      return { state: 'probing', probe: null, error: '' };
    }
    if (p.status === 'error') {
      return { state: 'error', probe: null, error: p.error || '' };
    }
    const probe = Array.isArray(p.list) ? p.list.find((item) => item && item.id === id) : null;
    if (!probe) return { state: 'missing', probe: null, error: '' };
    if (probe.available) return { state: 'ok', probe, error: '' };
    const errText = String(probe.error || '');
    if (/not found/i.test(errText)) return { state: 'missing', probe, error: errText };
    return { state: 'error', probe, error: errText || tr('terminals.home.probeError') };
  }

  function notifyAgentProbeListeners() {
    const snapshot = {
      status: state.agentProbes.status,
      list: state.agentProbes.list.slice(),
      error: state.agentProbes.error,
      updatedAt: state.agentProbes.updatedAt
    };
    for (const listener of Array.from(state.agentProbeListeners)) {
      try {
        listener(snapshot);
      } catch (error) {
        console.error(error);
      }
    }
    refreshTerminalFormViews();
  }

  function refreshTerminalFormViews() {
    if (state.terminalHome && state.terminalHome.ctrl && !state.terminalHome.ctrl.disposed) {
      state.terminalHome.ctrl.update();
    }
    if (state.activeSessionDialog && state.activeSessionDialog.ctrl && !state.activeSessionDialog.ctrl.disposed) {
      state.activeSessionDialog.ctrl.update();
    }
  }

  function refreshAgentProbes(options = {}) {
    const force = options && options.force === true;
    const p = state.agentProbes;
    const now = Date.now();
    if (!force) {
      if (p.inFlight) return p.inFlight;
      if (p.status === 'ready' && now - p.updatedAt < 5000) {
        return Promise.resolve({ ok: true, list: p.list.slice(), error: null });
      }
    }
    const token = (p.token += 1);
    p.status = 'probing';
    p.error = null;
    notifyAgentProbeListeners();
    const request = Promise.resolve()
      .then(() => api.probeAgents())
      .then((res) => {
        if (token !== p.token) {
          return { ok: false, stale: true, list: p.list.slice(), error: p.error };
        }
        let list = null;
        let error = null;
        if (Array.isArray(res)) list = res;
        else if (res && Array.isArray(res.data)) list = res.data;
        else if (res && Array.isArray(res.probes)) list = res.probes;
        else if (res && res.ok === false) error = res.error || 'probe failed';
        if (list) {
          p.list = list;
          p.status = 'ready';
          p.error = null;
        } else {
          p.list = [];
          p.status = 'error';
          p.error = error || 'probe failed';
        }
        p.updatedAt = Date.now();
        p.inFlight = null;
        notifyAgentProbeListeners();
        return { ok: p.status === 'ready', list: p.list.slice(), error: p.error };
      })
      .catch((error) => {
        if (token !== p.token) {
          return { ok: false, stale: true, list: p.list.slice(), error: p.error };
        }
        p.list = [];
        p.status = 'error';
        p.error = error && error.message ? error.message : String(error || 'probe failed');
        p.updatedAt = Date.now();
        p.inFlight = null;
        notifyAgentProbeListeners();
        return { ok: false, list: [], error: p.error };
      });
    p.inFlight = request;
    return request;
  }

  function loadRecentProjects() {
    const rp = state.recentProjects;
    if (!api || typeof api.listProjectMemories !== 'function') return Promise.resolve([]);
    rp.loading = true;
    const token = (rp.token += 1);
    return Promise.resolve()
      .then(() => api.listProjectMemories(30))
      .then((list) => {
        if (token !== rp.token) return rp.list;
        const arr = Array.isArray(list) ? list : [];
        rp.list = arr
          .filter((item) => item && typeof item.cwd === 'string' && item.cwd.trim())
          .map((item) => ({ cwd: item.cwd, lastSeen: item.lastSeen || null, projectKey: item.projectKey || '' }));
        rp.loading = false;
        rp.loaded = true;
        refreshRecentProjectViews();
        return rp.list;
      })
      .catch(() => {
        if (token === rp.token) {
          rp.loading = false;
          rp.loaded = true;
        }
        return rp.list;
      });
  }

  function refreshRecentProjectViews() {
    if (state.terminalHome && state.terminalHome.ctrl && !state.terminalHome.ctrl.disposed) {
      state.terminalHome.ctrl.refreshRecent();
    }
    if (state.activeSessionDialog && state.activeSessionDialog.ctrl && !state.activeSessionDialog.ctrl.disposed) {
      state.activeSessionDialog.ctrl.refreshRecent();
    }
  }

  function recentProjectsForDisplay(excludeCwd) {
    const exclude = pathKey(excludeCwd || '');
    const seen = new Set();
    const out = [];
    const list = Array.isArray(state.recentProjects.list) ? state.recentProjects.list.slice() : [];
    list.sort((a, b) => new Date((b && b.lastSeen) || 0).getTime() - new Date((a && a.lastSeen) || 0).getTime());
    for (const item of list) {
      if (!item || !item.cwd) continue;
      const key = pathKey(item.cwd);
      if (!key || key === exclude || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 5) break;
    }
    return out;
  }

  function renderRecentProjectsInto(container, options = {}) {
    if (!container) return 0;
    container.replaceChildren();
    const items = recentProjectsForDisplay(options.excludeCwd);
    for (const item of items) {
      const row = h(
        'button',
        {
          type: 'button',
          class: 'term-recent-row',
          dataset: { recentCwd: item.cwd },
          attrs: { title: item.cwd },
          on: {
            click: () => {
              if (typeof options.onPick === 'function') options.onPick(item);
            }
          }
        },
        h('span', { class: 'term-recent-icon' }, svgIcon('folder')),
        h('b', { text: folderName(item.cwd) || item.cwd }),
        h('span', { class: 'term-recent-path mono', text: item.cwd }),
        h('small', { class: 'term-recent-time', text: formatListTime(item.lastSeen) }),
        svgIcon('chevron-right', 'term-recent-arrow')
      );
      container.append(row);
    }
    if (typeof options.onCount === 'function') options.onCount(items.length);
    return items.length;
  }

  function resolveLaunchContext(input = {}) {
    const intent = input.intent || 'new';
    const defaultCwd = String(input.defaultCwd !== undefined ? input.defaultCwd : state.defaultCwd || '').trim();
    const emptyDraft = input.emptyDraft !== undefined ? input.emptyDraft : state.terminalDraft;
    const session = input.session || null;
    const activeSession = (() => {
      if (input.activeSession !== undefined) return input.activeSession;
      try {
        return getActiveSession();
      } catch {
        return null;
      }
    })();
    const emptyCwd = emptyDraft && typeof emptyDraft.cwd === 'string' ? emptyDraft.cwd.trim() : '';
    const emptySource = emptyDraft && emptyDraft.cwdSource ? emptyDraft.cwdSource : 'selected';

    if (input.record && typeof input.record === 'object') {
      const rec = input.record;
      const cwd = typeof rec.cwd === 'string' ? rec.cwd : '';
      return {
        cwd,
        source: rec.source || 'record',
        memoryEnabled: rec.memoryEnabled !== false,
        needsDirectory: !cwd.trim() || rec.cwdExists === false
      };
    }

    if (intent === 'terminal-empty') {
      if (emptyCwd) return { cwd: emptyCwd, source: emptySource, memoryEnabled: emptyDraft.memoryEnabled !== false, needsDirectory: false };
      return { cwd: defaultCwd, source: 'default', memoryEnabled: true, needsDirectory: !defaultCwd };
    }

    if (intent === 'terminal-append' || intent === 'terminal-session') {
      if (session && session.cwd) {
        return { cwd: session.cwd, source: 'session', memoryEnabled: session.memoryEnabled !== false, needsDirectory: false };
      }
      if (activeSession && activeSession.cwd) {
        return { cwd: activeSession.cwd, source: 'session', memoryEnabled: activeSession.memoryEnabled !== false, needsDirectory: false };
      }
      if (emptyCwd) return { cwd: emptyCwd, source: emptySource, memoryEnabled: emptyDraft.memoryEnabled !== false, needsDirectory: false };
      return { cwd: defaultCwd, source: 'default', memoryEnabled: true, needsDirectory: !defaultCwd };
    }

    if (intent === 'memory-detail') {
      const detail = input.memoryDetail || null;
      const cwd = detail && typeof detail.cwd === 'string' ? detail.cwd : '';
      return { cwd, source: 'memory', memoryEnabled: true, needsDirectory: !cwd.trim() };
    }

    if (intent === 'memory') {
      const current = session || activeSession;
      if (current && current.cwd) {
        return { cwd: current.cwd, source: 'session', memoryEnabled: current.memoryEnabled !== false, needsDirectory: false };
      }
      if (emptyCwd) return { cwd: emptyCwd, source: emptySource, memoryEnabled: emptyDraft.memoryEnabled !== false, needsDirectory: false };
      return { cwd: defaultCwd, source: 'default', memoryEnabled: true, needsDirectory: !defaultCwd };
    }

    if (intent === 'workflow-new') {
      const current = activeSession;
      if (current && current.cwd) return { cwd: current.cwd, source: 'session', memoryEnabled: current.memoryEnabled !== false, needsDirectory: false };
      if (emptyCwd) return { cwd: emptyCwd, source: emptySource, memoryEnabled: emptyDraft.memoryEnabled !== false, needsDirectory: false };
      return { cwd: defaultCwd, source: 'default', memoryEnabled: true, needsDirectory: !defaultCwd };
    }

    if (intent === 'workflow-reuse') {
      const rec = input.record || input.run || null;
      const cwd = rec && typeof rec.cwd === 'string' ? rec.cwd : '';
      return { cwd, source: 'reuse', memoryEnabled: true, needsDirectory: !cwd.trim(), ...(rec && rec.roles ? { roles: rec.roles } : {}) };
    }

    if (input.cwd !== undefined) {
      const explicit = typeof input.cwd === 'string' ? input.cwd : '';
      return { cwd: explicit, source: input.source || 'selected', memoryEnabled: input.memoryEnabled !== false, needsDirectory: !explicit.trim() };
    }
    if (activeSession && activeSession.cwd) {
      return { cwd: activeSession.cwd, source: 'session', memoryEnabled: activeSession.memoryEnabled !== false, needsDirectory: false };
    }
    if (emptyCwd) return { cwd: emptyCwd, source: emptySource, memoryEnabled: emptyDraft.memoryEnabled !== false, needsDirectory: false };
    return { cwd: defaultCwd, source: 'default', memoryEnabled: true, needsDirectory: !defaultCwd };
  }

  /* ------------------------------------------------------------------ */
  /* Terminal draft model & shared form controller                       */
  /* ------------------------------------------------------------------ */

  function basenameCommand(command) {
    const raw = String(command || '').trim();
    if (!raw) return '';
    const base = raw.split(/[\\/]/).pop() || raw;
    return base.replace(/\.(exe|cmd|bat|com|ps1)$/i, '') || base;
  }

  function terminalOptionDefs() {
    const defs = HOME_CLI_ORDER.map((id) => ({ key: `cli:${id}`, kind: 'cli', id, label: AGENTS[id].label }));
    const seen = new Set();
    (Array.isArray(state.presets) ? state.presets : []).forEach((preset, index) => {
      if (!preset || !String(preset.command || '').trim()) return;
      const command = String(preset.command).trim();
      const args = Array.isArray(preset.args) ? preset.args.map((arg) => String(arg)) : [];
      const agentId = detectAgent(command);
      if (agentId !== 'custom' && AGENTS[agentId]) {
        const info = AGENTS[agentId];
        const sameCommand = command.toLowerCase() === info.command.toLowerCase();
        const noArgs = args.length === 0;
        const sameName = !preset.name || preset.name === info.label || preset.name === info.command;
        if (sameCommand && noArgs && sameName) return;
      }
      const name = String(preset.name || '').trim() || command;
      const sig = `${name}|${command}|${JSON.stringify(args)}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      defs.push({ key: `preset:${index}`, kind: 'preset', preset: { ...preset, command, args }, label: name, index });
    });
    defs.push({ key: 'custom', kind: 'custom', label: tr('terminals.home.customCommand') });
    return defs;
  }

  function defaultEntryForKey(key) {
    if (key === 'custom') return { command: '', args: [] };
    if (key && key.startsWith('preset:')) {
      const index = Number(key.slice('preset:'.length));
      const preset = state.presets && state.presets[index];
      if (preset && preset.command) {
        return { command: String(preset.command), args: Array.isArray(preset.args) ? preset.args.map((arg) => String(arg)) : [] };
      }
      return { command: '', args: [] };
    }
    const id = key && key.startsWith('cli:') ? key.slice(4) : 'codex';
    const info = AGENTS[id] || AGENTS.codex;
    return { command: info.command, args: [] };
  }

  function createTerminalDraft(init = {}) {
    const selectedKey = init.selectedKey || 'cli:codex';
    const entries = init.entries instanceof Map ? init.entries : new Map();
    const draft = {
      mode: init.mode || 'new',
      source: init.source || 'default',
      title: init.title || '',
      cwd: init.cwd !== undefined ? String(init.cwd) : String(state.defaultCwd || ''),
      cwdSource: init.cwdSource || 'default',
      selectedKey,
      entries,
      nameMode: init.nameMode || 'auto',
      customName: init.customName || '',
      memoryEnabled: init.memoryEnabled !== false,
      memoryTouched: init.memoryTouched === true,
      advancedOpen: init.advancedOpen === true,
      advancedSuppressed: false,
      pickerOpen: init.pickerOpen === true,
      starting: false,
      error: '',
      missingCwdValue: init.missingCwdValue || '',
      legacyMode: init.legacyMode === true,
      legacyCommandLine: init.legacyCommandLine || '',
      legacyReviewed: init.legacyReviewed === true,
      restartFrom: init.restartFrom || null,
      restartNote: init.restartNote === true
    };
    if (!draft.entries.has(selectedKey)) draft.entries.set(selectedKey, defaultEntryForKey(selectedKey));
    return draft;
  }

  function ensureEntry(draft, key) {
    if (!draft.entries.has(key)) draft.entries.set(key, defaultEntryForKey(key));
    return draft.entries.get(key);
  }

  function currentEntry(draft) {
    return ensureEntry(draft, draft.selectedKey);
  }

  function draftOptionDef(draft) {
    const defs = terminalOptionDefs();
    const found = defs.find((def) => def.key === draft.selectedKey);
    if (found) return found;
    return { key: 'custom', kind: 'custom', label: tr('terminals.home.customCommand') };
  }

  function entryMatchesBuiltin(draft, def) {
    if (!def || def.kind !== 'cli' || !AGENTS[def.id]) return false;
    const entry = currentEntry(draft);
    const cmd = String(entry.command || '').trim().toLowerCase();
    return Boolean(cmd) && cmd === AGENTS[def.id].command.toLowerCase();
  }

  function draftAutoName(draft) {
    const def = draftOptionDef(draft);
    const entry = currentEntry(draft);
    if (def.kind === 'cli') {
      if (entryMatchesBuiltin(draft, def)) return AGENTS[def.id].label;
      return basenameCommand(entry.command) || AGENTS[def.id].label;
    }
    if (def.kind === 'preset') return def.preset.name || basenameCommand(def.preset.command) || def.label;
    return basenameCommand(entry.command) || tr('terminals.home.customCommand');
  }

  function effectiveDraftName(draft) {
    if (draft.nameMode === 'manual' && String(draft.customName || '').trim()) return String(draft.customName).trim();
    return draftAutoName(draft);
  }

  function draftIsMissingCwd(draft) {
    return Boolean(draft.missingCwdValue) && String(draft.cwd || '').trim() === String(draft.missingCwdValue).trim();
  }

  function selectedOptionAvailability(draft) {
    const def = draftOptionDef(draft);
    if (!def || def.kind !== 'cli') return { state: 'custom', def };
    if (!entryMatchesBuiltin(draft, def)) return { state: 'custom', def };
    const probe = agentProbeState(def.id);
    return { ...probe, def };
  }

  function canSubmitTerminalDraft(draft) {
    if (!draft || draft.starting) return false;
    if (!String(draft.cwd || '').trim() || draftIsMissingCwd(draft)) return false;
    if (draft.legacyMode) {
      return Boolean(String(draft.legacyCommandLine || '').trim()) && draft.legacyReviewed === true;
    }
    const entry = currentEntry(draft);
    if (!String(entry.command || '').trim()) return false;
    if (selectedOptionAvailability(draft).state === 'missing') return false;
    return true;
  }

  function terminalStartLabel(draft) {
    if (draft.starting) return tr('dialog.starting');
    if (draft.legacyMode) return tr('dialog.start');
    const def = draftOptionDef(draft);
    const entry = currentEntry(draft);
    if (def.kind === 'cli') {
      const label = entryMatchesBuiltin(draft, def) ? AGENTS[def.id].label : basenameCommand(entry.command) || AGENTS[def.id].label;
      return tr('dialog.startAgent', { agent: label });
    }
    if (def.kind === 'preset') return tr('dialog.startAgent', { agent: def.preset.name || basenameCommand(def.preset.command) || def.label });
    return tr('dialog.start');
  }

  function terminalOptionSummary(draft) {
    const def = draftOptionDef(draft);
    const entry = currentEntry(draft);
    let name = def.label;
    if (def.kind === 'custom') name = basenameCommand(entry.command) || def.label;
    else if (def.kind === 'preset') name = def.preset.name || def.preset.command;
    else if (def.kind === 'cli' && !entryMatchesBuiltin(draft, def)) name = basenameCommand(entry.command) || def.label;
    return tr('terminals.home.optionsSummary', { name, count: entry.args.length });
  }

  function terminalAdvancedAutoNeeds(draft) {
    if (!draft) return false;
    if (draft.legacyMode) return true;
    const def = draftOptionDef(draft);
    if (def.kind === 'custom') return true;
    const entry = currentEntry(draft);
    if (def.kind === 'preset' && entry.args.length > 0) return true;
    return false;
  }

  function terminalAdvancedVisible(draft) {
    if (!draft) return false;
    if (draft.advancedSuppressed) return false;
    return Boolean(draft.advancedOpen) || terminalAdvancedAutoNeeds(draft);
  }

  function projectBadgeForDraft(draft) {
    if (!String(draft.cwd || '').trim() || draft.cwdSource === 'default') return tr('terminals.home.projectDefault');
    if (draft.cwdSource === 'session' || draft.cwdSource === 'record' || draft.cwdSource === 'restart') return tr('terminals.home.projectSession');
    if (draft.cwdSource === 'memory') return tr('terminals.home.projectMemory');
    return tr('terminals.home.projectSelected');
  }

  function optionStatusText(def) {
    if (def.kind === 'preset') return { text: tr('terminals.home.presetStatus'), cls: 'muted' };
    if (def.kind !== 'cli') return { text: '', cls: 'muted' };
    const av = agentProbeState(def.id);
    if (av.state === 'ok') return { text: `● ${tr('terminals.home.available')}`, cls: 'ok' };
    if (av.state === 'missing') return { text: tr('terminals.home.missing'), cls: 'warn' };
    if (av.state === 'error') return { text: tr('terminals.home.probeError'), cls: 'bad' };
    return { text: tr('terminals.home.probing'), cls: 'muted' };
  }

  function buildTerminalOptionCard(ctrl, def) {
    const draft = ctrl.draft;
    const agentId = def.kind === 'cli' ? def.id : def.kind === 'preset' ? detectAgent(def.preset.command) : 'custom';
    const status = optionStatusText(def);
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'term-cli-card',
        dataset: { cliOption: def.key, cliKind: def.kind, cliId: def.kind === 'cli' ? def.id : def.kind === 'preset' ? `preset-${def.index}` : 'custom' },
        attrs: { 'aria-pressed': draft.selectedKey === def.key ? 'true' : 'false' },
        on: {
          click: () => {
            selectTerminalOption(ctrl, def.key);
          }
        }
      },
      avatarNode(agentId),
      h(
        'span',
        { class: 'term-cli-copy' },
        h('b', { text: def.label }),
        h('small', { class: `term-cli-status ${status.cls}`, text: status.text })
      )
    );
    return btn;
  }

  function selectTerminalOption(ctrl, key) {
    const draft = ctrl.draft;
    if (!draft || draft.starting) return;
    if (draft.selectedKey === key) {
      ctrl.update();
      return;
    }
    const defs = terminalOptionDefs();
    const def = defs.find((item) => item.key === key);
    if (!def) return;
    draft.selectedKey = key;
    ensureEntry(draft, key);
    draft.error = '';
    draft.advancedSuppressed = false;
    const entry = currentEntry(draft);
    if (def.kind === 'custom' || (def.kind === 'preset' && entry.args.length > 0)) {
      draft.advancedOpen = true;
    }
    ctrl.update();
    ctrl.changed();
    if (def.kind === 'custom' && ctrl.refs.commandInput) {
      requestAnimationFrame(() => {
        try {
          ctrl.refs.commandInput.focus();
        } catch {
          /* ignore */
        }
      });
    }
  }

  function renderTerminalArgs(ctrl, focusIndex) {
    const list = ctrl.refs.argsList;
    if (!list) return;
    const entry = currentEntry(ctrl.draft);
    list.replaceChildren();
    entry.args.forEach((arg, index) => {
      const input = h('input', {
        type: 'text',
        value: typeof arg === 'string' ? arg : String(arg),
        placeholder: tr('dialog.argPlaceholder', { index: index + 1 }),
        attrs: {
          'aria-label': tr('dialog.argPlaceholder', { index: index + 1 }),
          'data-arg-index': String(index),
          spellcheck: 'false',
          autocomplete: 'off'
        },
        on: {
          input: (event) => {
            entry.args[index] = event.target.value;
            ctrl.draft.error = '';
            ctrl.update();
            ctrl.changed();
          }
        }
      });
      const removeBtn = iconButton('minus', tr('dialog.removeArg'), {
        cls: 'ghost',
        onClick: () => {
          entry.args.splice(index, 1);
          ctrl.draft.error = '';
          renderTerminalArgs(ctrl);
          const remaining = list.querySelectorAll('input');
          if (remaining.length) {
            const next = remaining[Math.min(index, remaining.length - 1)];
            if (next) next.focus();
          } else if (ctrl.refs.addArgBtn) {
            ctrl.refs.addArgBtn.focus();
          }
          ctrl.update();
          ctrl.changed();
        }
      });
      list.append(h('div', { class: 'term-arg-row' }, input, removeBtn));
    });
    ctrl.refs.renderedArgsRef = entry.args;
    if (focusIndex !== undefined && focusIndex !== null) {
      const target = list.querySelector(`input[data-arg-index="${focusIndex}"]`);
      if (target) requestAnimationFrame(() => target.focus());
    }
  }

  function buildAvailabilityNotice(ctrl) {
    const draft = ctrl.draft;
    const def = draftOptionDef(draft);
    const wrap = h('div', { class: 'term-availability', hidden: true });
    if (draft.legacyMode) return wrap;
    const av = selectedOptionAvailability(draft);
    if (def.kind === 'cli' && av.state === 'missing') {
      wrap.hidden = false;
      wrap.className = 'notice warn term-availability';
      wrap.append(h('span', { text: tr('terminals.home.missingStartBlocked', { agent: AGENTS[def.id].label }) }));
      wrap.append(
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            dataset: { termReprobe: 'true' },
            on: { click: () => refreshAgentProbes({ force: true }) }
          },
          h('span', { text: tr('terminals.home.reprobe') })
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            dataset: { termUseCustom: 'true' },
            on: {
              click: () => {
                draft.selectedKey = 'custom';
                ensureEntry(draft, 'custom');
                draft.advancedOpen = true;
                draft.advancedSuppressed = false;
                draft.error = '';
                ctrl.update();
                ctrl.changed();
                if (ctrl.refs.commandInput) {
                  requestAnimationFrame(() => {
                    try {
                      ctrl.refs.commandInput.focus();
                    } catch {
                      /* ignore */
                    }
                  });
                }
              }
            }
          },
          h('span', { text: tr('terminals.home.useCustomPath') })
        )
      );
      return wrap;
    }
    if (def.kind === 'cli' && (av.state === 'error' || av.state === 'probing')) {
      wrap.hidden = false;
      wrap.className = 'notice info term-availability';
      const detail = av.state === 'error' && av.error ? ` (${av.error})` : '';
      wrap.append(h('span', { text: def.kind === 'cli' ? tr(av.state === 'error' ? 'terminals.home.probeErrorHint' : 'terminals.home.probingHint') + detail : '' }));
      wrap.append(
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            dataset: { termReprobe: 'true' },
            on: { click: () => refreshAgentProbes({ force: true }) }
          },
          h('span', { text: tr('terminals.home.reprobe') })
        )
      );
      return wrap;
    }
    if (def.kind === 'cli' && av.state === 'custom') {
      wrap.hidden = false;
      wrap.className = 'notice info term-availability';
      wrap.append(h('span', { text: tr('terminals.home.presetStatus') }));
    }
    return wrap;
  }

  function createTerminalFormController(draft, options = {}) {
    const ctrl = {
      draft,
      options,
      refs: {},
      disposed: false,
      changed() {
        if (typeof options.onChange === 'function') {
          try {
            options.onChange();
          } catch (error) {
            console.error(error);
          }
        }
      },
      update() {
        if (!ctrl.disposed) updateTerminalForm(ctrl);
      },
      renderArgs(focusIndex) {
        renderTerminalArgs(ctrl, focusIndex);
      },
      refreshRecent() {
        refreshTerminalControllerRecent(ctrl);
      }
    };
    const refs = ctrl.refs;
    refs.optionButtons = new Map();

    const projectName = h('h2', { text: '' });
    const projectBadge = h('span', { class: 'pill term-project-badge', text: '' });
    const projectPath = h('span', { class: 'term-project-path mono', text: '' });
    const copyPathBtn = iconButton('copy', tr('common.copy'), {
      cls: 'ghost term-copy-path',
      onClick: () => {
        if (ctrl.draft.cwd.trim()) copyText(ctrl.draft.cwd.trim(), tr('common.copied'));
      }
    });
    const changeDirBtn = h(
      'button',
      {
        type: 'button',
        class: 'outline term-change-dir',
        dataset: { termChangeDir: 'true' },
        on: {
          click: () => {
            ctrl.draft.pickerOpen = !ctrl.draft.pickerOpen;
            ctrl.update();
            if (ctrl.draft.pickerOpen) loadRecentProjects();
            ctrl.refreshRecent();
          }
        }
      },
      h('span', { text: tr('terminals.home.changeDir') })
    );
    refs.projectName = projectName;
    refs.projectBadge = projectBadge;
    refs.projectPath = projectPath;
    refs.copyPathBtn = copyPathBtn;
    refs.changeDirBtn = changeDirBtn;

    refs.cwdInput = h('input', {
      type: 'text',
      value: draft.cwd,
      placeholder: tr('terminals.home.pathPlaceholder'),
      attrs: { 'aria-label': tr('dialog.cwd'), spellcheck: 'false', autocomplete: 'off', 'data-term-cwd': 'true' },
      on: {
        input: (event) => {
          ctrl.draft.cwd = event.target.value;
          ctrl.draft.cwdSource = 'selected';
          if (!draftIsMissingCwd(ctrl.draft)) ctrl.draft.missingCwdValue = '';
          ctrl.draft.error = '';
          ctrl.update();
          ctrl.changed();
        }
      }
    });
    const browseBtn = h(
      'button',
      {
        type: 'button',
        class: 'outline',
        dataset: { termBrowse: 'true' },
        on: {
          click: async () => {
            const picked = await browseDirectory();
            if (!picked) return;
            ctrl.draft.cwd = picked;
            ctrl.draft.cwdSource = 'selected';
            ctrl.draft.missingCwdValue = '';
            ctrl.draft.error = '';
            ctrl.draft.pickerOpen = false;
            ctrl.update();
            ctrl.refreshRecent();
            ctrl.changed();
          }
        }
      },
      svgIcon('folder'),
      h('span', { text: tr('common.browse') })
    );
    const dialogRecentTitle = h('div', { class: 'term-picker-subtitle', text: tr('terminals.home.recentTitle') });
    const dialogRecentList = h('div', { class: 'term-recent-list term-recent-list-compact' });
    refs.dialogRecentTitle = dialogRecentTitle;
    refs.dialogRecentList = dialogRecentList;
    refs.picker = h(
      'div',
      { class: 'term-picker', hidden: true },
      h(
        'div',
        { class: 'field term-cwd-field' },
        h('span', { class: 'field-label', text: tr('dialog.cwd') }),
        h('div', { class: 'input-with-btn' }, refs.cwdInput, browseBtn)
      ),
      h('div', { class: 'term-picker-recent' }, dialogRecentTitle, dialogRecentList)
    );

    const projectRow = h(
      'div',
      { class: 'term-project-row' },
      h('div', { class: 'term-folder' }, svgIcon('folder')),
      h(
        'div',
        { class: 'term-project-main' },
        h('div', { class: 'term-project-title' }, projectName, projectBadge),
        h('div', { class: 'term-project-path-row' }, projectPath, copyPathBtn)
      ),
      changeDirBtn
    );
    refs.cwdMissingWarning = h('div', { class: 'notice warn', hidden: true }, svgIcon('alert'), h('span', { text: tr('dialog.cwdMissing') }));
    const projectBlock = h('div', { class: 'term-project-block' }, projectRow, refs.cwdMissingWarning, refs.picker);

    const customLink = h(
      'button',
      {
        type: 'button',
        class: 'link-btn term-custom-link',
        dataset: { cliOption: 'custom' },
        on: { click: () => selectTerminalOption(ctrl, 'custom') }
      },
      h('span', { text: `+ ${tr('terminals.home.customCommand')}` })
    );
    const advancedToggle = h(
      'button',
      {
        type: 'button',
        class: 'link-btn',
        dataset: { termAdvancedToggle: 'true' },
        on: {
          click: () => {
            const visible = terminalAdvancedVisible(ctrl.draft);
            ctrl.draft.advancedSuppressed = visible;
            ctrl.draft.advancedOpen = !visible;
            ctrl.update();
          }
        }
      },
      h('span', { text: tr('terminals.home.nameAndArgs') })
    );
    refs.customLink = customLink;
    refs.advancedToggle = advancedToggle;
    const cliHead = h(
      'div',
      { class: 'term-section-head' },
      h('h3', { text: tr('terminals.home.chooseCli') }),
      h('div', { class: 'term-section-links' }, customLink, advancedToggle)
    );
    const cliGrid = h('div', { class: 'term-cli-grid' });
    for (const def of terminalOptionDefs()) {
      if (def.kind === 'custom') continue;
      const card = buildTerminalOptionCard(ctrl, def);
      refs.optionButtons.set(def.key, card);
      cliGrid.append(card);
    }
    const advancedSummary = h('div', { class: 'term-advanced-summary', text: '' });
    refs.advancedSummary = advancedSummary;
    const noticeHost = h('div', { class: 'term-notice-host' });
    refs.noticeHost = noticeHost;
    const noticeRef = { node: null, signature: '' };
    refs.noticeRef = noticeRef;

    const legacyInput = h('textarea', {
      rows: 3,
      value: draft.legacyCommandLine,
      placeholder: tr('dialog.commandPlaceholder'),
      attrs: { 'aria-label': tr('dialog.legacyLabel'), spellcheck: 'false', 'data-term-legacy': 'true' },
      on: {
        input: (event) => {
          ctrl.draft.legacyCommandLine = event.target.value;
          ctrl.draft.error = '';
          ctrl.update();
          ctrl.changed();
        }
      }
    });
    const legacyPreview = h('div', { class: 'field-hint' });
    const legacyCheckbox = h('input', {
      type: 'checkbox',
      checked: draft.legacyReviewed,
      on: {
        change: (event) => {
          ctrl.draft.legacyReviewed = event.target.checked;
          ctrl.draft.error = '';
          ctrl.update();
          ctrl.changed();
        }
      }
    });
    refs.legacyInput = legacyInput;
    refs.legacyPreview = legacyPreview;
    refs.legacyCheckbox = legacyCheckbox;
    const legacyBlock = h(
      'div',
      { class: 'term-advanced-group', hidden: true },
      h('div', { class: 'notice warn' }, svgIcon('alert'), h('span', { text: tr('dialog.legacyNotice') })),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: tr('dialog.legacyLabel') }), legacyInput, legacyPreview),
      h('label', { class: 'check-row' }, legacyCheckbox, h('span', { text: tr('dialog.legacyConfirm') }))
    );
    refs.legacyBlock = legacyBlock;

    const nameInput = h('input', {
      type: 'text',
      value: '',
      placeholder: '',
      attrs: { 'aria-label': tr('dialog.name'), maxlength: '80', spellcheck: 'false', autocomplete: 'off', 'data-term-name': 'true' },
      on: {
        input: (event) => {
          const value = event.target.value;
          if (!value.trim()) {
            ctrl.draft.nameMode = 'auto';
            ctrl.draft.customName = '';
          } else {
            ctrl.draft.nameMode = 'manual';
            ctrl.draft.customName = value;
          }
          ctrl.update();
          ctrl.changed();
        },
        blur: () => {
          if (ctrl.draft.nameMode === 'auto' && ctrl.refs.nameInput) {
            ctrl.refs.nameInput.value = draftAutoName(ctrl.draft);
          }
        }
      }
    });
    const commandInput = h('input', {
      type: 'text',
      value: currentEntry(draft).command,
      placeholder: tr('dialog.commandPlaceholder'),
      attrs: { 'aria-label': tr('dialog.command'), spellcheck: 'false', autocomplete: 'off', 'data-term-command': 'true' },
      on: {
        input: (event) => {
          const entry = currentEntry(ctrl.draft);
          entry.command = event.target.value;
          ctrl.draft.error = '';
          ctrl.update();
          ctrl.changed();
        }
      }
    });
    const argsList = h('div', { class: 'term-arg-list' });
    const addArgBtn = h(
      'button',
      {
        type: 'button',
        class: 'link-btn term-arg-add',
        dataset: { termAddArg: 'true' },
        on: {
          click: () => {
            const entry = currentEntry(ctrl.draft);
            entry.args.push('');
            renderTerminalArgs(ctrl, entry.args.length - 1);
            ctrl.update();
            ctrl.changed();
          }
        }
      },
      svgIcon('plus'),
      h('span', { text: tr('dialog.addArg') })
    );
    refs.nameInput = nameInput;
    refs.commandInput = commandInput;
    refs.argsList = argsList;
    refs.addArgBtn = addArgBtn;
    const normalBlock = h(
      'div',
      { class: 'term-advanced-group' },
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: tr('dialog.name') }),
        nameInput,
        h('div', { class: 'field-hint', text: tr('dialog.autoNameHint') })
      ),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: tr('dialog.command') }),
        commandInput
      ),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: tr('dialog.args') }),
        h('div', { class: 'field-hint', text: tr('dialog.argsHint') }),
        argsList,
        addArgBtn
      )
    );
    refs.normalBlock = normalBlock;
    const advancedPanel = h('div', { class: 'term-advanced', hidden: true }, draft.legacyMode ? legacyBlock : normalBlock);
    refs.advancedPanel = advancedPanel;

    const memoryCheckbox = h('input', {
      type: 'checkbox',
      id: options.isDialog ? `term-dialog-memory-${uid('mem')}` : 'term-home-memory',
      checked: draft.memoryEnabled,
      on: {
        change: (event) => {
          ctrl.draft.memoryEnabled = event.target.checked;
          ctrl.draft.memoryTouched = true;
          ctrl.update();
          ctrl.changed();
        }
      }
    });
    const memoryHint = h('div', { class: 'field-hint' });
    const rawLogsNote = h('div', { class: 'notice warn', hidden: true }, svgIcon('info'), h('span', { text: tr('dialog.rawLogsOffNote') }));
    refs.memoryCheckbox = memoryCheckbox;
    refs.memoryHint = memoryHint;
    refs.rawLogsNote = rawLogsNote;
    const memoryBlock = h(
      'div',
      { class: 'term-memory-block' },
      h('label', { class: 'check-row' }, memoryCheckbox, h('span', { text: tr('dialog.memoryEnabled') })),
      memoryHint,
      rawLogsNote
    );

    const errorBox = h('div', { class: 'notice bad', hidden: true });
    refs.errorBox = errorBox;

    const startLabel = h('span', { text: terminalStartLabel(draft) });
    const startBtn = h(
      'button',
      {
        type: 'button',
        class: 'primary term-start-btn',
        dataset: { termStart: 'true' },
        on: {
          click: () => {
            if (ctrl.draft.starting) return;
            if (typeof options.onSubmit === 'function') options.onSubmit(ctrl);
          }
        }
      },
      svgIcon('play'),
      startLabel
    );
    refs.startBtn = startBtn;
    refs.startLabel = startLabel;
    const actions = h('div', { class: 'term-form-actions' });
    if (options.extraOrchestrate) {
      const orchestrateBtn = h(
        'button',
        {
          type: 'button',
          class: 'outline term-orchestrate-btn',
          dataset: { termOrchestrate: 'true' },
          on: {
            click: () => {
              if (typeof options.onOrchestrate === 'function') options.onOrchestrate(ctrl);
            }
          }
        },
        svgIcon('workflow'),
        h('span', { text: tr('terminals.home.orchestrate') })
      );
      refs.orchestrateBtn = orchestrateBtn;
      actions.append(orchestrateBtn);
    }
    actions.append(startBtn);
    const footerRow = h('div', { class: 'term-form-footer' }, memoryBlock, actions);

    const root = h('form', {
      class: `term-form${options.isDialog ? ' in-dialog' : ''}`,
      attrs: { novalidate: '' },
      on: {
        submit: (event) => {
          event.preventDefault();
          if (typeof options.onSubmit === 'function') options.onSubmit(ctrl);
        }
      }
    });
    root.append(projectBlock, cliHead, cliGrid, noticeHost, advancedSummary, advancedPanel, errorBox, footerRow);
    ctrl.root = root;
    ctrl.update();
    return ctrl;
  }

  function refreshTerminalControllerRecent(ctrl) {
    if (!ctrl || ctrl.disposed) return;
    const pick = (item) => {
      ctrl.draft.cwd = item.cwd;
      ctrl.draft.cwdSource = 'selected';
      ctrl.draft.missingCwdValue = '';
      ctrl.draft.error = '';
      ctrl.draft.pickerOpen = false;
      ctrl.update();
      ctrl.refreshRecent();
      ctrl.changed();
    };
    const exclude = ctrl.draft.cwd;
    if (ctrl.refs.dialogRecentList) {
      const count = renderRecentProjectsInto(ctrl.refs.dialogRecentList, { excludeCwd: exclude, onPick: pick });
      if (ctrl.refs.dialogRecentTitle) ctrl.refs.dialogRecentTitle.hidden = count === 0;
      if (ctrl.refs.dialogRecentList) ctrl.refs.dialogRecentList.hidden = count === 0;
    }
    if (ctrl.refs.homeRecentList) {
      const count = renderRecentProjectsInto(ctrl.refs.homeRecentList, { excludeCwd: exclude, onPick: pick });
      if (ctrl.refs.homeRecentSection) ctrl.refs.homeRecentSection.hidden = count === 0;
    }
  }

  function updateTerminalForm(ctrl) {
    if (!ctrl || !ctrl.draft) return;
    const refs = ctrl.refs;
    const draft = ctrl.draft;
    const cwd = String(draft.cwd || '').trim();
    const def = draftOptionDef(draft);
    const entry = currentEntry(draft);
    const pickerOpen = Boolean(draft.pickerOpen);

    refs.projectName.textContent = cwd ? folderName(cwd) || cwd : '—';
    refs.projectPath.textContent = cwd || tr('terminals.home.pathPlaceholder');
    refs.projectPath.title = cwd || '';
    refs.projectBadge.textContent = projectBadgeForDraft(draft);
    refs.copyPathBtn.hidden = !cwd;
    refs.changeDirBtn.querySelector('span').textContent = pickerOpen ? tr('terminals.home.closeDir') : tr('terminals.home.changeDir');
    refs.picker.hidden = !pickerOpen;
    if (refs.cwdInput && document.activeElement !== refs.cwdInput && refs.cwdInput.value !== draft.cwd) {
      refs.cwdInput.value = draft.cwd;
    }
    if (refs.picker && refs.dialogRecentTitle) {
      const list = recentProjectsForDisplay(draft.cwd);
      refs.dialogRecentTitle.hidden = list.length === 0;
      refs.dialogRecentList.hidden = list.length === 0;
    }

    refs.customLink.classList.toggle('active', draft.selectedKey === 'custom');
    refs.customLink.setAttribute('aria-pressed', draft.selectedKey === 'custom' ? 'true' : 'false');
    for (const [key, btn] of refs.optionButtons.entries()) {
      const active = key === draft.selectedKey;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const defs = terminalOptionDefs();
      const optionDef = defs.find((item) => item.key === key);
      if (optionDef) {
        const status = optionStatusText(optionDef);
        const small = btn.querySelector('.term-cli-status');
        if (small) {
          small.textContent = status.text;
          small.className = `term-cli-status ${status.cls}`;
        }
      }
    }

    const advancedVisible = terminalAdvancedVisible(draft);
    refs.advancedToggle.querySelector('span').textContent = advancedVisible ? tr('terminals.home.collapseOptions') : tr('terminals.home.nameAndArgs');
    refs.advancedSummary.textContent = advancedVisible ? '' : terminalOptionSummary(draft);
    refs.advancedPanel.hidden = !advancedVisible;
    if (refs.cwdMissingWarning) refs.cwdMissingWarning.hidden = !draftIsMissingCwd(draft);
    if (refs.legacyBlock) refs.legacyBlock.hidden = !draft.legacyMode;
    if (refs.normalBlock) refs.normalBlock.hidden = draft.legacyMode;
    if (draft.legacyMode) {
      if (document.activeElement !== refs.legacyInput && refs.legacyInput.value !== draft.legacyCommandLine) {
        refs.legacyInput.value = draft.legacyCommandLine;
      }
      const line = String(draft.legacyCommandLine || '').trim();
      if (!line) {
        refs.legacyPreview.textContent = tr('dialog.legacyParseFailed');
      } else {
        const parts = splitArgs(line);
        if (!parts.length) refs.legacyPreview.textContent = tr('dialog.legacyParseFailed');
        else {
          const command = parts[0];
          const args = parts.slice(1);
          refs.legacyPreview.textContent = tr('dialog.legacyParseHint', {
            command,
            args: args.length ? args.join(' ') : tr('dialog.argsEmpty')
          });
        }
      }
      refs.legacyCheckbox.checked = draft.legacyReviewed === true;
    } else {
      const displayName = draft.nameMode === 'manual' ? draft.customName : draftAutoName(draft);
      if (document.activeElement !== refs.nameInput && refs.nameInput.value !== displayName) {
        refs.nameInput.value = displayName;
      }
      refs.nameInput.placeholder = draftAutoName(draft);
      if (document.activeElement !== refs.commandInput && refs.commandInput.value !== entry.command) {
        refs.commandInput.value = entry.command;
      }
      if (refs.renderedArgsRef !== entry.args) {
        renderTerminalArgs(ctrl);
      }
    }

    const notice = buildAvailabilityNotice(ctrl);
    const noticeSig = `${draft.legacyMode ? 'l' : ''}|${draft.selectedKey}|${entry.command}|${selectedOptionAvailability(draft).state}|${agentProbeState(def.kind === 'cli' ? def.id : '').state}|${draft.starting ? 's' : ''}`;
    if (refs.noticeRef.signature !== noticeSig || !refs.noticeHost.firstChild) {
      refs.noticeRef.signature = noticeSig;
      refs.noticeHost.replaceChildren(notice);
    } else if (refs.noticeHost.firstChild) {
      const current = refs.noticeHost.firstChild;
      if (notice.hidden !== current.hidden) current.hidden = notice.hidden;
    }

    refs.memoryCheckbox.checked = draft.memoryEnabled !== false;
    refs.memoryHint.textContent = draft.memoryEnabled ? tr('dialog.memoryOnHint') : tr('dialog.memoryOffHint');
    refs.rawLogsNote.hidden = !(draft.memoryEnabled && state.memoryCfg.rawLogsEnabled === false);

    refs.errorBox.textContent = draft.error || '';
    refs.errorBox.hidden = !draft.error;
    refs.startBtn.disabled = !canSubmitTerminalDraft(draft);
    refs.startLabel.textContent = terminalStartLabel(draft);
    if (draft.error) refs.startBtn.title = draft.error;
    else refs.startBtn.removeAttribute('title');
    if (refs.orchestrateBtn) {
      refs.orchestrateBtn.disabled = draft.starting;
    }
  }

  function updateTerminalFormAvailabilityAfterError(ctrl) {
    if (!ctrl) return;
    if (!canSubmitTerminalDraft(ctrl.draft)) {
      ctrl.update();
    }
  }

  async function submitTerminalDraft(draft, ctrl) {
    if (!draft || draft.starting) return;
    const fail = (message, opts = {}) => {
      draft.starting = false;
      draft.error = message;
      if (opts.advanced) {
        draft.advancedOpen = true;
        draft.advancedSuppressed = false;
      }
      if (opts.picker) draft.pickerOpen = true;
      ctrl.update();
      ctrl.changed();
      if (opts.focus && ctrl.refs[opts.focus] && typeof ctrl.refs[opts.focus].focus === 'function') {
        requestAnimationFrame(() => {
          try {
            ctrl.refs[opts.focus].focus();
          } catch {
            /* ignore */
          }
        });
      }
    };
    draft.error = '';
    if (!String(draft.cwd || '').trim()) {
      fail(tr('error.cwdRequired'), { picker: true, focus: 'cwdInput' });
      return;
    }
    if (draftIsMissingCwd(draft)) {
      fail(tr('dialog.cwdMissing'), { picker: true, focus: 'cwdInput' });
      return;
    }
    let payload = null;
    if (draft.legacyMode) {
      if (!String(draft.legacyCommandLine || '').trim()) {
        fail(tr('dialog.commandRequired'), { advanced: true, focus: 'legacyInput' });
        return;
      }
      if (!draft.legacyReviewed) {
        fail(tr('dialog.legacyConfirm'), { advanced: true, focus: 'legacyInput' });
        return;
      }
      payload = {
        command: String(draft.legacyCommandLine || '').trim(),
        args: [],
        cwd: String(draft.cwd || '').trim(),
        name: effectiveDraftName(draft),
        memoryEnabled: draft.memoryEnabled !== false,
        structured: false
      };
    } else {
      const entry = currentEntry(draft);
      const command = String(entry.command || '').trim();
      if (!command) {
        fail(tr('dialog.commandRequired'), { advanced: true, focus: 'commandInput' });
        return;
      }
      const av = selectedOptionAvailability(draft);
      if (av.state === 'missing') {
        const def = draftOptionDef(draft);
        fail(tr('terminals.home.missingStartBlocked', { agent: AGENTS[def.id] ? AGENTS[def.id].label : def.label }));
        return;
      }
      payload = {
        command,
        args: Array.isArray(entry.args) ? entry.args.slice() : [],
        cwd: String(draft.cwd || '').trim(),
        name: effectiveDraftName(draft),
        memoryEnabled: draft.memoryEnabled !== false,
        structured: true
      };
    }
    draft.starting = true;
    ctrl.update();
    let created = null;
    try {
      created = await api.createTerminal({ ...payload, cols: 100, rows: 30 });
    } catch (error) {
      draft.starting = false;
      const raw = rawErrorText(error);
      const missing = /^cwd_not_found:(.*)$/.exec(raw);
      if (missing) {
        draft.missingCwdValue = missing[1].trim();
        fail(tr('dialog.cwdMissing'), { picker: true, focus: 'cwdInput' });
      } else {
        fail(errorText(error));
      }
      return;
    }
    if (!draft.legacyMode) {
      const detected = detectAgent(payload.command);
      if (detected !== 'custom') state.lastAgent = detected;
    }
    const restartFrom = draft.restartFrom;
    const restartMode = draft.mode === 'restart';
    const isDialog = Boolean(ctrl.options && ctrl.options.isDialog);
    if (isDialog) {
      closeModal('started');
    }
    const session = addSession(created, payload);
    if (restartFrom && state.sessions.has(restartFrom)) {
      const old = state.sessions.get(restartFrom);
      if (old && !old.exited) {
        try {
          await api.closeTerminal(restartFrom);
        } catch {
          /* ignore */
        }
      }
      removeSession(restartFrom, { render: false });
    }
    if (state.view !== 'terminals') setActiveView('terminals', { skipRender: true });
    if (!isDialog) {
      state.terminalDraft = null;
      state.terminalHome = null;
    }
    renderTerminals();
    setActiveSession(session.id);
    renderChrome();
    if (restartMode) showToast(tr('terminals.toastRestarted'), 'ok');
  }

  function captureHomeFocus(host) {
    const el = document.activeElement;
    if (!el || !host || !host.contains(el)) return null;
    const dataset = {};
    if (el.dataset) {
      for (const [key, value] of Object.entries(el.dataset)) {
        if (key.startsWith('term') || key === 'cliOption' || key === 'argIndex' || key === 'recentCwd') dataset[key] = value;
      }
    }
    return {
      id: el.id || '',
      tag: el.tagName,
      dataset,
      cls: el.className || '',
      selectionStart: typeof el.selectionStart === 'number' ? el.selectionStart : null,
      selectionEnd: typeof el.selectionEnd === 'number' ? el.selectionEnd : null
    };
  }

  function restoreHomeFocus(host, snap) {
    if (!host || !snap) return;
    let target = null;
    if (snap.id) target = host.querySelector(`#${snap.id}`);
    if (!target && snap.dataset) {
      if (snap.dataset.termStart !== undefined) target = host.querySelector('[data-term-start]');
      else if (snap.dataset.cliOption !== undefined) {
        target = Array.from(host.querySelectorAll('[data-cli-option]')).find((el) => el.dataset.cliOption === snap.dataset.cliOption) || null;
      } else if (snap.dataset.termChangeDir !== undefined) target = host.querySelector('[data-term-change-dir]');
      else if (snap.dataset.termAdvancedToggle !== undefined) target = host.querySelector('[data-term-advanced-toggle]');
      else if (snap.dataset.termCwd !== undefined) target = host.querySelector('[data-term-cwd]');
      else if (snap.dataset.termName !== undefined) target = host.querySelector('[data-term-name]');
      else if (snap.dataset.termCommand !== undefined) target = host.querySelector('[data-term-command]');
      else if (snap.dataset.argIndex !== undefined) {
        target = host.querySelector(`[data-arg-index="${snap.dataset.argIndex}"]`);
      } else if (snap.dataset.termReprobe !== undefined) target = host.querySelector('[data-term-reprobe]');
      else if (snap.dataset.termAddArg !== undefined) target = host.querySelector('[data-term-add-arg]');
      else if (snap.dataset.termBrowse !== undefined) target = host.querySelector('[data-term-browse]');
    }
    if (!target) return;
    try {
      target.focus();
      if (snap.selectionStart !== null && typeof target.setSelectionRange === 'function') {
        target.setSelectionRange(snap.selectionStart, snap.selectionEnd);
      }
    } catch {
      /* ignore */
    }
  }

  function renderTerminalHome() {
    const host = byId('terminal-home');
    if (!host) return;
    if (state.order.length) {
      state.terminalHome = null;
      host.replaceChildren();
      return;
    }
    if (!state.terminalDraft) {
      const ctx = resolveLaunchContext({ intent: 'terminal-empty', emptyDraft: null });
      state.terminalDraft = createTerminalDraft({
        cwd: ctx.cwd,
        cwdSource: ctx.source,
        memoryEnabled: ctx.memoryEnabled !== false,
        selectedKey: 'cli:codex'
      });
    }
    const draft = state.terminalDraft;
    const previousFocus = captureHomeFocus(host);
    const ctrl = createTerminalFormController(draft, {
      isDialog: false,
      extraOrchestrate: true,
      onChange: () => {
        renderChrome();
      },
      onSubmit: (formCtrl) => submitTerminalDraft(draft, formCtrl),
      onOrchestrate: (formCtrl) => {
        const cwd = String(draft.cwd || '').trim();
        if (typeof window !== 'undefined' && window.CliDeckWorkflow && typeof window.CliDeckWorkflow.enterComposer === 'function') {
          window.CliDeckWorkflow.enterComposer({ source: 'terminal-empty', cwd });
        }
      }
    });
    const homeRecentList = h('div', { class: 'card term-recent-card' });
    const homeRecentHead = h(
      'div',
      { class: 'term-recent-head' },
      h('h3', { text: tr('terminals.home.recentTitle') }),
      h('small', { text: tr('terminals.home.recentHint') })
    );
    const homeRecentSection = h('section', { class: 'term-recent-section' }, homeRecentHead, homeRecentList);
    ctrl.refs.homeRecentList = homeRecentList;
    ctrl.refs.homeRecentSection = homeRecentSection;

    const inner = h(
      'div',
      { class: 'term-home-inner' },
      h(
        'div',
        { class: 'term-home-head' },
        h('h1', { text: tr('terminals.home.title') }),
        h('p', { class: 'term-home-subtitle', text: tr('terminals.home.subtitle') })
      ),
      h('section', { class: 'card term-home-card' }, ctrl.root),
      homeRecentSection
    );
    host.replaceChildren(inner);
    state.terminalHome = { ctrl };
    refreshTerminalControllerRecent(ctrl);
    restoreHomeFocus(host, previousFocus);
  }

  function updateTerminalHome() {
    if (state.terminalHome && state.terminalHome.ctrl && !state.terminalHome.ctrl.disposed) {
      state.terminalHome.ctrl.update();
    }
  }

  function renderTerminalHomeIfEmpty() {
    if (!state.order.length) renderTerminalHome();
  }

  /* ------------------------------------------------------------------ */
  /* Session menu & dialogs                                              */
  /* ------------------------------------------------------------------ */

  function openNewTerminalSessionDialog() {
    const active = getActiveSession() || (state.order.length ? state.sessions.get(state.order[0]) : null);
    if (!state.order.length) {
      renderTerminalHome();
      return null;
    }
    return openSessionDialog({
      mode: 'new',
      append: true,
      intent: 'terminal-append',
      session: active,
      title: tr('dialog.appendTitle')
    });
  }

  function openSessionDialogFromMemoryContext() {
    if (state.memory.mode === 'project' && state.memory.detail) {
      return openSessionDialog({
        mode: 'new',
        intent: 'memory-detail',
        memoryDetail: state.memory.detail,
        source: 'memory',
        cwdSource: 'memory',
        memoryEnabled: true,
        title: tr('memory.newSession')
      });
    }
    return openSessionDialog({
      mode: 'new',
      intent: 'memory',
      source: 'memory',
      cwdSource: 'memory'
    });
  }

  function openSessionMenu(trigger, id) {
    const session = state.sessions.get(id);
    if (!session) return;
    // Menu actions are bound to the session that was open when the menu appeared.
    // Re-check liveness at selection time so a stale popover never acts on a removed session.
    const isLive = () => {
      const current = state.sessions.get(id);
      return Boolean(current && !current.closed);
    };
    openPopover(trigger, {
      heading: session.displayName || session.baseName,
      items: [
        { icon: 'edit', label: tr('terminals.menu.rename'), onSelect: () => { if (isLive()) promptRenameSession(session); } },
        { icon: 'copy', label: tr('terminals.menu.duplicate'), onSelect: () => { if (isLive()) openDuplicateSessionDialog(session); } },
        { icon: 'file', label: tr('terminals.menu.copyCommand'), onSelect: () => { if (isLive()) copyText(commandLineForSession(session), tr('terminals.toastCommandCopied')); } },
        { icon: 'folder', label: tr('terminals.menu.openCwd'), onSelect: () => { if (isLive()) openPathSafely(session.cwd); } },
        {
          icon: 'workflow',
          label: tr('terminals.menu.orchestrate'),
          onSelect: () => {
            if (!isLive()) return;
            if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.enterComposer === 'function') {
              window.CliDeckWorkflow.enterComposer({ source: 'terminal-session', cwd: session.cwd });
            }
          }
        },
        { icon: 'back', label: tr('terminals.menu.restart'), onSelect: () => { if (isLive()) requestRestartSession(id); } },
        { separator: true },
        { icon: 'x', label: tr('terminals.menu.close'), danger: true, onSelect: () => { if (isLive()) requestCloseSession(id); } }
      ]
    });
  }

  function promptRenameSession(session) {
    const input = h('input', {
      type: 'text',
      value: session.baseName || session.displayName || '',
      attrs: { maxlength: '80', 'aria-label': tr('terminals.renameLabel'), spellcheck: 'false' }
    });
    const errorEl = h('div', { class: 'field-error', hidden: true });
    const cancelBtn = h('button', { type: 'button', class: 'outline', on: { click: () => closeModal('cancel') } }, tr('common.cancel'));
    const saveBtn = h('button', { type: 'button', class: 'primary' }, svgIcon('check'), h('span', { text: tr('terminals.renameSave') }));
    const save = () => {
      const value = input.value.trim();
      if (!value) {
        errorEl.textContent = tr('terminals.renameRequired');
        errorEl.hidden = false;
        input.focus();
        return;
      }
      session.baseName = stripCwdSuffix(value) || value;
      if (session.sourceConfig && typeof session.sourceConfig === 'object') {
        session.sourceConfig.name = session.baseName;
      }
      recomputeDisplayNames();
      updateAllSessionNames();
      closeModal('saved');
      showToast(tr('terminals.toastRenamed'), 'ok');
    };
    saveBtn.addEventListener('click', save);
    const form = h(
      'form',
      { class: 'form-stack', attrs: { novalidate: '' }, on: { submit: (e) => { e.preventDefault(); save(); } } },
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: tr('terminals.renameLabel') }), input),
      errorEl
    );
    openModal({
      title: tr('terminals.renameTitle'),
      size: 'small',
      content: form,
      footer: [cancelBtn, saveBtn],
      initialFocus: input
    });
    requestAnimationFrame(() => {
      try {
        input.focus();
        input.select();
      } catch {
        /* ignore */
      }
    });
  }

  function sessionDialogConfigFromSession(session) {
    const sc = session.sourceConfig || {};
    return {
      structured: session.structured !== false,
      command: session.structured === false ? sc.command || session.command || '' : session.command || sc.command || '',
      args: session.structured === false ? [] : Array.isArray(session.args) ? session.args.slice() : Array.isArray(sc.args) ? sc.args.slice() : [],
      cwd: session.cwd || '',
      name: sc.name || session.baseName || '',
      memoryEnabled: session.memoryEnabled !== false
    };
  }

  function openDuplicateSessionDialog(session) {
    const cfg = sessionDialogConfigFromSession(session);
    openSessionDialog({
      mode: 'new',
      title: tr('terminals.duplicateTitle'),
      config: cfg,
      source: 'session',
      cwdSource: 'session',
      session
    });
  }

  function openSessionDialog(options = {}) {
    if (state.activeSessionDialog && state.activeSessionDialog.modal) {
      try {
        closeModal('replaced');
      } catch {
        /* ignore */
      }
    }
    const mode = options.mode || 'new';
    const legacy = options.legacy || null;
    const cfg = options.config || null;
    let draftInit = null;
    const appendContext = () =>
      resolveLaunchContext({
        intent: options.intent || 'terminal-append',
        session: options.session || null,
        memoryDetail: options.memoryDetail || null,
        cwd: options.cwd,
        source: options.source,
        memoryEnabled: options.memoryEnabled,
        activeSession: options.activeSession
      });

    if (legacy) {
      const ctx = appendContext();
      const cwd = legacy.cwd !== undefined ? String(legacy.cwd || '') : ctx.cwd;
      const rawName = stripCwdSuffix(String(legacy.name || '').trim()) || String(legacy.name || '').trim();
      draftInit = {
        mode,
        source: options.source || 'record',
        title: options.title || '',
        cwd,
        cwdSource: options.cwdSource || 'record',
        selectedKey: 'custom',
        entries: new Map([['custom', { command: '', args: [] }]]),
        nameMode: rawName ? 'manual' : 'auto',
        customName: rawName,
        memoryEnabled: legacy.memoryEnabled !== false,
        advancedOpen: true,
        legacyMode: true,
        legacyCommandLine: legacy.commandLine || '',
        missingCwdValue: legacy.cwdExists === false || legacy.missingCwd ? String(cwd).trim() : '',
        restartFrom: options.restartFrom || null,
        restartNote: options.restartNote === true || mode === 'restart'
      };
    } else if (cfg && cfg.structured === false) {
      const ctx = appendContext();
      const cwd = cfg.cwd !== undefined ? String(cfg.cwd || '') : ctx.cwd;
      const rawName = stripCwdSuffix(String(cfg.name || '').trim()) || String(cfg.name || '').trim();
      draftInit = {
        mode,
        source: options.source || 'record',
        title: options.title || '',
        cwd,
        cwdSource: options.cwdSource || 'record',
        selectedKey: 'custom',
        entries: new Map([['custom', { command: '', args: [] }]]),
        nameMode: rawName ? 'manual' : 'auto',
        customName: rawName,
        memoryEnabled: cfg.memoryEnabled !== false,
        advancedOpen: true,
        legacyMode: true,
        legacyCommandLine: cfg.commandLine || cfg.command || '',
        missingCwdValue: cfg.cwdExists === false || cfg.missingCwd ? String(cwd).trim() : '',
        restartFrom: options.restartFrom || null,
        restartNote: options.restartNote === true || mode === 'restart'
      };
    } else if (cfg) {
      const ctx = appendContext();
      const command = String(cfg.command || '');
      const args = Array.isArray(cfg.args) ? cfg.args.map((arg) => String(arg)) : [];
      const detected = detectAgent(command);
      const builtin =
        detected !== 'custom' && AGENTS[detected] && command.trim().toLowerCase() === AGENTS[detected].command.toLowerCase();
      const selectedKey = builtin ? `cli:${detected}` : 'custom';
      const entries = new Map([[selectedKey, { command, args }]]);
      const autoName = builtin ? AGENTS[detected].label : basenameCommand(command) || tr('terminals.home.customCommand');
      const rawName = stripCwdSuffix(String(cfg.name || '').trim()) || String(cfg.name || '').trim();
      const manual = Boolean(rawName) && rawName !== autoName;
      const cwd = cfg.cwd !== undefined ? String(cfg.cwd || '') : ctx.cwd;
      draftInit = {
        mode,
        source: options.source || 'record',
        title: options.title || '',
        cwd,
        cwdSource: options.cwdSource || 'record',
        selectedKey,
        entries,
        nameMode: manual ? 'manual' : 'auto',
        customName: manual ? rawName : '',
        memoryEnabled: cfg.memoryEnabled !== false,
        advancedOpen: args.length > 0 || !builtin,
        missingCwdValue: cfg.cwdExists === false || cfg.missingCwd ? String(cwd).trim() : '',
        restartFrom: options.restartFrom || null,
        restartNote: options.restartNote === true || mode === 'restart'
      };
    } else if (options.preset) {
      const ctx = appendContext();
      const preset = options.preset;
      const command = String(preset.command || '');
      const args = Array.isArray(preset.args) ? preset.args.map((arg) => String(arg)) : [];
      const detected = detectAgent(command);
      const builtin =
        detected !== 'custom' && AGENTS[detected] && command.trim().toLowerCase() === AGENTS[detected].command.toLowerCase();
      const selectedKey = builtin && args.length === 0 ? `cli:${detected}` : 'custom';
      const entries = new Map([[selectedKey, { command, args }]]);
      draftInit = {
        mode,
        source: options.source || ctx.source,
        title: options.title || '',
        cwd: ctx.cwd,
        cwdSource: ctx.source,
        selectedKey,
        entries,
        nameMode: 'auto',
        memoryEnabled: ctx.memoryEnabled !== false,
        advancedOpen: args.length > 0,
        restartFrom: options.restartFrom || null,
        restartNote: options.restartNote === true || mode === 'restart'
      };
    } else {
      const ctx = appendContext();
      let selectedKey = 'cli:codex';
      const entries = new Map();
      if (options.cli === 'custom' || options.command) {
        selectedKey = 'custom';
        entries.set('custom', { command: options.command || '', args: [] });
      } else if (options.cli && AGENTS[options.cli] && options.cli !== 'custom') {
        selectedKey = `cli:${options.cli}`;
      }
      const memoryEnabled =
        options.memoryEnabled !== undefined ? options.memoryEnabled !== false : ctx.memoryEnabled !== false;
      draftInit = {
        mode,
        source: options.source || ctx.source,
        title: options.title || '',
        cwd: ctx.cwd,
        cwdSource: options.cwdSource || ctx.source,
        selectedKey,
        entries,
        nameMode: 'auto',
        customName: '',
        memoryEnabled,
        advancedOpen: options.advancedOpen === true || (selectedKey === 'custom' && Boolean(options.command)),
        missingCwdValue: options.cwdExists === false && String(ctx.cwd || '').trim() ? String(ctx.cwd).trim() : '',
        restartFrom: options.restartFrom || null,
        restartNote: options.restartNote === true || mode === 'restart'
      };
    }

    const draft = createTerminalDraft(draftInit);
    const title =
      options.title ||
      (mode === 'restart'
        ? tr('dialog.restartTitle')
        : options.append === true || mode === 'append'
          ? tr('dialog.appendTitle')
          : tr('dialog.newSession'));

    let ctrl = null;
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      if (ctrl) ctrl.disposed = true;
      if (state.activeSessionDialog && state.activeSessionDialog.ctrl === ctrl) state.activeSessionDialog = null;
    };
    ctrl = createTerminalFormController(draft, {
      isDialog: true,
      extraOrchestrate: false,
      onChange: () => {
        if (typeof options.onChange === 'function') {
          try {
            options.onChange();
          } catch (error) {
            console.error(error);
          }
        }
      },
      onSubmit: (formCtrl) => submitTerminalDraft(draft, formCtrl)
    });
    if (draft.restartNote) {
      ctrl.root.prepend(h('div', { class: 'notice info' }, svgIcon('info'), h('span', { text: tr('dialog.restartNote') })));
    }

    const modal = openModal({
      title,
      size: 'wide',
      content: ctrl.root,
      footer: [],
      canDismiss: true,
      closeButton: true,
      onClose: () => dispose(),
      initialFocus: () => {
        if (draft.legacyMode && ctrl.refs.legacyInput) return ctrl.refs.legacyInput;
        const activeCard = ctrl.root.querySelector('.term-cli-card.active');
        if (activeCard) return activeCard;
        return ctrl.refs.cwdInput || null;
      }
    });
    if (!modal) {
      dispose();
      return null;
    }
    state.activeSessionDialog = { draft, ctrl, modal };
    ctrl.update();
    ctrl.refreshRecent();
    if (String(draft.cwd || '').trim()) loadRecentProjects();
    return state.activeSessionDialog;
  }


  function requestCloseSession(id) {
    const session = state.sessions.get(id);
    if (!session) return;
    if (session.exited) {
      performCloseSession(id);
      return;
    }
    const cancelBtn = h('button', { type: 'button', class: 'outline', on: { click: () => closeModal('cancel') } }, tr('common.cancel'));
    const confirmBtn = h('button', { type: 'button', class: 'danger-fill', on: { click: () => { closeModal('confirm'); performCloseSession(id); } } }, tr('terminals.confirmClose'));
    const content = h(
      'div',
      { class: 'form-stack' },
      h('p', { class: 'summary-headline', text: tr('terminals.closeConfirm', { name: session.displayName || session.baseName }) }),
      h(
        'dl',
        { class: 'kv compact' },
        h('dt', { text: tr('dialog.command') }),
        h('dd', { class: 'mono', text: commandLineForSession(session) }),
        h('dt', { text: tr('dialog.cwd') }),
        h('dd', { class: 'mono', text: session.cwd })
      ),
      h('div', { class: 'notice warn' }, svgIcon('alert'), h('span', { text: tr('terminals.closeConfirmRunning', { cwd: session.cwd }) }))
    );
    openModal({
      title: tr('terminals.closeDialogTitle'),
      size: 'small',
      content,
      footer: [cancelBtn, confirmBtn],
      initialFocus: cancelBtn
    });
  }

  async function performCloseSession(id) {
    const session = state.sessions.get(id);
    if (!session) return;
    if (!session.exited) {
      try {
        await api.closeTerminal(id);
      } catch {
        /* ignore */
      }
    }
    if (!state.sessions.has(id)) return;
    removeSession(id, { render: true, focus: true });
    showToast(tr('terminals.toastClosed'), 'ok');
  }

  function openRestartDialogFromSession(id) {
    const session = state.sessions.get(id);
    if (!session) return;
    const cfg = sessionDialogConfigFromSession(session);
    if (cfg.structured === false) {
      openSessionDialog({
        mode: 'restart',
        title: tr('dialog.restartTitle'),
        restartNote: true,
        restartFrom: id,
        source: 'session',
        cwdSource: 'session',
        session,
        legacy: {
          commandLine: cfg.command,
          cwd: cfg.cwd,
          name: cfg.name,
          memoryEnabled: cfg.memoryEnabled
        }
      });
    } else {
      openSessionDialog({
        mode: 'restart',
        title: tr('dialog.restartTitle'),
        restartNote: true,
        restartFrom: id,
        source: 'session',
        cwdSource: 'session',
        session,
        config: cfg
      });
    }
  }

  function requestRestartSession(id) {
    const session = state.sessions.get(id);
    if (!session) return;
    if (session.exited) {
      openRestartDialogFromSession(id);
      return;
    }
    const cancelBtn = h('button', { type: 'button', class: 'outline', on: { click: () => closeModal('cancel') } }, tr('common.cancel'));
    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: 'primary',
        on: {
          click: () => {
            closeModal('confirm');
            openRestartDialogFromSession(id);
          }
        }
      },
      tr('terminals.confirmRestart')
    );
    const content = h(
      'div',
      { class: 'form-stack' },
      h('p', { class: 'summary-headline', text: tr('terminals.restartConfirm', { name: session.displayName || session.baseName }) }),
      h(
        'dl',
        { class: 'kv compact' },
        h('dt', { text: tr('dialog.command') }),
        h('dd', { class: 'mono', text: commandLineForSession(session) }),
        h('dt', { text: tr('dialog.cwd') }),
        h('dd', { class: 'mono', text: session.cwd })
      ),
      h('div', { class: 'notice warn' }, svgIcon('alert'), h('span', { text: tr('terminals.restartConfirmRunning', { cwd: session.cwd }) }))
    );
    openModal({
      title: tr('terminals.restartDialogTitle'),
      size: 'small',
      content,
      footer: [cancelBtn, confirmBtn],
      initialFocus: cancelBtn
    });
  }

  function cleanupExitedSessions() {
    const ids = state.order.filter((id) => {
      const session = state.sessions.get(id);
      return session && session.exited;
    });
    if (!ids.length) return;
    for (const id of ids) {
      removeSession(id, { render: false });
    }
    renderTerminals();
    renderChrome();
    scheduleFit();
    const active = getActiveSession();
    if (active && !active.exited && state.view === 'terminals') {
      requestAnimationFrame(() => {
        try {
          active.term.focus();
        } catch {
          /* ignore */
        }
      });
    }
    showToast(tr('terminals.toastCleaned', { count: ids.length }), 'ok');
  }

  /* ------------------------------------------------------------------ */
  /* Chromium shell (sidebar, topbar, footer)                            */
  /* ------------------------------------------------------------------ */

  function setNavBadge(id, count, title, labelText) {
    const node = byId(`nav-badge-${id}`);
    if (!node) return;
    node.classList.toggle('nav-badge-wide', Boolean(labelText));
    if (count > 0) {
      node.hidden = false;
      node.textContent = labelText || String(count);
      node.title = title || '';
    } else {
      node.hidden = true;
      node.textContent = '';
      node.title = '';
    }
  }

  function updateNavBadges() {
    setNavBadge('terminals', state.sessions.size, '');
    let wfBadge = null;
    if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.getNavBadge === 'function') {
      try {
        wfBadge = window.CliDeckWorkflow.getNavBadge();
      } catch {
        wfBadge = null;
      }
    }
    if (wfBadge && wfBadge.count > 0) {
      const running = Number(wfBadge.running) || 0;
      const pending = Number(wfBadge.pending) || 0;
      if (running > 0 && pending > 0) {
        const runLabel = tr('nav.badgeRunning', { count: running });
        const pendLabel = tr('nav.badgePending', { count: pending });
        setNavBadge('workflows', running + pending, `${runLabel} · ${pendLabel}`, `${runLabel} ${pendLabel}`);
      } else {
        const title = wfBadge.kind === 'running' ? tr('nav.badgeRunning', { count: wfBadge.count }) : tr('nav.badgePending', { count: wfBadge.count });
        setNavBadge('workflows', wfBadge.count, title);
      }
    } else {
      setNavBadge('workflows', 0, '');
    }
    const mem = state.memory;
    const count = mem.current && mem.current.sessionCount ? mem.current.sessionCount : 0;
    setNavBadge('memory', count, tr('sidebar.recordsCount', { count }));
  }

  function memoryLocalBadge() {
    return h('span', { class: 'pill' }, svgIcon('lock'), h('span', { text: tr('memory.localBadge') }));
  }

  function renderTerminalContext(host) {
    host.replaceChildren();
    if (!state.order.length) {
      const draft = state.terminalDraft;
      const cwd = draft && draft.cwd ? String(draft.cwd).trim() : state.defaultCwd || '';
      host.append(h('div', { class: 'context-head' }, h('span', { text: tr('sidebar.launchFolder') })));
      host.append(
        h(
          'div',
          { class: 'context-card selected' },
          h('div', { class: 'context-card-title' }, svgIcon('folder'), h('span', { text: folderName(cwd) || '—' })),
          h(
            'div',
            { class: 'context-card-meta' },
            h('span', { class: 'truncate mono', text: cwd || '', title: cwd || '' }),
            h('span', { text: tr('sidebar.launchFolderReady') })
          )
        )
      );
      return;
    }
    const exited = state.order.filter((id) => state.sessions.get(id)?.exited).length;
    const head = h(
      'div',
      { class: 'context-head' },
      h('span', { text: tr('sidebar.sessions') }),
      exited > 0
        ? h(
            'button',
            { type: 'button', class: 'context-action', on: { click: cleanupExitedSessions } },
            tr('terminals.cleanExitedCount', { count: exited })
          )
        : null
    );
    host.append(head);
    const list = h('div', { class: 'context-list' });
    for (const id of state.order) {
      const session = state.sessions.get(id);
      if (!session) continue;
      const selected = id === state.activeId;
      const btn = h(
        'button',
        {
          type: 'button',
          class: `context-item${selected ? ' selected' : ''}`,
          attrs: { 'aria-current': selected ? 'true' : undefined, title: session.cwd || session.displayName },
          on: { click: () => setActiveSession(id) }
        },
        h('span', { class: 'context-item-title', text: session.displayName || session.baseName }),
        h(
          'div',
          { class: 'context-item-meta' },
          h('span', { class: 'meta-left', text: agentLabel(session.agentId) }),
          h(
            'span',
            { class: `pill${session.exited ? '' : ' on'}` },
            svgIcon(session.exited ? 'stop' : 'pulse'),
            h('span', { text: session.exited ? tr('terminals.tile.exited') : tr('terminals.tile.running') })
          )
        )
      );
      list.append(btn);
    }
    host.append(list);
  }

  function renderMemoryContext(host) {
    host.replaceChildren();
    const mem = state.memory;
    const active = getActiveSession();
    const cwd = mem.mode === 'project' && mem.detail ? mem.detail.cwd : active ? active.cwd : mem.current && mem.current.cwd ? mem.current.cwd : '';
    const cardSelected = mem.mode === 'current';
    const card = cwd
      ? h(
          'button',
          {
            type: 'button',
            class: `context-card${cardSelected ? ' selected' : ''}`,
            attrs: { title: cwd, 'aria-current': cardSelected ? 'true' : undefined },
            on: { click: () => goMemoryCurrent() }
          },
          h('div', { class: 'context-card-title' }, svgIcon('folder'), h('span', { text: folderName(cwd) || cwd })),
          h(
            'div',
            { class: 'context-card-meta' },
            h('span', { class: 'truncate', text: cwd, title: cwd }),
            h('span', {
              text: mem.current && state.view === 'memory' ? tr('sidebar.recordsCount', { count: memoryRecordCount(mem.current) }) : ''
            })
          )
        )
      : null;
    if (card) host.append(card);
    else host.append(h('p', { class: 'context-empty', text: tr('memory.emptyNoSession') }));
    if (mem.mode !== 'project') {
      host.append(
        h(
          'div',
          { class: 'context-hint' },
          h('div', { class: 'context-hint-title' }, svgIcon('lock'), h('span', { text: tr('sidebar.memoryLocalTitle') })),
          h('div', { text: tr('sidebar.memoryLocalHint') })
        )
      );
    }
    if (mem.mode === 'project') {
      host.append(
        h(
          'button',
          { type: 'button', class: 'context-history-btn', on: { click: () => backToHistoryFromDetail() } },
          svgIcon('back'),
          h('span', { text: tr('memory.backToProjects') })
        )
      );
    } else {
      host.append(
        h(
          'button',
          {
            type: 'button',
            class: 'context-history-btn',
            attrs: mem.mode === 'history' ? { 'aria-current': 'page' } : undefined,
            on: { click: () => goMemoryHistory() }
          },
          svgIcon('clock'),
          h('span', { text: mem.mode === 'history' ? tr('memory.projectHistory') : tr('memory.browseHistory') })
        )
      );
    }
  }

  function memoryRecordCount(memory) {
    if (!memory) return 0;
    if (Number.isFinite(Number(memory.sessionCount)) && Number(memory.sessionCount) > 0) return Number(memory.sessionCount);
    return Array.isArray(memory.recentSessions) ? memory.recentSessions.length : 0;
  }

  function renderSidebarContext() {
    const host = byId('sidebar-context');
    if (!host) return;
    if (state.view === 'workflows') {
      if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.renderSidebarContext === 'function') {
        window.CliDeckWorkflow.renderSidebarContext(host);
      } else {
        host.replaceChildren(h('p', { class: 'context-empty', text: tr('sidebar.noRuns') }));
      }
      return;
    }
    if (state.view === 'memory') {
      renderMemoryContext(host);
      return;
    }
    renderTerminalContext(host);
  }

  function renderTopbar() {
    const crumb = byId('topbar-crumb');
    const actions = byId('topbar-actions');
    if (!crumb || !actions) return;
    crumb.replaceChildren();
    actions.replaceChildren();
    const sep = () => h('span', { class: 'crumb-sep', text: '/' });
    const activeSession = getActiveSession();
    const activeCwd = activeSession
      ? activeSession.cwd
      : state.terminalDraft && state.terminalDraft.cwd
        ? state.terminalDraft.cwd
        : state.defaultCwd;

    if (state.view === 'terminals') {
      crumb.append(
        svgIcon('terminal'),
        h('span', { text: tr('nav.terminals') }),
        sep(),
        h('span', { class: 'crumb-folder', text: folderName(activeCwd) || '—', title: activeCwd || '' })
      );
      if (!state.order.length) return;
      const seg = h('div', { class: 'seg', attrs: { role: 'group', 'aria-label': tr('terminals.workspaceTitle') } });
      const tileBtn = h(
        'button',
        {
          type: 'button',
          class: state.solo ? '' : 'active',
          attrs: { 'aria-pressed': state.solo ? 'false' : 'true' },
          on: { click: () => setSolo(false) }
        },
        svgIcon('grid'),
        h('span', { text: tr('terminals.layoutTile') })
      );
      const focusBtn = h(
        'button',
        {
          type: 'button',
          class: state.solo ? 'active' : '',
          disabled: state.order.length <= 1,
          attrs: { 'aria-pressed': state.solo ? 'true' : 'false' },
          on: { click: () => setSolo(true) }
        },
        svgIcon('focus'),
        h('span', { text: tr('terminals.layoutFocus') })
      );
      seg.append(tileBtn, focusBtn);
      actions.append(
        seg,
        h(
          'button',
          { type: 'button', class: 'primary', on: { click: () => openNewTerminalSessionDialog() } },
          svgIcon('plus'),
          h('span', { text: tr('terminals.newSession') })
        )
      );
      return;
    }

    if (state.view === 'workflows') {
      let selected = null;
      let hasRuns = false;
      let wfPage = null;
      let activeWfCwd = '';
      if (window.CliDeckWorkflow) {
        try {
          selected = window.CliDeckWorkflow.getSelectedRun();
          hasRuns = typeof window.CliDeckWorkflow.getRuns === 'function' && window.CliDeckWorkflow.getRuns().length > 0;
          wfPage = typeof window.CliDeckWorkflow.getPage === 'function' ? window.CliDeckWorkflow.getPage() : null;
          activeWfCwd =
            typeof window.CliDeckWorkflow.getActiveCwd === 'function' ? window.CliDeckWorkflow.getActiveCwd() : '';
        } catch {
          selected = null;
        }
      }
      crumb.append(svgIcon('workflow'), h('span', { text: tr('nav.workflows') }), sep());
      const crumbCwd = wfPage === 'compose' ? activeWfCwd : selected ? selected.cwd : activeWfCwd || state.defaultCwd;
      crumb.append(h('span', { class: 'crumb-folder', text: folderName(crumbCwd) || '—', title: crumbCwd || '' }));
      if (wfPage !== 'compose' && selected) {
        crumb.append(sep(), h('span', { class: 'crumb-runid', text: selected.id, title: selected.id }));
      }
      if (wfPage === 'compose' || wfPage === null) return;
      const selectedReady =
        selected &&
        selected.decision &&
        (selected.decision.kind === 'ready' || selected.decision.kind === 'manual');
      const cls = hasRuns && selectedReady ? 'outline' : 'primary';
      actions.append(
        h(
          'button',
          {
            type: 'button',
            class: cls,
            on: {
              click: () => {
                if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.enterComposer === 'function') {
                  window.CliDeckWorkflow.enterComposer({ source: 'new-task', focusGoal: true });
                } else if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.openNewDialog === 'function') {
                  window.CliDeckWorkflow.openNewDialog();
                }
              }
            }
          },
          svgIcon('plus'),
          h('span', { text: tr('sidebar.newTask') })
        )
      );
      return;
    }

    const memCwd =
      state.memory.mode === 'project' && state.memory.detail
        ? state.memory.detail.cwd
        : state.memory.mode === 'current'
          ? activeCwd
          : '';
    const crumbText =
      state.memory.mode === 'history'
        ? tr('memory.projectHistory')
        : state.memory.mode === 'project'
          ? tr('memory.projectDetailTitle')
          : folderName(memCwd) || '—';
    crumb.append(
      svgIcon('memory'),
      h('span', { text: tr('memory.pageTitle') }),
      sep(),
      h('span', { class: 'crumb-folder', text: crumbText, title: memCwd || crumbText })
    );
    actions.append(
      h(
        'button',
        { type: 'button', class: 'primary', on: { click: () => openSessionDialogFromMemoryContext() } },
        svgIcon('plus'),
        h('span', { text: tr('terminals.newSession') })
      )
    );
  }

  function renderFooterContext() {
    const node = byId('footer-context');
    if (!node) return;
    let context = '';
    if (state.view === 'terminals') {
      const active = getActiveSession();
      context = active ? active.cwd : state.terminalDraft && state.terminalDraft.cwd ? state.terminalDraft.cwd : state.defaultCwd;
    } else if (state.view === 'workflows') {
      let selected = null;
      if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.getSelectedRun === 'function') {
        try {
          selected = window.CliDeckWorkflow.getSelectedRun();
        } catch {
          selected = null;
        }
      }
      let activeCwd = null;
      if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.getActiveCwd === 'function') {
        try {
          activeCwd = window.CliDeckWorkflow.getActiveCwd();
        } catch {
          activeCwd = null;
        }
      }
      context = activeCwd || (selected ? selected.cwd : state.defaultCwd);
    } else {
      const active = getActiveSession();
      context =
        state.memory.mode === 'project' && state.memory.detail
          ? state.memory.detail.cwd
          : active
            ? active.cwd
            : state.terminalDraft && state.terminalDraft.cwd
              ? state.terminalDraft.cwd
              : state.defaultCwd;
    }
    const label = context ? folderName(context) || context : '—';
    node.textContent = label;
    node.title = context || '';
  }

  function renderChrome() {
    updateNavBadges();
    renderTopbar();
    renderSidebarContext();
    renderFooterContext();
    updateFooterStatus();
    updateThemeButton();
    updateLanguageButton();
    updateTerminalHeader();
  }

  function setActiveView(view, { skipRender = false } = {}) {
    const allowed = ['terminals', 'workflows', 'memory'];
    const next = allowed.includes(view) ? view : 'terminals';
    const changed = state.view !== next;
    if (changed) closePopover();
    state.view = next;
    const shell = byId('app-shell');
    if (shell) shell.dataset.view = next;
    const navButtons = Array.from(document.querySelectorAll('#view-nav button[data-view]'));
    for (const btn of navButtons) {
      const active = btn.dataset.view === next;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    }
    const sections = {
      terminals: byId('view-terminals'),
      workflows: byId('view-workflows'),
      memory: byId('view-memory')
    };
    for (const [key, section] of Object.entries(sections)) {
      if (section) section.hidden = key !== next;
    }
    if (!skipRender) renderChrome();
    if (next === 'terminals') {
      scheduleFit();
      setTimeout(scheduleFit, 60);
      loadRecentProjects();
      if (!skipRender) {
        const active = getActiveSession();
        if (active && !active.exited) {
          requestAnimationFrame(() => {
            try {
              active.term.focus();
            } catch {
              /* ignore */
            }
          });
        }
      }
    } else if (next === 'workflows') {
      if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.onShow === 'function') {
        try {
          window.CliDeckWorkflow.onShow();
        } catch (error) {
          console.error(error);
        }
      }
    } else if (next === 'memory') {
      onMemoryViewShown();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Memory view                                                         */
  /* ------------------------------------------------------------------ */

  function normalizedPathCompare(a, b) {
    return pathKey(a) === pathKey(b);
  }

  function memoryStatusLabel(status) {
    switch (String(status || '').toLowerCase()) {
      case 'succeeded':
      case 'success':
      case 'ok':
        return tr('memory.statusSucceeded');
      case 'failed':
      case 'failure':
      case 'error':
        return tr('memory.statusFailed');
      case 'stopped':
      case 'cancelled':
      case 'canceled':
        return tr('memory.statusStopped');
      default:
        return tr('memory.statusEnded');
    }
  }

  function memoryStatusClass(status) {
    switch (String(status || '').toLowerCase()) {
      case 'succeeded':
      case 'success':
      case 'ok':
        return 'ok';
      case 'failed':
      case 'failure':
      case 'error':
        return 'bad';
      case 'stopped':
      case 'cancelled':
      case 'canceled':
        return 'warn';
      default:
        return '';
    }
  }

  function failureCategoryLabel(category) {
    const map = {
      general: 'memory.failureGeneral',
      build: 'memory.failureBuild',
      command: 'memory.failureCommand',
      exception: 'memory.failureException',
      network: 'memory.failureNetwork',
      permission: 'memory.failurePermission',
      timeout: 'memory.failureTimeout'
    };
    return tr(map[String(category || 'general').toLowerCase()] || 'memory.failureGeneral');
  }

  function memoryToolLabel(tool) {
    const value = String(tool || '').toLowerCase();
    if (AGENTS[value] && value !== 'custom') return AGENTS[value].label;
    return tr('memory.toolCustom');
  }

  function localizedSessionSummary(summary) {
    if (!summary) return '';
    const title = summary.title || tr('memory.sessionFallback');
    const status = memoryStatusLabel(summary.status);
    const duration = summary.durationText || '';
    const parts = [tr('memory.summarySentence', { title, status, duration })];
    if (summary.commandLine) parts.push(tr('memory.summaryCommand', { command: summary.commandLine }));
    if (summary.cwd) parts.push(tr('memory.summaryCwd', { cwd: summary.cwd }));
    if (Array.isArray(summary.userCommands) && summary.userCommands.length) {
      parts.push(tr('memory.summaryRecentInput', { input: summary.userCommands.slice(0, 3).join(' | ') }));
    }
    const hints = Array.isArray(summary.failureHints) ? summary.failureHints : [];
    const hint = summary.failureHint || (hints.length ? hints[hints.length - 1] : '');
    if (hint) parts.push(tr('memory.summaryFailureHint', { hint }));
    return parts.join(' ');
  }

  function memoryEmptyBox(iconName, text, actions = []) {
    return h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'memory-empty' },
        svgIcon(iconName),
        h('div', { text }),
        actions.length ? h('div', { class: 'actions' }, ...actions) : null
      )
    );
  }

  function memoryPlaceholder(iconName, text) {
    return h('div', { class: 'placeholder-block' }, svgIcon(iconName), h('span', { text }));
  }

  function browserHistoryButton() {
    return h(
      'button',
      { type: 'button', class: 'outline', on: { click: () => goMemoryHistory() } },
      svgIcon('clock'),
      h('span', { text: tr('memory.browseHistory') })
    );
  }

  function saveMemoryScroll() {
    const content = document.querySelector('#view-memory .memory-content');
    const mem = state.memory;
    if (content) mem.scrollTops[mem.mode] = content.scrollTop || 0;
  }

  function restoreMemoryScroll() {
    const content = document.querySelector('#view-memory .memory-content');
    const mem = state.memory;
    if (!content) return;
    const top = mem.scrollTops[mem.mode] || 0;
    content.scrollTop = top;
  }

  function captureMemoryFocus() {
    const root = byId('view-memory');
    if (!root) return null;
    const active = document.activeElement;
    if (!active || !root.contains(active)) return null;
    const key = active.dataset ? active.dataset.memFocus : '';
    if (!key) return null;
    const snap = { key };
    try {
      if (typeof active.selectionStart === 'number') {
        snap.selectionStart = active.selectionStart;
        snap.selectionEnd = active.selectionEnd;
      }
    } catch {
      /* ignore */
    }
    return snap;
  }

  function restoreMemoryFocus(snap, explicitKey) {
    const root = byId('view-memory');
    if (!root) return;
    const key = explicitKey || (snap && snap.key);
    if (!key) return;
    const target = root.querySelector(`[data-mem-focus="${key}"]`);
    if (!target) return;
    requestAnimationFrame(() => {
      try {
        target.focus({ preventScroll: true });
        if (snap && typeof snap.selectionStart === 'number' && typeof target.setSelectionRange === 'function') {
          target.setSelectionRange(snap.selectionStart, snap.selectionEnd);
        }
      } catch {
        /* ignore */
      }
    });
  }

  function renderMemoryView() {
    const root = byId('view-memory');
    if (!root) return;
    const mem = state.memory;
    const focusSnap = captureMemoryFocus();
    if (mem.mode === 'current') saveMemoryScroll();
    else if (mem.mode === 'history') saveMemoryScroll();
    else saveMemoryScroll();

    let nodes;
    if (mem.mode === 'history') nodes = renderMemoryHistory();
    else if (mem.mode === 'project') nodes = renderMemoryProjectDetail();
    else nodes = renderMemoryCurrent();

    const content = h('div', { class: 'memory-content' }, ...nodes);
    root.replaceChildren(content);
    restoreMemoryScroll();
    if (mem.mode === 'current') applyCurrentFilters();
    if (mem.focusAfterRender) {
      const key = mem.focusAfterRender;
      mem.focusAfterRender = null;
      restoreMemoryFocus(null, key);
    } else if (focusSnap) {
      restoreMemoryFocus(focusSnap);
    }
    renderChrome();
  }

  function memoryHeader(pathText, rightNodes = []) {
    return h(
      'div',
      { class: 'memory-head' },
      h(
        'div',
        {},
        h('h1', { text: tr('memory.pageTitle') }),
        h('div', { class: 'memory-path-row' }, svgIcon('folder'), h('span', { class: 'path-text', text: pathText }))
      ),
      h('div', { class: 'memory-head-right' }, ...rightNodes, memoryLocalBadge())
    );
  }

  function renderMemoryCurrent() {
    const mem = state.memory;
    const active = getActiveSession();
    const cwd = active ? active.cwd : '';
    const nodes = [memoryHeader(cwd || tr('memory.emptyNoSession'))];
    mem.currentRefs = null;

    if (!cwd) {
      nodes.push(memoryEmptyBox('memory', tr('memory.emptyNoSession'), [browserHistoryButton()]));
      return nodes;
    }
    if (mem.currentError && !mem.current) {
      nodes.push(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'memory-empty' },
            svgIcon('alert'),
            h('div', { text: tr('memory.unavailable', { error: mem.currentError }) }),
            h(
              'div',
              { class: 'actions' },
              h('button', { type: 'button', class: 'outline', on: { click: () => loadMemoryCurrent() } }, svgIcon('back'), h('span', { text: tr('common.retry') })),
              browserHistoryButton()
            )
          )
        )
      );
      return nodes;
    }
    if (!mem.current && mem.loadingCurrent) {
      nodes.push(memoryEmptyBox('memory', tr('memory.loadingProject')));
      return nodes;
    }
    if (!mem.current) {
      nodes.push(memoryEmptyBox('memory', tr('memory.emptyNoStored'), [browserHistoryButton()]));
      return nodes;
    }

    const data = mem.current;
    const sessions = Array.isArray(data.recentSessions) ? data.recentSessions : [];
    const searchInput = h('input', {
      type: 'search',
      value: mem.filters.query,
      placeholder: tr('memory.searchLabel'),
      attrs: { 'aria-label': tr('memory.searchLabel'), 'data-mem-focus': 'cur-query' },
      on: {
        input: () => {
          mem.filters.query = searchInput.value;
          applyCurrentFilters();
        }
      }
    });
    const statusSelect = h(
      'select',
      {
        class: 'memory-select',
        attrs: { 'aria-label': tr('memory.colResult'), 'data-mem-focus': 'cur-status' },
        on: {
          change: () => {
            mem.filters.status = statusSelect.value;
            applyCurrentFilters();
          }
        }
      },
      h('option', { value: 'all', selected: mem.filters.status === 'all', text: tr('memory.allStatuses') }),
      h('option', { value: 'succeeded', selected: mem.filters.status === 'succeeded', text: tr('memory.statusSucceeded') }),
      h('option', { value: 'failed', selected: mem.filters.status === 'failed', text: tr('memory.statusFailed') }),
      h('option', { value: 'stopped', selected: mem.filters.status === 'stopped', text: tr('memory.statusStopped') })
    );
    const filters = h(
      'div',
      { class: 'memory-filters' },
      h('label', { class: 'search-box' }, svgIcon('search'), searchInput),
      statusSelect
    );
    const scopeEl = h('span', { class: 'memory-count', text: tr('memory.recentCount', { recent: sessions.length, total: Number(data.sessionCount) || sessions.length }) });
    const countEl = h('span', { class: 'memory-count' });
    const toolbar = h(
      'div',
      { class: 'memory-toolbar' },
      h('div', { class: 'memory-toolbar-left' }, h('span', { class: 'memory-scope-pill', text: tr('memory.recentScope') }), scopeEl, countEl)
    );
    const rowsHost = h('div');
    const headRow = h(
      'div',
      { class: 'memory-row head' },
      h('span', { text: tr('memory.colTime') }),
      h('span', { text: tr('memory.colSession') }),
      h('span', { text: tr('memory.colResult') }),
      h('span', { text: tr('memory.colDuration') }),
      h('span', { class: 'memory-actions-cell', text: tr('memory.colActions') })
    );
    const card = h('div', { class: 'card memory-table-card' }, h('div', { class: 'memory-table-scroll' }, headRow, rowsHost));
    const hint = h('div', { class: 'memory-hint-row' }, svgIcon('info'), h('span', { text: tr('memory.restartNote') }));

    if (mem.currentError) {
      nodes.push(
        h(
          'div',
          { class: 'notice bad memory-banner' },
          svgIcon('alert'),
          h('span', { text: tr('memory.unavailable', { error: mem.currentError }) })
        )
      );
    }
    nodes.push(filters, toolbar, card, hint);
    mem.currentRefs = { rowsHost, countEl, scopeEl, searchInput, statusSelect, data, filters };
    return nodes;
  }

  function resetCurrentFilters() {
    const mem = state.memory;
    mem.filters = { query: '', status: 'all' };
    if (mem.currentRefs) {
      if (mem.currentRefs.searchInput) mem.currentRefs.searchInput.value = '';
      if (mem.currentRefs.statusSelect) mem.currentRefs.statusSelect.value = 'all';
    }
    applyCurrentFilters();
    if (mem.currentRefs && mem.currentRefs.searchInput) {
      try {
        mem.currentRefs.searchInput.focus();
      } catch {
        /* ignore */
      }
    }
  }

  function applyCurrentFilters() {
    const mem = state.memory;
    const refs = mem.currentRefs;
    const data = mem.current;
    if (!refs || !data) return;
    const sessions = Array.isArray(data.recentSessions) ? data.recentSessions : [];
    const query = mem.filters.query.trim().toLowerCase();
    const status = mem.filters.status || 'all';
    const filtered = sessions.filter((item) => {
      if (!item) return false;
      if (status !== 'all' && String(item.status || '').toLowerCase() !== status) return false;
      if (!query) return true;
      const haystack = [item.title, item.commandLine, item.id, memoryStatusLabel(item.status)].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(query);
    });
    refs.rowsHost.replaceChildren();
    if (!filtered.length) {
      const hasFilters = Boolean(query) || status !== 'all';
      refs.rowsHost.append(
        h(
          'div',
          { class: 'memory-empty' },
          svgIcon(hasFilters ? 'search' : 'memory'),
          h('div', { text: hasFilters ? tr('memory.noMatching') : tr('memory.emptyNoStored') }),
          hasFilters
            ? h(
                'div',
                { class: 'actions' },
                h('button', { type: 'button', class: 'outline', on: { click: resetCurrentFilters } }, h('span', { text: tr('memory.resetFilters') }))
              )
            : null
        )
      );
    } else {
      for (const item of filtered) {
        refs.rowsHost.append(buildMemorySessionRow(item, data.projectKey, data.cwd));
      }
    }
    if (refs.countEl) refs.countEl.textContent = tr('memory.recordsShown', { count: filtered.length });
  }

  function memoryRowMoreButton(item, projectKey, cwdFallback) {
    const moreBtn = iconButton('more', tr('memory.moreActions'), { cls: 'ghost memory-more-btn' });
    moreBtn.addEventListener('click', () => {
      const canLog = Boolean(item.logExists && item.logPath);
      openPopover(moreBtn, {
        heading: item.title || tr('memory.sessionFallback'),
        items: [
          {
            icon: 'file',
            label: tr('memory.viewLog'),
            disabled: !canLog,
            title: canLog ? item.logPath : tr('memory.logUnavailable'),
            onSelect: () => {
              if (canLog) openPathSafely(item.logPath);
            }
          },
          {
            icon: 'folder',
            label: tr('memory.openCwd'),
            onSelect: () => openPathSafely(cwdFallback || '')
          },
          {
            icon: 'external',
            label: tr('memory.openProject'),
            onSelect: () => openProjectDetail(projectKey)
          }
        ]
      });
    });
    return moreBtn;
  }

  function buildMemorySessionRow(item, projectKey, cwdFallback) {
    const title = item.title || stripCwdSuffix(String(item.commandLine || '').split(/\s+/)[0] || '') || tr('memory.sessionFallback');
    const restartBtn = h(
      'button',
      {
        type: 'button',
        class: 'ghost memory-restart-btn',
        attrs: { 'aria-label': `${tr('memory.restart')} ${title}` },
        on: { click: () => restartFromMemory(projectKey, item) }
      },
      svgIcon('back'),
      h('span', { text: tr('memory.restart') })
    );
    const moreBtn = memoryRowMoreButton(item, projectKey, cwdFallback);
    return h(
      'div',
      { class: 'memory-row' },
      h('span', { class: 'memory-time', text: formatListTime(item.startTime || item.endTime), title: formatDateTime(item.startTime || item.endTime) }),
      h(
        'div',
        { class: 'memory-session' },
        h('div', { class: 'memory-session-title', text: title }),
        h('div', { class: 'memory-session-cmd', text: item.commandLine || '', title: item.commandLine || '' })
      ),
      h('span', { class: `pill memory-result ${memoryStatusClass(item.status)}` }, h('span', { text: memoryStatusLabel(item.status) })),
      h('span', { class: 'memory-duration', text: item.durationText || '' }),
      h('div', { class: 'memory-actions-cell' }, restartBtn, moreBtn)
    );
  }

  function setMemoryScrollTop(mode, top) {
    state.memory.scrollTops[mode] = top;
  }

  function scheduleMemoryScrollRestore(mode, top) {
    state.memory.scrollTops[mode] = top;
  }

  function loadMemoryCurrent({ silent = false } = {}) {
    const mem = state.memory;
    const active = getActiveSession();
    const cwd = active ? active.cwd : '';
    const token = ++mem.currentToken;
    if (cwd !== mem.currentCwd) {
      mem.currentCwd = cwd;
      mem.filters = { query: '', status: 'all' };
      mem.current = null;
      mem.currentError = '';
      mem.currentRefs = null;
    }
    if (!cwd) {
      mem.current = null;
      mem.loadingCurrent = false;
      mem.currentError = '';
      mem.currentRefs = null;
      renderMemoryView();
      return;
    }
    mem.loadingCurrent = true;
    if (!silent) mem.currentError = '';
    renderMemoryView();
    Promise.resolve()
      .then(() => api.getProjectMemory(cwd))
      .then((data) => {
        if (token !== mem.currentToken) return;
        mem.loadingCurrent = false;
        mem.current = data || null;
        mem.currentError = '';
        renderMemoryView();
      })
      .catch((error) => {
        if (token !== mem.currentToken) return;
        mem.loadingCurrent = false;
        if (silent && mem.current) {
          renderMemoryView();
          return;
        }
        mem.currentError = errorText(error);
        mem.current = null;
        renderMemoryView();
      });
  }

  function scheduleHistoryLoad() {
    const mem = state.memory;
    if (mem.historyTimer) clearTimeout(mem.historyTimer);
    mem.historyTimer = setTimeout(() => {
      mem.historyTimer = null;
      if (state.memory.mode === 'history') loadMemoryHistory();
    }, 240);
  }

  function activeHistoryFilters() {
    const hf = state.memory.history;
    return (
      Boolean(String(hf.query || '').trim()) ||
      (hf.tool && hf.tool !== 'all') ||
      (hf.status && hf.status !== 'all') ||
      (hf.failureCategory && hf.failureCategory !== 'all')
    );
  }

  function loadMemoryHistory({ silent = false } = {}) {
    const mem = state.memory;
    const token = ++mem.historyToken;
    const hf = mem.history;
    mem.loadingHistory = true;
    if (!silent) mem.historyError = '';
    renderMemoryView();
    Promise.resolve()
      .then(() =>
        api.searchProjectMemories({
          query: hf.query,
          tool: hf.tool,
          status: hf.status,
          failureCategory: hf.failureCategory,
          limit: 100
        })
      )
      .then((list) => {
        if (token !== mem.historyToken) return;
        mem.loadingHistory = false;
        mem.historyProjects = Array.isArray(list) ? list : [];
        mem.historyError = '';
        renderMemoryView();
      })
      .catch((error) => {
        if (token !== mem.historyToken) return;
        mem.loadingHistory = false;
        if (silent && mem.historyProjects) {
          renderMemoryView();
          return;
        }
        mem.historyError = errorText(error);
        mem.historyProjects = null;
        renderMemoryView();
      });
  }

  function renderMemoryHistory() {
    const mem = state.memory;
    const hf = mem.history;
    const nodes = [];
    nodes.push(
      memoryHeader(tr('sidebar.allProjects'), [
        h(
          'button',
          { type: 'button', class: 'outline', attrs: { 'data-mem-focus': 'hist-back' }, on: { click: goMemoryCurrent } },
          svgIcon('back'),
          h('span', { text: tr('memory.backToCurrent') })
        )
      ])
    );

    const queryInput = h('input', {
      type: 'search',
      value: hf.query,
      placeholder: tr('memory.searchProjectsPlaceholder'),
      attrs: { 'aria-label': tr('memory.searchLabel'), 'data-mem-focus': 'hist-query' },
      on: {
        input: () => {
          hf.query = queryInput.value;
          if (mem.historyProjects) renderMemoryView();
          scheduleHistoryLoad();
        }
      }
    });
    const toolSelect = h(
      'select',
      {
        class: 'memory-select',
        attrs: { 'aria-label': tr('memory.colSession'), 'data-mem-focus': 'hist-tool' },
        on: {
          change: () => {
            hf.tool = toolSelect.value;
            loadMemoryHistory();
          }
        }
      },
      h('option', { value: 'all', selected: hf.tool === 'all', text: tr('memory.filterAllTools') }),
      h('option', { value: 'claude', selected: hf.tool === 'claude', text: AGENTS.claude.label }),
      h('option', { value: 'codex', selected: hf.tool === 'codex', text: AGENTS.codex.label }),
      h('option', { value: 'kimi', selected: hf.tool === 'kimi', text: AGENTS.kimi.label }),
      h('option', { value: 'opencode', selected: hf.tool === 'opencode', text: AGENTS.opencode.label }),
      h('option', { value: 'custom', selected: hf.tool === 'custom', text: tr('memory.toolCustom') })
    );
    const statusSelect = h(
      'select',
      {
        class: 'memory-select',
        attrs: { 'aria-label': tr('memory.colResult'), 'data-mem-focus': 'hist-status' },
        on: {
          change: () => {
            hf.status = statusSelect.value;
            loadMemoryHistory();
          }
        }
      },
      h('option', { value: 'all', selected: hf.status === 'all', text: tr('memory.filterAllStatus') }),
      h('option', { value: 'succeeded', selected: hf.status === 'succeeded', text: tr('memory.statusSucceeded') }),
      h('option', { value: 'failed', selected: hf.status === 'failed', text: tr('memory.statusFailed') }),
      h('option', { value: 'stopped', selected: hf.status === 'stopped', text: tr('memory.statusStopped') })
    );
    const failureSelect = h(
      'select',
      {
        class: 'memory-select',
        attrs: { 'aria-label': tr('memory.failureGeneral'), 'data-mem-focus': 'hist-failure' },
        on: {
          change: () => {
            hf.failureCategory = failureSelect.value;
            loadMemoryHistory();
          }
        }
      },
      h('option', { value: 'all', selected: hf.failureCategory === 'all', text: tr('memory.filterAllFailures') }),
      h('option', { value: 'general', selected: hf.failureCategory === 'general', text: tr('memory.failureGeneral') }),
      h('option', { value: 'build', selected: hf.failureCategory === 'build', text: tr('memory.failureBuild') }),
      h('option', { value: 'command', selected: hf.failureCategory === 'command', text: tr('memory.failureCommand') }),
      h('option', { value: 'exception', selected: hf.failureCategory === 'exception', text: tr('memory.failureException') }),
      h('option', { value: 'network', selected: hf.failureCategory === 'network', text: tr('memory.failureNetwork') }),
      h('option', { value: 'permission', selected: hf.failureCategory === 'permission', text: tr('memory.failurePermission') }),
      h('option', { value: 'timeout', selected: hf.failureCategory === 'timeout', text: tr('memory.failureTimeout') })
    );
    const hasFilters = activeHistoryFilters();
    const list = mem.historyProjects;
    let countText = '';
    if (mem.loadingHistory) countText = tr('memory.loading');
    else if (list) countText = hasFilters ? tr('memory.matchedCount', { count: list.length }) : tr('memory.projectCount', { count: list.length });
    const resetBtn = hasFilters
      ? h(
          'button',
          {
            type: 'button',
            class: 'ghost',
            on: {
              click: () => {
                mem.history = { query: '', tool: 'all', status: 'all', failureCategory: 'all' };
                mem.focusAfterRender = 'hist-query';
                loadMemoryHistory();
              }
            }
          },
          h('span', { text: tr('memory.resetFilters') })
        )
      : null;
    nodes.push(
      h(
        'div',
        { class: 'memory-filters' },
        h('label', { class: 'search-box' }, svgIcon('search'), queryInput),
        toolSelect,
        statusSelect,
        failureSelect,
        h('span', { class: 'memory-count', text: countText }),
        resetBtn
      )
    );

    if (mem.historyError && !list) {
      nodes.push(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'memory-empty' },
            svgIcon('alert'),
            h('div', { text: tr('memory.historyUnavailable', { error: mem.historyError }) }),
            h(
              'div',
              { class: 'actions' },
              h('button', { type: 'button', class: 'outline', on: { click: () => loadMemoryHistory() } }, svgIcon('back'), h('span', { text: tr('common.retry') }))
            )
          )
        )
      );
      return nodes;
    }
    if (!list) {
      nodes.push(memoryEmptyBox('memory', tr('memory.loadingHistory')));
      return nodes;
    }
    if (mem.historyError) {
      nodes.push(
        h(
          'div',
          { class: 'notice bad memory-banner' },
          svgIcon('alert'),
          h('span', { text: tr('memory.historyUnavailable', { error: mem.historyError }) }),
          h('button', { type: 'button', class: 'link', on: { click: () => loadMemoryHistory() } }, h('span', { text: tr('common.retry') }))
        )
      );
    }
    if (!list.length) {
      nodes.push(
        memoryEmptyBox('search', hasFilters ? tr('memory.noMatches') : tr('memory.noProjects'), hasFilters
          ? [
              h(
                'button',
                {
                  type: 'button',
                  class: 'outline',
                  on: {
                    click: () => {
                      mem.history = { query: '', tool: 'all', status: 'all', failureCategory: 'all' };
                      mem.focusAfterRender = 'hist-query';
                      loadMemoryHistory();
                    }
                  }
                },
                h('span', { text: tr('memory.resetFilters') })
              )
            ]
          : [])
      );
      return nodes;
    }
    const card = h('div', { class: 'card memory-table-card' });
    for (const project of list) {
      const cwd = project.cwd || '';
      const sessionCount = Number(project.sessionCount) || (Array.isArray(project.recentSessions) ? project.recentSessions.length : 0);
      const countLabel = sessionCount === 1 ? tr('memory.sessionCountOne', { count: 1 }) : tr('memory.sessionCountMany', { count: sessionCount });
      const row = h(
        'button',
        {
          type: 'button',
          class: 'memory-project-row',
          on: { click: () => openProjectDetail(project.projectKey) }
        },
        h('div', { class: 'memory-project-copy' }, h('b', { text: folderName(cwd) || cwd }), h('small', { text: cwd })),
        h(
          'div',
          { class: 'memory-project-meta' },
          h('span', { class: 'pill' }, svgIcon('terminal'), h('span', { text: countLabel })),
          h('span', { text: formatListTime(project.lastSeen), title: formatDateTime(project.lastSeen) })
        )
      );
      card.append(row);
    }
    nodes.push(card);
    return nodes;
  }

  function loadMemoryDetail(projectKey, { silent = false } = {}) {
    const mem = state.memory;
    mem.detailKey = projectKey || null;
    const token = ++mem.detailToken;
    if (!projectKey) {
      mem.detail = null;
      mem.detailLoading = false;
      mem.detailError = '';
      renderMemoryView();
      return;
    }
    mem.detailLoading = true;
    if (!silent) mem.detailError = '';
    renderMemoryView();
    Promise.resolve()
      .then(() => api.getProjectMemoryByKey(projectKey))
      .then((detail) => {
        if (token !== mem.detailToken) return;
        mem.detailLoading = false;
        mem.detail = detail || null;
        mem.detailError = '';
        renderMemoryView();
      })
      .catch((error) => {
        if (token !== mem.detailToken) return;
        mem.detailLoading = false;
        if (silent && mem.detail) {
          renderMemoryView();
          return;
        }
        mem.detailError = errorText(error);
        mem.detail = null;
        renderMemoryView();
      });
  }

  function renderMemoryProjectDetail() {
    const mem = state.memory;
    const detail = mem.detail;
    const historyProject = Array.isArray(mem.historyProjects)
      ? mem.historyProjects.find((item) => item.projectKey === mem.detailKey)
      : null;
    const pathText = detail ? detail.cwd : historyProject ? historyProject.cwd : tr('memory.projectDetailTitle');
    const nodes = [];
    nodes.push(
      memoryHeader(pathText, [
        h(
          'button',
          {
            type: 'button',
            class: 'outline',
            attrs: { 'data-mem-focus': 'detail-back' },
            on: { click: () => backToHistoryFromDetail() }
          },
          svgIcon('back'),
          h('span', { text: tr('memory.backToProjects') })
        ),
        h(
          'button',
          { type: 'button', class: 'ghost', on: { click: goMemoryCurrent } },
          h('span', { text: tr('memory.backToCurrent') })
        )
      ])
    );

    if (mem.detailLoading && !detail) {
      nodes.push(memoryEmptyBox('memory', tr('memory.loadingDetail')));
      return nodes;
    }
    if (mem.detailError && !detail) {
      nodes.push(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'memory-empty' },
            svgIcon('alert'),
            h('div', { text: tr('memory.projectUnavailable', { error: mem.detailError }) }),
            h(
              'div',
              { class: 'actions' },
              h('button', { type: 'button', class: 'outline', on: { click: () => loadMemoryDetail(mem.detailKey) } }, svgIcon('back'), h('span', { text: tr('common.retry') }))
            )
          )
        )
      );
      return nodes;
    }
    if (!detail) {
      nodes.push(memoryEmptyBox('memory', tr('memory.emptyNoStored'), [
        h('button', { type: 'button', class: 'outline', on: { click: () => backToHistoryFromDetail() } }, svgIcon('back'), h('span', { text: tr('memory.backToProjects') }))
      ]));
      return nodes;
    }

    const projectKey = detail.projectKey || mem.detailKey;
    const recentSessions = Array.isArray(detail.recentSessions) ? detail.recentSessions : [];
    const recentSummaries = Array.isArray(detail.recentSummaries) ? detail.recentSummaries : [];
    const knownFailures = Array.isArray(detail.knownFailures) ? detail.knownFailures : [];
    const frequentCommands = Array.isArray(detail.frequentCommands) ? detail.frequentCommands : [];
    const toolUsage = detail.toolUsage && typeof detail.toolUsage === 'object' ? detail.toolUsage : {};

    const actionButtons = h(
      'div',
      { class: 'memory-detail-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'primary',
          dataset: { memoryNewSession: 'true' },
          on: {
            click: () =>
              openSessionDialog({
                mode: 'new',
                title: tr('memory.newSession'),
                intent: 'memory-detail',
                memoryDetail: detail,
                source: 'memory',
                cwdSource: 'memory',
                memoryEnabled: true
              })
          }
        },
        svgIcon('plus'),
        h('span', { text: tr('memory.newSession') })
      ),
      h(
        'button',
        { type: 'button', class: 'outline', on: { click: () => exportMemory(projectKey, 'markdown') } },
        svgIcon('download'),
        h('span', { text: tr('memory.exportMd') })
      ),
      h(
        'button',
        { type: 'button', class: 'outline', on: { click: () => exportMemory(projectKey, 'json') } },
        svgIcon('download'),
        h('span', { text: tr('memory.exportJson') })
      ),
      h(
        'button',
        { type: 'button', class: 'outline', on: { click: () => cleanupRawLogsFromMemory() } },
        svgIcon('trash'),
        h('span', { text: tr('memory.cleanupLogs') })
      ),
      h(
        'button',
        { type: 'button', class: 'outline', on: { click: () => openPathSafely(detail.cwd) } },
        svgIcon('folder'),
        h('span', { text: tr('memory.openCwd') })
      ),
      h(
        'button',
        { type: 'button', class: 'outline danger', on: { click: () => confirmDeleteProject(detail) } },
        svgIcon('trash'),
        h('span', { text: tr('memory.delete') })
      )
    );

    const facts = h(
      'div',
      { class: 'memory-facts' },
      h('span', { class: 'pill' }, svgIcon('terminal'), h('span', { text: detail.sessionCount === 1 ? tr('memory.sessionCountOne', { count: 1 }) : tr('memory.sessionCountMany', { count: Number(detail.sessionCount) || 0 }) })),
      detail.firstSeen ? h('span', { text: tr('memory.firstSeen', { time: formatDateTime(detail.firstSeen) }) }) : null,
      detail.lastSeen ? h('span', { text: tr('memory.lastSeen', { time: formatDateTime(detail.lastSeen) }) }) : null
    );
    const toolEntries = Object.entries(toolUsage).filter(([, count]) => Number(count) > 0);
    const topCard = h(
      'div',
      { class: 'card memory-detail-card' },
      h('div', { class: 'memory-detail-top' }, facts, actionButtons),
      toolEntries.length
        ? h(
            'div',
            { class: 'chips' },
            ...toolEntries.map(([tool, count]) => h('span', { class: 'pill' }, h('span', { text: `${memoryToolLabel(tool)} · ${count}` })))
          )
        : null
    );
    nodes.push(topCard);

    if (knownFailures.length) {
      const section = h('div', { class: 'memory-section' }, h('h3', { text: tr('memory.knownFailures') }));
      for (const failure of knownFailures) {
        section.append(
          h(
            'div',
            { class: 'memory-failure-item' },
            svgIcon('alert'),
            h(
              'div',
              {},
              h('div', { text: failure.text || '' }),
              h(
                'div',
                { class: 'faint', text: [failureCategoryLabel(failure.category), failure.time ? formatDateTime(failure.time) : ''].filter(Boolean).join(' · ') }
              )
            )
          )
        );
      }
      nodes.push(h('div', { class: 'card memory-detail-card' }, section));
    }

    if (frequentCommands.length) {
      const section = h('div', { class: 'memory-section' }, h('h3', { text: tr('memory.commonCommands') }));
      for (const command of frequentCommands) {
        const text = command.command || '';
        const copyBtn = iconButton('copy', tr('common.copy'), {
          onClick: () => copyText(text, tr('common.copied'))
        });
        section.append(
          h('div', { class: 'memory-command-item' }, h('code', { text }), h('span', { class: 'faint', text: command.count ? `× ${command.count}` : '' }), copyBtn)
        );
      }
      nodes.push(h('div', { class: 'card memory-detail-card' }, section));
    }

    if (recentSummaries.length) {
      const section = h('div', { class: 'memory-section' }, h('h3', { text: tr('memory.recentSummaries') }));
      for (const summary of recentSummaries) {
        section.append(
          h(
            'div',
            { class: 'memory-failure-item' },
            svgIcon('message'),
            h(
              'div',
              {},
              h('div', { text: localizedSessionSummary(summary) }),
              h(
                'div',
                { class: 'faint' },
                h('span', { class: `pill ${memoryStatusClass(summary.status)}`, text: memoryStatusLabel(summary.status) }),
                ' ',
                h('span', { text: formatDateTime(summary.time || summary.startTime) })
              )
            )
          )
        );
      }
      nodes.push(h('div', { class: 'card memory-detail-card' }, section));
    }

    if (recentSessions.length) {
      const rows = h('div', { class: 'memory-table-scroll' });
      rows.append(
        h(
          'div',
          { class: 'memory-row head' },
          h('span', { text: tr('memory.colTime') }),
          h('span', { text: tr('memory.colSession') }),
          h('span', { text: tr('memory.colResult') }),
          h('span', { text: tr('memory.colDuration') }),
          h('span', { class: 'memory-actions-cell', text: tr('memory.colActions') })
        )
      );
      for (const item of recentSessions) {
        rows.append(buildMemorySessionRow(item, projectKey, detail.cwd));
      }
      const section = h('div', { class: 'memory-section' }, h('h3', { text: tr('memory.recentSessions') }));
      nodes.push(h('div', { class: 'card memory-detail-card' }, section, h('div', { class: 'card memory-table-card' }, rows)));
    }

    if (!knownFailures.length && !frequentCommands.length && !recentSummaries.length && !recentSessions.length) {
      nodes.push(memoryEmptyBox('memory', tr('memory.emptyNoStored')));
    }
    return nodes;
  }

  async function exportMemory(projectKey, format) {
    try {
      const result = await api.exportProjectMemory(projectKey, format);
      if (result && result.filePath) {
        showToast(tr('status.exported', { path: result.filePath }), 'ok');
        try {
          await api.openPath(result.filePath);
        } catch {
          /* exported even if the system cannot open it */
        }
      }
    } catch (error) {
      showToast(tr('status.exportFailed', { error: errorText(error) }), 'bad');
    }
  }

  function cleanupRawLogsFromMemory() {
    const cancelBtn = h('button', { type: 'button', class: 'outline', on: { click: () => closeModal('cancel') } }, tr('common.cancel'));
    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: 'primary',
        on: {
          click: async () => {
            confirmBtn.disabled = true;
            try {
              const result = await api.cleanupRawLogs();
              closeModal('cleaned');
              const count = result && Number.isFinite(Number(result.deletedLogs)) ? Number(result.deletedLogs) : 0;
              showToast(tr('status.cleanedLogs', { count }), 'ok');
              if (state.memory.mode === 'project') loadMemoryDetail(state.memory.detailKey, { silent: true });
            } catch (error) {
              confirmBtn.disabled = false;
              showToast(tr('status.cleanupFailed', { error: errorText(error) }), 'bad');
            }
          }
        }
      },
      svgIcon('trash'),
      h('span', { text: tr('memory.cleanupLogs') })
    );
    openModal({
      title: tr('memory.cleanupLogs'),
      size: 'small',
      content: h(
        'div',
        { class: 'form-stack' },
        h('div', { class: 'notice info' }, svgIcon('info'), h('span', { text: tr('memory.cleanupHint') }))
      ),
      footer: [cancelBtn, confirmBtn],
      initialFocus: cancelBtn
    });
  }

  function confirmDeleteProject(detail) {
    const cancelBtn = h('button', { type: 'button', class: 'outline', on: { click: () => closeModal('cancel') } }, tr('common.cancel'));
    const radioName = uid('delete-mode');
    const keepRadio = h('input', { type: 'radio', name: radioName, value: 'keep', checked: true });
    const withRadio = h('input', { type: 'radio', name: radioName, value: 'with' });
    const warn = h('div', { class: 'notice warn', hidden: true }, svgIcon('alert'), h('span', { text: tr('memory.deleteWithSessionFilesWarn') }));
    const errorEl = h('div', { class: 'field-error', hidden: true });
    const update = () => {
      warn.hidden = !withRadio.checked;
    };
    keepRadio.addEventListener('change', update);
    withRadio.addEventListener('change', update);
    const projectKey = detail.projectKey || state.memory.detailKey;
    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: 'danger-fill',
        on: {
          click: async () => {
            confirmBtn.disabled = true;
            errorEl.hidden = true;
            try {
              await api.deleteProjectMemory(projectKey, withRadio.checked === true);
              closeModal('deleted');
              showToast(tr('memory.deleted'), 'ok');
              state.memory.detail = null;
              state.memory.detailKey = null;
              state.memory.mode = 'history';
              state.memory.historyProjects = null;
              renderMemoryView();
              loadMemoryHistory();
            } catch (error) {
              confirmBtn.disabled = false;
              errorEl.textContent = tr('status.deleteFailed', { error: errorText(error) });
              errorEl.hidden = false;
            }
          }
        }
      },
      svgIcon('trash'),
      h('span', { text: tr('memory.confirmDelete') })
    );
    const content = h(
      'div',
      { class: 'form-stack' },
      h('p', { class: 'summary-headline', text: tr('memory.deleteProjectBody', { cwd: detail.cwd }) }),
      h('label', { class: 'check-row' }, keepRadio, h('span', { text: tr('memory.deleteKeepSessionFiles') })),
      h('label', { class: 'check-row' }, withRadio, h('span', { text: tr('memory.deleteWithSessionFiles') })),
      warn,
      errorEl
    );
    openModal({
      title: tr('memory.deleteProjectTitle'),
      size: 'small',
      content,
      footer: [cancelBtn, confirmBtn],
      initialFocus: cancelBtn
    });
  }

  async function restartFromMemory(projectKey, item) {
    if (!projectKey || !item || !item.id) {
      showToast(tr('memory.restartUnavailable'), 'bad');
      return;
    }
    let result = null;
    try {
      result = await api.getMemoryLaunchConfig({ projectKey, sessionId: item.id });
    } catch (error) {
      result = { ok: false, error };
    }
    if (!result || result.ok !== true || !result.data) {
      const error = result && result.error;
      const raw = rawErrorText(error);
      if (
        /Project memory was not found|Session was not found in this project|projectKey and sessionId are required/i.test(raw) ||
        !raw
      ) {
        showToast(tr('memory.restartUnavailable'), 'bad');
      } else {
        showToast(errorText(error), 'bad');
      }
      return;
    }
    const data = result.data;
    const cleanTitle = stripCwdSuffix(data.title || '') || (data.title || '');
    if (data.source === 'legacy' || data.requiresReview === true) {
      openSessionDialog({
        mode: 'restart',
        title: tr('memory.restartTitle'),
        restartNote: true,
        source: 'memory',
        cwdSource: 'memory',
        legacy: {
          commandLine: data.commandLine || '',
          cwd: data.cwd || '',
          name: cleanTitle,
          memoryEnabled: true,
          cwdExists: data.cwdExists !== false
        }
      });
      return;
    }
    openSessionDialog({
      mode: 'restart',
      title: tr('memory.restartTitle'),
      restartNote: true,
      source: 'memory',
      cwdSource: 'memory',
      config: {
        structured: true,
        command: data.command || '',
        args: Array.isArray(data.args) ? data.args.slice() : [],
        cwd: data.cwd || '',
        name: cleanTitle,
        memoryEnabled: true,
        cwdExists: data.cwdExists !== false
      }
    });
  }

  async function onMemoryViewShown() {
    const mem = state.memory;
    if (mem.mode === 'history') {
      renderChrome();
      loadMemoryHistory();
      return;
    }
    if (mem.mode === 'project') {
      renderChrome();
      if (!mem.detail && mem.detailKey) loadMemoryDetail(mem.detailKey);
      else renderMemoryView();
      return;
    }
    const active = getActiveSession();
    const cwd = active ? active.cwd : '';
    if (cwd !== mem.currentCwd) {
      mem.currentCwd = cwd;
      mem.filters = { query: '', status: 'all' };
      mem.current = null;
      mem.currentError = '';
      mem.currentRefs = null;
    }
    renderChrome();
    loadMemoryCurrent();
  }

  function goMemoryCurrent() {
    const mem = state.memory;
    if (mem.mode === 'current') {
      loadMemoryCurrent();
      return;
    }
    saveMemoryScroll();
    mem.mode = 'current';
    mem.focusAfterRender = null;
    renderMemoryView();
    const active = getActiveSession();
    const cwd = active ? active.cwd : '';
    if (cwd !== mem.currentCwd) {
      mem.currentCwd = cwd;
      mem.filters = { query: '', status: 'all' };
      mem.current = null;
      mem.currentError = '';
      mem.currentRefs = null;
    }
    loadMemoryCurrent();
  }

  function goMemoryHistory() {
    const mem = state.memory;
    if (mem.mode === 'history') {
      loadMemoryHistory();
      return;
    }
    saveMemoryScroll();
    mem.mode = 'history';
    mem.detailKey = null;
    mem.detail = null;
    mem.detailError = '';
    renderMemoryView();
    loadMemoryHistory();
  }

  function openProjectDetail(projectKey) {
    const mem = state.memory;
    if (!projectKey) return;
    saveMemoryScroll();
    mem.mode = 'project';
    mem.detailKey = projectKey;
    mem.detail = null;
    mem.detailError = '';
    mem.detailLoading = false;
    renderMemoryView();
    loadMemoryDetail(projectKey);
  }

  function backToHistoryFromDetail() {
    const mem = state.memory;
    mem.mode = 'history';
    mem.detailKey = null;
    mem.detail = null;
    mem.detailError = '';
    renderMemoryView();
    if (!Array.isArray(mem.historyProjects)) loadMemoryHistory();
  }

  function handleMemoryUpdated(payload) {
    loadRecentProjects();
    if (state.view !== 'memory') return;
    const mem = state.memory;
    if (mem.mode === 'current') {
      const active = getActiveSession();
      const cwd = active ? active.cwd : '';
      if (!payload || !payload.cwd || normalizedPathCompare(payload.cwd, cwd)) {
        loadMemoryCurrent({ silent: true });
      }
      return;
    }
    if (mem.mode === 'history') {
      if (mem.refreshTimer) clearTimeout(mem.refreshTimer);
      mem.refreshTimer = setTimeout(() => {
        mem.refreshTimer = null;
        if (state.view === 'memory' && state.memory.mode === 'history') loadMemoryHistory({ silent: true });
      }, 350);
      return;
    }
    if (mem.mode === 'project') {
      const detailCwd = mem.detail ? mem.detail.cwd : '';
      if (!payload || !payload.cwd || !detailCwd || normalizedPathCompare(payload.cwd, detailCwd)) {
        if (mem.refreshTimer) clearTimeout(mem.refreshTimer);
        mem.refreshTimer = setTimeout(() => {
          mem.refreshTimer = null;
          if (state.view === 'memory' && state.memory.mode === 'project') loadMemoryDetail(state.memory.detailKey, { silent: true });
        }, 350);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Settings dialog                                                     */
  /* ------------------------------------------------------------------ */

  function presetsToText(presets) {
    return (Array.isArray(presets) ? presets : [])
      .map((preset) => {
        const cmdline = commandLineFromConfig({ structured: true, command: preset.command, args: preset.args || [] });
        return `${preset.name || preset.command} | ${cmdline}`;
      })
      .join('\n');
  }

  function parsePresetsText(text) {
    const presets = [];
    for (const line of String(text || '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let name = '';
      let rest = trimmed;
      const pipe = trimmed.indexOf('|');
      if (pipe >= 0) {
        name = trimmed.slice(0, pipe).trim();
        rest = trimmed.slice(pipe + 1).trim();
      }
      const tokens = splitArgs(rest);
      if (!tokens.length) continue;
      const command = tokens[0];
      const args = tokens.slice(1);
      if (!command) continue;
      if (!name) name = command.split(/[\\/]/).pop() || command;
      presets.push({ name, command, args });
    }
    return presets;
  }

  function openSettingsDialog() {
    const fieldId = (name) => uid(`settings-${name}`);
    const languageSelect = h(
      'select',
      { value: state.languagePref },
      h('option', { value: 'auto', selected: state.languagePref === 'auto', text: tr('settings.languageAuto') }),
      h('option', { value: 'zh', selected: state.languagePref === 'zh', text: tr('settings.languageZh') }),
      h('option', { value: 'en', selected: state.languagePref === 'en', text: tr('settings.languageEn') })
    );
    const themeSelect = h(
      'select',
      { value: state.themePref },
      h('option', { value: 'auto', selected: state.themePref === 'auto', text: tr('settings.appearanceAuto') }),
      h('option', { value: 'light', selected: state.themePref === 'light', text: tr('settings.appearanceLight') }),
      h('option', { value: 'dark', selected: state.themePref === 'dark', text: tr('settings.appearanceDark') })
    );
    const cwdInput = h('input', {
      type: 'text',
      value: state.defaultCwd || '',
      placeholder: tr('dialog.cwdPlaceholder'),
      attrs: { 'aria-label': tr('settings.defaultCwd'), spellcheck: 'false' }
    });
    const cwdBrowse = h(
      'button',
      {
        type: 'button',
        class: 'outline',
        on: {
          click: async () => {
            const picked = await browseDirectory();
            if (picked) cwdInput.value = picked;
          }
        }
      },
      svgIcon('folder'),
      h('span', { text: tr('common.browse') })
    );
    const presetsInput = h('textarea', {
      rows: 5,
      value: presetsToText(state.presets),
      placeholder: tr('settings.presetsHint'),
      attrs: { 'aria-label': tr('settings.presets'), spellcheck: 'false' },
      on: { keydown: (event) => { if (event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); insertTab(presetsInput); } } }
    });
    const rawLogsCheckbox = h('input', { type: 'checkbox', checked: state.memoryCfg.rawLogsEnabled !== false });
    const maxLogMb = h('input', {
      type: 'number',
      min: '1',
      step: '1',
      value: String(Math.max(1, Math.round((state.memoryCfg.maxLogBytes || 20 * 1024 * 1024) / (1024 * 1024)))),
      attrs: { inputmode: 'numeric' }
    });
    const retentionInput = h('input', {
      type: 'number',
      min: '1',
      step: '1',
      value: String(state.memoryCfg.rawLogRetentionDays || 30),
      attrs: { inputmode: 'numeric' }
    });
    const failedRetentionInput = h('input', {
      type: 'number',
      min: '1',
      step: '1',
      value: String(state.memoryCfg.failedRawLogRetentionDays || 60),
      attrs: { inputmode: 'numeric' }
    });
    const rawLogsHint = h('div', { class: 'notice info' }, svgIcon('info'), h('span', { text: tr('settings.rawLogsHint') }));
    const updateRawLogFields = () => {
      const enabled = rawLogsCheckbox.checked;
      maxLogMb.disabled = !enabled;
      retentionInput.disabled = !enabled;
      failedRetentionInput.disabled = !enabled;
    };
    rawLogsCheckbox.addEventListener('change', updateRawLogFields);
    updateRawLogFields();
    const errorEl = h('div', { class: 'notice bad', hidden: true });

    const mkField = (labelText, control) => h('label', { class: 'field' }, h('span', { class: 'field-label', text: labelText }), control);
    const mkDivField = (labelText, control) => h('div', { class: 'field' }, h('span', { class: 'field-label', text: labelText }), control);

    const languageField = mkField(tr('settings.language'), languageSelect);
    const themeField = mkField(tr('settings.appearance'), themeSelect);
    const cwdField = mkDivField(
      tr('settings.defaultCwd'),
      h('div', { class: 'input-with-btn' }, cwdInput, cwdBrowse)
    );
    const presetsField = mkDivField(
      tr('settings.presets'),
      h('div', {}, h('div', { class: 'field-hint', text: tr('settings.presetsHint') }), presetsInput)
    );
    const rawLogsRow = h('div', { class: 'field' }, h('label', { class: 'check-row' }, rawLogsCheckbox, h('span', { text: tr('settings.rawLogs') })));
    const numberFields = h(
      'div',
      { class: 'form-row three' },
      mkField(tr('settings.maxLogMb'), maxLogMb),
      mkField(tr('settings.retentionDays'), retentionInput),
      mkField(tr('settings.failedRetentionDays'), failedRetentionInput)
    );

    languageSelect.setAttribute('aria-label', tr('settings.language'));
    themeSelect.setAttribute('aria-label', tr('settings.appearance'));
    maxLogMb.setAttribute('aria-label', tr('settings.maxLogMb'));
    retentionInput.setAttribute('aria-label', tr('settings.retentionDays'));
    failedRetentionInput.setAttribute('aria-label', tr('settings.failedRetentionDays'));

    const form = h(
      'form',
      { class: 'form-stack', attrs: { novalidate: '' }, on: { submit: (event) => { event.preventDefault(); save(); } } },
      h('div', { class: 'form-row two' }, languageField, themeField),
      cwdField,
      presetsField,
      h('div', { class: 'form-stack' }, rawLogsRow, rawLogsHint, numberFields),
      errorEl
    );

    const cancelBtn = h('button', { type: 'button', class: 'outline', on: { click: () => closeModal('cancel') } }, tr('settings.cancel'));
    const saveBtn = h('button', { type: 'button', class: 'primary' }, svgIcon('check'), h('span', { text: tr('settings.save') }));

    async function save() {
      if (saveBtn.disabled) return;
      const rawEnabled = rawLogsCheckbox.checked;
      const maxMbValue = Number(maxLogMb.value);
      const retentionValue = Number(retentionInput.value);
      const failedRetentionValue = Number(failedRetentionInput.value);
      if (rawEnabled) {
        if (!Number.isFinite(maxMbValue) || maxMbValue <= 0 || !Number.isFinite(retentionValue) || retentionValue <= 0 || !Number.isFinite(failedRetentionValue) || failedRetentionValue <= 0) {
          errorEl.textContent = tr('error.validation');
          errorEl.hidden = false;
          return;
        }
      }
      errorEl.hidden = true;
      saveBtn.disabled = true;
      const payload = {
        language: languageSelect.value,
        theme: themeSelect.value,
        defaultCwd: cwdInput.value.trim(),
        presets: parsePresetsText(presetsInput.value),
        memory: {
          rawLogsEnabled: rawEnabled,
          maxLogBytes: rawEnabled ? Math.round(maxMbValue * 1024 * 1024) : state.memoryCfg.maxLogBytes,
          rawLogRetentionDays: rawEnabled ? Math.round(retentionValue) : state.memoryCfg.rawLogRetentionDays,
          failedRawLogRetentionDays: rawEnabled ? Math.round(failedRetentionValue) : state.memoryCfg.failedRawLogRetentionDays
        }
      };
      try {
        const saved = await api.saveConfig(payload);
        closeModal('saved');
        applyConfig(saved && typeof saved === 'object' ? saved : { ...state.config, ...payload });
        refreshLocalizedUI();
        showToast(tr('settings.saved'), 'ok');
      } catch (error) {
        saveBtn.disabled = false;
        errorEl.textContent = tr('settings.failed', { error: errorText(error) });
        errorEl.hidden = false;
      }
    }

    saveBtn.addEventListener('click', save);

    openModal({
      title: tr('settings.title'),
      size: 'wide',
      content: form,
      footer: [cancelBtn, saveBtn],
      initialFocus: languageSelect
    });
  }

  function insertTab(textarea) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;
    textarea.value = `${value.slice(0, start)}  ${value.slice(end)}`;
    textarea.selectionStart = textarea.selectionEnd = start + 2;
  }

  /* ------------------------------------------------------------------ */
  /* Global bindings & init                                              */
  /* ------------------------------------------------------------------ */

  function bindGlobalEvents() {
    const nav = byId('view-nav');
    if (nav) {
      nav.addEventListener('click', (event) => {
        const btn = event.target.closest('button[data-view]');
        if (!btn) return;
        setActiveView(btn.dataset.view);
      });
    }
    const langBtn = byId('language-button');
    if (langBtn) langBtn.addEventListener('click', (event) => { event.stopPropagation(); openLanguagePopover(langBtn); });
    const themeBtn = byId('theme-toggle-button');
    if (themeBtn) themeBtn.addEventListener('click', (event) => { event.stopPropagation(); openThemePopover(themeBtn); });
    const settingsBtn = byId('settings-button');
    if (settingsBtn) settingsBtn.addEventListener('click', () => openSettingsDialog());

    window.addEventListener('resize', () => {
      scheduleFit();
    });
    if (themeMedia) {
      const onThemeChange = () => {
        if (state.themePref === 'auto') {
          applyTheme('auto');
          refreshLocalizedUI();
        }
      };
      if (typeof themeMedia.addEventListener === 'function') themeMedia.addEventListener('change', onThemeChange);
      else if (typeof themeMedia.addListener === 'function') themeMedia.addListener(onThemeChange);
    }
  }

  function bindIpc() {
    if (api.onTerminalData) api.onTerminalData(handleTerminalData);
    if (api.onTerminalExit) api.onTerminalExit(handleTerminalExit);
    if (api.onMemoryUpdated) api.onMemoryUpdated(handleMemoryUpdated);
  }

  function exposeUi() {
    window.cliDeckUI = {
      tr,
      h,
      icon: svgIcon,
      iconButton,
      button,
      errorText,
      rawErrorText,
      showToast,
      setStatus,
      copyText,
      openPathSafely,
      browseDirectory,
      openModal,
      closeModal,
      openPopover,
      closePopover,
      openSessionDialog,
      openNewTerminalSessionDialog,
      resolveLaunchContext,
      agentProbeState,
      refreshAgentProbes,
      getAgentProbeState: () => ({
        status: state.agentProbes.status,
        list: state.agentProbes.list.slice(),
        error: state.agentProbes.error,
        updatedAt: state.agentProbes.updatedAt
      }),
      onAgentProbesChange: (listener) => {
        if (typeof listener !== 'function') return () => {};
        state.agentProbeListeners.add(listener);
        try {
          listener({
            status: state.agentProbes.status,
            list: state.agentProbes.list.slice(),
            error: state.agentProbes.error,
            updatedAt: state.agentProbes.updatedAt
          });
        } catch (error) {
          console.error(error);
        }
        return () => state.agentProbeListeners.delete(listener);
      },
      getRecentProjects: () => state.recentProjects.list.slice(),
      refreshRecentProjects: () => loadRecentProjects(),
      getTerminalDraft: () => state.terminalDraft,
      updateTerminalHome,
      renderChrome,
      refreshLocalizedUI,
      setActiveView,
      getActiveSession,
      getState: () => state,
      formatClock,
      formatShortTime,
      formatDateTime,
      formatDurationMs,
      formatDurationBetween,
      splitArgs,
      commandLineFromParts,
      agentLabel,
      detectAgent,
      folderName
    };
  }

  async function init() {
    exposeUi();
    bindIpc();
    bindGlobalEvents();
    let config = null;
    try {
      config = await api.getConfig();
    } catch (error) {
      showToast(errorText(error), 'bad');
    }
    applyConfig(config || { language: 'auto', theme: 'auto', presets: [], defaultCwd: '', memory: { rawLogsEnabled: true } });
    if (i18n.onChange) {
      i18n.onChange(() => {
        refreshLocalizedUI();
      });
    }
    updateThemeButton();
    updateLanguageButton();
    renderTerminals();
    state.memory.currentCwd = undefined;
    renderChrome();
    renderMemoryView();
    setActiveView('terminals', { skipRender: true });
    renderChrome();
    if (window.CliDeckWorkflow && typeof window.CliDeckWorkflow.init === 'function') {
      try {
        window.CliDeckWorkflow.init({ ui: window.cliDeckUI, api });
      } catch (error) {
        console.error(error);
        showToast(tr('status.workflowInitFailed', { error: errorText(error) }), 'bad');
      }
    }
    refreshAgentProbes();
    loadRecentProjects();
    renderChrome();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();