import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hexToRgb,
  getLuminance,
  checkQRReadability,
} from '../src/scripts/color-contrast.ts';

describe('hexToRgb', () => {
  it('parses valid 6-digit hex colors with and without # and mixed case', () => {
    assert.deepEqual(hexToRgb('#000000'), { r: 0, g: 0, b: 0 });
    assert.deepEqual(hexToRgb('#ffffff'), { r: 255, g: 255, b: 255 });
    assert.deepEqual(hexToRgb('1a2B3c'), { r: 0x1a, g: 0x2b, b: 0x3c });
    assert.deepEqual(hexToRgb('#FF8000'), { r: 255, g: 128, b: 0 });
  });

  it('returns null for invalid hex strings', () => {
    for (const invalid of ['', '#', '#fff', '#12345', '#1234567', '#000000ff', '#gggggg', 'black']) {
      assert.equal(hexToRgb(invalid), null, `expected null for "${invalid}"`);
    }
  });
});

describe('getLuminance', () => {
  it('computes WCAG relative luminance for black, white, and primaries', () => {
    assert.equal(getLuminance(0, 0, 0), 0);
    assert.equal(getLuminance(255, 255, 255), 1);
    assert.ok(Math.abs(getLuminance(255, 0, 0) - 0.2126) < 1e-12);
    assert.ok(Math.abs(getLuminance(0, 255, 0) - 0.7152) < 1e-12);
    assert.ok(Math.abs(getLuminance(0, 0, 255) - 0.0722) < 1e-12);
  });

  it('handles the linear/gamma threshold around 0.03928', () => {
    // 10 / 255 = 0.03921568... <= 0.03928 (linear branch)
    const low = getLuminance(10, 10, 10);
    assert.ok(Math.abs(low - (10 / 255) / 12.92) < 1e-12);

    // 11 / 255 = 0.04313725... > 0.03928 (gamma branch)
    const high = getLuminance(11, 11, 11);
    const expectedHigh = Math.pow((11 / 255 + 0.055) / 1.055, 2.4);
    assert.ok(Math.abs(high - expectedHigh) < 1e-12);
    assert.ok(high > low);
  });
});

