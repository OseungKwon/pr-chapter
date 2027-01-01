import { useLanguage } from '../lib/i18n';
import { useState } from 'react';
import {
  ArrowRightIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  ClockIcon,
  CommentIcon,
  FileDiffIcon,
  FileIcon,
  GitCommitIcon,
  GitMergeIcon,
  LinkExternalIcon,
} from '@primer/octicons-react';
import type {
  PrMetaKind,
  PrMetaOptions,
  PrReviewerState,
  PrStatusInfo,
  ReviewSession,
} from '../../shared/types';
import { MarkdownBody } from './MarkdownBody';
import { PrMetaPopover, type MetaOptionItem } from './PrMetaPopover';
import { Button, cn, ICON_SIZE } from './ui';
export { OVERVIEW_GROUP_ID } from '../lib/routes';

interface PrOverviewProps {
  session: ReviewSession;
  prStatus: PrStatusInfo | null;
  statusLoading: boolean;
  onStatusChange: (next: PrStatusInfo) => void;
  onStartReview: () => void;
  onOpenPrStatusDialog?: () => void;
}

const REVIEWER_STATE_META: Record<PrReviewerState, { label: string; className: string }> = {
  APPROVED: { label: '승인', className: 'text-success' },
  CHANGES_REQUESTED: { label: '변경 요청', className: 'text-danger' },
  COMMENTED: { label: '코멘트', className: 'text-ink-muted' },
  DISMISSED: { label: '해제됨', className: 'text-warn' },
  PENDING: { label: '대기', className: 'text-warn' },
};

function renderReviewerIcon(state: PrReviewerState) {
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
}

