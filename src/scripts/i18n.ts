import { store, type AppState } from './store';

interface Dictionary {
  copiedMsg: string;
  savedMsg: string;
  copyFailedMsg: string;
  saveFailedMsg: string;
  resetDoneMsg: string;
  loadHistory: string;
  deleteLabel: string;
  qrPreviewLabel: string;
}

export const dictionaries = {
  ja: {
    copiedMsg: 'URLをコピーしました',
    savedMsg: '保存しました',
    copyFailedMsg: 'コピーに失敗しました。手動でコピーしてください',
    saveFailedMsg: '保存に失敗しました',
    resetDoneMsg: 'デザイン設定をリセットしました',
    loadHistory: '再利用',
    deleteLabel: '削除',
    qrPreviewLabel: '生成されたQRコードプレビュー',
  },
  en: {
    copiedMsg: 'URL Copied',
    savedMsg: 'Saved',
    copyFailedMsg: 'Copy failed. Please copy manually',
    saveFailedMsg: 'Save failed',
    resetDoneMsg: 'Design settings reset',
    loadHistory: 'Reuse',
    deleteLabel: 'Delete',
    qrPreviewLabel: 'Generated QR code preview',
  },
  zh: {
    copiedMsg: '链接已复制',
    savedMsg: '已保存',
    copyFailedMsg: '复制失败，请手动复制',
    saveFailedMsg: '保存失败',
    resetDoneMsg: '已重置设计设置',
    loadHistory: '重用',
    deleteLabel: '删除',
    qrPreviewLabel: '生成的二维码预览',
  },
  es: {
    copiedMsg: 'URL copiada',
    savedMsg: 'Guardado',
    copyFailedMsg: 'Error al copiar. Copia manualmente',
    saveFailedMsg: 'Error al guardar',
    resetDoneMsg: 'Ajustes de diseño restablecidos',
    loadHistory: 'Reutilizar',
    deleteLabel: 'Eliminar',
    qrPreviewLabel: 'Vista previa del código QR generado',
  }
} satisfies Record<AppState['language'], Dictionary>;

export type LangKey = keyof typeof dictionaries;
export type DictKey = keyof typeof dictionaries['ja'];

export function t(key: DictKey): string {
  const lang = store.state.language as LangKey;
  const dict = dictionaries[lang] || dictionaries['en'];
  return dict[key] || dictionaries['en'][key] || key;
}
