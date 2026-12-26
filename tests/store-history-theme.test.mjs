import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

let replaceStateCalls = [];
let dispatchedEvents = [];
let mediaDark = false;
let mediaListeners = [];
let metaThemeContent = '#ffffff';
let htmlClasses = new Set();
let htmlAttrs = new Map();

globalThis.localStorage = createMemoryStorage();
globalThis.sessionStorage = createMemoryStorage();
globalThis.document = {
  documentElement: {
    lang: 'ja',
    classList: {
      add: (c) => htmlClasses.add(c),
      remove: (c) => htmlClasses.delete(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (htmlClasses.has(c)) { htmlClasses.delete(c); return false; }
          htmlClasses.add(c); return true;
        }
        if (force) htmlClasses.add(c); else htmlClasses.delete(c);
        return Boolean(force);
      },
      contains: (c) => htmlClasses.has(c),
    },
    setAttribute: (k, v) => htmlAttrs.set(k, v),
    getAttribute: (k) => htmlAttrs.get(k) ?? null,
  },
  querySelector: (sel) => {
    if (sel === 'meta[name="theme-color"]') {
      return { setAttribute: (k, v) => { if (k === 'content') metaThemeContent = v; } };
    }
    return null;
  },
};

globalThis.window = {
  location: { href: 'https://qr.manpuc.me/ja/', pathname: '/ja/', search: '', hash: '' },
  history: {
    replaceState: (...args) => { replaceStateCalls.push(args); },
  },
  dispatchEvent: (event) => {
    dispatchedEvents.push(event.type);
    return true;
  },
  matchMedia: () => ({
    get matches() { return mediaDark; },
    addEventListener: (_type, cb) => { mediaListeners.push(cb); },
  }),
};

const { store, defaultState } = await import('../src/scripts/store.ts');
const {
  getHistory,
  saveToHistory,
  deleteHistoryItem,
  loadHistoryItem,
} = await import('../src/scripts/history.ts');
const { applyResolvedTheme, initTheme } = await import('../src/scripts/theme.ts');

beforeEach(() => {
  globalThis.localStorage.clear();
  globalThis.sessionStorage.clear();
  replaceStateCalls = [];
  dispatchedEvents = [];
  mediaDark = false;
  mediaListeners = [];
  metaThemeContent = '#ffffff';
  htmlClasses = new Set();
  htmlAttrs = new Map();
  globalThis.document.documentElement.lang = 'ja';
  globalThis.window.location = {
    href: 'https://qr.manpuc.me/ja/',
    pathname: '/ja/',
    search: '',
    hash: '',
  };
  store.state = { ...defaultState };
});

describe('store', () => {
  it('removes legacy localStorage draft, restores sessionStorage, and migrates legacy px values', () => {
    globalThis.localStorage.setItem('qr_maker_state_v2', JSON.stringify({ data: 'stale' }));
    globalThis.sessionStorage.setItem(
      'qr_maker_state_v2',
      JSON.stringify({ data: 'saved', margin: 40, qrRadius: 150, size: 512 })
    );
    globalThis.localStorage.setItem('manpuc-theme', 'dark');

    store.load();

    assert.equal(globalThis.localStorage.getItem('qr_maker_state_v2'), null);
    assert.equal(store.state.data, 'saved');
    assert.equal(store.state.margin, 5);
    assert.equal(store.state.qrRadius, 10);
    assert.equal(store.state.size, 512);
    assert.equal(store.state.theme, 'dark');
  });

  it('determines language priority: URL path > html lang > default ja', () => {
    globalThis.document.documentElement.lang = 'en';
    globalThis.window.location.pathname = '/zh/';
    store.load();
    assert.equal(store.state.language, 'zh');

    globalThis.window.location.pathname = '/';
    globalThis.document.documentElement.lang = 'es';
    store.load();
    assert.equal(store.state.language, 'es');

    globalThis.document.documentElement.lang = 'fr';
    store.load();
    assert.equal(store.state.language, 'ja');
  });

  it('saves state, clears stale share URLs, and respects noNotify flag on update()', () => {
    let calls = 0;
    const unsub = store.subscribe(() => { calls++; });
    assert.equal(calls, 1);

    globalThis.window.location = {
      href: 'https://qr.manpuc.me/en/?q=abc',
      pathname: '/en/',
      search: '?q=abc',
      hash: '',
    };
    store.update({ data: 'silent', language: 'en' }, true);
    assert.equal(calls, 1);
    assert.equal(JSON.parse(globalThis.sessionStorage.getItem('qr_maker_state_v2')).data, 'silent');
    assert.equal(globalThis.localStorage.getItem('qr_maker_lang'), 'en');
    assert.equal(replaceStateCalls.length, 1);
    assert.equal(replaceStateCalls[0][2], '/en/');

    globalThis.window.location = {
      href: 'https://qr.manpuc.me/en/#q=xyz',
      pathname: '/en/',
      search: '',
      hash: '#q=xyz',
    };
    store.update({ size: 512 });
    assert.equal(calls, 2);
    assert.equal(replaceStateCalls.length, 2);

    unsub();
    store.update({ size: 1024 });
    assert.equal(calls, 2);
  });

  it('preserves theme/language in replaceFromUrl() and data/theme/language in resetDesign()', () => {
    store.state = {
      ...defaultState,
      data: 'https://example.com',
      fgColor: '#ff0000',
      theme: 'dark',
      language: 'zh',
    };

    store.replaceFromUrl({ dotStyle: 'square' });
    assert.equal(store.state.data, defaultState.data);
    assert.equal(store.state.dotStyle, 'square');
    assert.equal(store.state.theme, 'dark');
    assert.equal(store.state.language, 'zh');

    store.state = { ...store.state, data: 'https://keep.me', fgColor: '#123456' };
    store.resetDesign();
    assert.equal(store.state.data, 'https://keep.me');
    assert.equal(store.state.fgColor, defaultState.fgColor);
    assert.equal(store.state.theme, 'dark');
    assert.equal(store.state.language, 'zh');
  });
});

