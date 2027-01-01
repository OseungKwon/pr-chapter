import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { CACHE_TTL_DAYS, DEFAULT_CACHE_TTL_DAYS } from '../shared/cacheSettings.js';
import type {
  AnalyzeProgressEvent,
  AppSettings,
  EditorOpenMode,
  EnvironmentInfo,
  ExternalCallerRef,
  Language,
  MergeMethod,
  ReasoningEffort,
  ReviewSession,
  SubmitReviewRequest,
} from '../shared/types.js';
import { getCallerTargets, scanExternalCallers } from './blastRadius.js';
import { detectPrOverlaps } from './conflictRadar.js';
import { describeGithubCliError, execGh } from './githubCli.js';

const ENV_CACHE_TTL_MS = 10 * 60 * 1000;
const repoFullNameCache = new Map<string, { fetchedAt: number; nameWithOwner: string }>();
let githubUserCache: { fetchedAt: number; login: string } | null = null;
let detectedEditorsCache: { fetchedAt: number; editors: EditorOpenMode[] } | null = null;

const EDITOR_PROBES: Array<{
  mode: EditorOpenMode;
  macApps: string[];
  bins: string[];
}> = [
  { mode: 'cursor-url', macApps: ['Cursor.app'], bins: ['cursor'] },
  { mode: 'antigravity-url', macApps: ['Antigravity.app'], bins: ['agy', 'antigravity'] },
  { mode: 'vscode-url', macApps: ['Visual Studio Code.app'], bins: ['code'] },
  { mode: 'windsurf-url', macApps: ['Windsurf.app'], bins: ['windsurf'] },
  { mode: 'zed-url', macApps: ['Zed.app'], bins: ['zed'] },
];

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function detectInstalledEditors(forceRefresh = false): Promise<EditorOpenMode[]> {
  if (!forceRefresh && detectedEditorsCache && Date.now() - detectedEditorsCache.fetchedAt < ENV_CACHE_TTL_MS) {
    return detectedEditorsCache.editors;
  }
  const pathDirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const homeApps = path.join(os.homedir(), 'Applications');

  const results = await Promise.all(
    EDITOR_PROBES.map(async (probe) => {
      if (process.platform === 'darwin') {
        const appChecks = probe.macApps.flatMap((app) => [
          pathExists(path.join('/Applications', app)),
          pathExists(path.join(homeApps, app)),
        ]);
        if ((await Promise.all(appChecks)).some(Boolean)) {
          return probe.mode;
        }
      }
      const binChecks = probe.bins.flatMap((bin) =>
        pathDirs.map((dir) => pathExists(path.join(dir, bin))),
      );
      return (await Promise.all(binChecks)).some(Boolean) ? probe.mode : null;
    }),
  );
  const found = results.filter((mode): mode is EditorOpenMode => mode !== null);

  detectedEditorsCache = { fetchedAt: Date.now(), editors: found };
  return found;
}
import { parseUnifiedDiff } from './diffParser.js';
import { loadGithubPrDiff, loadLocalGitDiff, type LoadedDiffSource } from './gitSource.js';
import { aiCliEnvironment, buildReviewSession, createDiffPreview, type AnalyzeProgressCallback } from './aiGrouper.js';
import { readFileContextLines } from './fileContext.js';
import { fetchExistingPrComments, parseGithubCommentPrUrl } from './prComments.js';
import { submitPrReview } from './reviewSubmitter.js';
import {
  buildReviewDelta,
  clearMergedPrCache,
  computePrCacheId,
  getSeenSnapshotKey,
  pruneAnalysisCache,
  readCachedPrSyncMap,
  readCachedSessionByPrUrl,
  readSeenSnapshot,
  writeSeenSnapshot,
} from './cacheStore.js';
import {
  fetchPrMetaOptions,
  fetchPrStatus,
  fetchPrThreads,
  listOpenPrs,
  mergePr,
  replyToPrThread,
  searchMyPrs,
  setPrThreadResolved,
  updatePrMeta,
} from './githubActions.js';
import type {
  MergeMethod as _UnusedMergeMethod,
  PrListItem,
  RecentRepo,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);
const modelsCache = new Map<string, { fetchedAt: number; models: Array<{ value: string; label: string }> }>();
const PR_LIST_CACHE_TTL_MS = 20_000;
const prListCache = new Map<string, { fetchedAt: number; prs: PrListItem[] }>();
const SESSION_CHANGED = '다른 리뷰 세션이 열렸어요. 이 PR을 다시 열고 시도해 주세요.';

async function fetchEngineModels(engine: string, cwd: string): Promise<Array<{ value: string; label: string }>> {
  const cached = modelsCache.get(engine);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60_000) {
    return cached.models;
  }

  let models: Array<{ value: string; label: string }> = [];

  if (engine === 'agy') {
    const { stdout } = await execFileAsync('agy', ['models'], {
      cwd,
      timeout: 15_000,
      env: { ...aiCliEnvironment(), NO_COLOR: '1' },
    });
    const clean = stdout.replace(/\r/g, '\n');
    for (const line of clean.split('\n')) {
      const trimmed = line.replace(/^.*Fetching available models\.\.\.\s*/, '').trim();
      if (!trimmed) continue;
      const match = trimmed.match(/^([a-z0-9._-]+)\s+(.+)$/i);
      if (match) {
        models.push({ value: match[1], label: match[2].trim() });
      }
    }
  } else if (engine === 'gemini') {
    const { stdout } = await execFileAsync('gemini', ['--list-models'], {
      cwd,
      timeout: 15_000,
      env: { ...aiCliEnvironment(), NO_COLOR: '1' },
    });
    for (const line of stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('Available ') || trimmed.startsWith('Description:') || trimmed.startsWith('Context limit:') || trimmed.startsWith('Loaded ')) {
        continue;
      }
      const match = trimmed.match(/^([a-z0-9._-]+)\s+\((.+)\)$/i);
      if (match) {
        models.push({ value: match[1], label: match[2].trim() });
      }
    }
  } else if (engine === 'codex') {
    const cachePath = path.join(os.homedir(), '.codex', 'models_cache.json');
    const raw = await fs.readFile(cachePath, 'utf8');
    const parsed = JSON.parse(raw) as {
      models?: Array<{ slug?: string; display_name?: string; visibility?: string }>;
    };
    for (const m of parsed.models ?? []) {
      if (!m.slug || m.visibility === 'hide') continue;
      models.push({ value: m.slug, label: m.display_name?.trim() || m.slug });
    }
  } else if (engine === 'claude') {
    // Claude CLI has no --list-models subcommand; expose its documented aliases.
    models = [
      { value: 'sonnet', label: 'sonnet (균형 · 권장)' },
      { value: 'opus', label: 'opus (복잡한 PR)' },
      { value: 'haiku', label: 'haiku (빠른 분석)' },
    ];
  }

  modelsCache.set(engine, { fetchedAt: Date.now(), models });
  return models;
}

