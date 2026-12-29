import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  CheckCircleIcon,
  ClockIcon,
  CommentIcon,
  FileDiffIcon,
  GitBranchIcon,
  GitMergeIcon,
  InfoIcon,
  LinkExternalIcon,
  SyncIcon,
  XCircleIcon,
  XIcon,
} from '@primer/octicons-react';
import type { MergeMethod, PrReviewerState, PrStatusInfo, ReviewSession } from '../../shared/types';
import { CustomSelect } from './CustomSelect';
import {
  Badge,
  Button,
  cn,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTitle,
  ICON_SIZE,
  type BadgeVariant,
} from './ui';

interface PrStatusDialogProps {
  open: boolean;
  session: ReviewSession;
  status: PrStatusInfo | null;
  loading: boolean;
  statusError: string | null;
  onRefresh: () => Promise<void>;
  onStatusChange: (next: PrStatusInfo | null) => void;
  onClose: () => void;
}

const INPUT_CLASS =
  'h-9 rounded-md border border-border bg-canvas px-3 text-md text-ink-primary transition-[border-color,background-color,box-shadow] duration-120 hover:border-border-strong focus:border-border-strong focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none';

export function PrStatusDialog({
  open,
  session,
  status,
  loading,
  statusError,
  onRefresh,
  onStatusChange,
  onClose,
}: PrStatusDialogProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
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

  const loadStatus = () => {
    if (!isGithubPr) return;
    setError(null);
    void onRefresh();
  };

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setMergeSuccess(null);
      setConfirmMerge(false);
      setError(null);
      el.showModal();
      void onRefresh();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open, onRefresh]);

  const handleMerge = async () => {
    if (!confirmMerge) {
      const defaults = buildDefaultCommit(mergeMethod);
      setCommitTitle(defaults.title);
      setCommitBody(defaults.body);
      setConfirmMerge(true);
      return;
    }
    if (mergeMethod === 'squash' && !commitTitle.trim()) {
      setError(t('Squash 커밋 제목을 입력해 주세요.'));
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
      if (!res.ok) throw new Error(data.error ?? t('머지에 실패했어요.'));
      setMergeSuccess(
        data.status?.state === 'MERGED'
          ? t('PR #{0} 머지가 완료됐어요.', session.meta.prNumber)
          : t('머지 요청을 보냈어요. PR 상태에서 진행 상황을 확인할 수 있어요.'),
      );
      setConfirmMerge(false);
      if (data.status) onStatusChange(data.status);
      else void onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('머지 실행 실패'));
    } finally {
      setMerging(false);
    }
  };

  const renderReviewerIcon = (state: PrReviewerState) => {
    if (state === 'APPROVED') {
      return <CheckCircleIcon size={13} className="shrink-0" fill="var(--status-success)" />;
    }
    if (state === 'CHANGES_REQUESTED') {
      return <FileDiffIcon size={13} className="shrink-0" fill="var(--status-danger)" />;
    }
    if (state === 'COMMENTED') {
      return <CommentIcon size={13} className="shrink-0" fill="var(--text-muted)" />;
    }
    return <ClockIcon size={13} className="shrink-0" fill="var(--status-warn)" />;
  };

  const reviewerStateMeta = (state: PrReviewerState) => {
    if (state === 'APPROVED') return { label: '승인', className: 'text-success' };
    if (state === 'CHANGES_REQUESTED') return { label: '변경 요청', className: 'text-danger' };
    if (state === 'COMMENTED') return { label: '코멘트', className: 'text-ink-muted' };
    if (state === 'DISMISSED') return { label: '해제됨', className: 'text-warn' };
    return { label: '대기', className: 'text-warn' };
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

  const statusBadgeVariant = (value: string): BadgeVariant => {
    const upper = value.toUpperCase();
    if (upper === 'OPEN' || upper === 'MERGEABLE' || upper === 'APPROVED' || upper === 'MERGED') {
      return 'success';
    }
    if (upper === 'CONFLICTING' || upper === 'CHANGES_REQUESTED' || upper === 'CLOSED') {
      return 'danger';
    }
    return 'warn';
  };

  return (
    <DialogShell
      ref={dialogRef}
      size="md"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {isGithubPr ? t('PR #{0} 상태 · 머지', session.meta.prNumber) : t('PR 상태 · 머지')}
          </DialogTitle>
          <div className="inline-flex items-center gap-1">
            {isGithubPr && (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={t('새로고침')}
                onClick={loadStatus}
                disabled={loading}
              >
                <SyncIcon
                  size={ICON_SIZE.sm}
                  className={cn(loading && 'animate-[pr-chapter-spin_0.9s_linear_infinite]')}
                />
              </Button>
            )}
            <Button variant="ghost" size="sm" iconOnly aria-label={t('닫기')} onClick={onClose}>
              <XIcon size={ICON_SIZE.md} />
            </Button>
          </div>
        </DialogHeader>

        {!isGithubPr ? (
          <>
            <DialogBody>
              <div className="flex items-center gap-2 rounded-md border-0 bg-canvas px-[13px] py-[11px] text-left text-sm leading-[1.5] text-ink-muted">
                <InfoIcon size={14} className="shrink-0 text-ink-faint" />
                <span>
                  {t('지금은 로컬/데모 세션이에요. GitHub PR을 열면 PR 본문, CI 체크 상태, 머지 기능을 바로 쓸 수 있어요.')}
                </span>
              </div>
            </DialogBody>
            <DialogFooter className="rounded-b-[11px] bg-rail">
              <Button variant="ghost" onClick={onClose}>
                {t('닫기')}
              </Button>
            </DialogFooter>
          </>
        ) : loading && !status ? (
          <>
            <DialogBody
              className="min-h-[320px]"
              role="status"
              aria-label={t('PR 상태와 CI 체크를 불러오는 중...')}
            >
              <div className="flex flex-col gap-4" aria-hidden="true">
                <div className="flex flex-col gap-3 rounded-md border border-border-subtle bg-canvas p-3.5">
                  <div className="flex gap-1.5">
                    <span className="block h-5 w-[58px] rounded-full bg-border-strong opacity-45" />
                    <span className="block h-5 w-[78px] rounded-full bg-border-strong opacity-45" />
                  </div>
                  <span className="block h-2.5 w-[68%] rounded-full bg-border-strong opacity-45" />
                </div>
                <div className="flex flex-col gap-2">
                  <span className="block h-2.5 w-[24%] rounded-full bg-border-strong opacity-45" />
                  <div className="h-[46px] rounded-md border border-border-subtle bg-canvas opacity-60" />
                </div>
                <div className="flex flex-col gap-3 border-t border-border-subtle pt-4">
                  <div className="flex flex-col gap-2">
                    <span className="block h-2.5 w-[20%] rounded-full bg-border-strong opacity-45" />
                    <div className="h-9 rounded-md border border-border-subtle bg-canvas opacity-60" />
                  </div>
                  <span className="block h-2.5 w-[44%] rounded-full bg-border-strong opacity-45" />
                </div>
              </div>
            </DialogBody>
            <DialogFooter className="rounded-b-[11px] bg-rail">
              <Button variant="ghost" onClick={onClose}>
                {t('닫기')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogBody className="min-h-[320px]">
              {status && (
                <>
                  <div className="flex flex-col gap-2.5 rounded-md border border-border-subtle bg-canvas px-3.5 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge mono variant={statusBadgeVariant(status.state)}>
                        {status.state}
                      </Badge>
                      {status.reviewDecision && (
                        <Badge mono variant={statusBadgeVariant(status.reviewDecision)}>
                          {status.reviewDecision}
                        </Badge>
                      )}
                      <Badge mono variant={statusBadgeVariant(status.mergeable)}>
                        {status.mergeable}
                      </Badge>
                    </div>
                    {session.meta.headRef && session.meta.baseRef && (
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-ink-muted">
                        <GitBranchIcon size={13} className="shrink-0 text-ink-muted" />
                        <span className="rounded-sm bg-subtle px-1.5 py-0.5 text-ink-muted">
                          {session.meta.headRef}
                        </span>
                        <span aria-hidden="true">→</span>
                        <span className="rounded-sm bg-subtle px-1.5 py-0.5 text-ink-primary">
                          {session.meta.baseRef}
                        </span>
                      </div>
                    )}
                  </div>

                  {status.reviewers && status.reviewers.length > 0 && (
                    <div className="flex flex-col gap-[7px]">
                      <label className="text-sm font-medium text-ink-muted">
                        {t('리뷰어 ({0})', status.reviewers.length)}
                      </label>
                      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-md border border-border-subtle bg-canvas p-0">
                        {status.reviewers.map((rev) => {
                          const stateMeta = reviewerStateMeta(rev.state);
                          return (
                            <li
                              key={rev.login}
                              className="flex items-center justify-between gap-2 border-t border-border-subtle px-3 py-[9px] text-xs first:border-t-0"
                            >
                              <span className="inline-flex min-w-0 items-center gap-2">
                                {renderReviewerIcon(rev.state)}
                                <span className="truncate font-mono">
                                  {rev.isTeam ? rev.login : `@${rev.login}`}
                                </span>
                              </span>
                              <span className={cn('shrink-0 font-medium', stateMeta.className)}>
                                {t(stateMeta.label)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  <div className="flex flex-col gap-[7px]">
                    <label className="text-sm font-medium text-ink-muted">
                      {t('CI 체크 ({0})', status.checks.length)}
                    </label>
                    {status.checks.length === 0 ? (
                      <div className="flex items-center gap-2 rounded-md border-0 bg-canvas px-[13px] py-[11px] text-left text-sm leading-[1.5] text-ink-muted">
                        <InfoIcon size={14} className="shrink-0 text-ink-faint" />
                        <span>{t('등록된 CI 체크가 없어요.')}</span>
                      </div>
                    ) : (
                      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-md border border-border-subtle bg-canvas p-0">
                        {status.checks.map((chk, idx) => (
                          <li
                            key={`${chk.name}-${idx}`}
                            className="flex items-center justify-between gap-2 border-t border-border-subtle px-3 py-[9px] text-xs first:border-t-0"
                          >
                            <span className="inline-flex min-w-0 items-center gap-2">
                              {renderCheckIcon(chk.conclusion, chk.status)}
                              <span className="truncate">{chk.name}</span>
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 font-mono text-ink-muted">
                              <span>{chk.conclusion || chk.status}</span>
                              {chk.detailsUrl && (
                                <a
                                  href={chk.detailsUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-sm text-ink-muted hover:bg-hover hover:text-ink-primary"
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
                    <div className="flex flex-col gap-3 border-t border-border-subtle pt-4">
                      <div className="flex flex-col gap-[7px]">
                        <label htmlFor="merge-method-select" className="text-sm font-medium text-ink-muted">
                          {t('머지 방식')}
                        </label>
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

                      <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-body">
                        <input
                          type="checkbox"
                          checked={deleteBranch}
                          onChange={(e) => setDeleteBranch(e.target.checked)}
                        />
                        <span>{t('머지 후 원격 브랜치 삭제')}</span>
                      </label>

                      {confirmMerge && mergeMethod !== 'rebase' && (
                        <div className="flex flex-col gap-3 rounded-md border border-border bg-canvas p-3">
                          <div className="flex flex-col gap-[7px]">
                            <label htmlFor="merge-commit-title" className="text-sm font-medium text-ink-muted">
                              {mergeMethod === 'squash' ? t('Squash 커밋 제목') : t('머지 커밋 제목')}
                            </label>
                            <input
                              id="merge-commit-title"
                              type="text"
                              className={INPUT_CLASS}
                              value={commitTitle}
                              onChange={(e) => setCommitTitle(e.target.value)}
                              placeholder={t('커밋 제목 입력')}
                            />
                          </div>
                          <div className="flex flex-col gap-[7px]">
                            <label htmlFor="merge-commit-body" className="text-sm font-medium text-ink-muted">
                              {t('커밋 메시지 (선택)')}
                            </label>
                            <textarea
                              id="merge-commit-body"
                              className="w-full resize-none rounded-sm border border-border bg-canvas px-3 py-2.5 text-md leading-[1.55] text-ink-primary placeholder:text-ink-faint focus:border-accent focus:outline-none"
                              rows={4}
                              value={commitBody}
                              onChange={(e) => setCommitBody(e.target.value)}
                              placeholder={t('추가 설명을 입력해 주세요.')}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {mergeSuccess && (
                <div className="rounded-md bg-success-soft p-3 text-sm text-success">
                  {mergeSuccess}
                </div>
              )}
              {(error ?? statusError) && (
                <div className="rounded-md bg-danger-soft p-3 text-sm text-danger">
                  {t(error ?? statusError ?? '')}
                </div>
              )}
            </DialogBody>

            <DialogFooter className="rounded-b-[11px] bg-rail">
              {confirmMerge ? (
                <Button
                  variant="ghost"
                  disabled={merging}
                  onClick={() => {
                    setConfirmMerge(false);
                    setError(null);
                  }}
                >
                  {t('취소')}
                </Button>
              ) : (
                <Button variant="ghost" onClick={onClose}>
                  {t('닫기')}
                </Button>
              )}
              {status?.state === 'OPEN' && !mergeSuccess && (
                <Button
                  variant="primary"
                  disabled={merging || (confirmMerge && mergeMethod === 'squash' && !commitTitle.trim())}
                  onClick={handleMerge}
                >
                  <GitMergeIcon size={ICON_SIZE.sm} />
                  <span>
                    {merging
                      ? t('머지 중...')
                      : confirmMerge
                        ? t('{0} 머지 실행', mergeMethod === 'squash' ? 'Squash' : mergeMethod === 'rebase' ? 'Rebase' : 'Merge')
                        : t('PR 머지')}
                  </span>
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </div>
    </DialogShell>
  );
}
