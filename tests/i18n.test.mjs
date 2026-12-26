import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const expectedLangs = ['ja', 'en', 'zh', 'es'];

const { store, defaultState } = await import('../src/scripts/store.ts');
const { dictionaries, t } = await import('../src/scripts/i18n.ts');

function extractObjectLiteral(filePath, varName) {
  const src = fs.readFileSync(path.join(rootDir, filePath), 'utf8');
  const re = new RegExp(`const\\s+${varName}(?:\\s*:[^=]+)?\\s*=\\s*(\\{[\\s\\S]*?\\n\\});`);
  const match = src.match(re);
  assert.ok(match, `Could not extract ${varName} from ${filePath}`);
  return Function(`"use strict"; return (${match[1]});`)();
}

function assertAllLocalesConsistent(obj, label) {
  const langs = Object.keys(obj).sort();
  assert.deepEqual(langs, [...expectedLangs].sort(), `${label} locales mismatch`);
  const baseVal = obj.ja;
  if (baseVal && typeof baseVal === 'object') {
    const baseKeys = Object.keys(baseVal).sort();
    for (const lang of expectedLangs) {
      const keys = Object.keys(obj[lang]).sort();
      assert.deepEqual(keys, baseKeys, `${label}.${lang} keys mismatch`);
      for (const k of keys) {
        assert.equal(typeof obj[lang][k], 'string', `${label}.${lang}.${k} must be string`);
        assert.ok(obj[lang][k].trim().length > 0, `${label}.${lang}.${k} must be non-empty`);
      }
    }
  } else {
    for (const lang of expectedLangs) {
      assert.equal(typeof obj[lang], 'string', `${label}.${lang} must be string`);
      assert.ok(obj[lang].trim().length > 0, `${label}.${lang} must be non-empty`);
    }
  }
}

describe('i18n: runtime dictionaries and t()', () => {
  it('has identical non-empty keys across ja, en, zh, es', () => {
    assertAllLocalesConsistent(dictionaries, 'dictionaries');
  });

  it('returns localized string and falls back to en for unknown language', () => {
    store.state = { ...defaultState, language: 'ja' };
    assert.equal(t('savedMsg'), '保存しました');
    store.state = { ...defaultState, language: 'en' };
    assert.equal(t('savedMsg'), 'Saved');
    store.state = { ...defaultState, language: 'zh' };
    assert.equal(t('savedMsg'), '已保存');
    store.state = { ...defaultState, language: 'es' };
    assert.equal(t('savedMsg'), 'Guardado');
    store.state = { ...defaultState, language: 'fr' };
    assert.equal(t('savedMsg'), 'Saved');
  });
});

describe('i18n: Astro page/component consistency', () => {
  it('ensures uiText and pageText in [...lang].astro cover all 4 locales with no unused uiText keys', () => {
    const pageText = extractObjectLiteral('src/pages/[...lang].astro', 'pageText');
    const uiText = extractObjectLiteral('src/pages/[...lang].astro', 'uiText');
    assertAllLocalesConsistent(pageText, 'pageText');
    assertAllLocalesConsistent(uiText, 'uiText');

    const src = fs.readFileSync(path.join(rootDir, 'src/pages/[...lang].astro'), 'utf8');
    const template = src.slice(src.indexOf('---', 4) + 3);
    const unused = Object.keys(uiText.ja).filter((k) => !new RegExp(`\\bu\\.${k}\\b`).test(template));
    assert.deepEqual(unused, [], `Unused uiText keys found: ${unused.join(', ')}`);
  });

  it('ensures SEO.astro and Footer.astro cover all 4 locales', () => {
    assertAllLocalesConsistent(
      extractObjectLiteral('src/components/SEO.astro', 'seoDefaults'),
      'seoDefaults'
    );
    assertAllLocalesConsistent(
      extractObjectLiteral('src/components/SEO.astro', 'ogImageMap'),
      'ogImageMap'
    );
    assertAllLocalesConsistent(
      extractObjectLiteral('src/components/SEO.astro', 'homeLabels'),
      'homeLabels'
    );
    assertAllLocalesConsistent(
      extractObjectLiteral('src/components/Footer.astro', 'langAria'),
      'langAria'
    );
    assertAllLocalesConsistent(
      extractObjectLiteral('src/components/Footer.astro', 'themeAria'),
      'themeAria'
    );
  });
});
