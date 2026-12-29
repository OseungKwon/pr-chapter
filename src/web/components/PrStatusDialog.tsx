import { useLanguage } from '../lib/i18n';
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

interface PrStatusDialogProps {
  open: boolean;
  session: ReviewSession;
  onClose: () => void;
}

export function PrStatusDialog({ open, session, onClose }: PrStatusDialogProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [status, setStatus] = useState<PrStatusInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergeMethod, setMergeMethod] = useState<MergeMethod>('squash');
  const [deleteBranch, setDeleteBranch] = useState(true);
  const [commitTitle, setCommitTitle] = useState('');
  const [commitBody, setCommitBody] = useState('');
  const [merging, setMerging] = useState(false);
  const [mergeSuccess, setMergeSuccess] = useState<string | null>(null);
  const [confirmMerge, setConfirmMerge] = useState(false);

  const isGithubPr = session.meta.kind === 'github-pr' && Boolean(session.meta.prNumber);

  const buildDefaultCommit = (method: MergeMethod) => {
    const num = session.meta.prNumber;
    if (method === 'squash') {
      const title = `${session.meta.title}${num ? ` (#${num})` : ''}`;
      const body = (session.meta.commitMessages ?? []).map((m) => `* ${m}`).join('\n');
      return { title, body };
    }
    if (method === 'merge') {
      const title = `Merge pull request #${num ?? ''} from ${session.meta.headRef ?? ''}`.trim();
      return { title, body: session.meta.title };
    }
    return { title: '', body: '' };
  };

  const loadStatus = async () => {
    if (!isGithubPr) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/pr/status');
      const data = (await res.json()) as PrStatusInfo & { error?: string };
      if (!res.ok) throw new Error(data.error ?? t('PR 상태를 불러오지 못했습니다.'));
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('PR 상태 조회 실패'));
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
      const defaults = buildDefaultCommit(mergeMethod);
      setCommitTitle(defaults.title);
      setCommitBody(defaults.body);
      setConfirmMerge(true);
      return;
    }
    if (mergeMethod === 'squash' && !commitTitle.trim()) {
      setError(t('Squash 커밋 제목을 입력하세요.'));
      return;
    }
    setMerging(true);
    setError(null);
    try {
      const payload: {
        method: MergeMethod;
        deleteBranch: boolean;
        commitTitle?: string;
        commitBody?: string;
      } = { method: mergeMethod, deleteBranch };
      if (mergeMethod !== 'rebase') {
        payload.commitTitle = commitTitle.trim();
        payload.commitBody = commitBody.trim();
      }
      const res = await fetch('/api/pr/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; status?: PrStatusInfo; error?: string };
      if (!res.ok) throw new Error(data.error ?? t('머지에 실패했습니다.'));
      setMergeSuccess(
        data.status?.state === 'MERGED'
          ? t('PR #{0} 머지가 완료되었습니다.', session.meta.prNumber)
          : t('머지 요청을 보냈어요. PR 상태에서 진행 상황을 확인할 수 있어요.'),
      );
      setConfirmMerge(false);
      if (data.status) setStatus(data.status);
      else void loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('머지 실행 실패'));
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

  const renderStatusBadgeClass = (value: string) => {
    const upper = value.toUpperCase();
    if (
      upper === 'OPEN' ||
      upper === 'MERGEABLE' ||
      upper === 'APPROVED' ||
      upper === 'MERGED'
    ) {
      return 'layer-badge status-badge-ok';
    }
    if (upper === 'CONFLICTING' || upper === 'CHANGES_REQUESTED' || upper === 'CLOSED') {
      return 'layer-badge status-badge-danger';
    }
    return 'layer-badge status-badge-warn';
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
            {isGithubPr ? t('PR #{0} 상태 · 머지', session.meta.prNumber) : t('PR 상태 · 머지')}
          </h2>
          <div className="inline-flex items-center gap-1">
            {isGithubPr && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('새로고침')}
                onClick={loadStatus}
                disabled={loading}
              >
                <SyncIcon size={14} />
              </button>
            )}
            <button type="button" className="icon-btn" aria-label={t('닫기')} onClick={onClose}>
              <XIcon size={16} />
            </button>
          </div>
        </div>

        {!isGithubPr ? (
          <div className="comment-empty-note">
            {t('현재는 로컬/데모 세션입니다. GitHub PR을 열면 PR 본문, CI 체크 상태, 머지 기능을 바로 사용할 수 있습니다.')}
          </div>
        ) : loading && !status ? (
          <div className="comment-empty-note">{t('PR 상태와 CI 체크를 불러오는 중...')}</div>
        ) : (
          <>
            {status && (
              <>
                <div className="pr-status-summary">
                  <div className="pr-status-badges">
                    <span className={renderStatusBadgeClass(status.state)}>{status.state}</span>
                    {status.reviewDecision && (
                      <span className={renderStatusBadgeClass(status.reviewDecision)}>
                        {status.reviewDecision}
                      </span>
                    )}
                    <span className={renderStatusBadgeClass(status.mergeable)}>
                      {status.mergeable}
                    </span>
                  </div>
                  {session.meta.headRef && session.meta.baseRef && (
                    <div className="pr-branch-flow">
                      <span className="pr-branch-chip">{session.meta.headRef}</span>
                      <span className="pr-branch-arrow" aria-hidden="true">→</span>
                      <span className="pr-branch-chip target">{session.meta.baseRef}</span>
                    </div>
                  )}
                </div>

                <div className="field">
                  <label>{t('CI 체크 ({0})', status.checks.length)}</label>
                  {status.checks.length === 0 ? (
                    <div className="comment-empty-note">{t('등록된 CI 체크가 없습니다.')}</div>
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
                                aria-label={t('{0} 상세 보기', chk.name)}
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
                      <label htmlFor="merge-method-select">{t('머지 방식')}</label>
                      <CustomSelect
                        id="merge-method-select"
                        value={mergeMethod}
                        onChange={(v) => {
                          setMergeMethod(v);
                          setConfirmMerge(false);
                        }}
                        options={[
                          { value: 'squash', label: t('Squash 후 머지') },
                          { value: 'merge', label: t('머지 커밋 생성') },
                          { value: 'rebase', label: t('Rebase 후 머지') },
                        ]}
                      />
                    </div>

                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={deleteBranch}
                        onChange={(e) => setDeleteBranch(e.target.checked)}
                      />
                      <span>{t('머지 후 원격 브랜치 삭제')}</span>
                    </label>

                    {confirmMerge && mergeMethod !== 'rebase' && (
                      <div className="flex flex-col gap-3 rounded-md border border-border bg-subtle p-3">
                        <div className="field">
                          <label htmlFor="merge-commit-title">
                            {mergeMethod === 'squash' ? t('Squash 커밋 제목') : t('머지 커밋 제목')}
                          </label>
                          <input
                            id="merge-commit-title"
                            type="text"
                            value={commitTitle}
                            onChange={(e) => setCommitTitle(e.target.value)}
                            placeholder={t('커밋 제목 입력')}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="merge-commit-body">{t('커밋 메시지 (선택)')}</label>
                          <textarea
                            id="merge-commit-body"
                            className="comment-textarea"
                            rows={4}
                            value={commitBody}
                            onChange={(e) => setCommitBody(e.target.value)}
                            placeholder={t('추가 설명을 입력하세요.')}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {mergeSuccess && <div className="success-banner">{mergeSuccess}</div>}
            {error && <div className="error-banner">{t(error)}</div>}

            <div className="dialog-actions">
              {confirmMerge ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={merging}
                  onClick={() => {
                    setConfirmMerge(false);
                    setError(null);
                  }}
                >
                  {t('취소')}
                </button>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  {t('닫기')}
                </button>
              )}
              {status?.state === 'OPEN' && !mergeSuccess && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={merging || (confirmMerge && mergeMethod === 'squash' && !commitTitle.trim())}
                  onClick={handleMerge}
                >
                  <GitMergeIcon size={14} />
                  <span>
                    {merging
                      ? t('머지 중...')
                      : confirmMerge
                        ? t('{0} 머지 실행', mergeMethod === 'squash' ? 'Squash' : mergeMethod === 'rebase' ? 'Rebase' : 'Merge')
                        : t('PR 머지')}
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
