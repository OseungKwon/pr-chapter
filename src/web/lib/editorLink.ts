import type { EditorOpenMode } from '../../shared/types';

const STORAGE_KEY = 'pr-chapter:editor-open-mode';

export function getEditorOpenMode(): EditorOpenMode {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'cursor-url' || val === 'copy' || val === 'vscode-url') return val;
  } catch {
    // ignore storage errors
  }
  return 'vscode-url';
}

export function setEditorOpenMode(mode: EditorOpenMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function buildEditorHref(
  repoRoot: string | undefined,
  filePath: string,
  line: number,
  mode: EditorOpenMode = getEditorOpenMode(),
): string | null {
  if (!repoRoot || mode === 'copy') return null;
  const cleanRoot = repoRoot.replace(/\/+$/, '');
  const scheme = mode === 'cursor-url' ? 'cursor' : 'vscode';
  return `${scheme}://file/${cleanRoot}/${filePath}:${line}`;
}

export function getEditorLabel(mode: EditorOpenMode = getEditorOpenMode()): string {
  if (mode === 'cursor-url') return 'Cursor';
  if (mode === 'copy') return '경로 복사';
  return 'VS Code';
}
