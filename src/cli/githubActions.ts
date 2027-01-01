import { describeGithubCliError, execGh } from './githubCli.js';
import type {
  MergeMethod,
  PrCheckItem,
  PrLabelInfo,
  PrListItem,
  PrListState,
  PrMetaKind,
  PrMetaOptions,
  PrReviewerInfo,
  PrReviewerState,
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
  state: PrListState = 'open',
): Promise<PrListItem[]> {
  const args = [
    'pr',
    'list',
    '--state',
    state,
    '--limit',
    '50',
    '--json',
    'number,title,author,headRefName,baseRefName,updatedAt,reviewDecision,isDraft,state,url,additions,deletions,latestReviews,reviewRequests,headRefOid',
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
        '연결된 GitHub 원격 저장소(remote)가 없어요. GitHub 저장소에서 pr-chapter를 실행하거나 위 입력칸에 PR URL을 직접 입력해 주세요.',
      );
    }
    if (msg.includes('auth login') || msg.includes('not logged')) {
      throw new Error('GitHub CLI 로그인이 필요해요. 터미널에서 gh auth login을 실행해 주세요.');
    }
    throw new Error('PR 목록을 불러오지 못했어요. gh CLI 상태와 저장소 권한을 확인해 주세요.');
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
    state?: string;
    url?: string;
    additions?: number;
    deletions?: number;
    latestReviews?: Array<{ author?: { login?: string } | null; state?: string }>;
    reviewRequests?: Array<{ login?: string; slug?: string; name?: string }>;
    headRefOid?: string;
  }>;

  return raw.map((item) => {
    const reviewerStates = new Map<string, string>();
    for (const rev of item.latestReviews ?? []) {
      const login = rev.author?.login?.trim();
      if (login) reviewerStates.set(login, (rev.state ?? '').toUpperCase());
    }
    for (const req of item.reviewRequests ?? []) {
      const key = (req.login ?? req.slug ?? req.name ?? '').trim();
      if (key && !reviewerStates.has(key)) reviewerStates.set(key, 'PENDING');
    }
    const reviewerCount = reviewerStates.size;
    const approvedCount = Array.from(reviewerStates.values()).filter((s) => s === 'APPROVED').length;

    return {
      number: item.number,
      title: item.title,
      author: item.author?.login ?? 'unknown',
      headRefName: item.headRefName,
      baseRefName: item.baseRefName,
      updatedAt: item.updatedAt,
      reviewDecision: item.reviewDecision || undefined,
      isDraft: Boolean(item.isDraft),
      state: item.state || state.toUpperCase(),
      url: item.url || undefined,
      additions: typeof item.additions === 'number' ? item.additions : undefined,
      deletions: typeof item.deletions === 'number' ? item.deletions : undefined,
      approvedCount: reviewerCount > 0 ? approvedCount : undefined,
      reviewerCount: reviewerCount > 0 ? reviewerCount : undefined,
      headSha: item.headRefOid || undefined,
    };
  });
}