describe('checkQRReadability', () => {
  it('returns safe with ratio 21 and localized messages for black on white', () => {
    const res = checkQRReadability('#000000', '#ffffff', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'safe');
    assert.equal(res.ratio, 21);
    assert.ok(res.messageJa.length > 0);
    assert.ok(res.messageEn.length > 0);
    assert.ok(res.messageZh.length > 0);
    assert.ok(res.messageEs.length > 0);
  });

  it('warns when colors are inverted even with high contrast', () => {
    const res = checkQRReadability('#ffffff', '#000000', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'warning');
    assert.equal(res.ratio, 21);
    assert.match(res.messageJa, /反転/);
    assert.match(res.messageEn, /inverted/i);
    assert.match(res.messageZh, /反转/);
    assert.match(res.messageEs, /invertidos/i);
    assert.match(res.messageEn, /Tip:/);
  });

  it('returns danger for low contrast and low brightness difference', () => {
    const res = checkQRReadability('#777777', '#999999', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'danger');
    assert.ok(res.ratio < 2);
    assert.match(res.messageEn, /High risk/);
    assert.match(res.messageEn, /Increase brightness contrast/);
  });

  it('returns warning for medium contrast with insufficient color difference', () => {
    // brightnessDiff ~ 153 (>= 125), colorDiff ~ 459 (< 500), ratio ~ 4.4–4.6
    const res = checkQRReadability('#555555', '#eeeeee', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'warning');
    assert.match(res.messageEn, /Use more distinct hues/);
  });

  it('returns danger with ratio 1 for invalid hex colors', () => {
    const res = checkQRReadability('#bad', '#ffffff', false, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'danger');
    assert.equal(res.ratio, 1);
  });

  it('treats transparent background as high contrast (ratio 21)', () => {
    const res = checkQRReadability('#ffffff', '#ffffff', true, 'square', 'none', 'M', 0.4, 5);
    assert.equal(res.level, 'safe');
    assert.equal(res.ratio, 21);
  });

  it('applies 0.95 penalty factor for rounded and dots styles', () => {
    // #000000 on #676767: ratio ~3.713, brightnessDiff=103 (<125), colorDiff=309 (<500)
    // square: effectiveRatio = 3.713 * 0.81 = 3.007 (>= 3.0) -> warning
    // rounded/dots: effectiveRatio = 3.713 * 0.81 * 0.95 = 2.857 (< 3.0) -> danger
    const fg = '#000000';
    const bg = '#676767';
    const sq = checkQRReadability(fg, bg, false, 'square', 'none', 'M', 0.4, 5);
    const rd = checkQRReadability(fg, bg, false, 'rounded', 'none', 'M', 0.4, 5);
    assert.equal(sq.level, 'warning');
    assert.equal(rd.level, 'danger');
    assert.equal(sq.ratio, rd.ratio);
    const dt = checkQRReadability(fg, bg, false, 'dots', 'none', 'M', 0.4, 5);
    assert.equal(dt.level, 'danger');
  });

  it('includes margin tip in percent (not legacy px) across all locales when margin is 0 and readability is not safe', () => {
    const warn = checkQRReadability('#ffffff', '#000000', false, 'square', 'none', 'M', 0.4, 0);
    assert.equal(warn.level, 'warning');
    assert.match(warn.messageJa, /余白枠が0です \(5%以上を推奨\)/);
    assert.match(warn.messageEn, /Margin is 0 \(5%\+ recommended\)/);
    assert.match(warn.messageZh, /边距为0 \(建议5%以上\)/);
    assert.match(warn.messageEs, /El margen es 0 \(se recomienda 5%\+\)/);
    for (const msg of [warn.messageJa, warn.messageEn, warn.messageZh, warn.messageEs]) {
      assert.doesNotMatch(msg, /px/i);
    }
  });

  it('evaluates center emoji and text capacity across EC levels', () => {
    // EC M (15%): area = 0.4^2 = 0.16 (exceeds 0.15 by 0.01 <= 0.02 -> warning)
    const emojiWarn = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'M', 0.4, 5);
    assert.equal(emojiWarn.level, 'warning');
    assert.match(emojiWarn.messageEn, /Emoji size \(16%\) exceeds EC capacity \(15%\)/);
    assert.match(emojiWarn.messageJa, /絵文字サイズ\(16%\)/);

    const textWarn = checkQRReadability('#000000', '#ffffff', false, 'square', 'text', 'M', 0.4, 5);
    assert.equal(textWarn.level, 'warning');
    assert.match(textWarn.messageEn, /Text size \(16%\) exceeds EC capacity \(15%\)/);
    assert.match(textWarn.messageJa, /テキストサイズ\(16%\)/);

    // EC L (7%): area = 0.31^2 = 0.0961 (> 0.07 + 0.02 -> danger)
    const emojiDanger = checkQRReadability('#000000', '#ffffff', false, 'square', true, 'L', 0.31, 5);
    assert.equal(emojiDanger.level, 'danger');
    assert.match(emojiDanger.messageEn, /Emoji size \(10%\) exceeds EC capacity \(7%\)/);

    // EC Q (25%): area = 0.4^2 = 0.16 <= 0.25 -> safe with H recommendation
    const qSafe = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'Q', 0.4, 5);
    assert.equal(qSafe.level, 'safe');
    assert.match(qSafe.messageEn, /Level "H" recommended/);

    // EC H (30%): area = 0.4^2 = 0.16 <= 0.30 -> safe without H recommendation
    const hSafe = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'H', 0.4, 5);
    assert.equal(hSafe.level, 'safe');
    assert.doesNotMatch(hSafe.messageEn, /Level "H" recommended/);
  });

  it('falls back safely to M (15%) for prototype-key error correction inputs', () => {
    // Regression: ecCapacities['toString'] must not return Function.prototype.toString
    const res = checkQRReadability('#000000', '#ffffff', false, 'square', 'image', 'toString', 0.4, 5);
    assert.equal(res.level, 'warning');
    assert.match(res.messageEn, /EC capacity \(15%\)/);
  });
});
