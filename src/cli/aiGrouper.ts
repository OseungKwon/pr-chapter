import { execFile, spawn } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { githubCliEnvironment } from './githubCli.js';
import crypto from 'node:crypto';
import type { CacheTtlDays } from '../shared/cacheSettings.js';
import type {
  AiBlockProgress,
  AiEngineId,
  AiTimeoutSeconds,
  AnalyzeStageId,
  CoverageReport,
  DiffHunk,
  FeatureGroup,
  HunkLayer,
  Language,
  PrSourceMeta,
  ReasoningEffort,
  ReviewSession,
} from '../shared/types.js';

export type AnalyzeProgressCallback = (event: {
  stage: AnalyzeStageId;
  label: string;
  labelValues?: Array<string | number>;
  detail?: string;
  detailValues?: Array<string | number>;
  receivedBytes?: number;
  logChunk?: string;
  aiBlocks?: AiBlockProgress;
}) => void;
import { trackAiBlocks } from './aiBlockProgress.js';
import {
  buildReviewDelta,
  computeDiffHash,
  getSeenSnapshotKey,
  readCachedSession,
  readLatestCachedSessionForPr,
  readSeenSnapshot,
  writeCachedSession,
} from './cacheStore.js';
import {
  buildIncrementalPrompt,
  mergeIncrementalGroups,
  planIncrementalGrouping,
} from './incrementalGrouper.js';
import { buildSymbolGraph } from './symbolGraph.js';
import { attachExternalCallers } from './blastRadius.js';
import { attachRiskSignals } from './riskSignals.js';
import { fetchExistingPrComments } from './prComments.js';

const execFileAsync = promisify(execFile);

const LAYER_ORDER: Record<HunkLayer, number> = {
  config: 0,
  types: 1,
  logic: 2,
  caller: 3,
  test: 4,
  noise: 5,
};

const ENGINE_LABELS: Record<AiEngineId, string> = {
  agy: 'Antigravity CLI (agy) · 로컬 분석',
  claude: 'Claude CLI · 로컬 분석',
  gemini: 'Gemini CLI · 로컬 분석',
  codex: 'Codex CLI · 로컬 분석',
  heuristic: '규칙 기반 로컬 분류',
};

export function aiCliEnvironment(): NodeJS.ProcessEnv {
  const env = githubCliEnvironment();
  const paths = (env.PATH || '/usr/bin:/bin').split(delimiter);
  // Background launches can omit the active Node installation's bin directory.
  const searchPath = [...new Set([...paths, dirname(process.execPath), join(homedir(), '.local', 'bin')])];
  return { ...env, PATH: searchPath.join(delimiter) };
}

const CLI_ENGINES_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedCliEngines: {
  fetchedAt: number;
  path: string;
  engines: Array<'agy' | 'claude' | 'gemini' | 'codex'>;
} | null = null;

export async function detectAvailableCliEngines(): Promise<Array<'agy' | 'claude' | 'gemini' | 'codex'>> {
  const searchPath = aiCliEnvironment().PATH ?? '';
  if (cachedCliEngines?.path === searchPath && Date.now() - cachedCliEngines.fetchedAt < CLI_ENGINES_CACHE_TTL_MS) {
    return cachedCliEngines.engines;
  }
  const candidates: Array<'agy' | 'claude' | 'gemini' | 'codex'> = ['agy', 'claude', 'codex', 'gemini'];
  const pathDirs = searchPath.split(delimiter).filter(Boolean);
  const isWin = process.platform === 'win32';
  const exts = isWin ? ['', '.exe', '.cmd', '.bat'] : [''];
  const mode = isWin ? fsConstants.F_OK : fsConstants.X_OK;
  const checks = await Promise.all(
    candidates.map(async (bin) => {
      const probes = pathDirs.flatMap((dir) =>
        exts.map((ext) =>
          access(join(dir, `${bin}${ext}`), mode).then(() => true, () => false),
        ),
      );
      return (await Promise.all(probes)).some(Boolean) ? bin : null;
    }),
  );
  const engines = checks.filter((b): b is 'agy' | 'claude' | 'gemini' | 'codex' => b !== null);
  cachedCliEngines = { fetchedAt: Date.now(), path: searchPath, engines };
  return engines;
}

function sampleDiffPreview(h: DiffHunk): string {
  const changed = h.lines
    .filter((l) => l.type !== 'context')
    .map((l) => `${l.type === 'add' ? '+' : '-'}${l.content.slice(0, 140)}`);

  if (changed.length <= 16) {
    return changed.join('\n');
  }

  const head = changed.slice(0, 8);
  const tail = changed.slice(-8);
  const omitted = changed.length - 16;
  return [
    ...head,
    `... (${omitted} lines omitted) ...`,
    ...tail,
  ].join('\n');
}