export function PrOverview({
  session,
  prStatus,
  statusLoading,
  onStatusChange,
  onStartReview,
  onOpenPrStatusDialog,
}: PrOverviewProps) {
  const { t } = useLanguage();
  const { meta, coverage } = session;
  const commits = meta.commitMessages ?? [];
  const [commitsOpen, setCommitsOpen] = useState(commits.length > 0 && !meta.body);
  const [metaOptions, setMetaOptions] = useState<PrMetaOptions | null>(null);
  const [metaOptionsLoading, setMetaOptionsLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [busyMeta, setBusyMeta] = useState<{ kind: PrMetaKind; value: string } | null>(null);

  const isGithubPr = meta.kind === 'github-pr' && Boolean(meta.prNumber);

  const ensureMetaOptions = async () => {
    if (!isGithubPr || metaOptions || metaOptionsLoading) return;
    setMetaOptionsLoading(true);
    setMetaError(null);
    try {
      const res = await fetch('/api/pr/meta-options');
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('로컬 서버가 이전 버전이에요. pr-chapter를 다시 시작해 주세요.');
      }
      const data = (await res.json()) as PrMetaOptions & { error?: string };
      if (!res.ok) throw new Error(data.error ?? '후보 목록을 불러오지 못했어요.');
      setMetaOptions(data);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : '후보 목록을 불러오지 못했어요.');
    } finally {
      setMetaOptionsLoading(false);
    }
  };

  const handleToggleMeta = async (
    kind: PrMetaKind,
    value: string,
    currentlySelected: boolean,
  ) => {
    setBusyMeta({ kind, value });
    setMetaError(null);
    try {
      const res = await fetch('/api/pr/meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          add: currentlySelected ? [] : [value],
          remove: currentlySelected ? [value] : [],
        }),
      });
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('로컬 서버가 이전 버전이에요. pr-chapter를 다시 시작해 주세요.');
      }
      const data = (await res.json()) as { ok?: boolean; status?: PrStatusInfo; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'PR 정보를 수정하지 못했어요.');
      if (data.status) onStatusChange(data.status);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : 'PR 정보를 수정하지 못했어요.');
    } finally {
      setBusyMeta(null);
    }
  };

  const firstFeature = session.groups.find((g) => g.kind === 'feature') ?? session.groups[0];
  const branchText =
    meta.baseRef && meta.headRef ? `${meta.headRef} → ${meta.baseRef}` : meta.subtitle;

  const reviewers = prStatus?.reviewers ?? [];
  const labels = prStatus?.labels ?? [];
  const assignees = prStatus?.assignees ?? [];

  const userOptions: MetaOptionItem[] = (metaOptions?.collaborators ?? []).map((login) => ({
    value: login,
    label: `@${login}`,
  }));
  const reviewerOptions: MetaOptionItem[] = Array.from(
    new Map(
      [
        ...userOptions,
        ...reviewers.filter((r) => !r.isTeam).map((r) => ({ value: r.login, label: `@${r.login}` })),
      ].map((opt) => [opt.value, opt]),
    ).values(),
  );
  const labelOptions: MetaOptionItem[] = (metaOptions?.labels ?? []).map((l) => ({
    value: l.name,
    label: l.name,
    color: l.color,
    description: l.description,
  }));
  const assigneeOptions: MetaOptionItem[] = Array.from(
    new Map(
      [
        ...userOptions,
        ...assignees.map((login) => ({ value: login, label: `@${login}` })),
      ].map((opt) => [opt.value, opt]),
    ).values(),
  );

  const mainContent = (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="flex w-full flex-col gap-3">
        {meta.body ? (
          <div className="pr-overview-body w-full">
            <MarkdownBody content={meta.body} />
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-md bg-rail px-4 py-5 text-sm text-ink-muted">
            <FileIcon size={ICON_SIZE.sm} className="shrink-0 text-ink-faint" />
            <span>{t('작성된 PR 본문이 없어요.')}</span>
          </div>
        )}
      </section>

      {commits.length > 0 && (
        <section className="w-full overflow-hidden rounded-lg border border-border-subtle bg-rail">
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left text-md font-medium text-ink-body transition-colors duration-120 hover:bg-elevated hover:text-ink-primary"
            aria-expanded={commitsOpen}
            onClick={() => setCommitsOpen((v) => !v)}
          >
            <span className="flex items-center gap-2">
              <ChevronRightIcon
                size={ICON_SIZE.sm}
                className={cn(
                  'shrink-0 transition-transform duration-[220ms] ease-[var(--ease-out-expo)] motion-reduce:duration-[1ms]',
                  commitsOpen && 'rotate-90',
                )}
              />
              <GitCommitIcon size={ICON_SIZE.sm} className="text-ink-muted" />
              <span>{t('커밋 {0}개', commits.length)}</span>
            </span>
            <span className="font-mono text-xs text-ink-muted">
              {commitsOpen ? t('접기') : t('펼치기')}
            </span>
          </button>

          <div
            className={cn(
              'grid transition-[grid-template-rows,opacity] duration-[260ms] ease-[var(--ease-out-expo)] motion-reduce:duration-[1ms]',
              commitsOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
            )}
            aria-hidden={!commitsOpen}
          >
            <div className="min-h-0 overflow-hidden">
              <ul className="m-0 flex list-none flex-col gap-0 border-t border-border-subtle bg-canvas px-3 py-2">
                {commits.map((msg, idx) => (
                  <li
                    key={`${idx}-${msg}`}
                    className="px-1 py-[5px] font-mono text-xs leading-[1.5] text-ink-body"
                  >
                    {msg}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {firstFeature && (
        <div className="flex w-full justify-end pt-2">
          <Button variant="secondary" onClick={onStartReview}>
            <span>{t('{0}부터 보기', firstFeature.title)}</span>
            <ArrowRightIcon size={ICON_SIZE.xs} />
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <article className="flex w-full max-w-reading flex-col gap-6 pt-1 pb-12" aria-label={t('PR 개요')}>
      <header className="flex flex-col gap-2.5 border-b border-border-subtle pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="m-0 text-xl leading-[1.35] font-bold tracking-[-0.02em] text-ink-primary">
            {meta.title}
          </h1>
          <div className="flex shrink-0 items-center gap-1">
            {meta.kind === 'github-pr' && onOpenPrStatusDialog && (
              <Button variant="ghost" onClick={onOpenPrStatusDialog}>
                <GitMergeIcon
                  size={ICON_SIZE.xs}
                  className={prStatus?.state?.toUpperCase() === 'MERGED' ? 'text-merged' : undefined}
                />
                <span>{t('상태 · 머지')}</span>
              </Button>
            )}
            {meta.prUrl && (
              <a
                href={meta.prUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary"
              >
                <span>GitHub</span>
                <LinkExternalIcon size={ICON_SIZE.xs} />
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-ink-muted">
          {isGithubPr && prStatus?.state && (() => {
            const upper = prStatus.state.toUpperCase();
            return (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-sans text-[11px] font-semibold',
                  upper === 'MERGED'
                    ? 'bg-merged-soft text-merged'
                    : upper === 'CLOSED'
                      ? 'bg-danger-soft text-danger'
                      : 'bg-success-soft text-success',
                )}
              >
                {upper === 'MERGED' && <GitMergeIcon size={12} />}
                <span>{upper === 'MERGED' ? 'Merged' : upper === 'CLOSED' ? 'Closed' : 'Open'}</span>
              </span>
            );
          })()}
          {meta.kind === 'github-pr' && meta.prNumber && (
            <>
              <span className="font-semibold text-ink-primary">#{meta.prNumber}</span>
              <span className="text-ink-faint" aria-hidden="true">·</span>
            </>
          )}
          {meta.author && (
            <>
              <span>@{meta.author}</span>
              <span className="text-ink-faint" aria-hidden="true">·</span>
            </>
          )}
          <span>{branchText}</span>
          <span className="text-ink-faint" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="text-success">+{coverage.totalAdditions}</span>
            <span className="text-danger">-{coverage.totalDeletions}</span>
          </span>
        </div>
      </header>

      {isGithubPr ? (
        <div className="grid grid-cols-[minmax(0,1fr)_232px] items-start gap-7 max-[960px]:grid-cols-1 max-[960px]:gap-5">
          {mainContent}

          <aside
            className="flex flex-col gap-[18px] pt-0.5 max-[960px]:-order-1 max-[960px]:rounded-md max-[960px]:border max-[960px]:border-border-subtle max-[960px]:bg-rail max-[960px]:px-3.5 max-[960px]:py-3"
            aria-label={t('PR 메타 정보')}
          >
            <section className="flex flex-col gap-2 border-b border-border-subtle pb-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 text-xs font-bold text-ink-muted">{t('리뷰어')}</h2>
                <PrMetaPopover
                  title={t('리뷰어')}
                  options={reviewerOptions}
                  selectedValues={reviewers.map((r) => r.login)}
                  loading={metaOptionsLoading}
                  busyValue={busyMeta?.kind === 'reviewer' ? busyMeta.value : null}
                  error={metaError}
                  onOpen={() => void ensureMetaOptions()}
                  onToggle={(value, sel) => void handleToggleMeta('reviewer', value, sel)}
                />
              </div>
              {statusLoading && !prStatus ? (
                <div className="flex flex-col gap-2 opacity-45" aria-hidden="true">
                  <span className="block h-[11px] w-[74%] rounded-full bg-border-strong" />
                  <span className="block h-[11px] w-[58%] rounded-full bg-border-strong" />
                </div>
              ) : reviewers.length === 0 ? (
                <p className="m-0 text-xs text-ink-muted opacity-85">{t('지정된 리뷰어가 없어요.')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-[7px] p-0">
                  {reviewers.map((rev) => {
                    const stateMeta = REVIEWER_STATE_META[rev.state];
                    return (
                      <li key={rev.login} className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex min-w-0 items-center gap-[7px] text-ink-primary">
                          {renderReviewerIcon(rev.state)}
                          <span className="truncate font-mono">
                            {rev.isTeam ? rev.login : `@${rev.login}`}
                          </span>
                        </span>
                        <span className={cn('shrink-0 font-semibold', stateMeta.className)}>
                          {t(stateMeta.label)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-2 border-b border-border-subtle pb-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 text-xs font-bold text-ink-muted">{t('라벨')}</h2>
                <PrMetaPopover
                  title={t('라벨')}
                  options={labelOptions}
                  selectedValues={labels.map((l) => l.name)}
                  loading={metaOptionsLoading}
                  busyValue={busyMeta?.kind === 'label' ? busyMeta.value : null}
                  error={metaError}
                  onOpen={() => void ensureMetaOptions()}
                  onToggle={(value, sel) => void handleToggleMeta('label', value, sel)}
                />
              </div>
              {statusLoading && !prStatus ? (
                <div className="flex gap-1.5" aria-hidden="true">
                  <span className="block h-5 w-[58px] rounded-full bg-border-strong opacity-45" />
                  <span className="block h-5 w-[78px] rounded-full bg-border-strong opacity-45" />
                </div>
              ) : labels.length === 0 ? (
                <p className="m-0 text-xs text-ink-muted opacity-85">{t('지정된 라벨이 없어요.')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                  {labels.map((label) => {
                    const hex = /^[0-9a-f]{6}$/i.test(label.color) ? `#${label.color}` : '';
                    return (
                      <li
                        key={label.name}
                        className="inline-flex items-center gap-[5px] rounded-full border border-border bg-rail px-2 py-[3px] text-xs font-medium leading-[1.25] text-ink-body"
                      >
                        {hex && (
                          <span
                            className="h-[7px] w-[7px] shrink-0 rounded-full"
                            style={{ backgroundColor: hex }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{label.name}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 text-xs font-bold text-ink-muted">{t('담당자')}</h2>
                <PrMetaPopover
                  title={t('담당자')}
                  options={assigneeOptions}
                  selectedValues={assignees}
                  loading={metaOptionsLoading}
                  busyValue={busyMeta?.kind === 'assignee' ? busyMeta.value : null}
                  error={metaError}
                  onOpen={() => void ensureMetaOptions()}
                  onToggle={(value, sel) => void handleToggleMeta('assignee', value, sel)}
                />
              </div>
              {statusLoading && !prStatus ? (
                <div className="flex flex-col gap-2 opacity-45" aria-hidden="true">
                  <span className="block h-[11px] w-[56%] rounded-full bg-border-strong" />
                </div>
              ) : assignees.length === 0 ? (
                <p className="m-0 text-xs text-ink-muted opacity-85">{t('지정된 담당자가 없어요.')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-[7px] p-0">
                  {assignees.map((login) => (
                    <li key={login} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-mono text-xs text-ink-body">@{login}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      ) : (
        mainContent
      )}
    </article>
  );
}
