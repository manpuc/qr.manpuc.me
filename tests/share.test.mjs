import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import LZString from 'lz-string';
import { store, defaultState } from '../src/scripts/store.ts';
import { getShareUrl, loadFromUrl } from '../src/scripts/share.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

const origGlobals = {};
function installEnv(href = 'https://qr.manpuc.me/en/') {
  for (const key of ['window', 'localStorage', 'sessionStorage']) {
    if (!(key in origGlobals)) {
      origGlobals[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    }
  }
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  const win = {
    location: new URL(href),
    history: {
      replaceState(_data, _title, url) {
        if (typeof url === 'string') {
          win.location = new URL(url, win.location.href);
        }
      },
    },
  };
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorage, configurable: true, writable: true });
  store.state = { ...defaultState };
  return { win, localStorage, sessionStorage };
}

function restoreEnv() {
  for (const [key, desc] of Object.entries(origGlobals)) {
    if (desc) Object.defineProperty(globalThis, key, desc);
    else delete globalThis[key];
  }
}

function makeCompressedUrl(obj, { useHashQ = false, bareHash = false } = {}) {
  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(obj));
  if (bareHash) return `https://qr.manpuc.me/ja/#${compressed}`;
  if (useHashQ) return `https://qr.manpuc.me/ja/#q=${compressed}`;
  return `https://qr.manpuc.me/ja/?q=${compressed}`;
}

