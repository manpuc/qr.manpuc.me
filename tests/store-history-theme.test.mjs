import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { store, defaultState } from '../src/scripts/store.ts';
import {
  getHistory,
  saveToHistory,
  deleteHistoryItem,
  loadHistoryItem,
} from '../src/scripts/history.ts';
import { applyResolvedTheme, initTheme } from '../src/scripts/theme.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

function createThrowingStorage() {
  return {
    getItem: () => { throw new Error('Storage disabled'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('Storage disabled'); },
    clear: () => { throw new Error('Storage disabled'); },
  };
}

function setupGlobals({ pathname = '/ja/', search = '', hash = '', htmlLang = 'ja', prefersDark = false } = {}) {
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  const events = [];
  const classes = new Set();
  const attrs = new Map();
  let metaThemeContent = '#ffffff';
  const mediaListeners = [];

  const win = {
    location: { pathname, search, hash },
    history: {
      replaceState(_d, _t, url) {
        if (typeof url === 'string') {
          const parsed = new URL(url, 'https://qr.manpuc.me');
          win.location.pathname = parsed.pathname;
          win.location.search = parsed.search;
          win.location.hash = parsed.hash;
        }
      },
    },
    dispatchEvent(evt) {
      events.push(evt.type);
      return true;
    },
    matchMedia() {
      return {
        get matches() { return prefersDark; },
        addEventListener(_type, cb) { mediaListeners.push(cb); },
      };
    },
  };

  const doc = {
    documentElement: {
      lang: htmlLang,
      classList: {
        toggle(cls, force) {
          if (force) classes.add(cls);
          else classes.delete(cls);
        },
        contains(cls) { return classes.has(cls); },
      },
      setAttribute(k, v) { attrs.set(k, v); },
      getAttribute(k) { return attrs.get(k) ?? null; },
    },
    querySelector(sel) {
      if (sel === 'meta[name="theme-color"]') {
        return {
          setAttribute(_k, v) { metaThemeContent = v; },
          getAttribute() { return metaThemeContent; },
        };
      }
      return null;
    },
  };

  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorage, configurable: true, writable: true });
  store.state = { ...defaultState };

  return {
    win,
    doc,
    localStorage,
    sessionStorage,
    events,
    classes,
    attrs,
    getMetaTheme: () => metaThemeContent,
    setPrefersDark: (v) => {
      prefersDark = v;
      mediaListeners.forEach((cb) => cb());
    },
  };
}

