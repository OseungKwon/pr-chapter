import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import type {
  AiEngineId,
  AnalyzeStageId,
  CoverageReport,
  DiffHunk,
  FeatureGroup,
  HunkLayer,
  PrSourceMeta,
  ReasoningEffort,
  ReviewSession,
} from '../shared/types.js';

export type AnalyzeProgressCallback = (event: {
  stage: AnalyzeStageId;
  label: string;
  detail?: string;
  receivedBytes?: number;
  logChunk?: string;
}) => void;
import {
  computeDiffHash,
  computeHunkFingerprint,
  readCachedSession,
  readSeenSnapshot,
  writeCachedSession,
} from './cacheStore.js';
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
  demo: '합성 데모 PR (샘플)',
};

export async function detectAvailableCliEngines(): Promise<Array<'agy' | 'claude' | 'gemini' | 'codex'>> {
  const candidates: Array<'agy' | 'claude' | 'gemini' | 'codex'> = ['agy', 'claude', 'codex', 'gemini'];
  const checks = await Promise.all(
    candidates.map(async (bin) => {
      try {
        await execFileAsync('which', [bin]);
        return bin;
      } catch {
        return null;
      }
    }),
  );
  return checks.filter((b): b is 'agy' | 'claude' | 'gemini' | 'codex' => b !== null);
}

function sampleDiffPreview(h: DiffHunk): string {
  const changed = h.lines
    .filter((l) => l.type !== 'context')
    .map((l) => `${l.type === 'add' ? '+' : '-'}${l.content}`);

  if (changed.length <= 40) {
    return changed.join('\n');
  }

  const head = changed.slice(0, 16);
  const midStart = Math.floor((changed.length - 12) / 2);
  const middle = changed.slice(midStart, midStart + 12);
  const tail = changed.slice(-12);
  const omitted = changed.length - 40;
  return [
    ...head,
    `... (중간 생략: 전체 ${changed.length}줄 중 앞/중간/끝 샘플, 약 ${omitted}줄 생략) ...`,
    ...middle,
    '...',
    ...tail,
  ].join('\n');
}

