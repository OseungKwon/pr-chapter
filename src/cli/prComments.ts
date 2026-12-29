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

export async function fetchExistingPrComments(
  cwd: string,
  prNumber: number,
  prUrl?: string,
  signal?: AbortSignal,
): Promise<ExistingPrComment[]> {
  let owner: string | undefined;
  let repo: string | undefined;

  if (prUrl) {
    const m = prUrl.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/\d+/i);
    if (m) {
      owner = m[1];
      repo = m[2];
    }
  }

  if (!owner || !repo) {
    try {
      const { stdout } = await execGh(
        ['repo', 'view', '--json', 'nameWithOwner'],
        { cwd, signal },
      );
      const parsed = JSON.parse(stdout) as { nameWithOwner?: string };
      const parts = (parsed.nameWithOwner ?? '').split('/');
      owner = parts[0];
      repo = parts[1];
    } catch {
      return [];
    }
  }

  if (!owner || !repo) return [];

  try {
    const { stdout } = await execGh(
      ['api', `repos/${owner}/${repo}/pulls/${prNumber}/comments`, '--paginate'],
      { cwd, maxBuffer: 10 * 1024 * 1024, signal },
    );
    const items = JSON.parse(stdout) as GhPullComment[];
    if (!Array.isArray(items)) return [];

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
  } catch {
    return [];
  }
}
