import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CommentIcon,
  CopyIcon,
  FileDiffIcon,
  LinkExternalIcon,
  TrashIcon,
  XIcon,
} from '@primer/octicons-react';
import type {
  InlineCommentDraft,
  ReviewEventType,
  ReviewSession,
  SubmitReviewResponse,
} from '../../shared/types';
import { MarkdownBody } from './MarkdownBody';
import {
  Button,
  Callout,
  cn,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldLabel,
  ICON_SIZE,
  Kbd,
  Textarea,
} from './ui';

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
const SUBMIT_SHORTCUT = IS_MAC ? '⌘↵' : 'Ctrl↵';

interface ReviewSubmitDialogProps {
  open: boolean;
  session: ReviewSession;
  comments: InlineCommentDraft[];
  onClose: () => void;
  onDeleteComment: (id: string) => void;
  onJumpToComment: (comment: InlineCommentDraft) => void;
  onSubmitted: (res: SubmitReviewResponse) => void;
}

const REVIEW_EVENT_META: Record<
  ReviewEventType,
  {
    label: string;
    hint: string;
    submitLabel: string;
    submitClass?: string;
    activeClass: string;
    Icon: typeof CommentIcon;
  }
> = {
  COMMENT: {
    label: '코멘트',
    hint: '머지에 영향을 주지 않고 의견만 남겨요.',
    submitLabel: '코멘트 제출',
    activeClass: 'aria-pressed:border-border-strong aria-pressed:bg-surface aria-pressed:text-ink-primary',
    Icon: CommentIcon,
  },
  APPROVE: {
    label: '승인',
    hint: '지금 변경 사항을 머지해도 괜찮은 상태로 승인해요.',
    submitLabel: '승인 제출',
    submitClass: 'bg-success border-success text-accent-ink hover:bg-success hover:border-success hover:brightness-[1.06]',
    activeClass: 'aria-pressed:border-success aria-pressed:bg-success-soft aria-pressed:text-success',
    Icon: CheckIcon,
  },
  REQUEST_CHANGES: {
    label: '변경 요청',
    hint: '머지 전에 수정이 필요한 항목을 요청해요.',
    submitLabel: '변경 요청 제출',
    submitClass: 'bg-danger border-danger text-accent-ink hover:bg-danger hover:border-danger hover:brightness-[1.06]',
    activeClass: 'aria-pressed:border-danger aria-pressed:bg-danger-soft aria-pressed:text-danger',
    Icon: FileDiffIcon,
  },
};

function splitFilePath(filePath: string): { dir: string; fileName: string } {
  const slash = filePath.lastIndexOf('/');
  if (slash === -1) return { dir: '', fileName: filePath };
  return { dir: filePath.slice(0, slash + 1), fileName: filePath.slice(slash + 1) };
}

