import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  ReviewSession,
  SubmitReviewRequest,
  SubmitReviewResponse,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);

export function formatReviewAsMarkdown(
  session: ReviewSession,
  req: SubmitReviewRequest,
): string {
  const eventLabels: Record<SubmitReviewRequest['event'], string> = {
    COMMENT: 'Comment',
    APPROVE: 'Approve',
    REQUEST_CHANGES: 'Request changes',
  };

  const parts: string[] = [
    `## Code Review: ${session.meta.title}`,
    `- 결정: **${eventLabels[req.event]}**`,
    `- 대상: \`${session.meta.subtitle}\``,
  ];

  if (req.body.trim()) {
    parts.push('', req.body.trim());
  }

  if (req.comments.length > 0) {
    parts.push('', `### 인라인 코멘트 (${req.comments.length}건)`);
    for (const c of req.comments) {
      const sideLabel = c.side === 'LEFT' ? 'old' : 'new';
      const rangeLabel =
        c.startLine && c.startLine !== c.line ? `${c.startLine}-${c.line}` : `${c.line}`;
      parts.push(`- **\`${c.filePath}:${rangeLabel}\`** (${sideLabel})`);
      parts.push(`  ${c.body.trim().replace(/\n/g, '\n  ')}`);
    }
  }

  return parts.join('\n');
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
    const { stdout } = await execFileAsync(
      'gh',
      ['repo', 'view', '--json', 'nameWithOwner'],
      { cwd },
    );
    const parsed = JSON.parse(stdout) as { nameWithOwner?: string };
    const [owner, repo] = (parsed.nameWithOwner ?? '').split('/');
    if (owner && repo) return { owner, repo };
  } catch {
    // ignore
  }
  return null;
}

function callGhApiPost(endpoint: string, payload: unknown, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('gh', ['api', endpoint, '--method', 'POST', '--input', '-'], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf8');
    });
    child.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || `gh api exited with code ${code}`));
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function submitPrReview(
  session: ReviewSession,
  req: SubmitReviewRequest,
  cwd: string,
): Promise<SubmitReviewResponse> {
  if (session.meta.kind !== 'github-pr' || !session.meta.prNumber) {
    return {
      mode: 'markdown',
      markdown: formatReviewAsMarkdown(session, req),
      submittedCount: req.comments.length,
    };
  }

  const repoInfo = await resolveOwnerRepo(cwd, session.meta.prUrl);
  if (!repoInfo) {
    throw new Error('GitHub 저장소 정보(owner/repo)를 확인할 수 없습니다.');
  }

  const payload: Record<string, unknown> = {
    event: req.event,
    body: req.body.trim(),
    comments: req.comments.map((c) => {
      const item: Record<string, unknown> = {
        path: c.filePath,
        line: c.line,
        side: c.side,
        body: c.body.trim(),
      };
      if (c.startLine && c.startLine !== c.line) {
        item.start_line = c.startLine;
        item.start_side = c.startSide ?? c.side;
      }
      return item;
    }),
  };

  if (session.headSha) {
    payload.commit_id = session.headSha;
  }

  const endpoint = `repos/${repoInfo.owner}/${repoInfo.repo}/pulls/${session.meta.prNumber}/reviews`;
  const rawRes = await callGhApiPost(endpoint, payload, cwd);
  let reviewUrl: string | undefined;
  try {
    const parsed = JSON.parse(rawRes) as { html_url?: string };
    reviewUrl = parsed.html_url;
  } catch {
    // ignore parse failures
  }

  return {
    mode: 'github',
    reviewUrl,
    submittedCount: req.comments.length,
  };
}
