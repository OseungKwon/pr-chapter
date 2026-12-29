import { describeGithubCliError, execGh } from './githubCli.js';
import type {
  MergeMethod,
  PrCheckItem,
  PrListItem,
  PrReviewThread,
  PrStatusInfo,
  ReviewSession,
} from '../shared/types.js';

async function runGh(args: string[], cwd: string, timeout?: number): Promise<string> {
  const { stdout } = await execGh(args, {
    cwd,
    maxBuffer: 10 * 1024 * 1024,
    timeout,
  });
  return stdout;
}

async function resolveOwnerRepo(
  cwd: string,
  prUrl?: string,
): Promise<{ owner: string; repo: string } | null> {
  if (prUrl) {
    const match = prUrl.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/\d+/i);
    if (match) return { owner: match[1], repo: match[2] };
  }

  try {
    const stdout = await runGh(['repo', 'view', '--json', 'nameWithOwner'], cwd);
    const parsed = JSON.parse(stdout) as { nameWithOwner?: string };
    const [owner, repo] = (parsed.nameWithOwner ?? '').split('/');
    if (owner && repo) return { owner, repo };
  } catch {
    // ignore
  }
  return null;
}

export async function listOpenPrs(
  cwd: string,
  filter: 'all' | 'review-requested' = 'all',
): Promise<PrListItem[]> {
  const args = [
    'pr',
    'list',
    '--state',
    'open',
    '--limit',
    '20',
    '--json',
    'number,title,author,headRefName,baseRefName,updatedAt,reviewDecision,isDraft',
  ];
  if (filter === 'review-requested') {
    args.push('--search', 'review-requested:@me');
  }

  let stdout: string;
  try {
    stdout = await runGh(args, cwd);
  } catch (err) {
    const cliError = describeGithubCliError(err);
    if (cliError) throw new Error(cliError);
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('no git remotes found') || msg.includes('not a git repository')) {
      throw new Error(
        '연결된 GitHub 원격 저장소(remote)가 없습니다. GitHub 저장소에서 pr-chapter를 실행하거나 위 입력칸에 PR URL을 직접 입력하세요.',
      );
    }
    if (msg.includes('auth login') || msg.includes('not logged')) {
      throw new Error('GitHub CLI 로그인이 필요합니다. 터미널에서 gh auth login을 실행하세요.');
    }
    throw new Error('PR 목록을 불러오지 못했습니다. gh CLI 상태와 저장소 권한을 확인하세요.');
  }
  const raw = JSON.parse(stdout) as Array<{
    number: number;
    title: string;
    author?: { login?: string };
    headRefName: string;
    baseRefName: string;
    updatedAt: string;
    reviewDecision?: string;
    isDraft?: boolean;
  }>;

  return raw.map((item) => ({
    number: item.number,
    title: item.title,
    author: item.author?.login ?? 'unknown',
    headRefName: item.headRefName,
    baseRefName: item.baseRefName,
    updatedAt: item.updatedAt,
    reviewDecision: item.reviewDecision || undefined,
    isDraft: Boolean(item.isDraft),
  }));
}

export async function fetchPrThreads(
  session: ReviewSession,
  cwd: string,
): Promise<PrReviewThread[]> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    return [];
  }

  const repoInfo = await resolveOwnerRepo(cwd, session.meta.prUrl);
  if (!repoInfo) return [];

  const query = `
    query($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        pullRequest(number: $number) {
          reviewThreads(first: 100) {
            nodes {
              id
              isResolved
              path
              line
              originalLine
              startLine
              diffSide
              comments(first: 50) {
                nodes {
                  id
                  body
                  createdAt
                  author { login }
                }
              }
            }
          }
        }
      }
    }
  `;

  const stdout = await runGh(
    [
      'api',
      'graphql',
      '-f',
      `query=${query}`,
      '-F',
      `owner=${repoInfo.owner}`,
      '-F',
      `repo=${repoInfo.repo}`,
      '-F',
      `number=${session.meta.prNumber}`,
    ],
    cwd,
  );

  const parsed = JSON.parse(stdout) as {
    data?: {
      repository?: {
        pullRequest?: {
          reviewThreads?: {
            nodes?: Array<{
              id: string;
              isResolved: boolean;
              path: string;
              line: number | null;
              originalLine: number | null;
              startLine: number | null;
              diffSide: 'LEFT' | 'RIGHT' | null;
              comments?: {
                nodes?: Array<{
                  id: string;
                  body: string;
                  createdAt: string;
                  author?: { login?: string };
                }>;
              };
            }>;
          };
        };
      };
    };
  };

  const nodes = parsed.data?.repository?.pullRequest?.reviewThreads?.nodes ?? [];
  return nodes.map((t) => ({
    id: t.id,
    isResolved: Boolean(t.isResolved),
    path: t.path,
    line: t.line ?? t.originalLine ?? null,
    startLine: t.startLine ?? null,
    side: t.diffSide === 'LEFT' ? 'LEFT' : 'RIGHT',
    comments: (t.comments?.nodes ?? []).map((c) => ({
      id: c.id,
      author: c.author?.login ?? 'unknown',
      body: c.body,
      createdAt: c.createdAt,
    })),
  }));
}

