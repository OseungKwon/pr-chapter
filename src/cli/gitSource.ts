import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { execGh } from './githubCli.js';
import type { PrSourceMeta } from '../shared/types.js';
import { clearMergedPrCache } from './cacheStore.js';

const execFileAsync = promisify(execFile);

export interface LoadedDiffSource {
  rawDiff: string;
  meta: PrSourceMeta;
  headSha?: string;
}

async function runCmd(
  bin: string,
  args: string[],
  cwd: string,
  signal?: AbortSignal,
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(bin, args, {
    cwd,
    maxBuffer: 25 * 1024 * 1024,
    signal,
  });
}

async function detectRepoName(cwd: string, signal?: AbortSignal): Promise<string> {
  try {
    const { stdout } = await runCmd('git', ['rev-parse', '--show-toplevel'], cwd, signal);
    return path.basename(stdout.trim());
  } catch {
    return path.basename(cwd);
  }
}

export async function loadGithubPrDiff(prRef: string, cwd: string, signal?: AbortSignal): Promise<LoadedDiffSource> {
  const repoName = await detectRepoName(cwd, signal);
  const [{ stdout: rawDiff }, { stdout: metaJson }] = await Promise.all([
    execGh(['pr', 'diff', prRef], { cwd, maxBuffer: 25 * 1024 * 1024, signal }),
    execGh(
      [
        'pr',
        'view',
        prRef,
        '--json',
        'number,title,body,commits,url,baseRefName,headRefName,headRefOid,author,state',
      ],
      { cwd, maxBuffer: 25 * 1024 * 1024, signal },
    ),
  ]);

  const parsed = JSON.parse(metaJson) as {
    number?: number;
    title?: string;
    body?: string;
    commits?: Array<{ messageHeadline?: string }>;
    url?: string;
    baseRefName?: string;
    headRefName?: string;
    headRefOid?: string;
    author?: { login?: string };
    state?: string;
  };

  const trimmedBody = parsed.body?.trim() || undefined;
  const commitMessages = parsed.commits
    ?.map((c) => c.messageHeadline?.trim())
    .filter((m): m is string => Boolean(m))
    .slice(0, 15);

  const meta: PrSourceMeta = {
    kind: 'github-pr',
    title: parsed.title ?? `PR #${prRef}`,
    subtitle: `${parsed.baseRefName ?? 'main'} ← ${parsed.headRefName ?? 'HEAD'}`,
    body: trimmedBody,
    commitMessages,
    prNumber: parsed.number,
    prUrl: parsed.url,
    baseRef: parsed.baseRefName,
    headRef: parsed.headRefName,
    author: parsed.author?.login,
    repoName,
  };
  if (parsed.state === 'MERGED') await clearMergedPrCache(cwd, meta);
  return { rawDiff, headSha: parsed.headRefOid, meta };
}

export async function loadLocalGitDiff(
  cwd: string,
  options: { base?: string; head?: string; staged?: boolean; signal?: AbortSignal } = {},
): Promise<LoadedDiffSource> {
  const { signal } = options;
  const repoName = await detectRepoName(cwd, signal);

  let currentBranch = 'HEAD';
  try {
    const { stdout } = await runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], cwd, signal);
    currentBranch = stdout.trim() || 'HEAD';
  } catch {
    // ignore
  }

  let args: string[];
  let title: string;
  let subtitle: string;
  let baseRef = options.base;
  const headRef = options.head ?? currentBranch;

  if (options.staged) {
    args = ['diff', '--cached', '--unified=3'];
    title = 'Staged changes';
    subtitle = `index ← ${currentBranch}`;
  } else if (options.base) {
    args = ['diff', '--unified=3', `${options.base}...${options.head ?? 'HEAD'}`];
    title = `${options.base}...${headRef}`;
    subtitle = `${options.base} ← ${headRef}`;
  } else {
    // Auto-detect: prefer uncommitted changes if present, else compare against main/master
    const { stdout: workingDiff } = await runCmd('git', ['diff', '--unified=3', 'HEAD'], cwd, signal);
    if (workingDiff.trim().length > 0) {
      return {
        rawDiff: workingDiff,
        headSha: 'working',
        meta: {
          kind: 'git-diff',
          title: `로컬 작업 변경사항 (${currentBranch})`,
          subtitle: `HEAD ← working tree`,
          baseRef: 'HEAD',
          headRef: currentBranch,
          repoName,
        },
      };
    }

    // Fallback to main/master merge-base diff
    for (const candidate of ['main', 'master']) {
      try {
        await runCmd('git', ['rev-parse', '--verify', candidate], cwd, signal);
        baseRef = candidate;
        break;
      } catch {
        // try next
      }
    }

    if (baseRef && baseRef !== currentBranch) {
      args = ['diff', '--unified=3', `${baseRef}...HEAD`];
      title = `${currentBranch} 브랜치 변경사항`;
      subtitle = `${baseRef} ← ${currentBranch}`;
    } else {
      args = ['diff', '--unified=3', 'HEAD~1..HEAD'];
      title = `최근 커밋 변경사항 (${currentBranch})`;
      subtitle = `HEAD~1 ← HEAD`;
      baseRef = 'HEAD~1';
    }
  }

  const { stdout: rawDiff } = await runCmd('git', args, cwd, signal);
  let headSha: string | undefined;
  let commitMessages: string[] | undefined;
  try {
    const { stdout: sha } = await runCmd('git', ['rev-parse', options.head ?? 'HEAD'], cwd, signal);
    headSha = sha.trim() || undefined;
  } catch {
    // ignore
  }
  try {
    const logRange = options.base ? `${options.base}..${options.head ?? 'HEAD'}` : '-n';
    const logArgs = options.base
      ? ['log', '--oneline', '-n', '15', logRange]
      : ['log', '--oneline', '-n', '10'];
    const { stdout: logOut } = await runCmd('git', logArgs, cwd, signal);
    commitMessages = logOut
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    // ignore
  }
  return {
    rawDiff,
    headSha,
    meta: {
      kind: 'git-diff',
      title,
      subtitle,
      commitMessages,
      baseRef,
      headRef,
      repoName,
    },
  };
}