function buildPrompt(
  hunks: DiffHunk[],
  meta: PrSourceMeta,
  edges: string[],
  hunkSymbols: Map<string, string[]>,
  language: Language,
): { prompt: string; shortIdToReal: Map<string, string> } {
  const outputLanguage = language === 'en' ? 'English' : 'Korean';
  const shortIdToReal = new Map<string, string>();
  const compact = hunks.map((h, idx) => {
    const shortId = `h${idx + 1}`;
    shortIdToReal.set(shortId, h.id);
    const symbols = hunkSymbols.get(h.id) ?? [];
    return {
      id: shortId,
      filePath: h.filePath,
      layer: h.layer,
      ...(h.isTest ? { isTest: true } : {}),
      ...(h.sectionHeading ? { section: h.sectionHeading } : {}),
      ...(symbols.length > 0 ? { symbols } : {}),
      diffPreview: sampleDiffPreview(h),
    };
  });

  const filePaths = Array.from(new Set(hunks.map((h) => h.filePath)));

  const contextLines: string[] = [
    `PR 제목: ${meta.title}`,
    `브랜치: ${meta.subtitle}`,
  ];

  if (meta.body) {
    contextLines.push('', 'PR 설명:', meta.body.slice(0, 1200));
  }
  if (meta.commitMessages && meta.commitMessages.length > 0) {
    contextLines.push('', '커밋 메시지:', ...meta.commitMessages.map((m) => `- ${m}`));
  }
  if (edges.length > 0) {
    contextLines.push('', 'PR 내부 파일·심볼 연결 관계:', ...edges.map((e) => `- ${e}`));
  }

  const prompt = [
    '당신은 코드 리뷰어가 PR을 기능 흐름별로 빠르게 읽을 수 있도록 변경 구간을 묶어주는 도우미입니다.',
    '코드 품질을 평가하거나 장황한 리뷰 코멘트를 쓰지 마세요. 기능 단위 묶음과 1~2문장의 짧은 요약, 주요 함수/심볼의 역할 설명만 작성하세요.',
    `Write every group title, group summary, and symbol description in ${outputLanguage}. Preserve file paths and code identifiers.`,
    ...(language === 'ko' ? ['한국어 설명에서 diff hunk는 변경 구간이라고 표현하세요.'] : []),
    '',
    ...contextLines,
    '',
    '규칙:',
    '1. groups는 2~6개 사이로, 리뷰어가 읽기 좋은 기능 흐름 순서대로 정렬하고 id를 "g1", "g2", ... 로 붙이세요.',
    '2. fileMap에 아래 입력 파일 목록의 모든 filePath를 빠짐없이 한 번씩 넣고 가장 잘 맞는 그룹 id("g1" 등)에 매핑하세요.',
    '3. 대부분의 단일 기능 파일은 fileMap만으로 충분하지만, types.ts·server.ts·App.tsx·en.json처럼 한 파일 안에 서로 다른 기능의 변경 구간이 섞인 공용 파일은 반드시 hunkOverrides에 짧은 id("h1" 등) → 해당 기능 그룹 id를 지정해 변경 구간 단위로 분리하세요. 예: types.ts의 캐시 타입은 "g1", PR 목록 타입은 "g2"로 분리.',
    '4. 테스트 변경 구간(isTest: true)은 관련 기능 그룹으로 매핑하면 서버가 자동으로 test 영역으로 분리합니다.',
    '5. symbolNotes에는 입력 변경 구간의 symbols 중 핵심 함수/타입/인터페이스의 역할을 한 문장으로 적으세요.',
    '6. 반드시 아래 JSON 형식만 출력하고 마크다운 코드펜스나 부가 설명을 붙이지 마세요.',
    '7. 도구 호출, 파일 읽기, 셸 명령을 실행하지 말고 아래 입력만으로 즉시 JSON을 출력하세요.',
    '{"groups":[{"id":"g1","title":"<title>","summary":"<summary>"}],"fileMap":{"src/example.ts":"g1"},"hunkOverrides":{"h14":"g2"},"symbolNotes":{"handlePaymentWebhook":"<description>"}}',
    '',
    `입력 파일 목록 (${filePaths.length}개):`,
    JSON.stringify(filePaths),
    '',
    `입력 변경 구간 목록 (${compact.length}개):`,
    JSON.stringify(compact),
  ].join('\n');

  return { prompt, shortIdToReal };
}

function formatCliError(stderr: string, stdout: string, code: number | null, engine: string): string {
  const source = stderr.trim() || stdout.trim();
  const meaningful = source
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith('Warning:') &&
        !line.startsWith('Ripgrep is not available') &&
        !line.includes('is overriding the built-in skill'),
    );
  const summary =
    meaningful.length > 0
      ? meaningful.slice(-4).join(' | ').slice(0, 260)
      : source.replace(/\s+/g, ' ').slice(-260);
  return `${engine} CLI exited with ${code}${summary ? `: ${summary}` : ''}`;
}