export async function searchMyPrs(
  cwd: string,
  mode: 'review-requested' | 'authored',
  state: PrListState = 'open',
): Promise<PrListItem[]> {
  const args = [
    'search',
    'prs',
    '--limit',
    '40',
    '--json',
    'number,title,author,repository,url,updatedAt,isDraft,state',
  ];
  if (state === 'merged') {
    args.push('--merged');
  } else {
    args.push('--state', state);
  }
  if (mode === 'review-requested') {
    args.push('--review-requested', '@me');
  } else {
    args.push('--author', '@me');
  }

  let stdout: string;
  try {
    stdout = await runGh(args, cwd, 10_000);
  } catch (err) {
    const cliError = describeGithubCliError(err);
    if (cliError) throw new Error(cliError);
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth login') || msg.includes('not logged')) {
      throw new Error('GitHub CLI 로그인이 필요해요. 터미널에서 gh auth login을 실행해 주세요.');
    }
    throw new Error('PR 목록을 불러오지 못했어요. gh CLI 상태와 저장소 권한을 확인해 주세요.');
  }

  const raw = JSON.parse(stdout) as Array<{
    number: number;
    title: string;
    author?: { login?: string };
    repository?: { nameWithOwner?: string };
    url?: string;
    updatedAt: string;
    isDraft?: boolean;
    state?: string;
  }>;

  return raw.map((item) => ({
    number: item.number,
    title: item.title,
    author: item.author?.login ?? 'unknown',
    headRefName: '',
    baseRefName: '',
    updatedAt: item.updatedAt,
    isDraft: Boolean(item.isDraft),
    state: item.state || state.toUpperCase(),
    repoFullName: item.repository?.nameWithOwner || undefined,
    url: item.url || undefined,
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
      '-f',
      `owner=${repoInfo.owner}`,
      '-f',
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
    ['api', 'graphql', '-f', `query=${mutation}`, '-f', `threadId=${threadId}`, '-f', `body=${body}`],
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

  await runGh(['api', 'graphql', '-f', `query=${mutation}`, '-f', `threadId=${threadId}`], cwd);
}

export async function fetchPrStatus(
  session: ReviewSession,
  cwd: string,
): Promise<PrStatusInfo> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    throw new Error('GitHub PR 세션에서만 상태·체크 정보를 조회할 수 있어요.');
  }

  const stdout = await runGh(
    [
      'pr',
      'view',
      session.meta.prUrl ?? String(session.meta.prNumber),
      '--json',
      'body,state,mergeable,reviewDecision,statusCheckRollup,reviewRequests,latestReviews,labels,assignees',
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
    reviewRequests?: Array<{
      login?: string;
      name?: string;
      slug?: string;
      __typename?: string;
    }>;
    latestReviews?: Array<{
      author?: { login?: string } | null;
      state?: string;
    }>;
    labels?: Array<{
      name?: string;
      color?: string;
    }>;
    assignees?: Array<{
      login?: string;
    }>;
  };

  const checks: PrCheckItem[] = (parsed.statusCheckRollup ?? []).map((chk) => ({
    name: chk.name ?? chk.context ?? 'Check',
    status: chk.status ?? chk.state ?? 'COMPLETED',
    conclusion: chk.conclusion ?? chk.state ?? '',
    detailsUrl: chk.detailsUrl ?? chk.targetUrl,
  }));

  const validStates = new Set<PrReviewerState>([
    'APPROVED',
    'CHANGES_REQUESTED',
    'COMMENTED',
    'DISMISSED',
    'PENDING',
  ]);
  const reviewerMap = new Map<string, PrReviewerInfo>();
  for (const rev of parsed.latestReviews ?? []) {
    const login = rev.author?.login?.trim();
    if (!login) continue;
    const rawState = (rev.state ?? 'COMMENTED').toUpperCase() as PrReviewerState;
    const state: PrReviewerState = validStates.has(rawState) ? rawState : 'COMMENTED';
    reviewerMap.set(login, { login, state });
  }
  for (const req of parsed.reviewRequests ?? []) {
    const isTeam = req.__typename === 'Team' || Boolean(req.slug && !req.login);
    const login = (req.login ?? req.slug ?? req.name ?? '').trim();
    if (!login || reviewerMap.has(login)) continue;
    reviewerMap.set(login, { login, state: 'PENDING', isTeam });
  }

  const labels: PrLabelInfo[] = (parsed.labels ?? [])
    .filter((l): l is { name: string; color?: string } => Boolean(l.name))
    .map((l) => ({ name: l.name, color: (l.color ?? '').replace(/^#/, '') }));

  const assignees: string[] = (parsed.assignees ?? [])
    .map((a) => a.login?.trim())
    .filter((login): login is string => Boolean(login));

  return {
    body: parsed.body ?? '',
    state: parsed.state ?? 'OPEN',
    mergeable: parsed.mergeable ?? 'UNKNOWN',
    reviewDecision: parsed.reviewDecision || undefined,
    checks,
    reviewers: Array.from(reviewerMap.values()),
    labels,
    assignees,
  };
}

export async function fetchPrMetaOptions(
  session: ReviewSession,
  cwd: string,
): Promise<PrMetaOptions> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    throw new Error('GitHub PR 세션에서만 후보 목록을 조회할 수 있어요.');
  }
  const repoInfo = await resolveOwnerRepo(cwd, session.meta.prUrl);
  if (!repoInfo) {
    throw new Error('GitHub 저장소 정보(owner/repo)를 확인할 수 없어요.');
  }
  const { owner, repo } = repoInfo;

  const [collabOut, labelOut] = await Promise.all([
    runGh([`api`, `repos/${owner}/${repo}/collaborators?per_page=100`], cwd, 8_000).catch(() => '[]'),
    runGh(
      ['label', 'list', '--repo', `${owner}/${repo}`, '--limit', '100', '--json', 'name,color,description'],
      cwd,
      8_000,
    ).catch(() => '[]'),
  ]);

  let collaborators: string[] = [];
  try {
    const parsed = JSON.parse(collabOut) as Array<{ login?: string }>;
    if (Array.isArray(parsed)) {
      collaborators = parsed
        .map((c) => c.login?.trim())
        .filter((login): login is string => Boolean(login));
    }
  } catch {
    collaborators = [];
  }

  let labels: PrLabelInfo[] = [];
  try {
    const parsed = JSON.parse(labelOut) as Array<{
      name?: string;
      color?: string;
      description?: string;
    }>;
    if (Array.isArray(parsed)) {
      labels = parsed
        .filter((l): l is { name: string; color?: string; description?: string } => Boolean(l.name))
        .map((l) => ({
          name: l.name,
          color: (l.color ?? '').replace(/^#/, ''),
          description: l.description || undefined,
        }));
    }
  } catch {
    labels = [];
  }

  return { collaborators, labels };
}

export async function updatePrMeta(
  session: ReviewSession,
  kind: PrMetaKind,
  add: string[],
  remove: string[],
  cwd: string,
): Promise<void> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    throw new Error('GitHub PR 세션에서만 수정할 수 있어요.');
  }
  const addItems = add.map((v) => v.trim()).filter(Boolean);
  const removeItems = remove.map((v) => v.trim()).filter(Boolean);
  if (addItems.length === 0 && removeItems.length === 0) return;

  const args = ['pr', 'edit', session.meta.prUrl ?? String(session.meta.prNumber)];
  const flag = kind === 'reviewer' ? 'reviewer' : kind === 'label' ? 'label' : 'assignee';
  for (const item of addItems) {
    args.push(`--add-${flag}`, item);
  }
  for (const item of removeItems) {
    args.push(`--remove-${flag}`, item);
  }
  await runGh(args, cwd, 10_000);
}

export async function mergePr(
  session: ReviewSession,
  method: MergeMethod,
  deleteBranch: boolean,
  cwd: string,
  commitOptions?: { subject?: string; body?: string },
): Promise<{ output: string }> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    throw new Error('GitHub PR 세션에서만 머지할 수 있어요.');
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
