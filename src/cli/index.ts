#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { parseUnifiedDiff } from './diffParser.js';
import { loadGithubPrDiff, loadLocalGitDiff } from './gitSource.js';
import { buildReviewSession, createDiffPreview, detectAvailableCliEngines } from './aiGrouper.js';
import type { ReviewSession } from '../shared/types.js';
import { readSettings, startViewerServer } from './server.js';
import path from 'node:path';

interface CliArgs {
  pr?: string;
  base?: string;
  head?: string;
  local: boolean;
  staged: boolean;
  noCache: boolean;
  ai: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
  port: number;
  open: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    local: false,
    staged: false,
    noCache: false,
    ai: 'auto',
    port: 4173,
    open: true,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--help' || token === '-h') args.help = true;
    else if (token === '--local') args.local = true;
    else if (token === '--staged') args.staged = true;
    else if (token === '--no-cache') args.noCache = true;
    else if (token === '--no-open') args.open = false;
    else if (token === '--pr' && argv[i + 1]) args.pr = argv[++i];
    else if (token === '--base' && argv[i + 1]) args.base = argv[++i];
    else if (token === '--head' && argv[i + 1]) args.head = argv[++i];
    else if (token === '--ai' && argv[i + 1]) {
      const val = argv[++i];
      if (
        val === 'auto' ||
        val === 'agy' ||
        val === 'claude' ||
        val === 'gemini' ||
        val === 'codex' ||
        val === 'none'
      ) {
        args.ai = val;
      }
    } else if (token === '--port' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      args.port = Number.isFinite(parsed) && parsed >= 0 && parsed <= 65535 ? parsed : 4173;
    }
  }

  return args;
}

function printHelp(): void {
  console.log(`pr-chapter — 로컬 시맨틱 PR 리뷰 뷰어

사용법:
  pr-chapter                         홈 화면으로 로컬 서버 즉시 실행
  pr-chapter --local                 현재 git 저장소의 로컬 diff 바로 분석
  pr-chapter --pr <번호|URL>          gh CLI로 GitHub PR 불러오기
  pr-chapter --base main --head HEAD 특정 브랜치 범위 비교
  pr-chapter --staged                스테이징된 변경 내역만 분석

옵션:
  --ai <auto|agy|claude|gemini|codex|none>  기능 묶기/요약에 사용할 로컬 AI CLI (기본: auto)
  --no-cache                            로컬 캐시를 무시하고 다시 분석
  --port <번호>                         로컬 서버 포트 (기본: 4173)
  --no-open                             브라우저 자동 열기 끄기
  -h, --help                            도움말 출력
`);
}

function openBrowser(url: string): void {
  const cmd =
    process.platform === 'darwin'
      ? 'open'
      : process.platform === 'win32'
        ? 'cmd'
        : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  execFile(cmd, args, () => {
    // ignore open failures in headless environments
  });
}

async function createEmptySession(cwd: string): Promise<ReviewSession> {
  const availableCliEngines = await detectAvailableCliEngines();
  const repoName = path.basename(cwd);
  return {
    id: `empty-${Date.now()}`,
    diffHash: '',
    cached: false,
    repoRoot: cwd,
    generatedAt: new Date().toISOString(),
    engine: 'heuristic',
    engineLabel: '휴리스틱 (파일·심볼 기반)',
    availableCliEngines,
    meta: {
      kind: 'git-diff',
      title: repoName,
      subtitle: '로컬 변경 내역 없음',
      repoName,
    },
    coverage: {
      totalHunks: 0,
      mappedHunks: 0,
      logicHunks: 0,
      testHunks: 0,
      noiseHunks: 0,
      totalAdditions: 0,
      totalDeletions: 0,
    },
    groups: [],
    hunks: {},
    existingComments: [],
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const cwd = process.cwd();
  const { aiTimeoutSeconds, cacheTtlDays } = await readSettings();
  let session: ReviewSession;

  if (args.pr) {
    console.log(`GitHub PR (${args.pr}) 변경 내역을 불러오는 중...`);
    const loaded = await loadGithubPrDiff(args.pr, cwd);
    const hunks = parseUnifiedDiff(loaded.rawDiff);
    session = createDiffPreview(hunks, loaded.meta, cwd, loaded.headSha);
  } else if (args.local || args.base || args.head || args.staged) {
    try {
      const loaded = await loadLocalGitDiff(cwd, {
        base: args.base,
        head: args.head,
        staged: args.staged,
      });
      const hunks = parseUnifiedDiff(loaded.rawDiff);
      if (hunks.length === 0) {
        console.log('현재 저장소에 diff가 없어 홈 화면으로 엽니다.');
        session = await createEmptySession(cwd);
      } else {
        session = createDiffPreview(hunks, loaded.meta, cwd, loaded.headSha);
      }
    } catch {
      console.log('git 저장소가 아니어서 홈 화면으로 엽니다.');
      session = await createEmptySession(cwd);
    }
  } else {
    session = await createEmptySession(cwd);
  }

  const { url, completeInitialAnalysis } = await startViewerServer({
    port: args.port,
    cwd,
    initialSession: session,
    backgroundPrune: true,
  });

  console.log('');
  const reviewPath = session.analysisPending
    ? (session.meta.prNumber ? `/pr/${session.meta.prNumber}` : '/local')
    : '/';
  const reviewUrl = new URL(reviewPath, url).toString();
  console.log(`pr-chapter 실행됨: ${reviewUrl}`);
  if (!session.analysisPending) {
    console.log('  홈 화면에서 PR 또는 로컬 git diff를 선택하세요.');
  } else {
    console.log(`  ${session.meta.title} · 변경 구간 ${session.coverage.totalHunks}개 · 기능별 분석 중`);
  }
  console.log('  종료하려면 Ctrl+C를 누르세요.');

  if (args.open) {
    openBrowser(reviewUrl);
  }

  if (session.analysisPending) {
    try {
      const analyzed = await buildReviewSession({
        hunks: Object.values(session.hunks),
        meta: session.meta,
        preferredEngine: args.ai,
        aiTimeoutSeconds,
        cwd,
        headSha: session.headSha,
        noCache: args.noCache,
        cacheTtlDays,
        preview: session,
      });
      completeInitialAnalysis(analyzed);
      console.log(`  ${analyzed.coverage.mappedHunks}/${analyzed.coverage.totalHunks} 변경 구간 매핑 · ${analyzed.engineLabel}`);
    } catch (error) {
      completeInitialAnalysis({ ...session, analysisPending: false });
      console.error('기능별 분석에 실패했어요:', error instanceof Error ? error.message : error);
    }
  }
}

main().catch((err) => {
  console.error('pr-chapter 실행 오류:', err instanceof Error ? err.message : err);
  process.exit(1);
});
