import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

function escapeAttr(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeNode(node) {
  if (node.nodeType === 3) return node.textContent ?? '';
  const attrs = [...node._attrs.entries()]
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join('');
  const styleEntries = Object.entries(node.style).filter(([, v]) => v !== '' && v !== undefined);
  const styleAttr = styleEntries.length > 0 && !node._attrs.has('style')
    ? ` style="${escapeAttr(styleEntries.map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}: ${v}`).join('; '))}"`
    : '';
  const children = node.childNodes.map(serializeNode).join('');
  if (children.length === 0) return `<${node.tagName}${attrs}${styleAttr}/>`;
  return `<${node.tagName}${attrs}${styleAttr}>${children}</${node.tagName}>`;
}

class MiniElement {
  constructor(tagName, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    this.nodeType = 1;
    this.tagName = tagName;
    this.namespaceURI = namespaceURI;
    this._attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.style = {};
    this.width = 0;
    this.height = 0;
    this.innerHTML = '';
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }

  setAttribute(name, value) {
    this._attrs.set(name, String(value));
  }

  setAttributeNS(_ns, name, value) {
    this._attrs.set(name, String(value));
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  removeAttribute(name) {
    this._attrs.delete(name);
  }

  appendChild(child) {
    if (child.parentNode) {
      const idx = child.parentNode.childNodes.indexOf(child);
      if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) {
      const oldIdx = child.parentNode.childNodes.indexOf(child);
      if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1);
    }
    const idx = this.childNodes.indexOf(ref);
    if (idx < 0) return this.appendChild(child);
    child.parentNode = this;
    this.childNodes.splice(idx, 0, child);
    return child;
  }

  replaceChildren(...nodes) {
    for (const old of this.childNodes) old.parentNode = null;
    this.childNodes = [];
    for (const node of nodes) this.appendChild(node);
  }

  cloneNode(deep = false) {
    const clone = new MiniElement(this.tagName, this.namespaceURI);
    for (const [k, v] of this._attrs.entries()) clone._attrs.set(k, v);
    clone.style = { ...this.style };
    clone.width = this.width;
    clone.height = this.height;
    if (deep) {
      for (const child of this.childNodes) clone.appendChild(child.cloneNode(true));
    }
    return clone;
  }

  querySelector(selector) {
    const matchTag = selector.toLowerCase();
    for (const child of this.childNodes) {
      if (child.tagName.toLowerCase() === matchTag) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }

  querySelectorAll(selector) {
    const results = [];
    const matchTag = selector.toLowerCase();
    for (const child of this.childNodes) {
      if (child.tagName.toLowerCase() === matchTag) results.push(child);
      results.push(...child.querySelectorAll(selector));
    }
    return results;
  }

  getContext(type) {
    if (this.tagName.toLowerCase() !== 'canvas' || type !== '2d') return null;
    canvasCalls.push({ width: this.width, height: this.height });
    return {
      font: '',
      filter: '',
      textAlign: '',
      textBaseline: '',
      fillStyle: '',
      measureText: (text) => ({
        width: String(text).length * 20,
        actualBoundingBoxAscent: 32,
        actualBoundingBoxDescent: 8,
      }),
      fillText: (text, x, y) => {
        canvasDrawCalls.push({ text, x, y, font: this.font });
      },
      clearRect: () => {},
      drawImage: () => {},
    };
  }

  toDataURL(mime = 'image/png') {
    const payload = Buffer.from(`${this.tagName}:${this.width}x${this.height}`).toString('base64');
    return `data:${mime};base64,${payload}`;
  }
}

let previewContainer = null;
let canvasCalls = [];
let canvasDrawCalls = [];
let onlineState = true;
let timers = [];
let nextTimerId = 1;

class MiniImage {
  constructor() {
    this.crossOrigin = '';
    this.complete = false;
    this.onload = null;
    this.onerror = null;
    this._src = '';
    this.width = 64;
    this.height = 64;
  }
  get src() { return this._src; }
  set src(val) {
    this._src = val;
    this.complete = true;
    // Trigger onload synchronously only for data URIs (avoid network in tests)
    if (String(val).startsWith('data:') && typeof this.onload === 'function') {
      this.onload();
    }
  }
}

globalThis.document = {
  createElement: (tag) => new MiniElement(tag),
  createElementNS: (ns, tag) => new MiniElement(tag, ns),
  getElementById: (id) => (id === 'qr-preview' ? previewContainer : null),
};

globalThis.window = {
  document: globalThis.document,
  Image: MiniImage,
  XMLHttpRequest: class {
    open(_method, url) {
      if (!String(url).startsWith('data:')) {
        throw new Error(`Unexpected network request in test: ${url}`);
      }
      this._url = url;
    }
    send() {
      this.response = this._url;
      if (typeof this.onload === 'function') this.onload();
    }
  },
  FileReader: class {
    readAsDataURL(data) {
      this.result = data;
      if (typeof this.onloadend === 'function') this.onloadend();
    }
  },
  location: { href: 'https://qr.manpuc.me/ja/', pathname: '/ja/', search: '', hash: '' },
  history: { replaceState: () => {} },
  setTimeout: () => {
    const id = nextTimerId++;
    timers.push(id);
    return id;
  },
  clearTimeout: (id) => {
    timers = timers.filter((t) => t !== id);
  },
  XMLSerializer: class {
    serializeToString(node) {
      return serializeNode(node);
    }
  },
};

globalThis.XMLSerializer = globalThis.window.XMLSerializer;
globalThis.Image = MiniImage;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    get onLine() { return onlineState; },
  },
});

const { store, defaultState } = await import('../src/scripts/store.ts');
const { generateQR, serializeSvg, getRawBlob } = await import('../src/scripts/qr-generator.ts');