const DEFAULT_SETTINGS: AppSettings = {
  defaultEngine: 'auto',
  model: '',
  reasoningEffort: 'default',
  aiTimeoutSeconds: 180,
  useCache: true,
  cacheTtlDays: DEFAULT_CACHE_TTL_DAYS,
};

function getSettingsPath(): string {
  return path.join(os.homedir(), '.config', 'pr-chapter', 'settings.json');
}

function normalizeSettings(raw: Partial<AppSettings>): AppSettings {
  const validEngines = new Set(['auto', 'agy', 'claude', 'gemini', 'codex', 'none']);
  const validEfforts = new Set<ReasoningEffort>(['default', 'low', 'medium', 'high']);
  return {
    defaultEngine:
      typeof raw.defaultEngine === 'string' && validEngines.has(raw.defaultEngine)
        ? (raw.defaultEngine as AppSettings['defaultEngine'])
        : DEFAULT_SETTINGS.defaultEngine,
    model: typeof raw.model === 'string' ? raw.model.trim().slice(0, 120) : '',
    reasoningEffort:
      typeof raw.reasoningEffort === 'string' && validEfforts.has(raw.reasoningEffort as ReasoningEffort)
        ? (raw.reasoningEffort as ReasoningEffort)
        : 'default',
    useCache: typeof raw.useCache === 'boolean' ? raw.useCache : true,
    cacheTtlDays: CACHE_TTL_DAYS.find((days) => days === raw.cacheTtlDays) ?? DEFAULT_CACHE_TTL_DAYS,
    aiTimeoutSeconds:
      raw.aiTimeoutSeconds === 300 || raw.aiTimeoutSeconds === null ? raw.aiTimeoutSeconds : 180,
    editorOpenMode:
      raw.editorOpenMode === 'cursor-url' ||
      raw.editorOpenMode === 'antigravity-url' ||
      raw.editorOpenMode === 'windsurf-url' ||
      raw.editorOpenMode === 'zed-url' ||
      raw.editorOpenMode === 'copy' ||
      raw.editorOpenMode === 'custom'
        ? raw.editorOpenMode
        : 'vscode-url',
    editorCustomTemplate:
      typeof raw.editorCustomTemplate === 'string' ? raw.editorCustomTemplate.trim() : '',
  };
}

