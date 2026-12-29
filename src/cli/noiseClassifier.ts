import type { DiffHunk, HunkLayer } from '../shared/types.js';

const TEST_PATH_PATTERNS = [
  /(^|\/)__tests__\//i,
  /(^|\/)tests?\//i,
  /\.(test|spec)\.[a-z0-9]+$/i,
  /_test\.(go|py|rs|rb)$/i,
  /Test\.(java|kt|cs|swift)$/,
  /\.stories\.[a-z0-9]+$/i,
];

const GENERATED_OR_LOCK_PATTERNS = [
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Gemfile\.lock|go\.sum)$/i,
  /\.snap$/i,
  /\.min\.(js|css)$/i,
  /(^|\/)dist\//i,
  /\.generated\.[a-z0-9]+$/i,
];

const CONFIG_PATTERNS = [
  /(^|\/)(\.eslintrc.*|\.prettierrc.*|tsconfig.*\.json|vite\.config\..*|package\.json|Dockerfile.*|docker-compose.*\.ya?ml)$/i,
  /(^|\/)(settings?|config|constants?)\.[a-z0-9]+$/i,
  /(Settings|Config)\.[a-z0-9]+$/,
  /\.(ya?ml|toml|env\.example|ini)$/i,
];

const TYPES_PATTERNS = [
  /(^|\/)(types?|interfaces?|schemas?|models?|dto)\//i,
  /(^|\/)(types?|interfaces?|schemas?|models?|dto)\.[a-z0-9]+$/i,
  /\.(types?|d|schema|dto)\.[a-z0-9]+$/i,
];

const CALLER_PATTERNS = [
  /(^|\/)(routes?|controllers?|pages?|views?|app|cli|entrypoints?|components?)\//i,
  /(route|controller|index)\.[a-z0-9]+$/i,
];

function stripFormatting(text: string): string {
  return text.replace(/[\s;,]+/g, '');
}

function isImportOnlyLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  return (
    /^import\b/.test(t) ||
    /^export\s+\{/.test(t) ||
    /^from\s+['"]/.test(t) ||
    /^use\s+[a-zA-Z0-9_:]+/.test(t) ||
    /^require\(/.test(t)
  );
}

function isCommentOnlyLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  return (
    t.startsWith('//') ||
    t.startsWith('/*') ||
    t.startsWith('*') ||
    t.startsWith('*/') ||
    t.startsWith('#')
  );
}

export function classifyHunk(hunk: DiffHunk): DiffHunk {
  const { filePath, lines } = hunk;

  if (GENERATED_OR_LOCK_PATTERNS.some((re) => re.test(filePath))) {
    return {
      ...hunk,
      layer: 'noise',
      isTest: false,
      isNoise: true,
      noiseReason: '잠금/자동생성 파일',
    };
  }

  const changedAdd = lines.filter((l) => l.type === 'add').map((l) => l.content);
  const changedDel = lines.filter((l) => l.type === 'del').map((l) => l.content);
  const allChanged = [...changedAdd, ...changedDel];

  if (allChanged.length > 0) {
    // 1. Whitespace / formatting / semicolon only
    const normAdd = changedAdd.map(stripFormatting).filter(Boolean).join('\n');
    const normDel = changedDel.map(stripFormatting).filter(Boolean).join('\n');
    if (normAdd === normDel) {
      return {
        ...hunk,
        layer: 'noise',
        isTest: false,
        isNoise: true,
        noiseReason: '포매팅·공백 변경',
      };
    }

    // 2. Import reordering or pure import tweaks
    if (allChanged.every(isImportOnlyLine)) {
      return {
        ...hunk,
        layer: 'noise',
        isTest: false,
        isNoise: true,
        noiseReason: 'import 정리',
      };
    }

    // 3. Comment-only edits
    if (allChanged.every(isCommentOnlyLine)) {
      return {
        ...hunk,
        layer: 'noise',
        isTest: false,
        isNoise: true,
        noiseReason: '주석 수정',
      };
    }
  }

  if (TEST_PATH_PATTERNS.some((re) => re.test(filePath))) {
    return {
      ...hunk,
      layer: 'test',
      isTest: true,
      isNoise: false,
    };
  }

  let layer: HunkLayer = 'logic';
  if (CONFIG_PATTERNS.some((re) => re.test(filePath))) {
    layer = 'config';
  } else if (TYPES_PATTERNS.some((re) => re.test(filePath))) {
    layer = 'types';
  } else if (CALLER_PATTERNS.some((re) => re.test(filePath))) {
    layer = 'caller';
  }

  return {
    ...hunk,
    layer,
    isTest: false,
    isNoise: false,
  };
}
