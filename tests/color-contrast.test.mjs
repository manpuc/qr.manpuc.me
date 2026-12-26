import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hexToRgb,
  getLuminance,
  checkQRReadability,
} from '../src/scripts/color-contrast.ts';

describe('color-contrast: hexToRgb', () => {
  it('parses valid 6-digit hex colors with or without leading #', () => {
    assert.deepEqual(hexToRgb('#000000'), { r: 0, g: 0, b: 0 });
    assert.deepEqual(hexToRgb('ffffff'), { r: 255, g: 255, b: 255 });
    assert.deepEqual(hexToRgb('#aB12cD'), { r: 171, g: 18, b: 205 });
  });

  it('returns null for shorthand or invalid hex strings', () => {
    assert.equal(hexToRgb('#fff'), null);
    assert.equal(hexToRgb('xyz'), null);
    assert.equal(hexToRgb(''), null);
    assert.equal(hexToRgb('#12345678'), null);
  });
});

describe('color-contrast: getLuminance', () => {
  it('computes 0 for black and 1 for white', () => {
    assert.equal(getLuminance(0, 0, 0), 0);
    assert.equal(getLuminance(255, 255, 255), 1);
  });

  it('handles values on both sides of the 0.03928 sRGB linear threshold', () => {
    // 10 / 255 = 0.039215... <= 0.03928 (linear branch)
    const below = getLuminance(10, 10, 10);
    assert.ok(Math.abs(below - (10 / 255) / 12.92) < 1e-12);

    // 11 / 255 = 0.043137... > 0.03928 (gamma branch)
    const above = getLuminance(11, 11, 11);
    const expectedAbove = Math.pow((11 / 255 + 0.055) / 1.055, 2.4);
    assert.ok(Math.abs(above - expectedAbove) < 1e-12);
    assert.ok(above > below);
  });
});

describe('color-contrast: checkQRReadability', () => {
  function assertFourLanguageMessages(result) {
    for (const key of ['messageJa', 'messageEn', 'messageZh', 'messageEs']) {
      assert.equal(typeof result[key], 'string');
      assert.ok(result[key].trim().length > 0, `${key} should be non-empty`);
    }
  }

  it('returns safe for black on white with margin and no center element', () => {
    const res = checkQRReadability('#000000', '#ffffff', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'safe');
    assert.ok(Math.abs(res.ratio - 21) < 1e-6);
    assertFourLanguageMessages(res);
  });

  it('treats transparent background as ratio 21 and non-inverted while still checking center size', () => {
    const safe = checkQRReadability('#ffffff', '#000000', true, 'rounded', 'none', 'M', 0.4, 5);
    assert.equal(safe.ratio, 21);
    assert.equal(safe.level, 'safe');
    assertFourLanguageMessages(safe);

    const exceeded = checkQRReadability('#000000', '#000000', true, 'square', 'image', 'L', 0.4, 5);
    assert.equal(exceeded.ratio, 21);
    assert.equal(exceeded.level, 'danger');
  });

  it('flags inverted colors (light fg on dark bg) as warning with tips in all 4 languages', () => {
    const res = checkQRReadability('#ffffff', '#000000', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'warning');
    assert.match(res.messageJa, /反転/);
    assert.match(res.messageEn, /inverted/i);
    assert.match(res.messageZh, /反转/);
    assert.match(res.messageEs, /invertidos/i);
    assert.match(res.messageJa, /ヒント:/);
    assert.match(res.messageEn, /Tip:/);
    assert.match(res.messageZh, /提示:/);
    assert.match(res.messageEs, /Consejo:/);
  });

  it('returns danger for low contrast colors and invalid hex input', () => {
    const low = checkQRReadability('#777777', '#888888', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(low.level, 'danger');
    assertFourLanguageMessages(low);

    const invalid = checkQRReadability('invalid', '#ffffff', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(invalid.level, 'danger');
    assert.equal(invalid.ratio, 1);
    assertFourLanguageMessages(invalid);
  });

  it('distinguishes warning vs danger for center element exceeding EC capacity and switches text/emoji wording', () => {
    // M capacity = 0.15; emojiSize = 0.4 => area = 0.16 (> 0.15, <= 0.17) => warning
    const textWarn = checkQRReadability('#000000', '#ffffff', false, 'square', 'text', 'M', 0.4, 5);
    assert.equal(textWarn.level, 'warning');
    assert.match(textWarn.messageJa, /テキストサイズ/);
    assert.match(textWarn.messageEn, /Text size/);
    assert.match(textWarn.messageZh, /文本尺寸/);
    assert.match(textWarn.messageEs, /tamaño del texto/i);

    const imgWarn = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'M', 0.4, 5);
    assert.equal(imgWarn.level, 'warning');
    assert.match(imgWarn.messageJa, /絵文字サイズ/);
    assert.match(imgWarn.messageEn, /Emoji size/);
    assert.match(imgWarn.messageZh, /表情尺寸/);
    assert.match(imgWarn.messageEs, /tamaño del emoji/i);

    // M capacity = 0.15; emojiSize = 0.45 => area = 0.2025 (> 0.17) => danger
    const danger = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'M', 0.45, 5);
    assert.equal(danger.level, 'danger');
  });

  it('recommends EC level H when center element fits under non-H, and omits recommendation under H', () => {
    // M capacity = 0.15; emojiSize = 0.3 => area = 0.09 <= 0.15
    const underM = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'M', 0.3, 5);
    assert.equal(underM.level, 'safe');
    assert.match(underM.messageJa, /誤り訂正「H」を推奨/);
    assert.match(underM.messageEn, /Level "H" recommended/);

    // H capacity = 0.30; emojiSize = 0.5 => area = 0.25 <= 0.30
    const underH = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'H', 0.5, 5);
    assert.equal(underH.level, 'safe');
    assert.doesNotMatch(underH.messageJa, /推奨/);
    assert.doesNotMatch(underH.messageEn, /recommended/i);
  });

  it('supports boolean hasEmojiOrMode and covers L/Q error correction thresholds', () => {
    // L capacity = 0.07; emojiSize = 0.3 => area = 0.09 (<= 0.09 boundary) => warning (not danger)
    const borderL = checkQRReadability('#000000', '#ffffff', false, 'square', true, 'L', 0.3, 5);
    assert.equal(borderL.level, 'warning');
    assert.match(borderL.messageJa, /絵文字サイズ/);

    // Q capacity = 0.25; emojiSize = 0.49 => area = 0.2401 <= 0.25 => safe
    const underQ = checkQRReadability('#000000', '#ffffff', false, 'square', true, 'Q', 0.49, 5);
    assert.equal(underQ.level, 'safe');
    assert.match(underQ.messageJa, /誤り訂正「H」を推奨/);
  });

  it('includes margin=0 tip in all 4 languages when level is warning or danger', () => {
    const res = checkQRReadability('#ffffff', '#000000', false, 'square', 'none', 'M', 0.4, 0);
    assert.equal(res.level, 'warning');
    assert.match(res.messageJa, /余白枠が0です/);
    assert.match(res.messageEn, /Margin is 0/);
    assert.match(res.messageZh, /边距为0/);
    assert.match(res.messageEs, /El margen es 0/);
  });
});
