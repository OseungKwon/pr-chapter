import type { CacheTtlDays } from './cacheSettings.js';

export type ThemeId =
  | 'one-dark'
  | 'github-dimmed'
  | 'github-dark'
  | 'github-light'
  | 'one-light';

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

export interface ExternalCallerRef {
  symbol: string;
  filePath: string;
  line: number;
  preview: string;
  kind?: 'caller' | 'test';
}

export interface ExistingPrComment {
  id: number;
  filePath: string;
  line: number;
  side: CommentSide;
  author: string;
  body: string;
  createdAt: string;
  url?: string;
}

export interface RiskSignal {
  id: string;
  label: string;
  tone: 'warn' | 'info';
  hunkIds: string[];
}

export interface DeltaInfo {
  previousSha?: string;
  previousSeenAt?: string;
  changedHunkIds: string[];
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
  canExpandDown?: boolean;
  symbols?: string[];
  externalCallers?: ExternalCallerRef[];
}

export interface FeatureGroup {
  id: string;
  title: string;
  summary: string;
  kind: 'feature' | 'noise';
  logicHunkIds: string[];
  testHunkIds: string[];
  noiseHunkIds: string[];
  riskSignals?: RiskSignal[];
}

export type CliEngineId = 'agy' | 'claude' | 'gemini' | 'codex';

export type AiEngineId = CliEngineId | 'heuristic';

export interface PrSourceMeta {
  kind: 'github-pr' | 'git-diff';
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
  staged?: boolean;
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
  analysisPending?: boolean;
  aiFallbackReason?: string;
  headSha?: string;
  repoRoot?: string;
  generatedAt: string;
  engine: AiEngineId;
  engineLabel: string;
  availableCliEngines: CliEngineId[];
  meta: PrSourceMeta;
  coverage: CoverageReport;
  groups: FeatureGroup[];
  hunks: Record<string, DiffHunk>;
  symbolNotes?: Record<string, string>;
  existingComments?: ExistingPrComment[];
  delta?: DeltaInfo;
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

export type PrListState = 'open' | 'merged' | 'closed';

export type PrListFilter =
  | 'review-requested'
  | 'global-review-requested'
  | 'authored'
  | 'all';

export interface PrOverlapConflict {
  otherPrNumber: number;
  otherPrTitle: string;
  otherPrUrl?: string;
  overlappingFiles: string[];
  severity: 'high' | 'medium';
}

export interface PrStackInfo {
  parentPrNumber?: number;
  childPrNumbers: number[];
  depth: number;
  chainLength: number;
}

export interface LinkedPrRef {
  repoFullName: string;
  number: number;
  url: string;
  relation: 'stack-parent' | 'stack-child' | 'body-mention';
}

export interface FeedbackCheckItem {
  threadId: string;
  filePath: string;
  line: number;
  commentAuthor: string;
  commentBody: string;
  commentCreatedAt: string;
  status: 'addressed' | 'unchanged';
  deltaHunkId?: string;
}

export interface PrListItem {
  number: number;
  title: string;
  author: string;
  headRefName: string;
  baseRefName: string;
  updatedAt: string;
  reviewDecision?: string;
  isDraft: boolean;
  state?: string;
  repoFullName?: string;
  url?: string;
  additions?: number;
  deletions?: number;
  approvedCount?: number;
  reviewerCount?: number;
  headSha?: string;
  cacheStatus?: 'synced' | 'stale';
  overlaps?: PrOverlapConflict[];
  stack?: PrStackInfo;
}

export interface PrListResponse {
  prs?: PrListItem[];
  error?: string;
  failedRepos?: string[];
}

export interface PrThreadComment {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface PrReviewThread {
  id: string;
  isResolved: boolean;
  path: string;
  line: number | null;
  startLine: number | null;
  side: CommentSide;
  comments: PrThreadComment[];
}

export interface PrCheckItem {
  name: string;
  status: string;
  conclusion: string;
  detailsUrl?: string;
}

export type PrReviewerState =
  | 'APPROVED'
  | 'CHANGES_REQUESTED'
  | 'COMMENTED'
  | 'DISMISSED'
  | 'PENDING';

export interface PrReviewerInfo {
  login: string;
  state: PrReviewerState;
  isTeam?: boolean;
}

export interface PrLabelInfo {
  name: string;
  color: string;
  description?: string;
}

export interface PrMetaOptions {
  collaborators: string[];
  labels: PrLabelInfo[];
}

export type PrMetaKind = 'reviewer' | 'label' | 'assignee';

export interface PrStatusInfo {
  body: string;
  state: string;
  mergeable: string;
  reviewDecision?: string;
  checks: PrCheckItem[];
  reviewers?: PrReviewerInfo[];
  labels?: PrLabelInfo[];
  assignees?: string[];
}

export type MergeMethod = 'merge' | 'squash' | 'rebase';

export type ReasoningEffort = 'default' | 'low' | 'medium' | 'high';
export type Language = 'en' | 'ko';
export type AiTimeoutSeconds = 180 | 300 | null;

export type EditorOpenMode =
  | 'vscode-url'
  | 'cursor-url'
  | 'antigravity-url'
  | 'windsurf-url'
  | 'zed-url'
  | 'copy'
  | 'custom';

export interface AppSettings {
  defaultEngine: 'auto' | CliEngineId | 'none';
  model: string;
  reasoningEffort: ReasoningEffort;
  aiTimeoutSeconds: AiTimeoutSeconds;
  useCache: boolean;
  cacheTtlDays: CacheTtlDays;
  editorOpenMode?: EditorOpenMode;
  editorCustomTemplate?: string;
}

export type AnalyzeStageId = 'fetch' | 'parse' | 'cache' | 'ai' | 'validate';

export interface AiBlockProgress {
  received: number;
  total: number;
}

export interface AnalyzeProgressEvent {
  type: 'progress' | 'diff' | 'done' | 'error';
  stage?: AnalyzeStageId;
  label?: string;
  labelValues?: Array<string | number>;
  detail?: string;
  detailValues?: Array<string | number>;
  receivedBytes?: number;
  logChunk?: string;
  aiBlocks?: AiBlockProgress;
  session?: ReviewSession;
  error?: string;
}

export interface RecentRepo {
  cwd: string;
  repoName: string;
  repoFullName?: string;
  lastUsedAt: number;
}

export interface EnvironmentInfo {
  cwd: string;
  repoName: string;
  repoFullName?: string;
  githubUser?: string;
  githubHost?: string;
  githubError?: string;
  detectedEditors?: EditorOpenMode[];
}
