import { useLanguage } from '../lib/i18n';
import { cn } from '../lib/cn';
import {
  CheckCircleIcon,
  CheckIcon,
  FileDiffIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  PeopleIcon,
  ZapIcon,
} from '@primer/octicons-react';
import type { PrListItem } from '../../shared/types';
import { ICON_SIZE } from './ui';

export function formatPrRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h`;
  return `${Math.floor(diffHour / 24)}d`;
}

export function renderPrStateIcon(item: PrListItem) {
  const upperState = item.state?.toUpperCase();
  if (upperState === 'MERGED') {
    return (
      <GitMergeIcon
        size={15}
        className="mt-0.5 shrink-0 text-ink-body"
        aria-label="Merged"
      />
    );
  }
  if (upperState === 'CLOSED') {
    return (
      <GitPullRequestClosedIcon
        size={15}
        className="mt-0.5 shrink-0 text-danger"
        aria-label="Closed"
      />
    );
  }
  if (item.isDraft) {
    return (
      <GitPullRequestDraftIcon
        size={15}
        className="mt-0.5 shrink-0 text-ink-muted"
        aria-label="Draft"
      />
    );
  }
  if (item.reviewDecision === 'APPROVED') {
    return (
      <CheckCircleIcon
        size={15}
        className="mt-0.5 shrink-0 text-success"
        aria-label="Approved"
      />
    );
  }
  if (item.reviewDecision === 'CHANGES_REQUESTED') {
    return (
      <FileDiffIcon
        size={15}
        className="mt-0.5 shrink-0 text-danger"
        aria-label="Changes requested"
      />
    );
  }
  return (
    <GitPullRequestIcon
      size={15}
      className="mt-0.5 shrink-0 text-success"
      aria-label="Open"
    />
  );
}

interface PrListRowProps {
  item: PrListItem;
  isCurrent?: boolean;
  isHighlighted?: boolean;
  compact?: boolean;
  onSelect: () => void;
  onMouseEnter?: () => void;
}

export function PrListRow({
  item,
  isCurrent = false,
  isHighlighted = false,
  compact = false,
  onSelect,
  onMouseEnter,
}: PrListRowProps) {
  const { t } = useLanguage();
  const relTime = formatPrRelativeTime(item.updatedAt);

  return (
    <button
      type="button"
      data-highlighted={isHighlighted ? 'true' : undefined}
      aria-current={isCurrent ? 'true' : undefined}
      onClick={onSelect}
      onMouseEnter={onMouseEnter}
      className={cn(
        'flex w-full cursor-pointer items-start gap-2.5 border-0 bg-transparent text-left transition-colors duration-120 focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-[-2px]',
        compact ? 'py-2.5 pr-4 pl-3' : 'px-4 py-3',
        isHighlighted ? 'bg-hover' : isCurrent ? 'bg-accent-soft' : compact ? 'rounded-sm hover:bg-hover/70' : 'hover:bg-rail',
      )}
    >
      {renderPrStateIcon(item)}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {item.repoFullName && (
            <span className="shrink-0 rounded-sm bg-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink-body">
              {item.repoFullName}
            </span>
          )}
          <span className="truncate text-[13px] font-semibold text-ink-primary">
            #{item.number} {item.title}
          </span>
        </span>
        <span className="flex items-center justify-between gap-3 font-mono text-xs text-ink-muted">
          <span className="min-w-0 truncate">
            {item.author}
            {item.headRefName ? ` · ${item.headRefName}` : ''}
            {item.isDraft ? ' · Draft' : ''}
          </span>
          <span className="flex shrink-0 items-center gap-2.5 tabular-nums">
            {item.cacheStatus && (
              <span
                title={
                  item.cacheStatus === 'synced'
                    ? t('캐시됨 · 최신')
                    : t('캐시됨 · 새 커밋 있음')
                }
                aria-label={
                  item.cacheStatus === 'synced'
                    ? t('캐시됨 · 최신')
                    : t('캐시됨 · 새 커밋 있음')
                }
                className={cn(
                  'inline-flex items-center',
                  item.cacheStatus === 'synced' ? 'text-success' : 'text-warn',
                )}
              >
                <ZapIcon size={12} />
              </span>
            )}
            {typeof item.reviewerCount === 'number' && item.reviewerCount > 0 && (
              <span
                className={cn(
                  'inline-flex items-center gap-1',
                  item.approvedCount === item.reviewerCount ? 'text-success' : 'text-ink-muted',
                )}
              >
                <PeopleIcon size={12} />
                {item.approvedCount ?? 0}/{item.reviewerCount}
              </span>
            )}
            {typeof item.additions === 'number' && typeof item.deletions === 'number' && (
              <span className="inline-flex items-center gap-1">
                <span className="text-success">+{item.additions}</span>
                <span className="text-danger">-{item.deletions}</span>
              </span>
            )}
            {relTime && <span>{relTime}</span>}
          </span>
        </span>
      </span>
      {isCurrent && (
        <CheckIcon size={ICON_SIZE.sm} className="mt-1 shrink-0 text-accent" aria-label={t('현재')} />
      )}
    </button>
  );
}