describe('store', () => {
  beforeEach(() => {
    setupGlobals();
  });

  afterEach(() => {
    store.state = { ...defaultState };
  });

  it('removes legacy localStorage draft, migrates legacy margin/qrRadius, and loads theme', () => {
    const { localStorage, sessionStorage } = setupGlobals({ pathname: '/zh/' });
    localStorage.setItem('qr_maker_state_v2', '{"data":"legacy"}');
    localStorage.setItem('manpuc-theme', 'dark');
    sessionStorage.setItem('qr_maker_state_v2', JSON.stringify({ data: 'saved', margin: 40, qrRadius: 150 }));

    store.load();

    assert.equal(localStorage.getItem('qr_maker_state_v2'), null);
    assert.equal(store.state.data, 'saved');
    assert.equal(store.state.margin, 5);
    assert.equal(store.state.qrRadius, 10);
    assert.equal(store.state.theme, 'dark');
    assert.equal(store.state.language, 'zh');
  });

  it('falls back to document.documentElement.lang when path has no locale prefix', () => {
    setupGlobals({ pathname: '/custom', htmlLang: 'es' });
    store.load();
    assert.equal(store.state.language, 'es');
  });

  it('still detects language from URL when sessionStorage is corrupted or throws', () => {
    const origError = console.error;
    console.error = () => {};
    try {
      const env1 = setupGlobals({ pathname: '/en/' });
      env1.sessionStorage.setItem('qr_maker_state_v2', '{bad-json');
      store.load();
      assert.equal(store.state.language, 'en');

      const env2 = setupGlobals({ pathname: '/zh/' });
      env2.sessionStorage.setItem('qr_maker_state_v2', 'null');
      store.load();
      assert.equal(store.state.language, 'zh');

      const env3 = setupGlobals({ pathname: '/es/' });
      env3.sessionStorage.setItem('qr_maker_state_v2', '[1,2,3]');
      store.load();
      assert.equal(store.state.language, 'es');

      setupGlobals({ pathname: '/en/' });
      Object.defineProperty(globalThis, 'sessionStorage', { value: createThrowingStorage(), configurable: true, writable: true });
      Object.defineProperty(globalThis, 'localStorage', { value: createThrowingStorage(), configurable: true, writable: true });
      store.load();
      assert.equal(store.state.language, 'en');
      assert.equal(store.state.theme, 'auto');
    } finally {
      console.error = origError;
    }
  });

  it('handles update, replaceFromUrl, resetDesign, subscribe, and clearStaleShareUrl', () => {
    const { win } = setupGlobals({ pathname: '/en/', search: '?q=abc', hash: '#q=xyz' });
    const seen = [];
    const unsubscribe = store.subscribe((s) => seen.push(s.data));
    assert.deepEqual(seen, [defaultState.data]);

    store.update({ data: 'https://example.com', fgColor: '#111111' });
    assert.equal(win.location.search, '');
    assert.equal(win.location.hash, '');
    assert.equal(seen.at(-1), 'https://example.com');

    store.state.theme = 'dark';
    store.state.language = 'en';
    store.resetDesign();
    assert.equal(store.state.data, 'https://example.com');
    assert.equal(store.state.fgColor, defaultState.fgColor);
    assert.equal(store.state.theme, 'dark');
    assert.equal(store.state.language, 'en');

    store.replaceFromUrl({ data: 'from-url', dotStyle: 'dots' });
    assert.equal(store.state.data, 'from-url');
    assert.equal(store.state.dotStyle, 'dots');
    assert.equal(store.state.theme, 'dark');
    assert.equal(store.state.language, 'en');

    unsubscribe();
    const countBefore = seen.length;
    store.update({ data: 'after-unsub' });
    assert.equal(seen.length, countBefore);
  });
});

describe('history', () => {
  it('saves, deduplicates by visual fingerprint, enforces max 30, deletes, and loads', () => {
    const { events } = setupGlobals();

    saveToHistory({ ...defaultState, data: 'A', size: 256, emojiMode: 'none', emojiText: '😀' }, '<svg>1</svg>');
    // Same visual fingerprint (different size and ignored emojiText when emojiMode is none)
    saveToHistory({ ...defaultState, data: 'A', size: 512, emojiMode: 'none', emojiText: '🚀' }, '<svg>2</svg>');
    let items = getHistory();
    assert.equal(items.length, 1);
    assert.equal(items[0].svg, '<svg>2</svg>');
    assert.equal(items[0].state.size, 512);
    assert.equal(events.filter((e) => e === 'qr-history-updated').length, 2);

    // Load back into store
    store.state.data = 'changed';
    loadHistoryItem(items[0].id);
    assert.equal(store.state.data, 'A');

    // Delete item
    deleteHistoryItem(items[0].id);
    assert.equal(getHistory().length, 0);

    // Enforce MAX_HISTORY = 30
    for (let i = 0; i < 35; i++) {
      saveToHistory({ ...defaultState, data: `item-${i}` }, `<svg>${i}</svg>`);
    }
    items = getHistory();
    assert.equal(items.length, 30);
    assert.equal(items[0].state.data, 'item-34');
  });

  it('returns empty array for corrupted or non-array history JSON without crashing', () => {
    const origError = console.error;
    console.error = () => {};
    try {
      const { localStorage } = setupGlobals();
      for (const bad of ['{broken', '{}', 'null', '123', '"str"']) {
        localStorage.setItem('qr_maker_history_v1', bad);
        assert.deepEqual(getHistory(), []);
      }

      // Filters out invalid entries inside an array
      localStorage.setItem('qr_maker_history_v1', JSON.stringify([null, { id: 1, state: {} }, { id: 'ok', date: 1, state: { data: 'x' }, svg: '' }]));
      const items = getHistory();
      assert.equal(items.length, 1);
      assert.equal(items[0].id, 'ok');
    } finally {
      console.error = origError;
    }
  });

  it('does not throw when localStorage.setItem throws QuotaExceededError', () => {
    const origError = console.error;
    console.error = () => {};
    try {
      setupGlobals();
      const throwing = createThrowingStorage();
      Object.defineProperty(globalThis, 'localStorage', { value: throwing, configurable: true, writable: true });
      assert.doesNotThrow(() => saveToHistory({ ...defaultState, data: 'quota' }, '<svg/>'));
      assert.doesNotThrow(() => deleteHistoryItem('missing'));
    } finally {
      console.error = origError;
    }
  });

  it('assigns unique IDs for consecutive saves within the same millisecond and deletes only the target item', () => {
    setupGlobals();
    const origDateNow = Date.now;
    Date.now = () => 1700000000000;
    try {
      saveToHistory({ ...defaultState, data: 'first' }, '<svg>1</svg>');
      saveToHistory({ ...defaultState, data: 'second' }, '<svg>2</svg>');
      const items = getHistory();
      assert.equal(items.length, 2);
      assert.notEqual(items[0].id, items[1].id);
      assert.equal(items[0].date, 1700000000000);
      assert.equal(items[1].date, 1700000000000);

      deleteHistoryItem(items[0].id);
      const remaining = getHistory();
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].id, items[1].id);
      assert.equal(remaining[0].state.data, 'first');
    } finally {
      Date.now = origDateNow;
    }
  });

  it('leaves store state unchanged when loading a non-existent history item', () => {
    setupGlobals();
    saveToHistory({ ...defaultState, data: 'existing' }, '<svg>1</svg>');
    store.state = { ...defaultState, data: 'current', fgColor: '#123456' };
    const snapshot = { ...store.state };

    assert.doesNotThrow(() => loadHistoryItem('non-existent-id'));
    assert.deepEqual(store.state, snapshot);
  });
});

