import { execGh } from './githubCli.js';
import type { ExistingPrComment } from '../shared/types.js';

interface GhPullComment {
  id: number;
  path?: string;
  line?: number | null;
  original_line?: number | null;
  side?: string;
  body?: string;
  created_at?: string;
  html_url?: string;
  user?: { login?: string };
}

export function parseGithubCommentPrUrl(prUrl: string | undefined) {
  const match = prUrl?.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/([1-9]\d*)\/?(?:[?#].*)?$/i);
  if (!match) return null;
  const number = Number(match[3]);
  return Number.isSafeInteger(number) ? { owner: match[1], repo: match[2], number } : null;
}

export async function fetchExistingPrComments(
  cwd: string,
  prNumber: number,
  prUrl?: string,
  signal?: AbortSignal,
): Promise<ExistingPrComment[]> {
  const target = parseGithubCommentPrUrl(prUrl);
  let owner = target?.owner;
  let repo = target?.repo;

  if (!owner || !repo) {
    const { stdout } = await execGh(
      ['repo', 'view', '--json', 'nameWithOwner'],
      { cwd, timeout: 15_000, signal },
    );
    const parsed = JSON.parse(stdout) as { nameWithOwner?: string };
    const parts = (parsed.nameWithOwner ?? '').split('/');
    owner = parts[0];
    repo = parts[1];
  }

  if (!owner || !repo) throw new Error('GitHub 저장소 정보를 확인할 수 없어요.');

  const args = ['api', `repos/${owner}/${repo}/pulls/${prNumber}/comments?per_page=100`, '--paginate', '--slurp'];
  if (target) args.push('--hostname', 'github.com');
  const { stdout } = await execGh(
    args,
    { cwd, maxBuffer: 10 * 1024 * 1024, timeout: 15_000, signal },
  );
  const pages = JSON.parse(stdout) as GhPullComment[] | GhPullComment[][];
  const items = Array.isArray(pages) ? (pages.flat() as GhPullComment[]) : [];
  if (items.length === 0) return [];

  return items
    .filter((c) => Boolean(c.path) && Boolean(c.body))
    .map((c) => ({
      id: c.id,
      filePath: c.path!,
      line: c.line ?? c.original_line ?? 1,
      side: c.side === 'LEFT' ? 'LEFT' : 'RIGHT',
      author: c.user?.login ?? 'reviewer',
      body: c.body!.trim(),
      createdAt: c.created_at ?? '',
      url: c.html_url,
    }));
}
