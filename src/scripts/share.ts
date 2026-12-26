import LZString from 'lz-string';
import { store, type AppState, type DotType, type EmojiMode, type ErrorCorrection } from './store';

export function getShareUrl(): string {
  const state = store.state;
  const minimalState = {
    d: state.data,
    s: state.size,
    m: state.margin,
    f: state.fgColor,
    b: state.bgColor,
    t: state.transparentBg ? 1 : 0,
    ds: state.dotStyle,
    em: state.emojiMode,
    et: state.emojiText ? encodeURIComponent(state.emojiText) : "", // Prevent Unicode mangling
    ef: state.emojiFont,
    efw: state.emojiFontWeight,
    eh: state.emojiHue,
    es: state.emojiSize,
    ec: state.errorCorrection,
    qrRadius: state.qrRadius
  };

  const jsonStr = JSON.stringify(minimalState);
  const compressed = LZString.compressToEncodedURIComponent(jsonStr);
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('q', compressed);
  return url.toString();
}

function parseMinimalObject(parsed: Record<string, unknown>): Partial<AppState> {
  const newState: Partial<AppState> = {};

  if (typeof parsed.d === 'string') {
    newState.data = parsed.d.slice(0, 4096);
  }
  if (typeof parsed.s === 'number' && Number.isFinite(parsed.s) && parsed.s >= 64 && parsed.s <= 2048) {
    newState.size = Math.round(parsed.s);
  }
  if (typeof parsed.m === 'number' && Number.isFinite(parsed.m) && parsed.m >= 0 && parsed.m <= 25) {
    newState.margin = Math.round(parsed.m);
  }
  if (typeof parsed.f === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.f)) {
    newState.fgColor = parsed.f;
  }
  if (typeof parsed.b === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.b)) {
    newState.bgColor = parsed.b;
  }
  if (parsed.t === 1 || parsed.t === 0 || typeof parsed.t === 'boolean') {
    newState.transparentBg = parsed.t === 1 || parsed.t === true;
  }
  if (typeof parsed.ds === 'string' && ['square', 'dots', 'rounded'].includes(parsed.ds)) {
    newState.dotStyle = parsed.ds as DotType;
  }
  if (typeof parsed.em === 'string' && ['text', 'image', 'none'].includes(parsed.em)) {
    newState.emojiMode = parsed.em as EmojiMode;
  }
  if (typeof parsed.et === 'string') {
    try {
      newState.emojiText = decodeURIComponent(parsed.et).slice(0, 50);
    } catch {
      newState.emojiText = parsed.et.slice(0, 50);
    }
  }
  if (typeof parsed.ef === 'string' && parsed.ef.length <= 100) {
    newState.emojiFont = parsed.ef;
  }
  if (typeof parsed.efw === 'number' && Number.isFinite(parsed.efw) && parsed.efw >= 100 && parsed.efw <= 900) {
    newState.emojiFontWeight = parsed.efw;
  }
  if (typeof parsed.eh === 'number' && Number.isFinite(parsed.eh) && parsed.eh >= 0 && parsed.eh <= 360) {
    newState.emojiHue = parsed.eh;
  }
  if (typeof parsed.es === 'number' && Number.isFinite(parsed.es) && parsed.es >= 0.1 && parsed.es <= 0.6) {
    newState.emojiSize = parsed.es;
  }
  if (typeof parsed.ec === 'string' && ['L', 'M', 'Q', 'H'].includes(parsed.ec)) {
    newState.errorCorrection = parsed.ec as ErrorCorrection;
  }
  if (typeof parsed.qrRadius === 'number' && Number.isFinite(parsed.qrRadius) && parsed.qrRadius >= 0 && parsed.qrRadius <= 100) {
    newState.qrRadius = Math.round(parsed.qrRadius);
  }

  return newState;
}

export function loadFromUrl(): boolean {
  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : '');
  const q = url.searchParams.get('q') || hashParams.get('q') || (url.hash.length > 1 && !url.hash.includes('=') ? url.hash.slice(1) : null);

  if (q) {
    try {
      const decompressed = LZString.decompressFromEncodedURIComponent(q);
      if (decompressed) {
        const parsed = JSON.parse(decompressed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const newState = parseMinimalObject(parsed);
          if (Object.keys(newState).length > 0) {
            store.replaceFromUrl(newState);
            return true;
          }
        }
      }
    } catch (e) {
      console.error('Failed to parse compressed share URL', e);
    }
  }

  // Also support plain query parameters (?data=..., ?text=..., ?url=..., ?fg=..., ?bg=..., etc.)
  const params = url.searchParams;
  const plainState: Partial<AppState> = {};

  const rawData = params.get('data') ?? params.get('text') ?? params.get('url') ?? params.get('d');
  if (rawData !== null && rawData.length > 0) {
    plainState.data = rawData.slice(0, 4096);
  }

  const rawFg = params.get('fg') ?? params.get('fgColor') ?? params.get('f');
  if (rawFg) {
    const normalizedFg = rawFg.startsWith('#') ? rawFg : `#${rawFg}`;
    if (/^#[0-9a-fA-F]{6}$/.test(normalizedFg)) plainState.fgColor = normalizedFg;
  }

  const rawBg = params.get('bg') ?? params.get('bgColor') ?? params.get('b');
  if (rawBg) {
    const normalizedBg = rawBg.startsWith('#') ? rawBg : `#${rawBg}`;
    if (/^#[0-9a-fA-F]{6}$/.test(normalizedBg)) plainState.bgColor = normalizedBg;
  }

  const rawTrans = params.get('transparent') ?? params.get('t');
  if (rawTrans === '1' || rawTrans === 'true') plainState.transparentBg = true;
  else if (rawTrans === '0' || rawTrans === 'false') plainState.transparentBg = false;

  const rawDots = params.get('dots') ?? params.get('dotStyle') ?? params.get('ds');
  if (rawDots && ['square', 'dots', 'rounded'].includes(rawDots)) {
    plainState.dotStyle = rawDots as DotType;
  }

  const rawEc = (params.get('ec') ?? params.get('errorCorrection'))?.toUpperCase();
  if (rawEc && ['L', 'M', 'Q', 'H'].includes(rawEc)) {
    plainState.errorCorrection = rawEc as ErrorCorrection;
  }

  const rawSize = Number(params.get('size') ?? params.get('s'));
  if (Number.isFinite(rawSize) && rawSize >= 64 && rawSize <= 2048) {
    plainState.size = Math.round(rawSize);
  }

  const rawMargin = params.get('margin') ?? params.get('m');
  if (rawMargin !== null && rawMargin !== '') {
    const mNum = Number(rawMargin);
    if (Number.isFinite(mNum) && mNum >= 0 && mNum <= 25) {
      plainState.margin = Math.round(mNum);
    }
  }

  const rawRadius = params.get('radius') ?? params.get('qrRadius');
  if (rawRadius !== null && rawRadius !== '') {
    const rNum = Number(rawRadius);
    if (Number.isFinite(rNum) && rNum >= 0 && rNum <= 100) {
      plainState.qrRadius = Math.round(rNum);
    }
  }

  const rawEm = params.get('emojiMode') ?? params.get('em');
  if (rawEm && ['none', 'image', 'text'].includes(rawEm)) {
    plainState.emojiMode = rawEm as EmojiMode;
  }

  const rawEt = params.get('emojiText') ?? params.get('et');
  if (rawEt !== null && rawEt.length > 0) {
    plainState.emojiText = rawEt.slice(0, 50);
  }

  if (Object.keys(plainState).length > 0) {
    store.replaceFromUrl(plainState);
    return true;
  }

  return false;
}
