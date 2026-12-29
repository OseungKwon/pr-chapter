import { execFile } from 'node:child_process';
import { delimiter } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function githubCliEnvironment(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  if (platform !== 'darwin') return env;

  // macOS GUI launchers may omit Homebrew from the shell's PATH.
  const paths = (env.PATH || '/usr/bin:/bin').split(delimiter);
  const searchPath = [...new Set([...paths, '/opt/homebrew/bin', '/usr/local/bin'])].join(delimiter);
  return { ...env, PATH: searchPath };
}

export function execGh(
  args: string[],
  options: { cwd: string; maxBuffer?: number; timeout?: number; signal?: AbortSignal },
) {
  return execFileAsync('gh', args, { ...options, env: githubCliEnvironment() });
}

export function describeGithubCliError(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const { code, killed, stderr } = err as { code?: string | number; killed?: boolean; stderr?: string };
  if (code === 'ENOENT') return 'PR Chapter 실행 환경에서 GitHub CLI(gh)를 찾지 못했어요.';
  if (code === 4) return 'GitHub CLI 로그인이 필요합니다 (gh auth login)';
  if (stderr?.includes('(HTTP 401)')) return 'GitHub CLI 인증을 확인해 주세요 (gh auth status).';
  if (killed) return 'GitHub 요청 시간이 초과됐어요.';
  if (stderr?.includes('error connecting to')) return 'PR Chapter에서 GitHub API에 연결하지 못했어요.';
  return undefined;
}
