import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dictionaries, t } from '../src/scripts/i18n.ts';
import { store, defaultState } from '../src/scripts/store.ts';
import { serializeSvg, downloadQR, getRawBlob, svgToPngBlob, downloadBlob } from '../src/scripts/qr-generator.ts';

function parseObjectLiteralFromFile(filePath, varName) {
  const content = fs.readFileSync(filePath, 'utf8');
  const re = new RegExp(`const ${varName}[\\s\\S]*?=\\s*(\\{[\\s\\S]*?\\n\\});`);
  const match = content.match(re);
  assert.ok(match, `Could not find ${varName} in ${filePath}`);
  return { content, obj: new Function(`return ${match[1]}`)() };
}

function assertLocaleParity(obj, label, expectedLocales = ['ja', 'en', 'zh', 'es']) {
  assert.deepEqual(Object.keys(obj).sort(), [...expectedLocales].sort(), `${label} locales mismatch`);
  const allKeys = new Set(expectedLocales.flatMap((l) => Object.keys(obj[l])));
  for (const locale of expectedLocales) {
    for (const key of allKeys) {
      assert.ok(key in obj[locale], `${label}.${locale} missing key "${key}"`);
      const val = obj[locale][key];
      if (Array.isArray(val)) {
        assert.ok(val.length > 0 && val.every((v) => typeof v === 'string' && v.trim().length > 0), `${label}.${locale}.${key} empty array entry`);
      } else {
        assert.ok(typeof val === 'string' && val.trim().length > 0, `${label}.${locale}.${key} empty string`);
      }
    }
  }
}

describe('i18n dictionaries and t()', () => {
  it('has identical non-empty keys across ja, en, zh, es', () => {
    assertLocaleParity(dictionaries, 'dictionaries');
  });

  it('returns localized string and falls back to en for unknown language', () => {
    store.state.language = 'ja';
    assert.equal(t('copiedMsg'), 'URLをコピーしました');
    store.state.language = 'zh';
    assert.equal(t('savedMsg'), '已保存');
    store.state.language = 'es';
    assert.equal(t('deleteLabel'), 'Eliminar');
    store.state.language = 'fr';
    assert.equal(t('copiedMsg'), dictionaries.en.copiedMsg);
    store.state.language = defaultState.language;
  });

  it('keeps Astro template dictionaries consistent and free of unused/undefined uiText keys', () => {
    const { content: langContent, obj: uiText } = parseObjectLiteralFromFile('src/pages/[...lang].astro', 'uiText');
    const { obj: pageText } = parseObjectLiteralFromFile('src/pages/[...lang].astro', 'pageText');
    assertLocaleParity(uiText, 'uiText');
    assertLocaleParity(pageText, 'pageText');

    const allKeys = new Set(Object.keys(uiText.ja));
    const usedKeys = new Set([...langContent.matchAll(/\bu\.([a-zA-Z0-9_]+)/g)].map((m) => m[1]));
    const unused = [...allKeys].filter((k) => !usedKeys.has(k));
    const undefinedUsed = [...usedKeys].filter((k) => !allKeys.has(k));
    assert.deepEqual(unused, [], `unused uiText keys: ${unused.join(', ')}`);
    assert.deepEqual(undefinedUsed, [], `undefined u.* references: ${undefinedUsed.join(', ')}`);

    const { obj: seoDefaults } = parseObjectLiteralFromFile('src/components/SEO.astro', 'seoDefaults');
    assertLocaleParity(seoDefaults, 'seoDefaults');

    const { obj: ogText } = parseObjectLiteralFromFile('src/pages/og-image/[...lang].astro', 't');
    assertLocaleParity(ogText, 'ogText');
  });

  it('keeps Footer and SEO flat locale maps complete across ja, en, zh, es', () => {
    const expectedLocales = ['ja', 'en', 'zh', 'es'];
    const assertFlatLocaleMap = (obj, label) => {
      assert.deepEqual(Object.keys(obj).sort(), [...expectedLocales].sort(), `${label} locales mismatch`);
      for (const locale of expectedLocales) {
        assert.ok(typeof obj[locale] === 'string' && obj[locale].trim().length > 0, `${label}.${locale} empty string`);
      }
    };

    const { obj: langAria } = parseObjectLiteralFromFile('src/components/Footer.astro', 'langAria');
    const { obj: themeAria } = parseObjectLiteralFromFile('src/components/Footer.astro', 'themeAria');
    assertFlatLocaleMap(langAria, 'Footer.langAria');
    assertFlatLocaleMap(themeAria, 'Footer.themeAria');

    const { obj: homeLabels } = parseObjectLiteralFromFile('src/components/SEO.astro', 'homeLabels');
    const { obj: ogImageMap } = parseObjectLiteralFromFile('src/components/SEO.astro', 'ogImageMap');
    assertFlatLocaleMap(homeLabels, 'SEO.homeLabels');
    assertFlatLocaleMap(ogImageMap, 'SEO.ogImageMap');
  });
});