function runCliSubprocess(
  engine: 'agy' | 'claude' | 'gemini' | 'codex',
  prompt: string,
  cwd: string,
  options: {
    model?: string;
    reasoningEffort?: ReasoningEffort;
    aiTimeoutSeconds: AiTimeoutSeconds;
    expectedIds: ReadonlySet<string>;
    fileToIds?: ReadonlyMap<string, readonly string[]>;
    onProgress?: AnalyzeProgressCallback;
    signal?: AbortSignal;
  },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const { aiTimeoutSeconds, onProgress, signal } = options;
    signal?.throwIfAborted();
    const useStdin = engine === 'claude' || engine === 'codex';
    const model = options.model?.trim();
    const effort =
      options.reasoningEffort && options.reasoningEffort !== 'default'
        ? options.reasoningEffort
        : undefined;
    let args: string[];
    if (engine === 'agy') {
      args = ['-p', prompt, '--output-format', 'text', '--print-timeout', '0'];
      if (model) args.push('--model', model);
    } else if (engine === 'claude') {
      args = ['-p', '--output-format', 'text'];
      if (model) args.push('--model', model);
      if (effort) args.push('--effort', effort);
    } else if (engine === 'gemini') {
      args = ['-p', prompt, '-o', 'text'];
      if (model) args.push('-m', model);
    } else {
      args = [
        'exec',
        '--ignore-user-config',
        '--ignore-rules',
        '--ephemeral',
        '--no-subagents',
        '--skip-git-repo-check',
        '-s',
        'read-only',
        '-',
      ];
      if (model) args.push('-m', model);
      args.push('-c', `model_reasoning_effort=${effort ?? 'low'}`);
    }

    const child = spawn(engine, args, {
      cwd,
      signal,
      killSignal: 'SIGKILL',
      stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      env: {
        ...aiCliEnvironment(),
        NO_COLOR: '1',
        TERM: process.env.TERM && process.env.TERM !== 'dumb' ? process.env.TERM : 'xterm-256color',
      },
    });

    if (useStdin) {
      child.stdin?.on('error', reject);
      child.stdin?.write(prompt);
      child.stdin?.end();
    }

    let stdout = '';
    let stderr = '';
    let receivedBytes = 0;
    let lastEmitAt = 0;
    const observeBlocks =
      onProgress && trackAiBlocks(options.expectedIds, { fileToIds: options.fileToIds });
    const filterNoisyLogChunk = (streamLabel: 'stdout' | 'stderr', chunk: string): string => {
      const normalized = chunk.replace(/\r/g, '\n');
      if (streamLabel !== 'stderr') return normalized.trim();
      return normalized
        .split('\n')
        .map((line) => line.trim())
        .filter(
          (line) =>
            line.length > 0 &&
            !line.includes('codex_mcp_startup') &&
            !line.includes('Under-development features enabled') &&
            !line.includes('rmcp::transport') &&
            !line.includes('WARNING: proceeding, even though') &&
            !line.includes('is overriding the built-in skill') &&
            !line.includes('Ripgrep is not available') &&
            line !== '--------' &&
            !line.startsWith('workdir:') &&
            !line.startsWith('model:') &&
            !line.startsWith('provider:') &&
            !line.startsWith('approval:') &&
            !line.startsWith('sandbox:') &&
            !line.startsWith('reasoning effort:') &&
            !line.startsWith('reasoning summaries:') &&
            !line.startsWith('session id:'),
        )
        .join('\n');
    };

    const emitChunk = (streamLabel: 'stdout' | 'stderr', chunk: string) => {
      if (streamLabel === 'stdout') {
        receivedBytes += Buffer.byteLength(chunk);
      }
      if (!onProgress || signal?.aborted) return;
      const aiBlocks = streamLabel === 'stdout' ? observeBlocks?.(chunk) : undefined;
      const now = Date.now();
      const text = filterNoisyLogChunk(streamLabel, chunk);
      const snippet = text.length > 240 ? text.slice(-240) : text;
      if (now - lastEmitAt < 180 && !snippet && !aiBlocks) return;
      if (!snippet && !aiBlocks && streamLabel === 'stderr') return;
      lastEmitAt = now;
      if (receivedBytes > 0) {
        onProgress({
          stage: 'ai',
          label: '{0} CLI 응답 수신 중',
          labelValues: [engine],
          detail: '{0} KB 수신',
          detailValues: [(receivedBytes / 1024).toFixed(1)],
          receivedBytes,
          aiBlocks,
          logChunk: snippet ? `[${streamLabel}] ${snippet}` : undefined,
        });
      } else {
        onProgress({
          stage: 'ai',
          label: '{0} CLI 분석 중',
          labelValues: [engine],
          receivedBytes: 0,
          logChunk: snippet ? `[${streamLabel}] ${snippet}` : undefined,
        });
      }
    };

    const timer = aiTimeoutSeconds === null
      ? undefined
      : setTimeout(() => {
          child.kill('SIGKILL');
          reject(new Error(`${engine} CLI timed out after ${aiTimeoutSeconds}s`));
        }, aiTimeoutSeconds * 1000);

    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      emitChunk('stdout', chunk);
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
      emitChunk('stderr', chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && stdout.trim()) {
        resolve(stdout);
      } else {
        reject(new Error(formatCliError(stderr, stdout, code, engine)));
      }
    });
  });
}

