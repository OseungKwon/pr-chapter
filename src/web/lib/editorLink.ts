import { useSyncExternalStore } from 'react';
import type { EditorOpenMode } from '../../shared/types';

const STORAGE_KEY = 'pr-chapter:editor-open-mode';
const CUSTOM_STORAGE_KEY = 'pr-chapter:editor-custom-template';
const listeners = new Set<() => void>();

export interface EditorLinkConfig {
  mode: EditorOpenMode;
  customTemplate: string;
}

const VALID_MODES = new Set<EditorOpenMode>([
  'vscode-url',
  'cursor-url',
  'antigravity-url',
  'windsurf-url',
  'zed-url',
  'copy',
  'custom',
]);

const SCHEME_BY_MODE: Partial<Record<EditorOpenMode, string>> = {
  'vscode-url': 'vscode',
  'cursor-url': 'cursor',
  'antigravity-url': 'antigravity',
  'windsurf-url': 'windsurf',
  'zed-url': 'zed',
};

const LABEL_BY_MODE: Partial<Record<EditorOpenMode, string>> = {
  'vscode-url': 'VS Code',
  'cursor-url': 'Cursor',
  'antigravity-url': 'Antigravity',
  'windsurf-url': 'Windsurf',
  'zed-url': 'Zed',
};

let cachedSnapshot: EditorLinkConfig | null = null;

function readConfigFromStorage(): EditorLinkConfig {
  let mode: EditorOpenMode = 'vscode-url';
  let customTemplate = '';
  try {
    const rawMode = localStorage.getItem(STORAGE_KEY) as EditorOpenMode | null;
    if (rawMode && VALID_MODES.has(rawMode)) mode = rawMode;
    customTemplate = localStorage.getItem(CUSTOM_STORAGE_KEY)?.trim() ?? '';
  } catch {
    // ignore storage errors
  }
  return { mode, customTemplate };
}

export function getEditorLinkConfig(): EditorLinkConfig {
  if (!cachedSnapshot) {
    cachedSnapshot = readConfigFromStorage();
  }
  return cachedSnapshot;
}

export function getEditorOpenMode(): EditorOpenMode {
  return getEditorLinkConfig().mode;
}

export function setEditorOpenMode(mode: EditorOpenMode, customTemplate?: string): void {
  const prev = getEditorLinkConfig();
  const nextCustom = customTemplate !== undefined ? customTemplate.trim() : prev.customTemplate;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
    if (customTemplate !== undefined) {
      localStorage.setItem(CUSTOM_STORAGE_KEY, nextCustom);
    }
  } catch {
    // ignore storage errors
  }
  cachedSnapshot = { mode, customTemplate: nextCustom };
  for (const listener of listeners) {
    listener();
  }
}

function subscribeEditorLinkConfig(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const SERVER_SNAPSHOT: EditorLinkConfig = { mode: 'vscode-url', customTemplate: '' };

export function useEditorLinkConfig(): EditorLinkConfig {
  return useSyncExternalStore(
    subscribeEditorLinkConfig,
    getEditorLinkConfig,
    () => SERVER_SNAPSHOT,
  );
}

export function useEditorOpenMode(): EditorOpenMode {
  return useEditorLinkConfig().mode;
}

export function buildEditorHref(
  repoRoot: string | undefined,
  filePath: string,
  line: number,
  mode: EditorOpenMode = getEditorOpenMode(),
  customTemplate: string = getEditorLinkConfig().customTemplate,
): string | null {
  if (!repoRoot || mode === 'copy') return null;
  const cleanRoot = repoRoot.replace(/\/+$/, '');
  const normalizedRoot = cleanRoot.startsWith('/') ? cleanRoot : `/${cleanRoot}`;
  const cleanPath = filePath.replace(/^\/+/, '');
  const fullPath = `${normalizedRoot}/${cleanPath}`;

  if (mode === 'custom') {
    const raw = customTemplate.trim();
    if (!raw) return null;
    if (raw.includes('://')) {
      const hasPath = raw.includes('{path}');
      const replaced = raw
        .replace(/\{path\}/g, fullPath)
        .replace(/\{line\}/g, String(line));
      return encodeURI(hasPath ? replaced : `${replaced.replace(/\/+$/, '')}${fullPath}:${line}`);
    }
    const scheme = raw.replace(/:\/\/.*$/, '').replace(/:+$/, '');
    if (!scheme) return null;
    return encodeURI(`${scheme}://file${fullPath}:${line}`);
  }

  const scheme = SCHEME_BY_MODE[mode] ?? 'vscode';
  return encodeURI(`${scheme}://file${fullPath}:${line}`);
}

export function getEditorLabel(
  mode: EditorOpenMode = getEditorOpenMode(),
  customTemplate: string = getEditorLinkConfig().customTemplate,
): string {
  if (mode === 'copy') return '경로 복사';
  if (mode === 'custom') {
    const raw = customTemplate.trim();
    if (raw) {
      const scheme = raw.split('://')[0]?.replace(/:+$/, '');
      if (scheme) return scheme;
    }
    return '에디터';
  }
  return LABEL_BY_MODE[mode] ?? 'VS Code';
}
