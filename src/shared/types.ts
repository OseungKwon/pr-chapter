export type ThemeId = 'one-dark' | 'github-dimmed' | 'github-dark';

export type ViewMode = 'unified' | 'split';

export type HunkLayer = 'types' | 'logic' | 'caller' | 'config' | 'test' | 'noise';

export type DiffLineType = 'context' | 'add' | 'del';

export interface DiffLine {
  type: DiffLineType;
  oldLine: number | null;
  newLine: number | null;
  content: string;
}

export interface MovedFromInfo {
  filePath: string;
  oldStart: number;
  similarity: number;
}

export interface RenamePair {
  from: string;
  to: string;
}

export interface DiffHunk {
  id: string;
  filePath: string;
  oldPath?: string;
  language: string;
  header: string;
  sectionHeading?: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  additions: number;
  deletions: number;
  lines: DiffLine[];
  layer: HunkLayer;
  isTest: boolean;
  isNoise: boolean;
  noiseReason?: string;
  movedFrom?: MovedFromInfo;
  renameSummary?: RenamePair[];
  canExpandContext: boolean;
  symbols?: string[];
}

export interface FeatureGroup {
  id: string;
  title: string;
  summary: string;
  kind: 'feature' | 'noise';
  logicHunkIds: string[];
  testHunkIds: string[];
  noiseHunkIds: string[];
}

export type AiEngineId = 'claude' | 'gemini' | 'codex' | 'heuristic' | 'demo';

export interface PrSourceMeta {
  kind: 'github-pr' | 'git-diff' | 'demo';
  title: string;
  subtitle: string;
  body?: string;
  commitMessages?: string[];
  prNumber?: number;
  prUrl?: string;
  baseRef?: string;
  headRef?: string;
  author?: string;
  repoName: string;
  isSynthetic?: boolean;
}

export interface CoverageReport {
  totalHunks: number;
  mappedHunks: number;
  logicHunks: number;
  testHunks: number;
  noiseHunks: number;
  totalAdditions: number;
  totalDeletions: number;
}

export interface ReviewSession {
  id: string;
  diffHash: string;
  cached: boolean;
  headSha?: string;
  generatedAt: string;
  engine: AiEngineId;
  engineLabel: string;
  availableCliEngines: Array<'claude' | 'gemini' | 'codex'>;
  meta: PrSourceMeta;
  coverage: CoverageReport;
  groups: FeatureGroup[];
  hunks: Record<string, DiffHunk>;
  symbolNotes?: Record<string, string>;
}

export type CommentSide = 'LEFT' | 'RIGHT';

export interface InlineCommentDraft {
  id: string;
  hunkId: string;
  filePath: string;
  side: CommentSide;
  line: number;
  startSide?: CommentSide;
  startLine?: number;
  body: string;
  createdAt: string;
}

export type ReviewEventType = 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';

export interface SubmitReviewRequest {
  event: ReviewEventType;
  body: string;
  comments: InlineCommentDraft[];
}

export interface SubmitReviewResponse {
  mode: 'github' | 'markdown';
  reviewUrl?: string;
  markdown?: string;
  submittedCount: number;
}
