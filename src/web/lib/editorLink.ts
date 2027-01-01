import { useSyncExternalStore } from 'react';
import type { EditorOpenMode } from '../../shared/types';

const STORAGE_KEY = 'pr-chapter:editor-open-mode';
const listeners = new Set<() => void>();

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
  for (const listener of listeners) {
    listener();
  }
}

function subscribeEditorOpenMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useEditorOpenMode(): EditorOpenMode {
  return useSyncExternalStore(subscribeEditorOpenMode, getEditorOpenMode, () => 'vscode-url');
}

export function buildEditorHref(
  repoRoot: string | undefined,
  filePath: string,
  line: number,
  mode: EditorOpenMode = getEditorOpenMode(),
): string | null {
  if (!repoRoot || mode === 'copy') return null;
  const cleanRoot = repoRoot.replace(/\/+$/, '');
  const normalizedRoot = cleanRoot.startsWith('/') ? cleanRoot : `/${cleanRoot}`;
  const cleanPath = filePath.replace(/^\/+/, '');
  const scheme = mode === 'cursor-url' ? 'cursor' : 'vscode';
  return encodeURI(`${scheme}://file${normalizedRoot}/${cleanPath}:${line}`);
}

export function getEditorLabel(mode: EditorOpenMode = getEditorOpenMode()): string {
  if (mode === 'cursor-url') return 'Cursor';
  if (mode === 'copy') return '경로 복사';
  return 'VS Code';
}