function buildPrompt(
  hunks: DiffHunk[],
  meta: PrSourceMeta,
  edges: string[],
  hunkSymbols: Map<string, string[]>,
): string {
  const compact = hunks.map((h) => ({
    id: h.id,
    filePath: h.filePath,
    layer: h.layer,
    isTest: h.isTest,
    section: h.sectionHeading ?? '',
    symbols: hunkSymbols.get(h.id) ?? [],
    diffPreview: sampleDiffPreview(h),
  }));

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

  return [
    '당신은 코드 리뷰어가 PR을 기능 흐름별로 빠르게 읽을 수 있도록 변경 블록(hunk)을 묶어주는 도우미입니다.',
    '코드 품질을 평가하거나 장황한 리뷰 코멘트를 쓰지 마세요. 오직 기능 단위 묶음과 1~2문장의 담백한 한국어 요약, 그리고 주요 함수/심볼의 짧은 역할 설명만 작성하세요.',
    '',
    ...contextLines,
    '',
    '규칙:',
    '1. 아래 입력 목록의 모든 hunk id를 빠짐없이 정확히 한 번씩 포함해야 합니다.',
    '2. isTest가 true인 hunk는 관련된 기능 그룹의 testHunkIds에 넣으세요.',
    '3. isTest가 false인 hunk는 해당 기능 그룹의 logicHunkIds에 넣으세요.',
    '4. 그룹은 2~6개 사이로, 리뷰어가 읽기 좋은 기능 흐름 순서대로 정렬하세요.',
    '5. symbolNotes에는 입력 hunk의 symbols 중 핵심 함수/타입/인터페이스의 역할을 한 문장(35자 내외) 한국어로 적으세요.',
    '6. 반드시 아래 JSON 형식만 출력하고 마크다운 코드펜스나 부가 설명을 붙이지 마세요.',
    '{"groups":[{"title":"짧은 기능 제목","summary":"이 기능에서 무엇을 어떻게 바꿨는지 1~2문장","logicHunkIds":["hunk-1"],"testHunkIds":["hunk-2"]}],"symbolNotes":{"handlePaymentWebhook":"Redis 락으로 중복 결제 웹훅을 차단하고 실패 시 재시도 큐에 적재"}}',
    '',
    '입력 hunk 목록:',
    JSON.stringify(compact, null, 2),
  ].join('\n');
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
  options?: { model?: string; reasoningEffort?: ReasoningEffort; onProgress?: AnalyzeProgressCallback },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const useStdin = engine === 'claude' || engine === 'codex';
    const model = options?.model?.trim();
    const effort =
      options?.reasoningEffort && options.reasoningEffort !== 'default'
        ? options.reasoningEffort
        : undefined;
    let args: string[];
    if (engine === 'agy') {
      args = ['-p', prompt, '--output-format', 'text', '--print-timeout', '90s'];
      if (model) args.push('--model', model);
    } else if (engine === 'claude') {
      args = ['-p', '--output-format', 'text'];
      if (model) args.push('--model', model);
      if (effort) args.push('--effort', effort);
    } else if (engine === 'gemini') {
      args = ['-p', prompt, '-o', 'text'];
      if (model) args.push('-m', model);
    } else {
      args = ['exec', '-'];
      if (model) args.push('-m', model);
      if (effort) args.push('-c', `model_reasoning_effort=${effort}`);
    }

    const child = spawn(engine, args, {
      cwd,
      stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NO_COLOR: '1',
        TERM: process.env.TERM && process.env.TERM !== 'dumb' ? process.env.TERM : 'xterm-256color',
      },
    });

    if (useStdin) {
      child.stdin?.write(prompt);
      child.stdin?.end();
    }

    let stdout = '';
    let stderr = '';
    let receivedBytes = 0;
    let lastEmitAt = 0;
    const emitChunk = (streamLabel: 'stdout' | 'stderr', chunk: Buffer) => {
      receivedBytes += chunk.byteLength;
      if (!options?.onProgress) return;
      const now = Date.now();
      const text = chunk.toString('utf8').replace(/\r/g, '\n').trim();
      const snippet = text.length > 240 ? text.slice(-240) : text;
      if (now - lastEmitAt < 180 && !snippet) return;
      lastEmitAt = now;
      options.onProgress({
        stage: 'ai',
        label: `${engine} CLI 응답 수신 중`,
        detail: `${(receivedBytes / 1024).toFixed(1)} KB 수신`,
        receivedBytes,
        logChunk: snippet ? `[${streamLabel}] ${snippet}` : undefined,
      });
    };

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${engine} CLI timed out after 90s`));
    }, 90_000);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      emitChunk('stdout', chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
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
  title?: string;
  summary?: string;
  logicHunkIds?: string[];
  testHunkIds?: string[];
}

interface RawAiResponse {
  groups?: RawAiGroup[];
  symbolNotes?: Record<string, string>;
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

function domainKeyForPath(filePath: string): string {
  const parts = filePath.split('/').filter(Boolean);
  if (parts.length <= 1) return '루트 설정';
  if (parts[0] === 'src' || parts[0] === 'app' || parts[0] === 'packages') {
    return parts[1] ?? parts[0];
  }
  return parts[0];
}

function groupHeuristically(nonNoiseHunks: DiffHunk[]): FeatureGroup[] {
  const buckets = new Map<string, { logic: DiffHunk[]; test: DiffHunk[] }>();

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
    const suffix = moreCount > 0 ? ` 외 ${moreCount}개 파일` : '';

    groups.push({
      id: `grp-${idx}`,
      title: `${domain} 영역 변경`,
      summary: `${filesLabel}${suffix}에서 핵심 로직 ${bucket.logic.length}개 블록${
        bucket.test.length > 0 ? `과 관련 테스트 ${bucket.test.length}개 블록` : ''
      }을 수정했습니다.`,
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

  for (const h of allHunks) {
    if (h.isNoise) {
      noiseIds.push(h.id);
      seen.add(h.id);
      continue;
    }
    if (!seen.has(h.id)) {
      seen.add(h.id);
      if (h.isTest) missedTest.push(h.id);
      else missedLogic.push(h.id);
    }
  }

  if (missedLogic.length > 0 || missedTest.length > 0) {
    normalized.push({
      id: `grp-unassigned`,
      title: '기타 변경사항',
      summary: '자동 분류에서 누락되지 않도록 별도로 모은 나머지 변경 블록입니다.',
      kind: 'feature',
      logicHunkIds: sortByLayer(missedLogic, hunkMap),
      testHunkIds: sortByLayer(missedTest, hunkMap),
      noiseHunkIds: [],
    });
  }

  if (noiseIds.length > 0) {
    normalized.push({
      id: 'grp-noise',
      title: '노이즈 · 이동/리네이밍/포매팅',
      summary:
        '동작에 영향이 없는 코드 이동, 단순 변수 리네이밍, 공백·포매팅, import 정리, 잠금파일 변경을 한곳에 모았습니다.',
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

export async function buildReviewSession(params: {
  hunks: DiffHunk[];
  meta: PrSourceMeta;
  preferredEngine: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
  model?: string;
  reasoningEffort?: ReasoningEffort;
  cwd: string;
  headSha?: string;
  noCache?: boolean;
  onProgress?: AnalyzeProgressCallback;
}): Promise<ReviewSession> {
  const { hunks, meta, preferredEngine, model, reasoningEffort, cwd, headSha, noCache, onProgress } = params;
  const uniqueFiles = new Set(hunks.map((h) => h.filePath)).size;
  onProgress?.({
    stage: 'parse',
    label: '심볼 그래프 · 호출부 분석 중',
    detail: `${uniqueFiles}개 파일 · ${hunks.length}개 hunk`,
  });
  const availableCliEngines = await detectAvailableCliEngines();
  const symbolGraph = buildSymbolGraph(hunks);
  const withSymbols = hunks.map((h) => ({
    ...h,
    symbols: symbolGraph.hunkSymbols.get(h.id) ?? h.symbols,
  }));
  const enrichedHunks = await attachExternalCallers(withSymbols, cwd);
  const nonNoiseHunks = enrichedHunks.filter((h) => !h.isNoise);
  const diffHash = computeDiffHash(enrichedHunks);

  let repoRoot: string | undefined;
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd });
    repoRoot = stdout.trim() || undefined;
  } catch {
    repoRoot = cwd;
  }

  const existingComments =
    meta.kind === 'github-pr' && meta.prNumber
      ? await fetchExistingPrComments(cwd, meta.prNumber, meta.prUrl)
      : undefined;

  const prKey = meta.prNumber ? `pr-${meta.prNumber}` : meta.headRef ?? meta.title;
  const prevSeen = await readSeenSnapshot(cwd, prKey);
  const delta = prevSeen
    ? {
        previousSha: prevSeen.headSha,
        previousSeenAt: prevSeen.seenAt,
        changedHunkIds: enrichedHunks
          .filter((h) => !prevSeen.hunkFingerprints.includes(computeHunkFingerprint(h)))
          .map((h) => h.id),
      }
    : undefined;

  const targetCli: 'agy' | 'claude' | 'gemini' | 'codex' | null =
    preferredEngine === 'none'
      ? null
      : preferredEngine === 'auto'
        ? availableCliEngines[0] ?? null
        : availableCliEngines.includes(preferredEngine)
          ? preferredEngine
          : null;

  const cacheEngineKey = targetCli ?? 'heuristic';

  if (!noCache && enrichedHunks.length > 0) {
    onProgress?.({ stage: 'cache', label: '로컬 분석 캐시 확인 중' });
    const cachedSession = await readCachedSession(cwd, diffHash, cacheEngineKey);
    if (cachedSession) {
      onProgress?.({ stage: 'cache', label: '캐시 적중', detail: '이전 분석 결과 불러옴' });
      const mergedHunks: Record<string, DiffHunk> = {};
      for (const h of enrichedHunks) mergedHunks[h.id] = h;
      const groupsWithRisk = attachRiskSignals(cachedSession.groups, mergedHunks);
      return {
        ...cachedSession,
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
  let aiFallbackReason: string | undefined;

  if (targetCli && nonNoiseHunks.length > 0) {
    try {
      const prompt = buildPrompt(
        nonNoiseHunks,
        meta,
        symbolGraph.edges,
        symbolGraph.hunkSymbols,
      );
      onProgress?.({
        stage: 'ai',
        label: `${targetCli} CLI 실행 중`,
        detail: `${nonNoiseHunks.length}개 핵심 hunk · 최대 90s`,
        receivedBytes: 0,
      });
      const raw = await runCliSubprocess(targetCli, prompt, cwd, {
        model,
        reasoningEffort,
        onProgress,
      });
      onProgress?.({
        stage: 'validate',
        label: '응답 검증 및 누락 hunk 매핑 중',
      });
      const extracted = extractJsonResponse(raw);
      if (extracted?.groups) {
        chosenEngine = targetCli;
        groups = extracted.groups.map((g, idx) => ({
          id: `grp-${idx + 1}`,
          title: (g.title ?? `기능 그룹 ${idx + 1}`).trim(),
          summary: (g.summary ?? '').trim(),
          kind: 'feature' as const,
          logicHunkIds: Array.isArray(g.logicHunkIds) ? g.logicHunkIds : [],
          testHunkIds: Array.isArray(g.testHunkIds) ? g.testHunkIds : [],
          noiseHunkIds: [],
        }));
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('timed out')) {
        aiFallbackReason = `${targetCli} CLI 응답 시간 초과 (90s)`;
      } else {
        const short = msg.replace(/\s+/g, ' ').trim().slice(0, 90);
        aiFallbackReason = short ? `${targetCli} CLI 실패: ${short}` : `${targetCli} CLI 실행 실패`;
      }
    }
  }

  if (groups.length === 0) {
    chosenEngine = 'heuristic';
    onProgress?.({
      stage: 'validate',
      label: '규칙 기반 그룹핑 및 매핑 중',
    });
    groups = groupHeuristically(nonNoiseHunks);
  }

  const { groups: mappedGroups, coverage } = enforceCompleteMapping(groups, enrichedHunks);
  const hunkRecord: Record<string, DiffHunk> = {};
  for (const h of enrichedHunks) hunkRecord[h.id] = h;
  const finalGroups = attachRiskSignals(mappedGroups, hunkRecord);

  const session: ReviewSession = {
    id: crypto.randomBytes(6).toString('hex'),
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

  if (enrichedHunks.length > 0) {
    await writeCachedSession(cwd, diffHash, chosenEngine, session);
  }

  return session;
}