describe('history', () => {
  it('saves items, dispatches qr-history-updated, and deduplicates by visual fingerprint', () => {
    const s1 = { ...defaultState, data: 'https://a.test', emojiMode: 'none', emojiText: 'A' };
    const s2 = { ...defaultState, data: 'https://b.test', emojiMode: 'image', emojiText: '🚀', emojiFont: 'sans-serif' };
    const s1Dup = { ...defaultState, data: 'https://a.test', emojiMode: 'none', emojiText: 'DIFFERENT_IGNORED' };
    const s2Dup = { ...defaultState, data: 'https://b.test', emojiMode: 'image', emojiText: '🚀', emojiFont: 'serif' };

    saveToHistory(s1, '<svg id="1"></svg>');
    saveToHistory(s2, '<svg id="2"></svg>');
    saveToHistory(s1Dup, '<svg id="1b"></svg>');
    saveToHistory(s2Dup, '<svg id="2b"></svg>');

    const list = getHistory();
    assert.equal(list.length, 2);
    assert.equal(list[0].state.data, 'https://b.test');
    assert.equal(list[0].svg, '<svg id="2b"></svg>');
    assert.equal(list[1].state.data, 'https://a.test');
    assert.equal(list[1].svg, '<svg id="1b"></svg>');
    assert.equal(dispatchedEvents.filter((t) => t === 'qr-history-updated').length, 4);
  });

  it('trims history to a maximum of 30 entries', () => {
    for (let i = 0; i < 35; i++) {
      saveToHistory({ ...defaultState, data: `https://item-${i}.test` }, `<svg>${i}</svg>`);
    }
    const list = getHistory();
    assert.equal(list.length, 30);
    assert.equal(list[0].state.data, 'https://item-34.test');
    assert.equal(list[29].state.data, 'https://item-5.test');
  });

  it('deletes and loads history items safely', () => {
    saveToHistory({ ...defaultState, data: 'https://restore.test', dotStyle: 'dots' }, '<svg/>');
    const [item] = getHistory();
    store.state = { ...defaultState };

    loadHistoryItem('non-existent');
    assert.equal(store.state.data, defaultState.data);

    loadHistoryItem(item.id);
    assert.equal(store.state.data, 'https://restore.test');
    assert.equal(store.state.dotStyle, 'dots');

    deleteHistoryItem(item.id);
    assert.deepEqual(getHistory(), []);
  });

  it('returns empty array when stored history JSON is corrupted', () => {
    const origError = console.error;
    console.error = () => {};
    try {
      globalThis.localStorage.setItem('qr_maker_history_v1', '{broken-json');
      assert.deepEqual(getHistory(), []);
    } finally {
      console.error = origError;
    }
  });
});

describe('theme', () => {
  it('applies dark, light, and system themes to DOM, meta theme-color, and store', () => {
    applyResolvedTheme('dark');
    assert.equal(htmlClasses.has('dark'), true);
    assert.equal(htmlAttrs.get('data-theme'), 'dark');
    assert.equal(metaThemeContent, '#000000');
    assert.equal(store.state.theme, 'dark');

    applyResolvedTheme('light');
    assert.equal(htmlClasses.has('dark'), false);
    assert.equal(htmlAttrs.get('data-theme'), 'light');
    assert.equal(metaThemeContent, '#ffffff');
    assert.equal(store.state.theme, 'light');

    mediaDark = true;
    applyResolvedTheme('system');
    assert.equal(htmlClasses.has('dark'), true);
    assert.equal(htmlAttrs.get('data-theme'), 'dark');
    assert.equal(metaThemeContent, '#000000');
    assert.equal(store.state.theme, 'auto');
  });

  it('migrates legacy qr_maker_theme without overwriting existing manpuc-theme', () => {
    globalThis.localStorage.setItem('qr_maker_theme', 'dark');
    initTheme();
    assert.equal(globalThis.localStorage.getItem('manpuc-theme'), 'dark');
    assert.equal(globalThis.localStorage.getItem('qr_maker_theme'), null);
    assert.equal(htmlAttrs.get('data-theme'), 'dark');

    globalThis.localStorage.setItem('qr_maker_theme', 'light');
    initTheme();
    assert.equal(globalThis.localStorage.getItem('manpuc-theme'), 'dark');
    assert.equal(globalThis.localStorage.getItem('qr_maker_theme'), null);
  });
});