function decodeSvgDataUri(uri) {
  assert.ok(uri.startsWith('data:image/svg+xml;charset=utf-8,'));
  return decodeURIComponent(uri.slice('data:image/svg+xml;charset=utf-8,'.length));
}

beforeEach(() => {
  previewContainer = new MiniElement('div');
  canvasCalls = [];
  canvasDrawCalls = [];
  onlineState = true;
  timers = [];
  store.state = { ...defaultState };
});

describe('qr-generator: serializeSvg', () => {
  it('clones SVG without mutating original and sets dimensions, viewBox, style, and xmlns', () => {
    const orig = new MiniElement('svg', 'http://www.w3.org/2000/svg');
    const serialized = serializeSvg(orig, 300);

    assert.equal(orig.getAttribute('width'), null);
    assert.equal(orig.getAttribute('xmlns'), null);
    assert.match(serialized, /width="300"/);
    assert.match(serialized, /height="300"/);
    assert.match(serialized, /viewBox="0 0 300 300"/);
    assert.match(serialized, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(serialized, /xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/);
    assert.match(serialized, /width: 300px; height: 300px/);
  });

  it('preserves an existing xmlns attribute', () => {
    const orig = new MiniElement('svg', 'http://www.w3.org/2000/svg');
    orig.setAttribute('xmlns', 'urn:custom-svg-ns');
    const serialized = serializeSvg(orig, 128);
    assert.match(serialized, /xmlns="urn:custom-svg-ns"/);
  });
});

describe('qr-generator: generateQR', () => {
  it('generates SVG data URI with XML declaration, viewBox, and mounts <svg> into container', async () => {
    const uri = await generateQR(defaultState, previewContainer);
    const svgText = decodeSvgDataUri(uri);

    assert.ok(svgText.startsWith('<?xml version="1.0" standalone="no"?>\r\n'));
    assert.match(svgText, /viewBox="0 0 256 256"/);
    assert.ok(previewContainer.querySelector('svg'));
  });

  it('falls back to default URL when data is empty', async () => {
    const uri = await generateQR({ ...defaultState, data: '' }, previewContainer);
    const svgText = decodeSvgDataUri(uri);
    assert.match(svgText, /<svg/);
    assert.ok(previewContainer.querySelector('svg'));
  });

  it('supports square, dots, rounded styles and transparent background', async () => {
    for (const dotStyle of ['square', 'dots', 'rounded']) {
      const container = new MiniElement('div');
      const uri = await generateQR(
        { ...defaultState, dotStyle, transparentBg: true },
        container
      );
      const svgText = decodeSvgDataUri(uri);
      assert.match(svgText, /<svg/);
      assert.ok(container.querySelector('svg'));
    }
  });

  it('wraps internal SVG nodes with qr-frame-clip when qrRadius > 0 and omits clip when qrRadius === 0', async () => {
    const roundedContainer = new MiniElement('div');
    const roundedUri = await generateQR(
      { ...defaultState, qrRadius: 20, size: 256 },
      roundedContainer
    );
    const roundedSvg = roundedContainer.querySelector('svg');
    const roundedText = decodeSvgDataUri(roundedUri);

    assert.equal(roundedSvg.getAttribute('clip-path'), null);
    assert.equal(roundedContainer.style.borderRadius, '10%');
    assert.equal(roundedContainer.style.overflow, 'hidden');
    assert.match(roundedText, /<clipPath id="qr-frame-clip-[a-z0-9]+">/);
    assert.match(roundedText, /<g clip-path="url\(#qr-frame-clip-[a-z0-9]+\)">/);
    assert.match(roundedText, /rx="25\.6"/);
    assert.match(roundedText, /ry="25\.6"/);

    const sharpContainer = new MiniElement('div');
    const sharpUri = await generateQR(
      { ...defaultState, qrRadius: 0 },
      sharpContainer
    );
    const sharpText = decodeSvgDataUri(sharpUri);
    assert.equal(sharpContainer.style.borderRadius, '0%');
    assert.doesNotMatch(sharpText, /qr-frame-clip-/);
  });

  it('embeds offscreen canvas image when emojiMode is text', async () => {
    const uri = await generateQR(
      { ...defaultState, emojiMode: 'text', emojiText: 'QR', errorCorrection: 'H' },
      previewContainer
    );
    const svgText = decodeSvgDataUri(uri);

    assert.ok(canvasCalls.length > 0);
    assert.ok(canvasDrawCalls.some((c) => c.text === 'QR'));
    assert.match(svgText, /<image[^>]*data:image\/png;base64,/);
  });

  it('falls back to text canvas rendering when emojiMode is image and navigator.onLine is false', async () => {
    onlineState = false;
    const uri = await generateQR(
      { ...defaultState, emojiMode: 'image', emojiText: '🚀', errorCorrection: 'H' },
      previewContainer
    );
    const svgText = decodeSvgDataUri(uri);

    assert.ok(canvasCalls.length > 0);
    assert.ok(canvasDrawCalls.some((c) => c.text === '🚀'));
    assert.match(svgText, /<image[^>]*data:image\/png;base64,/);
  });
});

describe('qr-generator: getRawBlob', () => {
  it('returns an image/svg+xml Blob containing XML declaration and serialized SVG', async () => {
    await generateQR(defaultState, previewContainer);
    const blob = await getRawBlob('svg');

    assert.ok(blob instanceof Blob);
    assert.equal(blob.type, 'image/svg+xml;charset=utf-8');
    const text = await blob.text();
    assert.ok(text.startsWith('<?xml version="1.0" standalone="no"?>\r\n'));
    assert.match(text, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(text, /viewBox="0 0 256 256"/);
  });
});