describe('qr-generator helpers', () => {
  function createFakeSvg(initialAttrs = {}) {
    const attrs = new Map(Object.entries(initialAttrs));
    const style = {};
    const makeNode = (a, s) => ({
      style: s,
      setAttribute(k, v) { a.set(k, String(v)); },
      getAttribute(k) { return a.has(k) ? a.get(k) : null; },
      cloneNode() { return makeNode(new Map(a), { ...s }); },
    });
    return makeNode(attrs, style);
  }

  it('serializeSvg normalizes dimensions, viewBox, and xmlns attributes', () => {
    const origSerializer = globalThis.XMLSerializer;
    globalThis.XMLSerializer = class {
      serializeToString(node) {
        return JSON.stringify({
          width: node.getAttribute('width'),
          height: node.getAttribute('height'),
          viewBox: node.getAttribute('viewBox'),
          xmlns: node.getAttribute('xmlns'),
          xlink: node.getAttribute('xmlns:xlink'),
          style: node.style,
        });
      }
    };
    try {
      const parsed = JSON.parse(serializeSvg(createFakeSvg(), 512));
      assert.deepEqual(parsed, {
        width: '512',
        height: '512',
        viewBox: '0 0 512 512',
        xmlns: 'http://www.w3.org/2000/svg',
        xlink: 'http://www.w3.org/1999/xlink',
        style: { width: '512px', height: '512px' },
      });

      const existing = JSON.parse(serializeSvg(createFakeSvg({ xmlns: 'http://example.com/svg' }), 128));
      assert.equal(existing.xmlns, 'http://example.com/svg');
      assert.equal(existing.width, '128');
    } finally {
      if (origSerializer === undefined) delete globalThis.XMLSerializer;
      else globalThis.XMLSerializer = origSerializer;
    }
  });

  it('downloadQR uses passed state.size instead of global store.state.size', async () => {
    const origDoc = globalThis.document;
    const origSerializer = globalThis.XMLSerializer;
    const origUrl = globalThis.URL;
    const origSetTimeout = globalThis.setTimeout;
    const captured = [];

    const fakeSvg = createFakeSvg();
    globalThis.document = {
      getElementById(id) {
        return id === 'qr-preview' ? { querySelector: (s) => (s === 'svg' ? fakeSvg : null) } : null;
      },
      createElement() {
        return {
          style: {},
          setAttribute() {},
          click() {},
          parentNode: null,
        };
      },
      body: {
        appendChild() {},
      },
    };
    globalThis.XMLSerializer = class {
      serializeToString(node) {
        captured.push(node.getAttribute('width'));
        return `<svg width="${node.getAttribute('width')}"></svg>`;
      }
    };
    globalThis.URL = Object.assign(URL, {
      createObjectURL: () => 'blob:mock',
      revokeObjectURL: () => {},
    });
    globalThis.setTimeout = () => 0;

    try {
      store.state.size = 256;
      await downloadQR({ ...defaultState, size: 1024 }, 'svg');
      assert.deepEqual(captured, ['1024']);
    } finally {
      globalThis.document = origDoc;
      if (origSerializer === undefined) delete globalThis.XMLSerializer;
      else globalThis.XMLSerializer = origSerializer;
      globalThis.URL = origUrl;
      globalThis.setTimeout = origSetTimeout;
      store.state.size = defaultState.size;
    }
  });

  it('getRawBlob returns svg Blob when preview SVG exists and null otherwise', async () => {
    const origDoc = globalThis.document;
    const origSerializer = globalThis.XMLSerializer;

    const fakeSvg = createFakeSvg();
    globalThis.XMLSerializer = class {
      serializeToString(node) {
        return `<svg width="${node.getAttribute('width')}"></svg>`;
      }
    };

    try {
      store.state.size = 512;
      globalThis.document = {
        getElementById(id) {
          return id === 'qr-preview' ? { querySelector: (s) => (s === 'svg' ? fakeSvg : null) } : null;
        },
      };
      const blob = await getRawBlob('svg');
      assert.ok(blob instanceof Blob);
      assert.equal(blob.type, 'image/svg+xml;charset=utf-8');
      const text = await blob.text();
      assert.match(text, /^<\?xml version="1\.0" standalone="no"\?>/);
      assert.match(text, /width="512"/);

      globalThis.document = { getElementById: () => null };
      const empty = await getRawBlob('svg');
      assert.equal(empty, null);
    } finally {
      globalThis.document = origDoc;
      if (origSerializer === undefined) delete globalThis.XMLSerializer;
      else globalThis.XMLSerializer = origSerializer;
      store.state.size = defaultState.size;
    }
  });

  it('svgToPngBlob rejects when canvas 2D context is unavailable or image fails to load', async () => {
    const origImage = globalThis.Image;
    const origDoc = globalThis.document;

    try {
      globalThis.document = {
        createElement(tag) {
          assert.equal(tag, 'canvas');
          return { width: 0, height: 0, getContext: () => null };
        },
      };
      globalThis.Image = class {
        set src(_v) {
          queueMicrotask(() => this.onload?.());
        }
      };
      await assert.rejects(() => svgToPngBlob('<svg></svg>', 128), /Canvas 2D context not available/);

      globalThis.Image = class {
        set src(_v) {
          queueMicrotask(() => this.onerror?.(new Error('load failed')));
        }
      };
      await assert.rejects(() => svgToPngBlob('<svg></svg>', 128), /load failed/);
    } finally {
      if (origImage === undefined) delete globalThis.Image;
      else globalThis.Image = origImage;
      globalThis.document = origDoc;
    }
  });

  it('downloadBlob creates an anchor, triggers click, and cleans up after timer', () => {
    const origDoc = globalThis.document;
    const origUrl = globalThis.URL;
    const origSetTimeout = globalThis.setTimeout;

    const attrs = new Map();
    const timers = [];
    const revoked = [];
    let clicked = false;
    let appended = null;
    let removed = false;

    const anchor = {
      href: '',
      download: '',
      rel: '',
      style: {},
      setAttribute(k, v) { attrs.set(k, v); },
      click() { clicked = true; },
      parentNode: {
        removeChild(node) {
          assert.equal(node, anchor);
          removed = true;
        },
      },
    };

    globalThis.document = {
      createElement(tag) {
        assert.equal(tag, 'a');
        return anchor;
      },
      body: {
        appendChild(node) {
          appended = node;
        },
      },
    };
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    globalThis.URL = Object.assign(URL, {
      createObjectURL: () => 'blob:test-download',
      revokeObjectURL: (u) => { revoked.push(u); },
    });
    globalThis.setTimeout = (fn) => {
      timers.push(fn);
      return timers.length;
    };

    try {
      downloadBlob(new Blob(['hello'], { type: 'text/plain' }), 'sample.svg');
      assert.equal(appended, anchor);
      assert.equal(anchor.href, 'blob:test-download');
      assert.equal(anchor.download, 'sample.svg');
      assert.equal(attrs.get('download'), 'sample.svg');
      assert.equal(anchor.rel, 'noopener');
      assert.equal(clicked, true);

      timers.shift()?.();
      assert.equal(removed, true);
      timers.shift()?.();
      assert.deepEqual(revoked, ['blob:test-download']);
    } finally {
      globalThis.document = origDoc;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      globalThis.URL = origUrl;
      globalThis.setTimeout = origSetTimeout;
    }
  });
});