function formatCommentPreview(body: string): string {
  return body
    .replace(/```[a-z0-9_+-]*\s*/gi, '')
    .replace(/```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ReviewSubmitDialog({
  open,
  session,
  comments,
  onClose,
  onDeleteComment,
  onJumpToComment,
  onSubmitted,
}: ReviewSubmitDialogProps) {
  const { t } = useLanguage();
  const drawerRef = useRef<HTMLElement | null>(null);
  const [event, setEvent] = useState<ReviewEventType>('COMMENT');
  const [summaryBody, setSummaryBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitReviewResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const isGithubPr = session.meta.kind === 'github-pr' && Boolean(session.meta.prNumber);
  const activeMeta = REVIEW_EVENT_META[event];
  const missingReason =
    isGithubPr && event === 'REQUEST_CHANGES' && !summaryBody.trim() && comments.length === 0;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    setCopied(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (drawerRef.current && target && !drawerRef.current.contains(target)) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, onClose]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/review/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.id, event, body: summaryBody, comments }),
      });
      const data = (await res.json()) as SubmitReviewResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? t('리뷰 제출에 실패했어요.'));
      }
      setResult(data);
      if (data.mode === 'github') {
        onSubmitted(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('리뷰 제출 중 오류가 발생했어요.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!result?.markdown) return;
    try {
      await navigator.clipboard.writeText(result.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!open) return null;

  return (
    <aside
      ref={drawerRef}
      className="fixed inset-y-0 right-0 z-[70] w-[min(416px,100vw)] animate-[review-drawer-enter_200ms_cubic-bezier(0.16,1,0.3,1)] border-l border-border bg-elevated shadow-[-18px_0_44px_rgba(0,0,0,0.36)] motion-reduce:duration-[1ms]"
      role="dialog"
      aria-modal="false"
      aria-label={isGithubPr ? t('PR #{0} 리뷰 제출', session.meta.prNumber) : t('리뷰 초안 정리 및 내보내기')}
    >
      <form className="flex h-full flex-col" onSubmit={handleSubmit}>
        <DialogHeader className="shrink-0">
          <DialogTitle>
            {isGithubPr ? t('PR #{0} 리뷰 제출', session.meta.prNumber) : t('리뷰 초안 정리 및 내보내기')}
          </DialogTitle>
          <Button variant="ghost" size="sm" iconOnly aria-label={t('닫기')} onClick={onClose}>
            <XIcon size={ICON_SIZE.md} />
          </Button>
        </DialogHeader>

        {result ? (
          result.mode === 'github' ? (
            <>
              <DialogBody className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <Callout variant="success" className="flex items-center justify-between gap-2">
                  <span>
                    {t('GitHub PR에 리뷰({0}건)를 제출했어요.', result.submittedCount)}
                  </span>
                  {result.reviewUrl && (
                    <a
                      href={result.reviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-ink-primary"
                    >
                      {t('PR에서 보기')} <LinkExternalIcon size={ICON_SIZE.xs} />
                    </a>
                  )}
                </Callout>
              </DialogBody>
              <DialogFooter className="shrink-0 justify-between bg-rail">
                <span className="text-xs text-ink-muted tabular-nums" />
                <div className="inline-flex items-center gap-2">
                  <Button variant="primary" onClick={onClose}>
                    {t('닫기')}
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogBody className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="flex flex-col gap-[7px]">
                  <FieldLabel htmlFor="review-markdown-preview">
                    {t('로컬/데모 세션용 마크다운 리뷰')}
                  </FieldLabel>
                  <Textarea
                    id="review-markdown-preview"
                    className="resize-none font-mono text-xs"
                    rows={14}
                    readOnly
                    value={result.markdown ?? ''}
                  />
                </div>
              </DialogBody>
              <DialogFooter className="shrink-0 justify-between bg-rail">
                <span className="text-xs text-ink-muted tabular-nums" />
                <div className="inline-flex items-center gap-2">
                  <Button variant="ghost" onClick={onClose}>
                    {t('닫기')}
                  </Button>
                  <Button variant="primary" onClick={handleCopyMarkdown}>
                    {copied ? <CheckIcon size={ICON_SIZE.sm} /> : <CopyIcon size={ICON_SIZE.sm} />}
                    <span>{copied ? t('복사됨') : t('마크다운 복사')}</span>
                  </Button>
                </div>
              </DialogFooter>
            </>
          )
        ) : (
          <>
            <DialogBody className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="flex flex-col gap-[7px]">
                <FieldLabel>{t('리뷰 결정')}</FieldLabel>
                <div
                  className="grid grid-cols-3 gap-[3px] rounded-md border border-border bg-canvas p-[3px]"
                  role="group"
                  aria-label={t('리뷰 결정')}
                >
                  {(['COMMENT', 'APPROVE', 'REQUEST_CHANGES'] as const).map((val) => {
                    const meta = REVIEW_EVENT_META[val];
                    const Icon = meta.Icon;
                    return (
                      <button
                        key={val}
                        type="button"
                        className={cn(
                          'inline-flex h-8 cursor-pointer items-center justify-center gap-[5px] rounded-[5px] border border-transparent bg-transparent px-2 text-sm font-medium text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary focus-visible:shadow-[0_0_0_2px_var(--accent-border)] focus-visible:outline-none aria-pressed:font-semibold',
                          meta.activeClass,
                        )}
                        aria-pressed={event === val}
                        onClick={() => setEvent(val)}
                      >
                        <Icon size={13} />
                        <span>{t(meta.label)}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="m-0 text-xs leading-[1.45] text-ink-muted">{t(activeMeta.hint)}</p>
              </div>

              <div className="flex flex-col gap-[7px]">
                <FieldLabel htmlFor="review-summary-body">
                  {t('총평 (선택)')}
                </FieldLabel>
                <Textarea
                  id="review-summary-body"
                  className="min-h-[76px] max-h-[220px] resize-y"
                  rows={3}
                  placeholder={t('전반적인 리뷰 의견을 간단히 적어 주세요.')}
                  value={summaryBody}
                  onChange={(e) => setSummaryBody(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !submitting) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
              </div>

              <div className="flex flex-col gap-[7px]">
                <FieldLabel>
                  {t('작성한 인라인 코멘트 ({0}건)', comments.length)}
                </FieldLabel>
                {comments.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-md border-0 bg-canvas px-[13px] py-[11px] text-left text-sm leading-[1.5] text-ink-muted">
                    <CommentIcon size={14} className="shrink-0 text-ink-faint" />
                    <span>
                      {t('아직 줄 단위 코멘트가 없어요. diff 줄 번호 옆 + 버튼을 눌러 추가할 수 있어요.')}
                    </span>
                  </div>
                ) : (
                  <ul className="m-0 flex list-none flex-col overflow-y-auto rounded-md border border-border bg-canvas p-0">
                    {comments.map((c) => {
                      const { dir, fileName } = splitFilePath(c.filePath);
                      const lineRange =
                        c.startLine && c.startLine !== c.line
                          ? `L${c.startLine}–${c.line}`
                          : `L${c.line}`;
                      const expanded = Boolean(expandedIds[c.id]);
                      return (
                        <li
                          key={c.id}
                          className="flex flex-col border-t border-border-subtle first:border-t-0"
                        >
                          <div className="flex items-center justify-between gap-1.5 py-1.5 pr-2 pl-2.5 pt-2">
                            <button
                              type="button"
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-inherit"
                              aria-expanded={expanded}
                              onClick={() => toggleExpanded(c.id)}
                            >
                              <ChevronDownIcon
                                size={13}
                                className={cn(
                                  'shrink-0 text-ink-muted transition-transform duration-120',
                                  expanded ? 'rotate-0' : '-rotate-90',
                                )}
                              />
                              <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-xs">
                                {dir && <span className="text-ink-muted">{dir}</span>}
                                <span className="font-semibold text-ink-primary">{fileName}</span>
                              </span>
                              <span className="shrink-0 rounded-[4px] bg-surface px-1.5 py-px font-mono text-[10.5px] text-ink-body tabular-nums">
                                {lineRange}
                              </span>
                            </button>
                            <div className="inline-flex shrink-0 items-center gap-0.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                aria-label={t('코드 위치로 이동')}
                                title={t('코드 위치로 이동')}
                                onClick={() => onJumpToComment(c)}
                              >
                                <ArrowRightIcon size={ICON_SIZE.xs} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                aria-label={t('코멘트 삭제')}
                                title={t('코멘트 삭제')}
                                onClick={() => onDeleteComment(c.id)}
                              >
                                <TrashIcon size={ICON_SIZE.xs} />
                              </Button>
                            </div>
                          </div>

                          {expanded ? (
                            <div className="px-3 pt-0.5 pb-3 pl-[29px] text-sm">
                              <MarkdownBody content={c.body} />
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="line-clamp-2 cursor-pointer border-0 bg-transparent px-3 pb-2.5 pl-[29px] text-left text-sm leading-[1.45] text-ink-muted hover:text-ink-body"
                              onClick={() => toggleExpanded(c.id)}
                            >
                              {formatCommentPreview(c.body)}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {missingReason && (
                <Callout variant="warn" size="sm">
                  {t('변경 요청 사유가 비어 있어요. 총평이나 인라인 코멘트를 같이 남겨 주세요.')}
                </Callout>
              )}

              {error && (
                <Callout variant="danger">{t(error)}</Callout>
              )}
            </DialogBody>

            <DialogFooter className="shrink-0 justify-between bg-rail">
              <span className="text-xs text-ink-muted tabular-nums">
                {t('인라인 {0}건 포함', comments.length)}
              </span>
              <div className="inline-flex items-center gap-2">
                <Button variant="ghost" onClick={onClose} disabled={submitting} className="gap-1.5">
                  <span>{t('취소')}</span>
                  <Kbd
                    size="sm"
                    aria-hidden="true"
                    className="text-ink-muted max-[640px]:hidden"
                  >
                    Esc
                  </Kbd>
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className={cn('gap-1.5', isGithubPr ? activeMeta.submitClass : undefined)}
                  disabled={submitting}
                >
                  <span>
                    {submitting
                      ? t('처리 중...')
                      : isGithubPr
                        ? t(activeMeta.submitLabel)
                        : t('마크다운으로 생성')}
                  </span>
                  {!submitting && (
                    <Kbd
                      size="sm"
                      aria-hidden="true"
                      className="border-current/25 bg-transparent text-current opacity-80 max-[640px]:hidden"
                    >
                      {SUBMIT_SHORTCUT}
                    </Kbd>
                  )}
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </form>
    </aside>
  );
}