interface RawAiGroup {
  id?: string;
  title?: string;
  summary?: string;
  logicHunkIds?: string[];
  testHunkIds?: string[];
}

interface RawAiResponse {
  groups?: RawAiGroup[];
  fileMap?: Record<string, string>;
  hunkOverrides?: Record<string, string>;
  symbolNotes?: Record<string, string>;
}

function decodeAiGroups(
  extracted: RawAiResponse,
  nonNoiseHunks: DiffHunk[],
  shortIdToReal: Map<string, string>,
  language: Language,
): FeatureGroup[] {
  const rawGroups = extracted.groups ?? [];
  const groups: FeatureGroup[] = rawGroups.map((g, idx) => ({
    id: `grp-${idx + 1}`,
    title: g.title?.trim() || (language === 'en' ? `Feature group ${idx + 1}` : `기능 그룹 ${idx + 1}`),
    summary: (g.summary ?? '').trim(),
    kind: 'feature' as const,
    logicHunkIds: [],
    testHunkIds: [],
    noiseHunkIds: [],
  }));

  const groupIdByKey = new Map<string, FeatureGroup>();
  rawGroups.forEach((g, idx) => {
    const group = groups[idx];
    groupIdByKey.set(group.id, group);
    if (typeof g.id === 'string' && g.id.trim()) {
      groupIdByKey.set(g.id.trim(), group);
    }
    groupIdByKey.set(`g${idx + 1}`, group);
  });

  const resolveHunkId = (rawId: string): string => shortIdToReal.get(rawId) ?? rawId;

  const hasFileMap = extracted.fileMap && typeof extracted.fileMap === 'object' && Object.keys(extracted.fileMap).length > 0;
  if (hasFileMap) {
    const fileMap = extracted.fileMap!;
    const overrides = extracted.hunkOverrides && typeof extracted.hunkOverrides === 'object'
      ? extracted.hunkOverrides
      : {};
    const realOverrides = new Map<string, string>();
    for (const [rawId, targetKey] of Object.entries(overrides)) {
      if (typeof targetKey === 'string') {
        realOverrides.set(resolveHunkId(rawId.trim()), targetKey.trim());
      }
    }

    for (const h of nonNoiseHunks) {
      const targetKey = realOverrides.get(h.id) ?? fileMap[h.filePath]?.trim();
      const targetGroup = targetKey ? groupIdByKey.get(targetKey) : undefined;
      if (!targetGroup) continue;
      if (h.isTest) targetGroup.testHunkIds.push(h.id);
      else targetGroup.logicHunkIds.push(h.id);
    }
    return groups;
  }

  // Legacy fallback: groups[].logicHunkIds / testHunkIds
  rawGroups.forEach((g, idx) => {
    const targetGroup = groups[idx];
    if (Array.isArray(g.logicHunkIds)) {
      targetGroup.logicHunkIds = g.logicHunkIds.map(resolveHunkId);
    }
    if (Array.isArray(g.testHunkIds)) {
      targetGroup.testHunkIds = g.testHunkIds.map(resolveHunkId);
    }
  });
  return groups;
}

