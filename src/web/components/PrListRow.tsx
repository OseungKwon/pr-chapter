import { memo } from 'react';
import { useLanguage } from '../lib/i18n';
import { cn } from '../lib/cn';
import {
  AlertIcon,
  CheckIcon,
  PeopleIcon,
  ZapIcon,
} from '@primer/octicons-react';
import type { PrListItem } from '../../shared/types';
import { PrStateIcon } from './PrStateIcon';
import { ICON_SIZE } from './ui';
import { Tooltip } from './ui/Tooltip';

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
  return <PrStateIcon item={item} size={15} className="mt-0.5" />;
}

interface PrListRowProps {
  item: PrListItem;
  isCurrent?: boolean;
  isHighlighted?: boolean;
  compact?: boolean;
  onSelect: () => void;
  onMouseEnter?: () => void;
}

export const PrListRow = memo(function PrListRow({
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
          {item.stack && (
            <Tooltip
              align="left"
              label={
                item.stack.parentPrNumber
                  ? t(
                      '스택 PR (부모: #{0}, {1}/{2})',
                      item.stack.parentPrNumber,
                      item.stack.depth + 1,
                      item.stack.chainLength,
                    )
                  : t(
                      '스택 PR (자식: {0})',
                      item.stack.childPrNumbers.map((n) => `#${n}`).join(', '),
                    )
              }
            >
              <span className="shrink-0 font-mono text-[11px] font-medium text-ink-faint tabular-nums">
                {item.stack.depth + 1}/{item.stack.chainLength}
              </span>
            </Tooltip>
          )}
          <span className="truncate text-[13px] font-semibold text-ink-primary">
            #{item.number} {item.title}
          </span>
          {isCurrent && (
            <CheckIcon size={ICON_SIZE.sm} className="ml-auto shrink-0 text-accent" aria-label={t('현재')} />
          )}
        </span>
        <span className="flex min-h-[18px] items-center justify-between gap-3 font-mono text-xs text-ink-muted">
          <span className="min-w-0 truncate">
            {item.author}
            {item.headRefName ? ` · ${item.headRefName}` : ''}
            {item.isDraft ? ' · Draft' : ''}
          </span>
          <span className="flex shrink-0 items-center gap-2.5 tabular-nums">
            <span className="flex h-[18px] w-[38px] shrink-0 items-center justify-end">
              {item.overlaps && item.overlaps.length > 0 && (
                <Tooltip
                  align="right"
                  label={`${t('충돌 가능 PR')}\n${item.overlaps
                    .map(
                      (o) =>
                        `#${o.otherPrNumber} (${o.overlappingFiles.slice(0, 3).join(', ')}${o.overlappingFiles.length > 3 ? ` ${t('외 {0}개', o.overlappingFiles.length - 3)}` : ''})`,
                    )
                    .join('\n')}`}
                >
                  <span
                    className={cn(
                      'inline-flex h-[18px] shrink-0 items-center gap-1 rounded-sm px-1.5 text-[10.5px] leading-none font-medium',
                      item.overlaps.some((o) => o.severity === 'high')
                        ? 'bg-danger-soft text-danger'
                        : 'bg-warn-soft text-warn',
                    )}
                  >
                    <AlertIcon size={11} />
                    {item.overlaps.length}
                  </span>
                </Tooltip>
              )}
            </span>
            {item.cacheStatus && (
              <Tooltip
                align="center"
                label={
                  item.cacheStatus === 'synced'
                    ? t('캐시됨 · 최신')
                    : t('캐시됨 · 새 커밋 있음')
                }
              >
                <span
                  aria-label={
                    item.cacheStatus === 'synced'
                      ? t('캐시됨 · 최신')
                      : t('캐시됨 · 새 커밋 있음')
                  }
                  className={cn(
                    'inline-flex w-3.5 shrink-0 items-center justify-center',
                    item.cacheStatus === 'synced' ? 'text-success' : 'text-warn',
                  )}
                >
                  <ZapIcon size={12} />
                </span>
              </Tooltip>
            )}
            {typeof item.reviewerCount === 'number' && item.reviewerCount > 0 && (
              <Tooltip
                align="right"
                label={t('리뷰 승인 {0}/{1}', item.approvedCount ?? 0, item.reviewerCount)}
              >
                <span
                  className={cn(
                    'inline-flex min-w-[42px] shrink-0 items-center justify-end gap-1',
                    item.approvedCount === item.reviewerCount ? 'text-success' : 'text-ink-muted',
                  )}
                >
                  <PeopleIcon size={12} />
                  {item.approvedCount ?? 0}/{item.reviewerCount}
                </span>
              </Tooltip>
            )}
            {typeof item.additions === 'number' && typeof item.deletions === 'number' && (
              <span className="inline-flex items-center gap-1">
                <span className="text-success">+{item.additions}</span>
                <span className="text-danger">-{item.deletions}</span>
              </span>
            )}
            {relTime && (
              <Tooltip align="right" label={new Date(item.updatedAt).toLocaleString()}>
                <span className="w-[42px] shrink-0 text-right">{relTime}</span>
              </Tooltip>
            )}
          </span>
        </span>
      </span>
    </button>
  );
});
