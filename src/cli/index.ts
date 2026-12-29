#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { parseUnifiedDiff } from './diffParser.js';
import { loadGithubPrDiff, loadLocalGitDiff } from './gitSource.js';
import { buildReviewSession } from './aiGrouper.js';
import { createDemoSession } from './demoData.js';
import { readSettings, startViewerServer } from './server.js';

interface CliArgs {
  pr?: string;
  base?: string;
  head?: string;
  staged: boolean;
  noCache: boolean;
  ai: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
  demo: boolean;
  port: number;
  open: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    staged: false,
    noCache: false,
    ai: 'auto',
    demo: false,
    port: 4173,
    open: true,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--help' || token === '-h') args.help = true;
    else if (token === '--demo') args.demo = true;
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
      args.port = Number.parseInt(argv[++i], 10) || 4173;
    }
  }

  return args;
}

function printHelp(): void {
  console.log(`pr-chapter — 로컬 시맨틱 PR 리뷰 뷰어

사용법:
  pr-chapter                         현재 git 저장소의 로컬 diff 분석
  pr-chapter --pr <번호|URL>          gh CLI로 GitHub PR 불러오기
  pr-chapter --base main --head HEAD 특정 브랜치 범위 비교
  pr-chapter --staged                스테이징된 변경 내역만 분석
  pr-chapter --demo                  샘플 PR 데모 데이터로 바로 열기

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

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const cwd = process.cwd();
  const { aiTimeoutSeconds, cacheTtlDays } = await readSettings();
  let session;

  if (args.demo) {
    session = await createDemoSession();
  } else if (args.pr) {
    console.log(`GitHub PR (${args.pr}) 변경 내역을 불러오는 중...`);
    const loaded = await loadGithubPrDiff(args.pr, cwd);
    const hunks = parseUnifiedDiff(loaded.rawDiff);
    session = await buildReviewSession({
      hunks,
      meta: loaded.meta,
      preferredEngine: args.ai,
      aiTimeoutSeconds,
      cwd,
      headSha: loaded.headSha,
      noCache: args.noCache,
      cacheTtlDays,
    });
  } else {
    try {
      const loaded = await loadLocalGitDiff(cwd, {
        base: args.base,
        head: args.head,
        staged: args.staged,
      });
      const hunks = parseUnifiedDiff(loaded.rawDiff);
      if (hunks.length === 0) {
        console.log('현재 저장소에 diff가 없어 샘플 데모 PR로 엽니다. (실제 PR은 --pr <번호> 사용)');
        session = await createDemoSession();
      } else {
        session = await buildReviewSession({
          hunks,
          meta: loaded.meta,
          preferredEngine: args.ai,
          aiTimeoutSeconds,
          cwd,
          headSha: loaded.headSha,
          noCache: args.noCache,
          cacheTtlDays,
        });
      }
    } catch {
      console.log('git 저장소가 아니어서 샘플 데모 PR로 엽니다. (실제 저장소에서 pr-chapter를 실행하세요)');
      session = await createDemoSession();
    }
  }

  const { url } = await startViewerServer({
    port: args.port,
    cwd,
    initialSession: session,
  });

  console.log('');
  console.log(`pr-chapter 실행됨: ${url}`);
  console.log(
    `  PR: ${session.meta.title} (${session.coverage.mappedHunks}/${session.coverage.totalHunks} hunks 매핑, ${session.engineLabel})`,
  );
  console.log('  종료하려면 Ctrl+C를 누르세요.');

  if (args.open) {
    openBrowser(url);
  }
}

main().catch((err) => {
  console.error('pr-chapter 실행 오류:', err instanceof Error ? err.message : err);
  process.exit(1);
});