function extractJsonResponse(rawOutput: string): RawAiResponse | null {
  const firstBrace = rawOutput.indexOf('{');
  const lastBrace = rawOutput.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;

  try {
    const parsed = JSON.parse(rawOutput.slice(firstBrace, lastBrace + 1)) as RawAiResponse;
    if (Array.isArray(parsed.groups) && parsed.groups.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function domainKeyForPath(filePath: string): string | undefined {
  const parts = filePath.split('/').filter(Boolean);
  if (parts.length <= 1) return undefined;
  if (parts[0] === 'src' || parts[0] === 'app' || parts[0] === 'packages') {
    return parts[1] ?? parts[0];
  }
  return parts[0];
}

function groupHeuristically(nonNoiseHunks: DiffHunk[], language: Language): FeatureGroup[] {
  const buckets = new Map<string | undefined, { logic: DiffHunk[]; test: DiffHunk[] }>();

  for (const h of nonNoiseHunks) {
    const key = domainKeyForPath(h.filePath);
    const entry = buckets.get(key) ?? { logic: [], test: [] };
    if (h.isTest) {
      entry.test.push(h);
    } else {
      entry.logic.push(h);
    }
    buckets.set(key, entry);
  }

  let idx = 0;
  const groups: FeatureGroup[] = [];
  for (const [domain, bucket] of buckets.entries()) {
    idx++;
    const fileSet = new Set([...bucket.logic, ...bucket.test].map((h) => h.filePath.split('/').pop()));
    const filesLabel = Array.from(fileSet).slice(0, 3).join(', ');
    const moreCount = Math.max(0, fileSet.size - 3);
    const english = language === 'en';
    const suffix = moreCount > 0 ? (english ? ` and ${moreCount} more` : ` 외 ${moreCount}개 파일`) : '';
    const { length: logicCount } = bucket.logic;
    const { length: testCount } = bucket.test;
    const title = english
      ? (domain ? `Changes in ${domain}` : 'Root-level changes')
      : `${domain ?? '루트 설정'} 영역 변경`;
    const summary = english
      ? `Changes in ${filesLabel}${suffix} (logic: ${logicCount}, tests: ${testCount}).`
      : `${filesLabel}${suffix}에서 핵심 로직 변경 구간 ${logicCount}개${
          testCount > 0 ? `과 관련 테스트 변경 구간 ${testCount}개` : ''
        }을 수정했습니다.`;

    groups.push({
      id: `grp-${idx}`,
      title,
      summary,
      kind: 'feature',
      logicHunkIds: bucket.logic.map((h) => h.id),
      testHunkIds: bucket.test.map((h) => h.id),
      noiseHunkIds: [],
    });
  }

  return groups;
}

function sortByLayer(ids: string[], hunkMap: Record<string, DiffHunk>): string[] {
  return [...ids].sort((a, b) => {
    const ha = hunkMap[a];
    const hb = hunkMap[b];
    if (!ha || !hb) return 0;
    const diff = LAYER_ORDER[ha.layer] - LAYER_ORDER[hb.layer];
    if (diff !== 0) return diff;
    return ha.filePath.localeCompare(hb.filePath) || ha.newStart - hb.newStart;
  });
}

export function enforceCompleteMapping(
  rawGroups: FeatureGroup[],
  allHunks: DiffHunk[],
  language: Language = 'ko',
): { groups: FeatureGroup[]; coverage: CoverageReport } {
  const hunkMap: Record<string, DiffHunk> = {};
  for (const h of allHunks) hunkMap[h.id] = h;

  const seen = new Set<string>();
  const normalized: FeatureGroup[] = [];

  for (const g of rawGroups) {
    if (g.kind === 'noise') continue;
    const logic: string[] = [];
    const test: string[] = [];

    for (const id of [...g.logicHunkIds, ...g.testHunkIds]) {
      const h = hunkMap[id];
      if (!h || seen.has(id) || h.isNoise) continue;
      seen.add(id);
      if (h.isTest) {
        test.push(id);
      } else {
        logic.push(id);
      }
    }

    if (logic.length > 0 || test.length > 0) {
      normalized.push({
        id: g.id,
        title: g.title,
        summary: g.summary,
        kind: 'feature',
        logicHunkIds: sortByLayer(logic, hunkMap),
        testHunkIds: sortByLayer(test, hunkMap),
        noiseHunkIds: [],
      });
    }
  }

  const missedLogic: string[] = [];
  const missedTest: string[] = [];
  const noiseIds: string[] = [];

  // Build per-file majority group map from already-assigned hunks so occasional misses stay with their file.
  const fileGroupCounts = new Map<string, Map<FeatureGroup, number>>();
  for (const g of normalized) {
    for (const id of [...g.logicHunkIds, ...g.testHunkIds]) {
      const h = hunkMap[id];
      if (!h) continue;
      const counts = fileGroupCounts.get(h.filePath) ?? new Map<FeatureGroup, number>();
      counts.set(g, (counts.get(g) ?? 0) + 1);
      fileGroupCounts.set(h.filePath, counts);
    }
  }

  for (const h of allHunks) {
    if (h.isNoise) {
      noiseIds.push(h.id);
      seen.add(h.id);
      continue;
    }
    if (!seen.has(h.id)) {
      seen.add(h.id);
      const counts = fileGroupCounts.get(h.filePath);
      if (counts && counts.size > 0) {
        let bestGroup: FeatureGroup | undefined;
        let bestCount = -1;
        for (const [g, count] of counts.entries()) {
          if (count > bestCount) {
            bestGroup = g;
            bestCount = count;
          }
        }
        if (bestGroup) {
          if (h.isTest) bestGroup.testHunkIds.push(h.id);
          else bestGroup.logicHunkIds.push(h.id);
          continue;
        }
      }
      if (h.isTest) missedTest.push(h.id);
      else missedLogic.push(h.id);
    }
  }

  for (const g of normalized) {
    g.logicHunkIds = sortByLayer(g.logicHunkIds, hunkMap);
    g.testHunkIds = sortByLayer(g.testHunkIds, hunkMap);
  }

  if (missedLogic.length > 0 || missedTest.length > 0) {
    normalized.push({
      id: `grp-unassigned`,
      title: language === 'en' ? 'Other changes' : '기타 변경사항',
      summary: language === 'en'
        ? 'Changes left over after automatic grouping.'
        : '자동 분류에서 누락되지 않도록 별도로 모은 나머지 변경 구간입니다.',
      kind: 'feature',
      logicHunkIds: sortByLayer(missedLogic, hunkMap),
      testHunkIds: sortByLayer(missedTest, hunkMap),
      noiseHunkIds: [],
    });
  }

  if (noiseIds.length > 0) {
    normalized.push({
      id: 'grp-noise',
      title: language === 'en' ? 'Noise · moves, renames, and formatting' : '노이즈 · 이동/리네이밍/포매팅',
      summary: language === 'en'
        ? 'Code moves, simple renames, whitespace, import cleanup, and lockfile changes.'
        : '동작에 영향이 없는 코드 이동, 단순 변수 리네이밍, 공백·포매팅, import 정리, 잠금파일 변경을 한곳에 모았습니다.',
      kind: 'noise',
      logicHunkIds: [],
      testHunkIds: [],
      noiseHunkIds: noiseIds,
    });
  }

  const coverage: CoverageReport = {
    totalHunks: allHunks.length,
    mappedHunks: seen.size,
    logicHunks: allHunks.filter((h) => !h.isTest && !h.isNoise).length,
    testHunks: allHunks.filter((h) => h.isTest).length,
    noiseHunks: allHunks.filter((h) => h.isNoise).length,
    totalAdditions: allHunks.reduce((acc, h) => acc + h.additions, 0),
    totalDeletions: allHunks.reduce((acc, h) => acc + h.deletions, 0),
  };

  return { groups: normalized, coverage };
}

export function createDiffPreview(
  hunks: DiffHunk[],
  meta: PrSourceMeta,
  cwd: string,
  headSha?: string,
): ReviewSession {
  return {
    id: crypto.randomBytes(6).toString('hex'),
    diffHash: computeDiffHash(hunks),
    cached: false,
    analysisPending: true,
    headSha,
    repoRoot: cwd,
    generatedAt: new Date().toISOString(),
    engine: 'heuristic',
    engineLabel: ENGINE_LABELS.heuristic,
    availableCliEngines: [],
    meta,
    groups: [],
    hunks: Object.fromEntries(hunks.map((hunk) => [hunk.id, hunk])),
    coverage: {
      totalHunks: hunks.length,
      mappedHunks: 0,
      logicHunks: hunks.filter((hunk) => !hunk.isTest && !hunk.isNoise).length,
      testHunks: hunks.filter((hunk) => hunk.isTest).length,
      noiseHunks: hunks.filter((hunk) => hunk.isNoise).length,
      totalAdditions: hunks.reduce((total, hunk) => total + hunk.additions, 0),
      totalDeletions: hunks.reduce((total, hunk) => total + hunk.deletions, 0),
    },
  };
}

export async function buildReviewSession(params: {
  hunks: DiffHunk[];
  meta: PrSourceMeta;
  preferredEngine: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
  model?: string;
  reasoningEffort?: ReasoningEffort;
  aiTimeoutSeconds?: AiTimeoutSeconds;
  language?: Language;
  cwd: string;
  headSha?: string;
  noCache?: boolean;
  cacheTtlDays?: CacheTtlDays;
  refreshCache?: boolean;
  preview?: ReviewSession;
  onProgress?: AnalyzeProgressCallback;
  signal?: AbortSignal;
}): Promise<ReviewSession> {
  const { hunks, meta, preferredEngine, model, reasoningEffort, cwd, headSha, noCache, onProgress, signal, preview } = params;
  const { aiTimeoutSeconds = 180, language = 'ko', refreshCache, cacheTtlDays } = params;
  signal?.throwIfAborted();
  const uniqueFiles = new Set(hunks.map((h) => h.filePath)).size;
  onProgress?.({
    stage: 'parse',
    label: '심볼 그래프 · 호출부 분석 중',
    detail: '파일 {0}개 · 변경 구간 {1}개',
    detailValues: [uniqueFiles, hunks.length],
  });
  const symbolGraph = buildSymbolGraph(hunks);
  const withSymbols = hunks.map((h) => ({
    ...h,
    symbols: symbolGraph.hunkSymbols.get(h.id) ?? h.symbols,
  }));
  const [availableCliEngines, enrichedHunks, repoRoot, existingComments, prevSeen] =
    await Promise.all([
      detectAvailableCliEngines(),
      preview ? withSymbols : attachExternalCallers(withSymbols, cwd, signal),
      execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd })
        .then(({ stdout }) => stdout.trim() || undefined)
        .catch(() => cwd),
      !preview && meta.kind === 'github-pr' && meta.prNumber
        ? fetchExistingPrComments(cwd, meta.prNumber, meta.prUrl, signal).catch(() => undefined)
        : Promise.resolve(undefined),
      readSeenSnapshot(cwd, getSeenSnapshotKey(meta)),
    ]);
  signal?.throwIfAborted();
  const nonNoiseHunks = enrichedHunks.filter((h) => !h.isNoise);
  const diffHash = preview?.diffHash ?? computeDiffHash(enrichedHunks);
  const delta = buildReviewDelta(enrichedHunks, prevSeen);

  const targetCli: 'agy' | 'claude' | 'gemini' | 'codex' | null =
    preferredEngine === 'none'
      ? null
      : preferredEngine === 'auto'
        ? availableCliEngines[0] ?? null
        : availableCliEngines.includes(preferredEngine)
          ? preferredEngine
          : null;

  signal?.throwIfAborted();
  // Keep existing Korean entries readable. English sessions are stored separately.
  const cacheSuffix = language === 'en' ? '-en' : '';
  const cacheEngineKey = `${targetCli ?? 'heuristic'}${cacheSuffix}`;
  const unavailableEngineReason =
    !targetCli && preferredEngine !== 'auto' && preferredEngine !== 'none'
      ? `${preferredEngine} CLI를 서버 실행 환경에서 찾을 수 없어 규칙 기반으로 분석했습니다.`
      : undefined;

  if (!noCache && !refreshCache && enrichedHunks.length > 0) {
    onProgress?.({ stage: 'cache', label: '로컬 분석 캐시 확인 중' });
    const cachedSession = await readCachedSession(cwd, diffHash, cacheEngineKey, meta, cacheTtlDays);
    if (cachedSession) {
      onProgress?.({ stage: 'cache', label: '캐시 적중', detail: '이전 분석 결과 불러옴' });
      const mergedHunks: Record<string, DiffHunk> = {};
      for (const h of enrichedHunks) mergedHunks[h.id] = h;
      const groupsWithRisk = attachRiskSignals(cachedSession.groups, mergedHunks);
      return {
        ...cachedSession,
        id: preview?.id ?? cachedSession.id,
        aiFallbackReason: unavailableEngineReason,
        meta,
        repoRoot,
        headSha: headSha ?? cachedSession.headSha,
        availableCliEngines,
        hunks: mergedHunks,
        groups: groupsWithRisk,
        existingComments,
        delta,
        cached: true,
      };
    }
  }

  let chosenEngine: AiEngineId = 'heuristic';
  let groups: FeatureGroup[] = [];
  let symbolNotes: Record<string, string> | undefined;
  let aiFallbackReason = unavailableEngineReason;

  if (targetCli && nonNoiseHunks.length > 0) {
    try {
      const incrementalPlan =
        !noCache && !refreshCache && meta.kind === 'github-pr' && meta.prUrl
          ? await readLatestCachedSessionForPr(cwd, meta.prUrl, cacheEngineKey, cacheTtlDays)
              .then((prev) => (prev ? planIncrementalGrouping(prev, nonNoiseHunks) : null))
          : null;

      if (incrementalPlan) {
        const { prompt, shortIdToReal } = buildIncrementalPrompt(
          incrementalPlan,
          meta,
          language,
        );
        onProgress?.({
          stage: 'ai',
          label: '{0} CLI 증분 분석 중',
          labelValues: [targetCli],
          detail: '새로 바뀐 구간 {0}개만 분석 (기존 그룹 재사용)',
          detailValues: [incrementalPlan.changedHunks.length],
          receivedBytes: 0,
        });
        const raw = await runCliSubprocess(targetCli, prompt, cwd, {
          model,
          reasoningEffort: 'low',
          aiTimeoutSeconds,
          expectedIds: new Set(shortIdToReal.keys()),
          onProgress,
          signal,
        });
        onProgress?.({
          stage: 'validate',
          label: '응답을 검증하고 누락된 변경 구간을 배정하는 중',
        });
        const extracted = extractJsonResponse(raw);
        if (extracted?.groups) {
          chosenEngine = targetCli;
          groups = mergeIncrementalGroups(
            incrementalPlan,
            extracted.groups,
            shortIdToReal,
            language,
          );
          const mergedNotes: Record<string, string> = {
            ...(incrementalPlan.prevSession.symbolNotes ?? {}),
          };
          if (extracted.symbolNotes && typeof extracted.symbolNotes === 'object') {
            for (const [k, v] of Object.entries(extracted.symbolNotes)) {
              if (typeof v === 'string' && v.trim()) {
                mergedNotes[k.trim()] = v.trim();
              }
            }
          }
          if (Object.keys(mergedNotes).length > 0) symbolNotes = mergedNotes;
        }
      }

      if (groups.length === 0) {
        const { prompt, shortIdToReal } = buildPrompt(
          nonNoiseHunks,
          meta,
          symbolGraph.edges,
          symbolGraph.hunkSymbols,
          language,
        );
        const fileToIds = new Map<string, string[]>();
        const realToShortId = new Map<string, string>();
        for (const [shortId, realId] of shortIdToReal.entries()) {
          realToShortId.set(realId, shortId);
        }
        for (const h of nonNoiseHunks) {
          const shortId = realToShortId.get(h.id);
          if (!shortId) continue;
          const list = fileToIds.get(h.filePath);
          if (list) list.push(shortId);
          else fileToIds.set(h.filePath, [shortId]);
        }
        onProgress?.({
          stage: 'ai',
          label: '{0} CLI 실행 중',
          labelValues: [targetCli],
          detail: aiTimeoutSeconds === null ? '핵심 변경 구간 {0}개' : '핵심 변경 구간 {0}개 · 최대 {1}초',
          detailValues: aiTimeoutSeconds === null
            ? [nonNoiseHunks.length]
            : [nonNoiseHunks.length, aiTimeoutSeconds],
          receivedBytes: 0,
        });
        const raw = await runCliSubprocess(targetCli, prompt, cwd, {
          model,
          reasoningEffort,
          aiTimeoutSeconds,
          expectedIds: new Set(shortIdToReal.keys()),
          fileToIds,
          onProgress,
          signal,
        });
        onProgress?.({
          stage: 'validate',
          label: '응답을 검증하고 누락된 변경 구간을 배정하는 중',
        });
        const extracted = extractJsonResponse(raw);
        if (extracted?.groups) {
          chosenEngine = targetCli;
          groups = decodeAiGroups(extracted, nonNoiseHunks, shortIdToReal, language);
          if (extracted.symbolNotes && typeof extracted.symbolNotes === 'object') {
            const cleaned: Record<string, string> = {};
            for (const [k, v] of Object.entries(extracted.symbolNotes)) {
              if (typeof v === 'string' && v.trim()) {
                cleaned[k.trim()] = v.trim();
              }
            }
            if (Object.keys(cleaned).length > 0) symbolNotes = cleaned;
          }
        } else {
          aiFallbackReason = `${targetCli} 응답 JSON 파싱 실패`;
        }
      }
    } catch (err) {
      signal?.throwIfAborted();
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === `${targetCli} CLI timed out after ${aiTimeoutSeconds}s`) {
        aiFallbackReason = `${targetCli} CLI 응답 시간 초과 (${aiTimeoutSeconds}s)`;
      } else {
        const short = msg.replace(/\s+/g, ' ').trim().slice(0, 90);
        aiFallbackReason = short ? `${targetCli} CLI 실패: ${short}` : `${targetCli} CLI 실행 실패`;
      }
    }
  }

  signal?.throwIfAborted();
  if (groups.length === 0) {
    chosenEngine = 'heuristic';
    onProgress?.({
      stage: 'validate',
      label: '규칙 기반 그룹핑 및 매핑 중',
    });
    groups = groupHeuristically(nonNoiseHunks, language);
  }

  const { groups: mappedGroups, coverage } = enforceCompleteMapping(groups, enrichedHunks, language);
  const hunkRecord: Record<string, DiffHunk> = {};
  for (const h of enrichedHunks) hunkRecord[h.id] = h;
  const finalGroups = attachRiskSignals(mappedGroups, hunkRecord);

  const session: ReviewSession = {
    id: preview?.id ?? crypto.randomBytes(6).toString('hex'),
    diffHash,
    cached: false,
    aiFallbackReason,
    headSha,
    repoRoot,
    generatedAt: new Date().toISOString(),
    engine: chosenEngine,
    engineLabel: ENGINE_LABELS[chosenEngine],
    availableCliEngines,
    meta,
    coverage,
    groups: finalGroups,
    hunks: hunkRecord,
    symbolNotes,
    existingComments,
    delta,
  };

  if (!noCache && enrichedHunks.length > 0) {
    await writeCachedSession(cwd, diffHash, `${chosenEngine}${cacheSuffix}`, session, cacheTtlDays);
  }

  return session;
}
