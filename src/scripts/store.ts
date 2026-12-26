export type DotType = 'square' | 'dots' | 'rounded';
export type EmojiMode = 'text' | 'image' | 'none';
export type ErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export interface AppState {
  data: string;
  size: number;
  margin: number;
  fgColor: string;
  bgColor: string;
  transparentBg: boolean;
  dotStyle: DotType;
  emojiMode: EmojiMode;
  emojiText: string;
  emojiFont: string;
  emojiFontWeight: number;
  emojiHue: number;
  emojiSize: number;
  errorCorrection: ErrorCorrection;
  theme: 'light' | 'dark' | 'auto';
  language: 'ja' | 'en' | 'zh' | 'es';
  qrRadius: number; // QRコード背景の角丸
}

export const defaultState: AppState = {
  data: 'https://qr.manpuc.me/',
  size: 256,
  margin: 5,
  fgColor: '#000000',
  bgColor: '#ffffff',
  transparentBg: false,
  dotStyle: 'rounded',
  emojiMode: 'none',
  emojiText: '🌟',
  emojiFont: 'sans-serif',
  emojiFontWeight: 700,
  emojiHue: 0,
  emojiSize: 0.4,
  errorCorrection: 'M',
  theme: 'auto',
  language: 'ja',
  qrRadius: 10,
};

type Listener = (state: AppState) => void;

function clearStaleShareUrl() {
  if (typeof window === 'undefined') return;
  try {
    if (window.location.search || window.location.hash.startsWith('#q=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  } catch {
    // Ignore history API errors in restricted contexts
  }
}

class Store {
  public state: AppState;
  private listeners: Listener[] = [];

  constructor() {
    this.state = { ...defaultState };
  }

  load() {
    try {
      // Remove legacy localStorage draft key so new tabs always start clean
      localStorage.removeItem('qr_maker_state_v2');
      const saved = sessionStorage.getItem('qr_maker_state_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          // Migrate legacy px values to percentage
          if (typeof parsed.margin === 'number' && parsed.margin > 25) {
            parsed.margin = 5;
          }
          if (typeof parsed.qrRadius === 'number' && parsed.qrRadius > 100) {
            parsed.qrRadius = 10;
          }
          this.state = { ...this.state, ...parsed };
        }
      }
    } catch (e) {
      console.error('Failed to load state', e);
    }

    try {
      const savedTheme = localStorage.getItem('manpuc-theme');
      if (savedTheme === 'light' || savedTheme === 'dark') {
        this.state.theme = savedTheme;
      } else {
        this.state.theme = 'auto';
      }
    } catch (e) {
      console.error('Failed to load theme', e);
      this.state.theme = 'auto';
    }

    // 言語判定の優先順位: 1. URLパス (/ja/, /en/, /zh/, /es/), 2. html要素の lang 属性
    if (typeof window !== 'undefined') {
      const path = window.location.pathname;
      const htmlLang = document.documentElement.lang;

      if (path.startsWith('/ja')) {
        this.state.language = 'ja';
      } else if (path.startsWith('/en')) {
        this.state.language = 'en';
      } else if (path.startsWith('/zh')) {
        this.state.language = 'zh';
      } else if (path.startsWith('/es')) {
        this.state.language = 'es';
      } else if (htmlLang === 'en') {
        this.state.language = 'en';
      } else if (htmlLang === 'zh') {
        this.state.language = 'zh';
      } else if (htmlLang === 'es') {
        this.state.language = 'es';
      } else {
        this.state.language = 'ja';
      }
    }
    // 初期状態をUIに反映
    this.notify();
  }

  save() {
    try {
      sessionStorage.setItem('qr_maker_state_v2', JSON.stringify({
        data: this.state.data,
        size: this.state.size,
        margin: this.state.margin,
        fgColor: this.state.fgColor,
        bgColor: this.state.bgColor,
        transparentBg: this.state.transparentBg,
        dotStyle: this.state.dotStyle,
        emojiMode: this.state.emojiMode,
        emojiText: this.state.emojiText,
        emojiFont: this.state.emojiFont,
        emojiFontWeight: this.state.emojiFontWeight,
        emojiHue: this.state.emojiHue,
        emojiSize: this.state.emojiSize,
        errorCorrection: this.state.errorCorrection,
        qrRadius: this.state.qrRadius,
      }));
      localStorage.setItem('qr_maker_lang', this.state.language);
    } catch (e) {
      console.error('Failed to save state', e);
    }
  }

  update(partial: Partial<AppState>, noNotify = false) {
    this.state = { ...this.state, ...partial };
    this.save();
    clearStaleShareUrl();
    if (!noNotify) {
      this.notify();
    }
  }

  replaceFromUrl(partial: Partial<AppState>) {
    const { theme, language } = this.state;
    this.state = { ...defaultState, theme, language, ...partial };
    this.save();
    this.notify();
  }

  resetDesign() {
    const { data, theme, language } = this.state;
    this.state = { ...defaultState, data, theme, language };
    this.save();
    clearStaleShareUrl();
    this.notify();
  }

  subscribe(listener: Listener) {
    this.listeners.push(listener);
    listener(this.state);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  notify() {
    this.listeners.forEach(l => l(this.state));
  }
}

export const store = new Store();