describe('share URL round-trip and parsing', () => {
  beforeEach(() => {
    installEnv('https://qr.manpuc.me/en/?old=1#section');
  });

  afterEach(() => {
    restoreEnv();
  });

  it('round-trips full state including Japanese text and emoji via getShareUrl and loadFromUrl', () => {
    store.state = {
      ...defaultState,
      data: 'https://example.com/?q=日本語',
      size: 512,
      margin: 12,
      fgColor: '#112233',
      bgColor: '#eeeeee',
      transparentBg: true,
      dotStyle: 'dots',
      emojiMode: 'image',
      emojiText: '🚀✨',
      emojiFont: 'monospace',
      emojiFontWeight: 600,
      emojiHue: 180,
      emojiSize: 0.35,
      errorCorrection: 'H',
      theme: 'dark',
      language: 'en',
      qrRadius: 45,
    };

    const shareUrl = getShareUrl();
    const parsedUrl = new URL(shareUrl);
    assert.equal(parsedUrl.hash, '');
    assert.equal(parsedUrl.searchParams.has('old'), false);
    assert.ok(parsedUrl.searchParams.get('q'));

    installEnv(shareUrl);
    store.state.theme = 'light';
    store.state.language = 'es';

    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'https://example.com/?q=日本語');
    assert.equal(store.state.size, 512);
    assert.equal(store.state.margin, 12);
    assert.equal(store.state.fgColor, '#112233');
    assert.equal(store.state.bgColor, '#eeeeee');
    assert.equal(store.state.transparentBg, true);
    assert.equal(store.state.dotStyle, 'dots');
    assert.equal(store.state.emojiMode, 'image');
    assert.equal(store.state.emojiText, '🚀✨');
    assert.equal(store.state.emojiFont, 'monospace');
    assert.equal(store.state.emojiFontWeight, 600);
    assert.equal(store.state.emojiHue, 180);
    assert.equal(store.state.emojiSize, 0.35);
    assert.equal(store.state.errorCorrection, 'H');
    assert.equal(store.state.qrRadius, 45);
    // theme and language are preserved from current session
    assert.equal(store.state.theme, 'light');
    assert.equal(store.state.language, 'es');
  });

  it('loads compressed payload from #q= and bare hash', () => {
    installEnv(makeCompressedUrl({ d: 'hash-q', s: 128 }, { useHashQ: true }));
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'hash-q');
    assert.equal(store.state.size, 128);

    installEnv(makeCompressedUrl({ d: 'bare-hash', m: 0 }, { bareHash: true }));
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'bare-hash');
    assert.equal(store.state.margin, 0);
  });

  it('enforces boundary limits and rejects invalid values in compressed payload', () => {
    installEnv(
      makeCompressedUrl({
        d: 'a'.repeat(5000),
        s: 64,
        m: 25,
        f: '#abcdef',
        b: '#123456',
        t: 1,
        ds: 'square',
        em: 'text',
        et: '%E0%A4%A', // malformed URI encoding -> raw fallback
        ef: 'x'.repeat(101), // > 100 -> rejected
        efw: 100,
        eh: 360,
        es: 0.6,
        ec: 'Q',
        qrRadius: 100,
      })
    );
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data.length, 4096);
    assert.equal(store.state.size, 64);
    assert.equal(store.state.margin, 25);
    assert.equal(store.state.fgColor, '#abcdef');
    assert.equal(store.state.bgColor, '#123456');
    assert.equal(store.state.transparentBg, true);
    assert.equal(store.state.dotStyle, 'square');
    assert.equal(store.state.emojiMode, 'text');
    assert.equal(store.state.emojiText, '%E0%A4%A');
    assert.equal(store.state.emojiFont, defaultState.emojiFont);
    assert.equal(store.state.emojiFontWeight, 100);
    assert.equal(store.state.emojiHue, 360);
    assert.equal(store.state.emojiSize, 0.6);
    assert.equal(store.state.errorCorrection, 'Q');
    assert.equal(store.state.qrRadius, 100);
  });

  it('rejects non-6-digit hex colors, out-of-range numbers, and invalid enums in compressed payload', () => {
    installEnv(
      makeCompressedUrl({
        f: '#fff',
        b: '#12345',
        s: 63,
        m: 26,
        efw: 950,
        eh: -1,
        es: 0.09,
        ds: 'star',
        em: 'svg',
        ec: 'X',
        qrRadius: 101,
      })
    );
    assert.equal(loadFromUrl(), false);
    assert.equal(store.state.fgColor, defaultState.fgColor);
    assert.equal(store.state.bgColor, defaultState.bgColor);

    installEnv(makeCompressedUrl({ f: '#000000ff', b: '#11223344', s: 2049 }));
    assert.equal(loadFromUrl(), false);
  });

  it('truncates emojiText to 50 chars and handles upper/lower numeric boundaries', () => {
    installEnv(
      makeCompressedUrl({
        et: 'b'.repeat(80),
        s: 2048,
        m: 0,
        efw: 900,
        eh: 0,
        es: 0.1,
        qrRadius: 0,
      })
    );
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.emojiText.length, 50);
    assert.equal(store.state.size, 2048);
    assert.equal(store.state.margin, 0);
    assert.equal(store.state.emojiFontWeight, 900);
    assert.equal(store.state.emojiHue, 0);
    assert.equal(store.state.emojiSize, 0.1);
    assert.equal(store.state.qrRadius, 0);
  });

  it('returns false safely for corrupted payloads and JSON arrays', () => {
    const origError = console.error;
    console.error = () => {};
    try {
      installEnv('https://qr.manpuc.me/ja/?q=not-valid-lz');
      assert.equal(loadFromUrl(), false);

      installEnv(makeCompressedUrl([1, 2, 3]));
      assert.equal(loadFromUrl(), false);

      const rawBadJson = LZString.compressToEncodedURIComponent('{broken');
      installEnv(`https://qr.manpuc.me/ja/?q=${rawBadJson}`);
      assert.equal(loadFromUrl(), false);
    } finally {
      console.error = origError;
    }
  });

  it('parses plain query parameters including aliases and 0 boundaries', () => {
    installEnv(
      'https://qr.manpuc.me/ja/?text=hello&fg=ff00aa&bg=%23001122&t=1&dots=dots&ec=h&size=512&margin=0&radius=0&em=text&et=HI'
    );
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'hello');
    assert.equal(store.state.fgColor, '#ff00aa');
    assert.equal(store.state.bgColor, '#001122');
    assert.equal(store.state.transparentBg, true);
    assert.equal(store.state.dotStyle, 'dots');
    assert.equal(store.state.errorCorrection, 'H');
    assert.equal(store.state.size, 512);
    assert.equal(store.state.margin, 0);
    assert.equal(store.state.qrRadius, 0);
    assert.equal(store.state.emojiMode, 'text');
    assert.equal(store.state.emojiText, 'HI');
  });

  it('rejects invalid plain query values and preserves theme/language', () => {
    store.state.theme = 'dark';
    store.state.language = 'zh';
    installEnv(
      'https://qr.manpuc.me/zh/?fg=fff&bg=12345&t=maybe&ds=bad&ec=z&size=30&m=-1&qrRadius=150&em=bad'
    );
    store.state.theme = 'dark';
    store.state.language = 'zh';
    assert.equal(loadFromUrl(), false);
    assert.equal(store.state.theme, 'dark');
    assert.equal(store.state.language, 'zh');
  });
});
