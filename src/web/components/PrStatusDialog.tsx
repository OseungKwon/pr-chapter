import { useEffect, useRef, useState } from 'react';
import {
  CheckCircleIcon,
  ClockIcon,
  GitMergeIcon,
  LinkExternalIcon,
  SyncIcon,
  XCircleIcon,
  XIcon,
} from '@primer/octicons-react';
import type { MergeMethod, PrStatusInfo, ReviewSession } from '../../shared/types';
import { CustomSelect } from './CustomSelect';
import { MarkdownBody } from './MarkdownBody';

interface PrStatusDialogProps {
  open: boolean;
  session: ReviewSession;
  onClose: () => void;
}

export function PrStatusDialog({ open, session, onClose }: PrStatusDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [status, setStatus] = useState<PrStatusInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergeMethod, setMergeMethod] = useState<MergeMethod>('squash');
  const [deleteBranch, setDeleteBranch] = useState(true);
  const [merging, setMerging] = useState(false);
  const [mergeSuccess, setMergeSuccess] = useState<string | null>(null);
  const [confirmMerge, setConfirmMerge] = useState(false);

  const isGithubPr = session.meta.kind === 'github-pr' && Boolean(session.meta.prNumber);

  const loadStatus = async () => {
    if (!isGithubPr) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/pr/status');
      const data = (await res.json()) as PrStatusInfo & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'PR 상태를 불러오지 못했습니다.');
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PR 상태 조회 실패');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setMergeSuccess(null);
      setConfirmMerge(false);
      el.showModal();
      void loadStatus();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  const handleMerge = async () => {
    if (!confirmMerge) {
      setConfirmMerge(true);
      return;
    }
    setMerging(true);
    setError(null);
    try {
      const res = await fetch('/api/pr/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: mergeMethod, deleteBranch }),
      });
      const data = (await res.json()) as { ok?: boolean; output?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? '머지에 실패했습니다.');
      setMergeSuccess(`PR #${session.meta.prNumber} 머지가 완료되었습니다.`);
      setConfirmMerge(false);
      void loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : '머지 실행 실패');
    } finally {
      setMerging(false);
    }
  };

  const renderCheckIcon = (conclusion: string, state: string) => {
    const upper = `${conclusion} ${state}`.toUpperCase();
    if (upper.includes('SUCCESS') || upper.includes('PASS')) {
      return <CheckCircleIcon size={14} className="shrink-0" fill="var(--status-success)" />;
    }
    if (upper.includes('FAIL') || upper.includes('ERROR') || upper.includes('CANCEL')) {
      return <XCircleIcon size={14} className="shrink-0" fill="var(--status-danger)" />;
    }
    return <ClockIcon size={14} className="shrink-0" fill="var(--status-warn)" />;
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
      <div className="dialog-inner">
        <div className="dialog-head">
          <h2 className="dialog-title">
            {isGithubPr ? `PR #${session.meta.prNumber} 상태 · 머지` : 'PR 상태 · 머지'}
          </h2>
          <div className="inline-flex items-center gap-1">
            {isGithubPr && (
              <button
                type="button"
                className="icon-btn"
                aria-label="새로고침"
                onClick={loadStatus}
                disabled={loading}
              >
                <SyncIcon size={14} />
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}>
              <XIcon size={16} />
            </button>
          </div>
        </div>

        {!isGithubPr ? (
          <div className="comment-empty-note">
            현재는 로컬/데모 세션입니다. GitHub PR을 열면 PR 본문, CI 체크 상태, 머지 기능을 바로 사용할 수 있습니다.
          </div>
        ) : loading && !status ? (
          <div className="comment-empty-note">PR 상태와 CI 체크를 불러오는 중...</div>
        ) : (
          <>
            {status && (
              <>
                <div className="pr-status-badges">
                  <span className="layer-badge">{status.state}</span>
                  {status.reviewDecision && (
                    <span
                      className={`layer-badge${
                        status.reviewDecision === 'APPROVED' ? ' layer-test' : ''
                      }`}
                    >
                      {status.reviewDecision}
                    </span>
                  )}
                  <span className="layer-badge">{status.mergeable}</span>
                </div>

                {status.body.trim() && (
                  <div className="field">
                    <label>PR 본문</label>
                    <div className="pr-body-preview">
                      <MarkdownBody content={status.body} />
                    </div>
                  </div>
                )}

                <div className="field">
                  <label>CI 체크 ({status.checks.length})</label>
                  {status.checks.length === 0 ? (
                    <div className="comment-empty-note">등록된 CI 체크가 없습니다.</div>
                  ) : (
                    <ul className="check-list">
                      {status.checks.map((chk, idx) => (
                        <li key={`${chk.name}-${idx}`} className="check-item">
                          <span className="check-item-left">
                            {renderCheckIcon(chk.conclusion, chk.status)}
                            <span className="check-name">{chk.name}</span>
                          </span>
                          <span className="check-item-right">
                            <span>{chk.conclusion || chk.status}</span>
                            {chk.detailsUrl && (
                              <a
                                href={chk.detailsUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="icon-btn"
                                aria-label={`${chk.name} 상세 보기`}
                              >
                                <LinkExternalIcon size={12} />
                              </a>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {status.state === 'OPEN' && (
                  <div className="merge-panel">
                    <div className="field">
                      <label htmlFor="merge-method-select">머지 방식</label>
                      <CustomSelect
                        id="merge-method-select"
                        value={mergeMethod}
                        onChange={(v) => {
                          setMergeMethod(v);
                          setConfirmMerge(false);
                        }}
                        options={[
                          { value: 'squash', label: 'Squash and merge' },
                          { value: 'merge', label: 'Create a merge commit' },
                          { value: 'rebase', label: 'Rebase and merge' },
                        ]}
                      />
                    </div>

                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={deleteBranch}
                        onChange={(e) => setDeleteBranch(e.target.checked)}
                      />
                      <span>머지 후 원격 브랜치 삭제</span>
                    </label>
                  </div>
                )}
              </>
            )}

            {mergeSuccess && <div className="success-banner">{mergeSuccess}</div>}
            {error && <div className="error-banner">{error}</div>}

            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                닫기
              </button>
              {status?.state === 'OPEN' && !mergeSuccess && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={merging}
                  onClick={handleMerge}
                >
                  <GitMergeIcon size={14} />
                  <span>
                    {merging
                      ? '머지 중...'
                      : confirmMerge
                        ? `정말 ${mergeMethod} 머지 실행`
                        : 'PR 머지'}
                  </span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
