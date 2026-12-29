import { PeopleIcon, ZapIcon } from '@primer/octicons-react';
import type { PrListItem } from '../../shared/types';
import { useLanguage } from '../lib/i18n';
import { formatRelativeTime } from '../lib/prHelpers';
import { cn } from './ui';

interface PrRowMetaProps {
  item: PrListItem;
  peopleIconSize?: number;
  className?: string;
}

export function PrRowMeta({ item, peopleIconSize = 12, className }: PrRowMetaProps) {
  const { t } = useLanguage();
  const relTime = formatRelativeTime(item.updatedAt);

  return (
    <span className={cn('flex shrink-0 items-center gap-2.5 font-mono text-xs text-ink-muted tabular-nums', className)}>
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
          <PeopleIcon size={peopleIconSize} />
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
  );
}
