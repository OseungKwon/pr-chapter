import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DiffLine } from '../shared/types.js';

const execFileAsync = promisify(execFile);

export interface FileContextResult {
  filePath: string;
  start: number;
  end: number;
  totalLines: number;
  lines: DiffLine[];
}

async function resolveRepoRoot(cwd: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd });
    return path.resolve(stdout.trim());
  } catch {
    return path.resolve(cwd);
  }
}

export async function readFileContextLines(params: {
  cwd: string;
  filePath: string;
  start: number;
  end: number;
  ref?: string;
  staged?: boolean;
}): Promise<FileContextResult> {
  const { cwd, filePath, start, end, ref, staged } = params;
  const repoRoot = await resolveRepoRoot(cwd);

  // Guard against path traversal outside repository root
  const normalizedRel = path.posix.normalize(filePath.replace(/\\/g, '/'));
  if (normalizedRel.startsWith('..') || path.isAbsolute(normalizedRel)) {
    throw new Error('저장소 외부 파일 경로는 조회할 수 없어요.');
  }
  const absPath = path.resolve(repoRoot, normalizedRel);
  if (!absPath.startsWith(repoRoot + path.sep)) {
    throw new Error('허용되지 않은 파일 경로입니다.');
  }

  const readWorkingFile = async (): Promise<string> => {
    const [realRoot, realTarget] = await Promise.all([
      fs.realpath(repoRoot),
      fs.realpath(absPath),
    ]);
    if (!realTarget.startsWith(realRoot + path.sep)) {
      throw new Error('허용되지 않은 파일 경로입니다.');
    }
    return fs.readFile(realTarget, 'utf8');
  };

  let content: string;
  if (staged) {
    const { stdout } = await execFileAsync('git', ['show', `:${normalizedRel}`], {
      cwd: repoRoot,
      maxBuffer: 10 * 1024 * 1024,
    });
    content = stdout;
  } else if (ref && ref !== 'working') {
    try {
      const { stdout } = await execFileAsync('git', ['show', `${ref}:${normalizedRel}`], {
        cwd: repoRoot,
        maxBuffer: 10 * 1024 * 1024,
      });
      content = stdout;
    } catch {
      content = await readWorkingFile();
    }
  } else {
    content = await readWorkingFile();
  }

  const normalizedContent = content.replace(/\r\n/g, '\n');
  const allLines = normalizedContent.split('\n');
  if (allLines.length > 0 && normalizedContent.endsWith('\n')) {
    allLines.pop();
  }
  const totalLines = allLines.length;
  if (totalLines === 0 || start > totalLines || end < 1) {
    return {
      filePath: normalizedRel,
      start,
      end,
      totalLines,
      lines: [],
    };
  }
  const safeStart = Math.max(1, Math.min(start, totalLines));
  const safeEnd = Math.max(safeStart, Math.min(end, totalLines));

  const slice: DiffLine[] = [];
  for (let lineNo = safeStart; lineNo <= safeEnd; lineNo++) {
    slice.push({
      type: 'context',
      oldLine: lineNo,
      newLine: lineNo,
      content: allLines[lineNo - 1] ?? '',
    });
  }

  return {
    filePath: normalizedRel,
    start: safeStart,
    end: safeEnd,
    totalLines,
    lines: slice,
  };
}
