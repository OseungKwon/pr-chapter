import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReviewSession, SubmitReviewRequest } from '../shared/types.js';
import { createDemoSession } from './demoData.js';
import { parseUnifiedDiff } from './diffParser.js';
import { loadGithubPrDiff, loadLocalGitDiff } from './gitSource.js';
import { buildReviewSession } from './aiGrouper.js';
import { readFileContextLines } from './fileContext.js';
import { submitPrReview } from './reviewSubmitter.js';
import { writeSeenSnapshot } from './cacheStore.js';
import {
  fetchPrStatus,
  fetchPrThreads,
  listOpenPrs,
  mergePr,
  replyToPrThread,
  setPrThreadResolved,
} from './githubActions.js';
import type { MergeMethod } from '../shared/types.js';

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
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export async function startViewerServer(
  options: ServerOptions,
): Promise<{ url: string; close: () => Promise<void> }> {
  let currentSession = options.initialSession;
  const webDistDir = path.resolve(__dirname, '../web');

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${options.port}`);

    if (reqUrl.pathname === '/api/session' && req.method === 'GET') {
      sendJson(res, 200, currentSession);
      return;
    }

    if (reqUrl.pathname === '/api/file-context' && req.method === 'GET') {
      try {
        const filePath = reqUrl.searchParams.get('path') ?? '';
        const start = Number.parseInt(reqUrl.searchParams.get('start') ?? '1', 10);
        const end = Number.parseInt(reqUrl.searchParams.get('end') ?? '20', 10);
        if (!filePath) {
          sendJson(res, 400, { error: 'path 파라미터가 필요합니다.' });
          return;
        }
        const result = await readFileContextLines({
          cwd: options.cwd,
          filePath,
          start: Number.isFinite(start) ? start : 1,
          end: Number.isFinite(end) ? end : 20,
          ref: currentSession.headSha,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '주변 코드를 불러오지 못했습니다.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/delta/mark-seen' && req.method === 'POST') {
      try {
        const prKey = currentSession.meta.prNumber
          ? `pr-${currentSession.meta.prNumber}`
          : currentSession.meta.headRef ?? currentSession.meta.title;
        const snapshot = await writeSeenSnapshot(
          options.cwd,
          prKey,
          Object.values(currentSession.hunks),
          currentSession.headSha,
        );
        currentSession = {
          ...currentSession,
          delta: {
            previousSha: snapshot.headSha,
            previousSeenAt: snapshot.seenAt,
            changedHunkIds: [],
          },
        };
        sendJson(res, 200, currentSession);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '기준점 저장에 실패했습니다.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/prs' && req.method === 'GET') {
      try {
        const filter =
          reqUrl.searchParams.get('filter') === 'review-requested' ? 'review-requested' : 'all';
        const prs = await listOpenPrs(options.cwd, filter);
        sendJson(res, 200, { prs });
      } catch (err) {
        sendJson(res, 400, {
          error:
            err instanceof Error
              ? err.message
              : 'gh CLI로 PR 목록을 불러오지 못했습니다. gh auth login 상태를 확인하세요.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/threads' && req.method === 'GET') {
      try {
        const threads = await fetchPrThreads(currentSession, options.cwd);
        sendJson(res, 200, { threads });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '기존 리뷰 스레드를 불러오지 못했습니다.',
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
          sendJson(res, 400, { error: 'threadId와 답글 내용이 필요합니다.' });
          return;
        }
        await replyToPrThread(threadId, text, options.cwd);
        const threads = await fetchPrThreads(currentSession, options.cwd);
        sendJson(res, 200, { threads });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '답글 등록에 실패했습니다.',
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
          sendJson(res, 400, { error: 'threadId가 필요합니다.' });
          return;
        }
        await setPrThreadResolved(threadId, resolved, options.cwd);
        const threads = await fetchPrThreads(currentSession, options.cwd);
        sendJson(res, 200, { threads });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '스레드 상태 변경에 실패했습니다.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/status' && req.method === 'GET') {
      try {
        const status = await fetchPrStatus(currentSession, options.cwd);
        sendJson(res, 200, status);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'PR 상태와 체크 정보를 불러오지 못했습니다.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/pr/merge' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const rawMethod = body.method;
        const method: MergeMethod =
          rawMethod === 'squash' || rawMethod === 'rebase' ? rawMethod : 'merge';
        const deleteBranch = Boolean(body.deleteBranch);
        const result = await mergePr(currentSession, method, deleteBranch, options.cwd);
        sendJson(res, 200, { ok: true, output: result.output });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'PR 머지에 실패했습니다.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/review/submit' && req.method === 'POST') {
      try {
        const body = (await readJsonBody(req)) as unknown as SubmitReviewRequest;
        const result = await submitPrReview(
          currentSession,
          {
            event: body.event ?? 'COMMENT',
            body: typeof body.body === 'string' ? body.body : '',
            comments: Array.isArray(body.comments) ? body.comments : [],
          },
          options.cwd,
        );
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '리뷰 제출에 실패했습니다.',
        });
      }
      return;
    }

    if (reqUrl.pathname === '/api/reanalyze' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const source = (body.source as string | undefined) ?? 'current';
        const engine =
          (body.engine as 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none') ?? 'auto';
        const noCache = Boolean(body.noCache);

        if (source === 'demo') {
          currentSession = await createDemoSession();
          sendJson(res, 200, currentSession);
          return;
        }

        if (source === 'pr' && typeof body.prRef === 'string' && body.prRef.trim()) {
          const loaded = await loadGithubPrDiff(body.prRef.trim(), options.cwd);
          const hunks = parseUnifiedDiff(loaded.rawDiff);
          currentSession = await buildReviewSession({
            hunks,
            meta: loaded.meta,
            preferredEngine: engine,
            cwd: options.cwd,
            headSha: loaded.headSha,
            noCache,
          });
          sendJson(res, 200, currentSession);
          return;
        }

        if (source === 'git') {
          const base = typeof body.base === 'string' && body.base.trim() ? body.base.trim() : undefined;
          const loaded = await loadLocalGitDiff(options.cwd, { base });
          const hunks = parseUnifiedDiff(loaded.rawDiff);
          currentSession = await buildReviewSession({
            hunks,
            meta: loaded.meta,
            preferredEngine: engine,
            cwd: options.cwd,
            headSha: loaded.headSha,
            noCache,
          });
          sendJson(res, 200, currentSession);
          return;
        }

        const existingHunks = Object.values(currentSession.hunks);
        currentSession = await buildReviewSession({
          hunks: existingHunks,
          meta: currentSession.meta,
          preferredEngine: engine,
          cwd: options.cwd,
          headSha: currentSession.headSha,
          noCache,
        });
        sendJson(res, 200, currentSession);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : '변경 내역을 불러오지 못했습니다.',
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
        // fall through to SPA index.html
      }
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
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : options.port;
  const url = `http://127.0.0.1:${actualPort}`;

  return {
    url,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