describe('theme', () => {
  it('applies light, dark, and system themes and updates meta theme-color', () => {
    const env = setupGlobals({ prefersDark: true });

    applyResolvedTheme('light');
    assert.equal(env.classes.has('dark'), false);
    assert.equal(env.attrs.get('data-theme'), 'light');
    assert.equal(env.getMetaTheme(), '#ffffff');
    assert.equal(store.state.theme, 'light');

    applyResolvedTheme('dark');
    assert.equal(env.classes.has('dark'), true);
    assert.equal(env.attrs.get('data-theme'), 'dark');
    assert.equal(env.getMetaTheme(), '#000000');
    assert.equal(store.state.theme, 'dark');

    applyResolvedTheme('system');
    assert.equal(env.classes.has('dark'), true);
    assert.equal(env.attrs.get('data-theme'), 'dark');
    assert.equal(env.getMetaTheme(), '#000000');
    assert.equal(store.state.theme, 'auto');
  });

  it('migrates legacy qr_maker_theme and follows matchMedia changes in system mode', () => {
    const env = setupGlobals({ prefersDark: false });
    env.localStorage.setItem('qr_maker_theme', 'dark');

    initTheme();
    assert.equal(env.localStorage.getItem('manpuc-theme'), 'dark');
    assert.equal(env.localStorage.getItem('qr_maker_theme'), null);
    assert.equal(env.attrs.get('data-theme'), 'dark');

    // Switch to system mode and verify media query listener updates theme
    env.localStorage.setItem('manpuc-theme', 'system');
    env.setPrefersDark(false);
    assert.equal(env.attrs.get('data-theme'), 'light');
    env.setPrefersDark(true);
    assert.equal(env.attrs.get('data-theme'), 'dark');
  });

  it('handles localStorage exceptions without throwing', () => {
    setupGlobals({ prefersDark: true });
    Object.defineProperty(globalThis, 'localStorage', { value: createThrowingStorage(), configurable: true, writable: true });
    assert.doesNotThrow(() => initTheme());
    assert.doesNotThrow(() => applyResolvedTheme());
    assert.equal(store.state.theme, 'auto');
  });
});