export async function readSettings(): Promise<AppSettings> {
  try {
    const raw = await fs.readFile(getSettingsPath(), 'utf8');
    return normalizeSettings(JSON.parse(raw) as Partial<AppSettings>);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

async function writeSettings(next: Partial<AppSettings>): Promise<AppSettings> {
  const normalized = normalizeSettings(next);
  const filePath = getSettingsPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  return normalized;
}

function getRecentReposPath(): string {
  return path.join(path.dirname(getSettingsPath()), 'repos.json');
}

async function readRecentRepos(): Promise<RecentRepo[]> {
  try {
    const raw = await fs.readFile(getRecentReposPath(), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentRepo =>
          Boolean(item) &&
          typeof (item as RecentRepo).cwd === 'string' &&
          typeof (item as RecentRepo).repoName === 'string',
      )
      .slice(0, 20);
  } catch {
    return [];
  }
}

async function writeRecentRepos(repos: RecentRepo[]): Promise<RecentRepo[]> {
  const filePath = getRecentReposPath();
  const trimmed = repos.slice(0, 20);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(trimmed, null, 2)}\n`, 'utf8');
  return trimmed;
}

async function upsertRecentRepo(info: EnvironmentInfo): Promise<RecentRepo[]> {
  const current = await readRecentRepos();
  const next: RecentRepo[] = [
    {
      cwd: info.cwd,
      repoName: info.repoName,
      repoFullName: info.repoFullName,
      lastUsedAt: Date.now(),
    },
    ...current.filter((r) => r.cwd !== info.cwd),
  ];
  return writeRecentRepos(next);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export interface ServerOptions {
  port: number;
  cwd: string;
  initialSession: ReviewSession;
  backgroundPrune?: boolean;
}

const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_JSON_BODY_BYTES) {
      throw new Error('요청 본문이 너무 큽니다.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('올바른 JSON 객체 요청이 아니에요.');
  }
  return parsed as Record<string, unknown>;
}

function isAllowedHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const host = hostHeader.trim().toLowerCase();
  return /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host);
}

function isAllowedOriginHeader(originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function fetchEnvironmentInfo(cwd: string, forceRefresh = false): Promise<EnvironmentInfo> {
  const repoName = path.basename(cwd);
  let resolvedCwd = cwd;
  let repoFullName: string | undefined;
  let githubUser: string | undefined;
  let githubHost: string | undefined;
  let githubError: string | undefined;

  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      timeout: 5_000,
    });
    if (stdout.trim()) resolvedCwd = stdout.trim();
  } catch {
    // keep raw cwd if not a git repo
  }

  const repoTask = (async () => {
    const cachedRepo = repoFullNameCache.get(resolvedCwd);
    if (!forceRefresh && cachedRepo && Date.now() - cachedRepo.fetchedAt < ENV_CACHE_TTL_MS) {
      repoFullName = cachedRepo.nameWithOwner;
      return;
    }
    try {
      const { stdout } = await execGh(['repo', 'view', '--json', 'nameWithOwner'], {
        cwd: resolvedCwd,
        timeout: 8_000,
      });
      const parsed = JSON.parse(stdout) as { nameWithOwner?: string };
      if (parsed.nameWithOwner?.trim()) {
        repoFullName = parsed.nameWithOwner.trim();
        repoFullNameCache.set(resolvedCwd, { fetchedAt: Date.now(), nameWithOwner: repoFullName });
      }
    } catch {
      // repo may not have a GitHub remote or gh not logged in
    }
  })();

  const userTask = (async () => {
    if (!forceRefresh && githubUserCache && Date.now() - githubUserCache.fetchedAt < ENV_CACHE_TTL_MS) {
      githubUser = githubUserCache.login;
      githubHost = 'github.com';
      return;
    }
    try {
      const { stdout } = await execGh(['api', 'user', '--jq', '.login'], {
        cwd: resolvedCwd,
        timeout: 8_000,
      });
      const login = stdout.trim();
      if (login && login !== 'null') {
        githubUser = login;
        githubHost = 'github.com';
        githubUserCache = { fetchedAt: Date.now(), login };
      } else {
        githubError = 'GitHub API 응답에서 계정명을 확인하지 못했어요.';
      }
    } catch (err) {
      githubError = describeGithubCliError(err) ?? 'GitHub API에서 계정 정보를 가져오지 못했어요.';
    }
  })();

  const [, , detectedEditors] = await Promise.all([
    repoTask,
    userTask,
    detectInstalledEditors(forceRefresh),
  ]);

  return {
    cwd: resolvedCwd,
    repoName: path.basename(resolvedCwd) || repoName,
    repoFullName,
    githubUser,
    githubHost,
    githubError,
    detectedEditors,
  };
}

export async function startViewerServer(
  options: ServerOptions,
): Promise<{ url: string; completeInitialAnalysis: (session: ReviewSession) => void; close: () => Promise<void> }> {
  let activeCwd = options.cwd;
  let currentSessionCwd = options.cwd;
  let currentSession = options.initialSession;
  let latestAnalysis = 0;
  let callerSession = {
    id: currentSession.id,
    controller: new AbortController(),
    requests: new Map<string, Promise<ExternalCallerRef[]>>(),
    prefetching: false,
  };
  const webDistDir = path.resolve(__dirname, '../web');

  const applySession = (session: ReviewSession, cwd: string) => {
    if (session.id !== callerSession.id) {
      callerSession.controller.abort();
      callerSession = {
        id: session.id,
        controller: new AbortController(),
        requests: new Map(),
        prefetching: false,
      };
    }
    currentSession = session;
    currentSessionCwd = cwd;
  };

  const loadSessionCallers = (symbol: string, filePath: string, cwd: string, lookup = callerSession) => {
    const key = JSON.stringify([symbol, filePath]);
    const cached = lookup.requests.get(key);
    if (cached) return cached;
    if (lookup.requests.size >= 200) {
      const oldest = lookup.requests.keys().next().value;
      if (oldest !== undefined) lookup.requests.delete(oldest);
    }
    const request = scanExternalCallers(symbol, new Set(filePath ? [filePath] : []), cwd, lookup.controller.signal, true)
      .catch((error) => {
        if (lookup.requests.get(key) === request) lookup.requests.delete(key);
        throw error;
      });
    lookup.requests.set(key, request);
    return request;
  };

  const prefetchSessionCallers = (session: ReviewSession, cwd: string) => {
    const lookup = callerSession;
    if (lookup.prefetching) return;
    lookup.prefetching = true;
    const targets = getCallerTargets(Object.values(session.hunks));
    let next = 0;
    const worker = async () => {
      while (!lookup.controller.signal.aborted && next < targets.length) {
        const { symbol, filePath } = targets[next++];
        await loadSessionCallers(symbol, filePath, cwd, lookup).catch(() => undefined);
      }
    };
    for (let i = 0; i < Math.min(3, targets.length); i++) void worker();
  };

  const readPrStatus = async (session: ReviewSession, cwd: string) => {
    const status = await fetchPrStatus(session, cwd);
    if (status.state === 'MERGED') await clearMergedPrCache(cwd, session.meta);
    return status;
  };

  const resolveCwdForPrUrl = async (prUrl: string, fallback: string): Promise<string> => {
    const match = prUrl.match(/github\.com\/([^/]+\/[^/]+)\/pull\//i);
    if (match?.[1]) {
      const targetRepo = match[1].toLowerCase();
      const repos = await readRecentRepos();
      const found = repos.find((r) => r.repoFullName?.toLowerCase() === targetRepo);
      if (found?.cwd) return found.cwd;
    }
    return fallback;
  };

  const resolveCwdForSession = async (session: ReviewSession, fallback: string): Promise<string> =>
    resolveCwdForPrUrl(session.meta.prUrl ?? '', fallback);

  const server = http.createServer(async (req, res) => {
    try {
    if (!isAllowedHostHeader(req.headers.host)) {
      sendJson(res, 403, { error: '허용되지 않은 Host 헤더입니다.' });
      return;
    }
    if (!isAllowedOriginHeader(req.headers.origin) || req.headers['sec-fetch-site'] === 'cross-site') {
      sendJson(res, 403, { error: '허용되지 않은 Origin 요청입니다.' });
      return;
    }
    if (req.headers.origin && (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE')) {
      const ct = req.headers['content-type'];
      if (ct && !ct.toLowerCase().includes('application/json')) {
        sendJson(res, 415, { error: 'application/json 요청만 허용됩니다.' });
        return;
      }
    }
    const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${options.port}`);

    if (reqUrl.pathname === '/api/session' && req.method === 'GET') {
      const session = currentSession;
      const requested = reqUrl.searchParams.get('session');
      if (requested && requested !== session.id) {
        sendJson(res, 409, { error: SESSION_CHANGED });
        return;
      }
      if (requested && session.analysisPending) {
        res.writeHead(204).end();
        return;
      }
      const resolvedRoot = await resolveCwdForSession(session, currentSessionCwd);
      sendJson(res, 200, { ...session, repoRoot: resolvedRoot });
      return;
    }

    if (reqUrl.pathname === '/api/session/comments' && req.method === 'GET') {
      const { id, meta } = currentSession;
      const sessionMatches = reqUrl.searchParams.get('session') === id;
      const prUrl = reqUrl.searchParams.get('pr') ?? undefined;
      const target = parseGithubCommentPrUrl(prUrl);
      if (prUrl !== undefined && !target) {
        sendJson(res, 400, { error: '올바른 GitHub PR 번호 또는 URL이 아니에요.' });
        return;
      }
      if (!target && !sessionMatches) {
        sendJson(res, 409, { error: SESSION_CHANGED });
        return;
      }
      const cwd = sessionMatches ? currentSessionCwd : activeCwd;
      const request = new AbortController();
      const abort = () => request.abort();
      res.once('close', abort);
      try {
        const prNumber = target?.number ?? (meta.kind === 'github-pr' ? meta.prNumber : undefined);
        const comments = prNumber
          ? await fetchExistingPrComments(cwd, prNumber, prUrl ?? meta.prUrl, request.signal)
          : [];
        if (!res.destroyed) sendJson(res, 200, { comments });
      } catch (error) {
        if (!res.destroyed) {
          sendJson(res, 502, { error: describeGithubCliError(error) ?? '기존 댓글을 불러오지 못했어요.' });
        }
      } finally {
        res.off('close', abort);
      }
      return;
    }

    if (reqUrl.pathname === '/api/session/callers' && req.method === 'GET') {
      if (reqUrl.searchParams.get('session') !== currentSession.id) {
        sendJson(res, 409, { error: SESSION_CHANGED });
        return;
      }
      prefetchSessionCallers(currentSession, currentSessionCwd);
      res.writeHead(204).end();
      return;
    }

    if (reqUrl.pathname === '/api/pr/head' && req.method === 'GET') {
      const session = currentSession;
      if (
        reqUrl.searchParams.get('session') !== session.id ||
        session.meta.kind !== 'github-pr' ||
        !session.meta.prUrl ||
        !session.headSha
      ) {
        res.writeHead(204).end();
        return;
      }
      try {
        const { stdout } = await execGh(
          ['pr', 'view', session.meta.prUrl, '--json', 'headRefOid,commits'],
          { cwd: session.repoRoot ?? activeCwd, timeout: 8_000 },
        );
        const parsed = JSON.parse(stdout) as {
          headRefOid?: string;
          commits?: Array<{ oid?: string; messageHeadline?: string }>;
        };
        const headSha = parsed.headRefOid?.trim() ?? '';
        if (currentSession !== session || !/^[a-f\d]{40,64}$/i.test(headSha)) {
          res.writeHead(204).end();
          return;
        }
        const commits = (parsed.commits ?? [])
          .filter((c): c is { oid: string; messageHeadline?: string } => Boolean(c.oid))
          .map((c) => ({
            sha: c.oid.trim(),
            message: c.messageHeadline?.trim() ?? '',
          }));
        const prevIdx = commits.findIndex((c) => c.sha === session.headSha);
        const deltaCommits = prevIdx >= 0 ? commits.slice(prevIdx + 1) : commits.slice(-5);
        const latest = commits[commits.length - 1];
        const message = latest?.message || undefined;
        sendJson(res, 200, {
          headSha,
          latestMessage: message,
          newCommits: deltaCommits.map((c) => ({
            sha: c.sha.slice(0, 7),
            message: c.message,
          })),
        });
      } catch {
        res.writeHead(503).end();
      }
      return;
    }

    if (reqUrl.pathname === '/api/repos/pick' && req.method === 'POST') {
      try {
        let selected = '';
        if (process.platform === 'darwin') {
          const { stdout } = await execFileAsync('osascript', [
            '-e',
            'POSIX path of (choose folder with prompt "추가할 로컬 저장소 폴더를 선택해 주세요.")',
          ]);
          selected = stdout.trim();
        } else if (process.platform === 'win32') {
          const { stdout } = await execFileAsync('powershell', [
            '-NoProfile',
            '-Command',
            'Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; if ($f.ShowDialog() -eq "OK") { $f.SelectedPath }',
          ]);
          selected = stdout.trim();
        } else {
          const { stdout } = await execFileAsync('zenity', [
            '--file-selection',
            '--directory',
            '--title=추가할 로컬 저장소 폴더를 선택해 주세요.',
          ]);
          selected = stdout.trim();
        }
        if (!selected) {
          sendJson(res, 200, { cancelled: true });
          return;
        }
        const normalized = selected.replace(/\/+$/, '') || selected;
        sendJson(res, 200, { cancelled: false, cwd: normalized });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('User canceled') || msg.includes('-128')) {
          sendJson(res, 200, { cancelled: true });
          return;
        }
        sendJson(res, 400, { error: '폴더 선택 창을 열지 못했어요. 경로를 직접 입력해 주세요.' });
      }
      return;
    }

    if (reqUrl.pathname === '/api/repos' && req.method === 'GET') {
      let repos = await readRecentRepos();
      if (repos.length === 0) {
        const currentInfo = await fetchEnvironmentInfo(activeCwd);
        repos = await upsertRecentRepo(currentInfo);
      }
      sendJson(res, 200, { repos, activeCwd });
      return;
    }

    if (reqUrl.pathname === '/api/repos' && req.method === 'DELETE') {
      try {
        const body = await readJsonBody(req);
        const target = typeof body.cwd === 'string' ? body.cwd.trim() : '';
        const current = await readRecentRepos();
        const next = current.filter((r) => r.cwd !== target);
        if (next.length === 0) {
          sendJson(res, 400, { error: '최소 한 개의 저장소는 남겨 두어야 해요.' });
          return;
        }
        const saved = await writeRecentRepos(next);
        if (activeCwd === target) {
          activeCwd = saved[0].cwd;
        }
        sendJson(res, 200, { repos: saved, activeCwd });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '저장소를 제거하지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/environment' && req.method === 'GET') {
      const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
      const info = await fetchEnvironmentInfo(activeCwd, forceRefresh);
      sendJson(res, 200, info);
      return;
    }

    if (reqUrl.pathname === '/api/environment' && req.method === 'PUT') {
      try {
        const body = await readJsonBody(req);
        const rawPath = typeof body.cwd === 'string' ? body.cwd.trim() : '';
        if (!rawPath) {
          sendJson(res, 400, { error: '저장소 경로를 입력해 주세요.' });
          return;
        }
        const expanded = rawPath.startsWith('~/')
          ? path.join(os.homedir(), rawPath.slice(2))
          : rawPath === '~'
            ? os.homedir()
            : rawPath;
        const target = path.resolve(expanded);
        const stat = await fs.stat(target);
        if (!stat.isDirectory()) {
          sendJson(res, 400, { error: '디렉터리 경로가 아닙니다.' });
          return;
        }
        try {
          await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: target });
        } catch {
          sendJson(res, 400, {
            error: 'git 저장소가 아니에요. .git 폴더가 있는 저장소를 선택해 주세요.',
          });
          return;
        }
        const info = await fetchEnvironmentInfo(target);
        activeCwd = info.cwd;
        await upsertRecentRepo(info);
        sendJson(res, 200, info);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '저장소 경로를 변경하지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/models' && req.method === 'GET') {
      const engine = reqUrl.searchParams.get('engine') ?? '';
      try {
        const models = await fetchEngineModels(engine, options.cwd);
        sendJson(res, 200, { models });
      } catch (err) {
        sendJson(res, 400, {
          models: [],
          error: err instanceof Error ? err.message : '모델 목록을 불러오지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/settings' && req.method === 'GET') {
      const settings = await readSettings();
      sendJson(res, 200, settings);
      return;
    }

    if (reqUrl.pathname === '/api/settings' && req.method === 'PUT') {
      try {
        const body = await readJsonBody(req);
        const saved = await writeSettings(body as Partial<AppSettings>);
        await pruneAnalysisCache(saved.cacheTtlDays);
        sendJson(res, 200, saved);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '설정을 저장하지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/file-context' && req.method === 'GET') {
      try {
        const filePath = reqUrl.searchParams.get('path') ?? '';
        const start = Number.parseInt(reqUrl.searchParams.get('start') ?? '1', 10);
        const end = Number.parseInt(reqUrl.searchParams.get('end') ?? '20', 10);
        if (!filePath) {
          sendJson(res, 400, { error: 'path 파라미터가 필요해요.' });
          return;
        }
        const session = currentSession;
        if (reqUrl.searchParams.get('session') !== session.id) {
          sendJson(res, 409, { error: SESSION_CHANGED });
          return;
        }
        const targetCwd = await resolveCwdForSession(session, currentSessionCwd);
        const result = await readFileContextLines({
          cwd: targetCwd,
          filePath,
          start: Number.isFinite(start) ? start : 1,
          end: Number.isFinite(end) ? end : 20,
          ref: session.headSha,
          staged: session.meta.staged,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '주변 코드를 불러오지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/delta/mark-seen' && req.method === 'POST') {
      try {
        const session = currentSession;
        if (reqUrl.searchParams.get('session') !== session.id) {
          sendJson(res, 409, { error: SESSION_CHANGED });
          return;
        }
        const snapshot = await writeSeenSnapshot(
          currentSessionCwd,
          getSeenSnapshotKey(session.meta),
          Object.values(session.hunks),
          session.headSha,
        );
        const next = {
          ...session,
          delta: {
            previousSha: snapshot.headSha,
            previousSeenAt: snapshot.seenAt,
            changedHunkIds: [],
          },
        };
        if (currentSession === session) currentSession = next;
        sendJson(res, 200, next);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '기준점 저장에 실패했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/blast-radius' && req.method === 'GET') {
      const symbol = reqUrl.searchParams.get('symbol')?.trim() ?? '';
      if (!symbol || symbol.length < 2) {
        sendJson(res, 400, { error: 'symbol 파라미터가 필요해요.', callers: [] });
        return;
      }
      const excludeFile = reqUrl.searchParams.get('excludeFile')?.trim();
      const requestedSession = reqUrl.searchParams.get('session');
      if (requestedSession) {
        if (requestedSession !== currentSession.id) {
          sendJson(res, 409, { error: SESSION_CHANGED });
          return;
        }
        try {
          const callers = await loadSessionCallers(symbol, excludeFile ?? '', currentSessionCwd);
          sendJson(res, 200, { callers });
        } catch {
          sendJson(res, 502, { error: '사용처를 불러오지 못했어요.' });
        }
        return;
      }
      const requestedCwd = reqUrl.searchParams.get('cwd')?.trim();
      const targetCwd = requestedCwd
        ? path.resolve(requestedCwd)
        : await resolveCwdForSession(currentSession, currentSessionCwd);
      const exclude = new Set<string>(excludeFile ? [excludeFile] : []);
      const callers = await scanExternalCallers(symbol, exclude, targetCwd);
      sendJson(res, 200, { callers });
      return;
    }

    if (reqUrl.pathname === '/api/prs/overlaps' && req.method === 'GET') {
      try {
        const requestedCwd = reqUrl.searchParams.get('cwd')?.trim();
        const targetCwd = requestedCwd
          ? path.resolve(requestedCwd)
          : await resolveCwdForSession(currentSession, currentSessionCwd);
        const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
        const openCacheKey = `${targetCwd}|all|open`;
        const cachedOpen = prListCache.get(openCacheKey);
        const openPrs =
          !forceRefresh && cachedOpen && Date.now() - cachedOpen.fetchedAt < PR_LIST_CACHE_TTL_MS
            ? cachedOpen.prs
            : await listOpenPrs(targetCwd, 'all', 'open').then((prs) => {
                prListCache.set(openCacheKey, { fetchedAt: Date.now(), prs });
                return prs;
              });
        const overlaps = await detectPrOverlaps(targetCwd, openPrs, forceRefresh);
        sendJson(res, 200, { overlaps });
      } catch (err) {
        sendJson(res, 400, {
          error:
            err instanceof Error
              ? err.message
              : 'PR 충돌 정보를 불러오지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/prs' && req.method === 'GET') {
      try {
        const rawFilter = reqUrl.searchParams.get('filter');
        const filter =
          rawFilter === 'review-requested' ||
          rawFilter === 'global-review-requested' ||
          rawFilter === 'authored'
            ? rawFilter
            : 'all';
        const rawState = reqUrl.searchParams.get('state');
        const state = rawState === 'merged' || rawState === 'closed' ? rawState : 'open';
        const requestedCwd = reqUrl.searchParams.get('cwd')?.trim();
        const targetCwd = requestedCwd
        ? path.resolve(requestedCwd)
        : await resolveCwdForSession(currentSession, currentSessionCwd);
        const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
        const annotateCacheForCwd = async (
          cwdForCache: string,
          items: PrListItem[],
        ): Promise<PrListItem[]> => {
          const { cacheTtlDays } = await readSettings();
          const syncMap = await readCachedPrSyncMap(cwdForCache, cacheTtlDays);
          return items.map((item) => {
            const prId = computePrCacheId(item.url);
            if (!prId) return { ...item, cacheStatus: undefined };
            const shas = syncMap.get(prId);
            if (!shas) return { ...item, cacheStatus: undefined };
            if (!item.headSha || shas.has(item.headSha)) {
              return { ...item, cacheStatus: 'synced' as const };
            }
            return { ...item, cacheStatus: 'stale' as const };
          });
        };

        if (filter === 'all' && !requestedCwd) {
          const registeredRepos = await readRecentRepos();
          const seenRepoNames = new Set<string>();
          const ghRepos = registeredRepos.filter((r) => {
            if (!r.repoFullName) return false;
            const key = r.repoFullName.toLowerCase();
            if (seenRepoNames.has(key)) return false;
            seenRepoNames.add(key);
            return true;
          });
          if (ghRepos.length > 0) {
            const perRepoLists = await Promise.allSettled(
              ghRepos.map(async (repo) => {
                const repoCacheKey = `${repo.cwd}|all|${state}`;
                const cachedRepo = prListCache.get(repoCacheKey);
                let items: PrListItem[];
                if (!forceRefresh && cachedRepo && Date.now() - cachedRepo.fetchedAt < PR_LIST_CACHE_TTL_MS) {
                  items = cachedRepo.prs;
                } else {
                  items = await listOpenPrs(repo.cwd, 'all', state);
                  prListCache.set(repoCacheKey, { fetchedAt: Date.now(), prs: items });
                }
                const withRepo = items.map((item) => ({
                  ...item,
                  repoFullName: item.repoFullName ?? repo.repoFullName,
                }));
                return annotateCacheForCwd(repo.cwd, withRepo);
              }),
            );
            const failedRepos = perRepoLists.flatMap((result, i) =>
              result.status === 'rejected' ? [ghRepos[i].repoFullName ?? ghRepos[i].repoName] : [],
            );
            if (failedRepos.length === ghRepos.length) {
              const first = perRepoLists[0];
              const error = first.status === 'rejected' && first.reason instanceof Error
                ? first.reason.message
                : 'PR 목록을 불러오지 못했어요.';
              sendJson(res, 502, { error, failedRepos });
              return;
            }
            const merged = perRepoLists
              .flatMap((result) => result.status === 'fulfilled' ? result.value : [])
              .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
            sendJson(res, 200, { prs: merged, failedRepos: failedRepos.length ? failedRepos : undefined });
            return;
          }
        }

        const cacheKey = `${targetCwd}|${filter}|${state}`;
        const cached = prListCache.get(cacheKey);
        if (!forceRefresh && cached && Date.now() - cached.fetchedAt < PR_LIST_CACHE_TTL_MS) {
          sendJson(res, 200, { prs: await annotateCacheForCwd(targetCwd, cached.prs) });
          return;
        }
        const prs =
          filter === 'global-review-requested'
            ? await searchMyPrs(targetCwd, 'review-requested', state)
            : filter === 'authored'
              ? await searchMyPrs(targetCwd, 'authored', state)
              : await listOpenPrs(targetCwd, filter, state);
        prListCache.set(cacheKey, { fetchedAt: Date.now(), prs });
        sendJson(res, 200, { prs: await annotateCacheForCwd(targetCwd, prs) });
      } catch (err) {
        sendJson(res, 400, {
          error:
            err instanceof Error
              ? err.message
              : 'gh CLI로 PR 목록을 불러오지 못했어요. gh auth login 상태를 확인해 주세요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/threads' && req.method === 'GET') {
      try {
        const threads = await fetchPrThreads(currentSession, currentSessionCwd);
        sendJson(res, 200, { threads });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '기존 리뷰 스레드를 불러오지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/threads/reply' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const threadId = typeof body.threadId === 'string' ? body.threadId : '';
        const text = typeof body.body === 'string' ? body.body.trim() : '';
        if (!threadId || !text) {
          sendJson(res, 400, { error: 'threadId와 답글 내용이 필요해요.' });
          return;
        }
        await replyToPrThread(threadId, text, currentSessionCwd);
        const threads = await fetchPrThreads(currentSession, currentSessionCwd);
        sendJson(res, 200, { threads });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '답글 등록에 실패했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/threads/resolve' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const threadId = typeof body.threadId === 'string' ? body.threadId : '';
        const resolved = Boolean(body.resolved);
        if (!threadId) {
          sendJson(res, 400, { error: 'threadId가 필요해요.' });
          return;
        }
        await setPrThreadResolved(threadId, resolved, currentSessionCwd);
        const threads = await fetchPrThreads(currentSession, currentSessionCwd);
        sendJson(res, 200, { threads });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '스레드 상태 변경에 실패했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/meta-options' && req.method === 'GET') {
      try {
        const options = await fetchPrMetaOptions(currentSession, currentSessionCwd);
        sendJson(res, 200, options);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '후보 목록을 불러오지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/meta' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const kind = body.kind;
        if (kind !== 'reviewer' && kind !== 'label' && kind !== 'assignee') {
          sendJson(res, 400, { error: '유효하지 않은 메타 항목이에요.' });
          return;
        }
        const add = Array.isArray(body.add)
          ? body.add.filter((v): v is string => typeof v === 'string')
          : [];
        const remove = Array.isArray(body.remove)
          ? body.remove.filter((v): v is string => typeof v === 'string')
          : [];
        const session = currentSession;
        const cwd = currentSessionCwd;
        await updatePrMeta(session, kind, add, remove, cwd);
        const status = await readPrStatus(session, cwd).catch(() => undefined);
        sendJson(res, 200, { ok: true, status });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'PR 정보를 수정하지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/status' && req.method === 'GET') {
      try {
        const session = currentSession;
        if (reqUrl.searchParams.get('session') !== session.id) {
          sendJson(res, 409, { error: SESSION_CHANGED });
          return;
        }
        const status = await readPrStatus(session, currentSessionCwd);
        sendJson(res, 200, status);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'PR 상태와 체크 정보를 불러오지 못했어요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/merge' && req.method === 'POST') {
      let target: { session: ReviewSession; cwd: string } | undefined;
      try {
        const body = await readJsonBody(req);
        if (body.sessionId !== currentSession.id) {
          sendJson(res, 409, { error: SESSION_CHANGED });
          return;
        }
        const session = currentSession;
        const cwd = currentSessionCwd;
        target = { session, cwd };
        const rawMethod = body.method;
        const method: MergeMethod =
          rawMethod === 'squash' || rawMethod === 'rebase' ? rawMethod : 'merge';
        const deleteBranch = Boolean(body.deleteBranch);
        const subject =
          typeof body.commitTitle === 'string' && body.commitTitle.trim()
            ? body.commitTitle.trim()
            : undefined;
        const commitBody = typeof body.commitBody === 'string' ? body.commitBody : undefined;
        const result = await mergePr(session, method, deleteBranch, cwd, {
          subject,
          body: commitBody,
        });
        const status = await readPrStatus(session, cwd).catch(() => undefined);
        sendJson(res, 200, { ok: true, output: result.output, status });
      } catch (err) {
        const status = target
          ? await readPrStatus(target.session, target.cwd).catch(() => undefined)
          : undefined;
        if (status?.state === 'MERGED') {
          sendJson(res, 200, {
            ok: true,
            status,
            warning: 'PR은 머지되었지만 로컬 브랜치 정리 중 오류가 발생했어요.',
          });
          return;
        }
        const rawMessage = err instanceof Error ? err.message : 'PR 머지에 실패했어요.';
        const cleaned = rawMessage.startsWith('Command failed:')
          ? (rawMessage.split('\n').slice(1).join(' ').trim() || 'PR 머지에 실패했어요.')
          : rawMessage;
        sendJson(res, 400, {
          error: cleaned.slice(0, 400),
          status,
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/review/submit' && req.method === 'POST') {
      try {
        const body = (await readJsonBody(req)) as Partial<SubmitReviewRequest> & { sessionId?: unknown };
        if (body.sessionId !== currentSession.id) {
          sendJson(res, 409, { error: SESSION_CHANGED });
          return;
        }
        const result = await submitPrReview(
          currentSession,
          {
            event: body.event ?? 'COMMENT',
            body: typeof body.body === 'string' ? body.body : '',
            comments: Array.isArray(body.comments) ? body.comments : [],
          },
          currentSessionCwd,
        );
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '리뷰 제출에 실패했어요.',
        });
      }
      return;
    }

    const buildReanalyzedSession = async (
      body: Record<string, unknown>,
      previousSession: ReviewSession,
      cwd: string,
      onProgress?: AnalyzeProgressCallback,
      signal?: AbortSignal,
      onDiff?: (session: ReviewSession) => void,
    ): Promise<ReviewSession> => {
      const savedSettings = await readSettings();
      signal?.throwIfAborted();
      const source = (body.source as string | undefined) ?? 'current';
      const engine =
        (body.engine as AppSettings['defaultEngine'] | undefined) ?? savedSettings.defaultEngine;
      const model =
        typeof body.model === 'string' ? body.model.trim() : savedSettings.model;
      const reasoningEffort =
        (body.reasoningEffort as ReasoningEffort | undefined) ?? savedSettings.reasoningEffort;
      const language: Language = body.language === 'en' ? 'en' : 'ko';
      const noCache =
        typeof body.noCache === 'boolean' ? body.noCache : !savedSettings.useCache;
      const analysisOptions = {
        preferredEngine: engine,
        model,
        reasoningEffort,
        aiTimeoutSeconds: savedSettings.aiTimeoutSeconds,
        language,
        cwd,
        noCache,
        cacheTtlDays: savedSettings.cacheTtlDays,
        refreshCache: body.refreshCache === true,
        onProgress,
        signal,
      };
      const analyzeDiff = (loaded: LoadedDiffSource, hunks: ReturnType<typeof parseUnifiedDiff>) => {
        const preview = onDiff && hunks.length > 0
          ? createDiffPreview(hunks, loaded.meta, cwd, loaded.headSha)
          : undefined;
        if (preview) onDiff?.(preview);
        return buildReviewSession({ ...analysisOptions, hunks, meta: loaded.meta, headSha: loaded.headSha, preview });
      };

      if (source === 'pr') {
        const prRef = typeof body.prRef === 'string' ? body.prRef.trim() : '';
        if (!prRef) {
          throw new Error('PR 번호 또는 URL을 입력하거나 목록에서 선택해 주세요.');
        }
        const expectedHeadSha =
          typeof body.headSha === 'string' && body.headSha.trim()
            ? body.headSha.trim()
            : undefined;
        if (!noCache && body.refreshCache !== true && expectedHeadSha && /^https?:\/\//i.test(prRef)) {
          const fastCached = await readCachedSessionByPrUrl(
            cwd,
            prRef,
            expectedHeadSha,
            savedSettings.cacheTtlDays,
            {
              language,
              engine: engine === 'auto' ? undefined : engine === 'none' ? 'heuristic' : engine,
            },
          );
          if (fastCached) {
            onProgress?.({ stage: 'cache', label: '캐시된 분석 결과를 바로 불러왔어요' });
            const { meta, hunks } = fastCached;
            const [existingComments, previous] = await Promise.all([
              !onDiff && meta.prNumber
                ? fetchExistingPrComments(cwd, meta.prNumber, meta.prUrl, signal).catch(() => undefined)
                : Promise.resolve(undefined),
              readSeenSnapshot(cwd, getSeenSnapshotKey(meta)),
            ]);
            signal?.throwIfAborted();
            return {
              ...fastCached,
              existingComments,
              delta: buildReviewDelta(Object.values(hunks), previous),
            };
          }
        }
        onProgress?.({ stage: 'fetch', label: 'PR {0} diff 불러오는 중', labelValues: [prRef] });
        const loaded = await loadGithubPrDiff(prRef, cwd, signal);
        const hunks = parseUnifiedDiff(loaded.rawDiff);
        return analyzeDiff(loaded, hunks);
      }

      if (source === 'git') {
        const base =
          typeof body.base === 'string' && body.base.trim() ? body.base.trim() : undefined;
        onProgress?.({
          stage: 'fetch',
          label: base ? '{0} 기준 git diff 불러오는 중' : '로컬 git diff 불러오는 중',
          labelValues: base ? [base] : undefined,
        });
        let loaded: Awaited<ReturnType<typeof loadLocalGitDiff>>;
        try {
          loaded = await loadLocalGitDiff(cwd, { base, signal });
        } catch (err) {
          signal?.throwIfAborted();
          const msg = err instanceof Error ? err.message : String(err);
          if (/not a git repository/i.test(msg)) {
            throw new Error('git 저장소가 아니에요. .git 폴더가 있는 저장소를 선택해 주세요.');
          }
          throw err;
        }
        const hunks = parseUnifiedDiff(loaded.rawDiff);
        if (hunks.length === 0) {
          throw new Error(
            '비교할 로컬 git 변경 내역이 없어요. 기준 브랜치를 지정하거나 GitHub PR을 선택해 주세요.',
          );
        }
        return analyzeDiff(loaded, hunks);
      }

      const existingHunks = Object.values(previousSession.hunks);
      return buildReviewSession({
        hunks: existingHunks,
        meta: previousSession.meta,
        ...analysisOptions,
        headSha: previousSession.headSha,
      });
    };

    const executeReanalyze = async (
      body: Record<string, unknown>,
      onProgress?: AnalyzeProgressCallback,
      signal?: AbortSignal,
      onDiff?: (session: ReviewSession) => void,
    ): Promise<ReviewSession> => {
      const analysis = ++latestAnalysis;
      const prRef = typeof body.prRef === 'string' ? body.prRef.trim() : '';
      const cwd =
        body.source === 'pr'
          ? await resolveCwdForPrUrl(prRef, activeCwd)
          : body.source === 'git'
            ? activeCwd
            : currentSessionCwd;
      let preview: ReviewSession | undefined;
      try {
        const next = await buildReanalyzedSession(body, currentSession, cwd, onProgress, signal, onDiff && ((session) => {
          if (signal?.aborted || analysis !== latestAnalysis) return;
          preview = session;
          applySession(session, cwd);
          onDiff(session);
        }));
        signal?.throwIfAborted();
        if (analysis !== latestAnalysis) throw new Error(SESSION_CHANGED);
        applySession(next, cwd);
        return next;
      } catch (error) {
        if (preview?.id === currentSession.id && currentSession.analysisPending) {
          applySession({ ...currentSession, analysisPending: false }, cwd);
        }
        throw error;
      }
    };

    if (reqUrl.pathname === '/api/reanalyze/stream' && req.method === 'POST') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      const connection = new AbortController();
      const abortAnalysis = () => connection.abort();
      res.once('close', abortAnalysis);
      const sendEvent = (event: AnalyzeProgressEvent) => {
        if (!res.destroyed && !res.writableEnded) {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        }
      };
      try {
        const body = await readJsonBody(req);
        const session = await executeReanalyze(body, (p) => {
          sendEvent({ type: 'progress', ...p });
        }, connection.signal, (preview) => {
          sendEvent({ type: 'diff', session: preview });
        });
        sendEvent({ type: 'done', session });
      } catch (err) {
        sendEvent({
          type: 'error',
          error: err instanceof Error ? err.message : '변경 내역을 불러오지 못했어요.',
        });
      } finally {
        res.off('close', abortAnalysis);
        if (!res.destroyed && !res.writableEnded) res.end();
      }
      return;
    }

    if (reqUrl.pathname === '/api/reanalyze' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const session = await executeReanalyze(body);
        sendJson(res, 200, session);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '변경 내역을 불러오지 못했어요.',
        });
      }
      return;
    }

    const safeRel = reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.replace(/^\/+/, '');
    const candidate = path.resolve(webDistDir, safeRel);
    const isInside = candidate.startsWith(webDistDir);

    if (isInside) {
      try {
        const stat = await fs.stat(candidate);
        if (stat.isFile()) {
          const ext = path.extname(candidate);
          const data = await fs.readFile(candidate);
          res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
          res.end(data);
          return;
        }
      } catch {
        // fall through to asset 404 or SPA index.html
      }
    }

    const reqExt = path.extname(safeRel).toLowerCase();
    if (
      reqUrl.pathname.startsWith('/assets/') ||
      reqExt === '.js' ||
      reqExt === '.css' ||
      reqExt === '.map' ||
      reqExt === '.svg' ||
      reqExt === '.png' ||
      reqExt === '.ico' ||
      reqExt === '.woff2'
    ) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Asset not found');
      return;
    }

    try {
      const indexHtml = await fs.readFile(path.join(webDistDir, 'index.html'));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(indexHtml);
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Web UI bundle not built yet. Run "npm run build" first.');
    }
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : '서버 내부 오류가 발생했어요.',
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : options.port;
  const url = `http://127.0.0.1:${actualPort}`;
  const pruneExpiredCache = async () => pruneAnalysisCache((await readSettings()).cacheTtlDays);
  if (options.backgroundPrune) {
    void pruneExpiredCache().catch(() => {});
  } else {
    await pruneExpiredCache();
  }
  const cacheCleanup = setInterval(() => void pruneExpiredCache(), 60 * 60 * 1000);
  cacheCleanup.unref();

  return {
    url,
    completeInitialAnalysis: (session) => {
      if (currentSession.id === options.initialSession.id && currentSession.analysisPending) {
        applySession(session, options.cwd);
      }
    },
    close: () => {
      callerSession.controller.abort();
      clearInterval(cacheCleanup);
      return new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
