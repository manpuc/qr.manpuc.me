import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import LZString from 'lz-string';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

function setLocationUrl(href) {
  globalThis.window.location = {
    href,
    pathname: new URL(href).pathname,
    search: new URL(href).search,
    hash: new URL(href).hash,
  };
}

globalThis.localStorage = createMemoryStorage();
globalThis.sessionStorage = createMemoryStorage();
globalThis.document = { documentElement: { lang: 'ja' } };
globalThis.window = {
  location: { href: 'https://qr.manpuc.me/ja/', pathname: '/ja/', search: '', hash: '' },
  history: { replaceState: () => {} },
};

const { store, defaultState } = await import('../src/scripts/store.ts');
const { getShareUrl, loadFromUrl } = await import('../src/scripts/share.ts');

beforeEach(() => {
  globalThis.localStorage.clear();
  globalThis.sessionStorage.clear();
  setLocationUrl('https://qr.manpuc.me/ja/');
  store.state = { ...defaultState };
});

describe('share: getShareUrl and loadFromUrl', () => {
  it('round-trips full state including Japanese and composite emoji while preserving theme and language', () => {
    store.state = {
      ...defaultState,
      data: 'https://example.com/path?a=1&b=日本語',
      size: 512,
      margin: 8,
      fgColor: '#112233',
      bgColor: '#fafafa',
      transparentBg: true,
      dotStyle: 'dots',
      emojiMode: 'image',
      emojiText: '👨‍👩‍👧‍👦🎉',
      emojiFont: "'Space Mono', monospace",
      emojiFontWeight: 500,
      emojiHue: 180,
      emojiSize: 0.35,
      errorCorrection: 'H',
      qrRadius: 42,
      theme: 'dark',
      language: 'en',
    };

    const shareUrl = getShareUrl();
    const parsedUrl = new URL(shareUrl);
    assert.ok(parsedUrl.searchParams.get('q'));

    // Simulate opening share URL with different defaults and local theme/language
    store.state = { ...defaultState, theme: 'light', language: 'es' };
    setLocationUrl(shareUrl);

    const loaded = loadFromUrl();
    assert.equal(loaded, true);
    assert.equal(store.state.data, 'https://example.com/path?a=1&b=日本語');
    assert.equal(store.state.size, 512);
    assert.equal(store.state.margin, 8);
    assert.equal(store.state.fgColor, '#112233');
    assert.equal(store.state.bgColor, '#fafafa');
    assert.equal(store.state.transparentBg, true);
    assert.equal(store.state.dotStyle, 'dots');
    assert.equal(store.state.emojiMode, 'image');
    assert.equal(store.state.emojiText, '👨‍👩‍👧‍👦🎉');
    assert.equal(store.state.emojiFont, "'Space Mono', monospace");
    assert.equal(store.state.emojiFontWeight, 500);
    assert.equal(store.state.emojiHue, 180);
    assert.equal(store.state.emojiSize, 0.35);
    assert.equal(store.state.errorCorrection, 'H');
    assert.equal(store.state.qrRadius, 42);
    assert.equal(store.state.theme, 'light');
    assert.equal(store.state.language, 'es');
  });

  it('loads compressed state from #q=... and bare #<compressed> hash formats', () => {
    const payload = { d: 'hash-q-test', s: 512, m: 3, ds: 'square', ec: 'Q' };
    const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));

    setLocationUrl(`https://qr.manpuc.me/ja/#q=${compressed}`);
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'hash-q-test');
    assert.equal(store.state.size, 512);
    assert.equal(store.state.dotStyle, 'square');
    assert.equal(store.state.errorCorrection, 'Q');

    store.state = { ...defaultState };
    setLocationUrl(`https://qr.manpuc.me/ja/#${compressed}`);
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'hash-q-test');
    assert.equal(store.state.margin, 3);
  });

  it('rejects out-of-range/invalid values and truncates oversized strings', () => {
    const payload = {
      d: 'a'.repeat(5000),
      s: 9999,
      m: 99,
      f: 'not-a-color',
      b: '#12',
      t: 'yes',
      ds: 'triangle',
      em: 'video',
      et: encodeURIComponent('😀'.repeat(40)),
      ef: 'x'.repeat(200),
      efw: 1000,
      eh: 400,
      es: 0.9,
      ec: 'Z',
      qrRadius: 150,
    };
    const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
    setLocationUrl(`https://qr.manpuc.me/ja/?q=${compressed}`);

    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data.length, 4096);
    assert.equal(store.state.emojiText.length, 50);
    // Invalid or out-of-range values fall back to defaultState
    assert.equal(store.state.size, defaultState.size);
    assert.equal(store.state.margin, defaultState.margin);
    assert.equal(store.state.fgColor, defaultState.fgColor);
    assert.equal(store.state.bgColor, defaultState.bgColor);
    assert.equal(store.state.transparentBg, defaultState.transparentBg);
    assert.equal(store.state.dotStyle, defaultState.dotStyle);
    assert.equal(store.state.emojiMode, defaultState.emojiMode);
    assert.equal(store.state.emojiFont, defaultState.emojiFont);
    assert.equal(store.state.emojiFontWeight, defaultState.emojiFontWeight);
    assert.equal(store.state.emojiHue, defaultState.emojiHue);
    assert.equal(store.state.emojiSize, defaultState.emojiSize);
    assert.equal(store.state.errorCorrection, defaultState.errorCorrection);
    assert.equal(store.state.qrRadius, defaultState.qrRadius);
  });

  it('returns false without throwing on corrupted compressed string and falls back to plain query params', () => {
    const origError = console.error;
    console.error = () => {};
    try {
      setLocationUrl('https://qr.manpuc.me/ja/?q=%%%not-valid-lz%%%');
      assert.equal(loadFromUrl(), false);

      setLocationUrl('https://qr.manpuc.me/ja/?q=%%%invalid%%%&data=fallback-ok&ec=H');
      assert.equal(loadFromUrl(), true);
      assert.equal(store.state.data, 'fallback-ok');
      assert.equal(store.state.errorCorrection, 'H');
    } finally {
      console.error = origError;
    }
  });

  it('parses plain query parameters including zero boundaries for margin and radius', () => {
    setLocationUrl(
      'https://qr.manpuc.me/ja/?data=hello&fg=ff0000&bg=%2300ff00&transparent=1&dots=dots&ec=h&size=512&margin=0&radius=0&emojiMode=text&emojiText=OK'
    );
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'hello');
    assert.equal(store.state.fgColor, '#ff0000');
    assert.equal(store.state.bgColor, '#00ff00');
    assert.equal(store.state.transparentBg, true);
    assert.equal(store.state.dotStyle, 'dots');
    assert.equal(store.state.errorCorrection, 'H');
    assert.equal(store.state.size, 512);
    assert.equal(store.state.margin, 0);
    assert.equal(store.state.qrRadius, 0);
    assert.equal(store.state.emojiMode, 'text');
    assert.equal(store.state.emojiText, 'OK');
  });

  it('supports plain query parameter aliases', () => {
    setLocationUrl('https://qr.manpuc.me/ja/?url=https%3A%2F%2Fmanpuc.me&f=111111&b=eeeeee&t=false&ds=square&s=1024&m=12&em=image&et=🚀');
    assert.equal(loadFromUrl(), true);
    assert.equal(store.state.data, 'https://manpuc.me');
    assert.equal(store.state.fgColor, '#111111');
    assert.equal(store.state.bgColor, '#eeeeee');
    assert.equal(store.state.transparentBg, false);
    assert.equal(store.state.dotStyle, 'square');
    assert.equal(store.state.size, 1024);
    assert.equal(store.state.margin, 12);
    assert.equal(store.state.emojiMode, 'image');
    assert.equal(store.state.emojiText, '🚀');
  });

  it('returns false when URL has no share parameters', () => {
    setLocationUrl('https://qr.manpuc.me/ja/');
    assert.equal(loadFromUrl(), false);
  });
});