export async function replyToPrThread(
  threadId: string,
  body: string,
  cwd: string,
): Promise<void> {
  const mutation = `
    mutation($threadId: ID!, $body: String!) {
      addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) {
        comment { id }
      }
    }
  `;

  await runGh(
    ['api', 'graphql', '-f', `query=${mutation}`, '-F', `threadId=${threadId}`, '-F', `body=${body}`],
    cwd,
  );
}

export async function setPrThreadResolved(
  threadId: string,
  resolved: boolean,
  cwd: string,
): Promise<void> {
  const mutationName = resolved ? 'resolveReviewThread' : 'unresolveReviewThread';
  const mutation = `
    mutation($threadId: ID!) {
      ${mutationName}(input: { threadId: $threadId }) {
        thread { id isResolved }
      }
    }
  `;

  await runGh(['api', 'graphql', '-f', `query=${mutation}`, '-F', `threadId=${threadId}`], cwd);
}

export async function fetchPrStatus(
  session: ReviewSession,
  cwd: string,
): Promise<PrStatusInfo> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    throw new Error('GitHub PR 세션에서만 상태·체크 정보를 조회할 수 있습니다.');
  }

  const stdout = await runGh(
    [
      'pr',
      'view',
      session.meta.prUrl ?? String(session.meta.prNumber),
      '--json',
      'body,state,mergeable,reviewDecision,statusCheckRollup',
    ],
    cwd,
    8_000,
  );

  const parsed = JSON.parse(stdout) as {
    body?: string;
    state?: string;
    mergeable?: string;
    reviewDecision?: string;
    statusCheckRollup?: Array<{
      name?: string;
      context?: string;
      status?: string;
      state?: string;
      conclusion?: string;
      detailsUrl?: string;
      targetUrl?: string;
    }>;
  };

  const checks: PrCheckItem[] = (parsed.statusCheckRollup ?? []).map((chk) => ({
    name: chk.name ?? chk.context ?? 'Check',
    status: chk.status ?? chk.state ?? 'COMPLETED',
    conclusion: chk.conclusion ?? chk.state ?? '',
    detailsUrl: chk.detailsUrl ?? chk.targetUrl,
  }));

  return {
    body: parsed.body ?? '',
    state: parsed.state ?? 'OPEN',
    mergeable: parsed.mergeable ?? 'UNKNOWN',
    reviewDecision: parsed.reviewDecision || undefined,
    checks,
  };
}

export async function mergePr(
  session: ReviewSession,
  method: MergeMethod,
  deleteBranch: boolean,
  cwd: string,
  commitOptions?: { subject?: string; body?: string },
): Promise<{ output: string }> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    throw new Error('GitHub PR 세션에서만 머지할 수 있습니다.');
  }

  const flag =
    method === 'squash' ? '--squash' : method === 'rebase' ? '--rebase' : '--merge';
  const args = ['pr', 'merge', session.meta.prUrl ?? String(session.meta.prNumber), flag];
  if (deleteBranch) args.push('--delete-branch');
  if (method !== 'rebase') {
    if (commitOptions?.subject) {
      args.push('--subject', commitOptions.subject);
    }
    if (commitOptions?.body !== undefined) {
      args.push('--body', commitOptions.body);
    }
  }

  const stdout = await runGh(args, cwd);
  return { output: stdout.trim() };
}
