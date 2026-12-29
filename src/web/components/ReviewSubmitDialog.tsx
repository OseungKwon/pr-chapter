import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  CheckIcon,
  CopyIcon,
  LinkExternalIcon,
  PaperAirplaneIcon,
  TrashIcon,
  XIcon,
} from '@primer/octicons-react';
import type {
  InlineCommentDraft,
  ReviewEventType,
  ReviewSession,
  SubmitReviewResponse,
} from '../../shared/types';

interface ReviewSubmitDialogProps {
  open: boolean;
  session: ReviewSession;
  comments: InlineCommentDraft[];
  onClose: () => void;
  onDeleteComment: (id: string) => void;
  onJumpToComment: (comment: InlineCommentDraft) => void;
  onSubmitted: (res: SubmitReviewResponse) => void;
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
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [event, setEvent] = useState<ReviewEventType>('COMMENT');
  const [summaryBody, setSummaryBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitReviewResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const isGithubPr = session.meta.kind === 'github-pr' && Boolean(session.meta.prNumber);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setError(null);
      setResult(null);
      setCopied(false);
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/review/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, body: summaryBody, comments }),
      });
      const data = (await res.json()) as SubmitReviewResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? t('리뷰 제출에 실패했습니다.'));
      }
      setResult(data);
      if (data.mode === 'github') {
        onSubmitted(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('리뷰 제출 중 오류가 발생했습니다.'));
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

  return (
    <dialog
      ref={dialogRef}
      className="source-dialog submit-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <form className="dialog-inner" onSubmit={handleSubmit}>
        <div className="dialog-head">
          <h2 className="dialog-title">
            {isGithubPr ? t('PR #{0} 리뷰 제출', session.meta.prNumber) : t('리뷰 초안 정리 및 내보내기')}
          </h2>
          <button type="button" className="icon-btn" aria-label={t('닫기')} onClick={onClose}>
            <XIcon size={16} />
          </button>
        </div>

        {result ? (
          <div className="submit-result">
            {result.mode === 'github' ? (
              <>
                <div className="success-banner">
                  <span>
                    {t('GitHub PR에 리뷰({0}건)를 제출했습니다.', result.submittedCount)}
                  </span>
                  {result.reviewUrl && (
                    <a
                      href={result.reviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-link"
                    >
                      {t('PR에서 보기')}{' '}<LinkExternalIcon size={12} />
                    </a>
                  )}
                </div>
                <div className="dialog-actions">
                  <button type="button" className="btn btn-primary" onClick={onClose}>
                    {t('닫기')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="review-markdown-preview">{t('로컬/데모 세션용 마크다운 리뷰')}</label>
                  <textarea
                    id="review-markdown-preview"
                    className="comment-textarea markdown-preview"
                    rows={9}
                    readOnly
                    value={result.markdown ?? ''}
                  />
                </div>
                <div className="dialog-actions">
                  <button type="button" className="btn btn-primary" onClick={handleCopyMarkdown}>
                    {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                    <span>{copied ? t('복사됨') : t('마크다운 복사')}</span>
                  </button>
                  <button type="button" className="btn" onClick={onClose}>
                    {t('닫기')}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="field">
              <label>{t('리뷰 결정')}</label>
              <div className="event-toggle" role="group" aria-label={t('리뷰 결정')}>
                {(
                  [
                    ['COMMENT', '코멘트'],
                    ['APPROVE', '승인'],
                    ['REQUEST_CHANGES', '변경 요청'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`event-btn event-${val.toLowerCase()}`}
                    aria-pressed={event === val}
                    onClick={() => setEvent(val)}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="review-summary-body">{t('총평 (선택)')}</label>
              <textarea
                id="review-summary-body"
                className="comment-textarea"
                rows={3}
                placeholder={t('전반적인 리뷰 의견을 간단히 적으세요.')}
                value={summaryBody}
                onChange={(e) => setSummaryBody(e.target.value)}
              />
            </div>

            <div className="field">
              <label>{t('작성한 인라인 코멘트 ({0}건)', comments.length)}</label>
              {comments.length === 0 ? (
                <div className="comment-empty-note">
                  {t('아직 줄 단위 코멘트가 없습니다. diff 줄 번호 옆 + 버튼을 눌러 추가할 수 있습니다.')}
                </div>
              ) : (
                <ul className="draft-comment-list">
                  {comments.map((c) => (
                    <li key={c.id} className="draft-comment-item">
                      <button
                        type="button"
                        className="draft-comment-jump"
                        onClick={() => {
                          onJumpToComment(c);
                          onClose();
                        }}
                      >
                        <span className="draft-comment-loc">
                          {c.filePath}:
                          {c.startLine && c.startLine !== c.line
                            ? `${c.startLine}-${c.line}`
                            : c.line}
                        </span>
                        <span className="draft-comment-body">{c.body}</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={t('코멘트 삭제')}
                        onClick={() => onDeleteComment(c.id)}
                      >
                        <TrashIcon size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {error && <div className="error-banner">{t(error)}</div>}

            <div className="dialog-actions">
              <button type="button" className="btn" onClick={onClose} disabled={submitting}>
                {t('취소')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                <PaperAirplaneIcon size={13} />
                <span>
                  {submitting
                    ? t('처리 중...')
                    : isGithubPr
                      ? t('GitHub에 제출')
                      : t('마크다운으로 생성')}
                </span>
              </button>
            </div>
          </>
        )}
      </form>
    </dialog>
  );
}
