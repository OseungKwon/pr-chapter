import { GitPullRequestIcon, InfoIcon } from '@primer/octicons-react';
import type { PrListItem } from '../../../shared/types';
import { cn } from '../../lib/cn';
import { useLanguage } from '../../lib/i18n';
import { PrListRow } from '../PrListRow';

interface GlobalPrListSectionProps {
  showSkeleton: boolean;
  loading: boolean;
  error: string | null;
  failedRepos?: string[];
  totalCount: number;
  prs: PrListItem[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  onOpenPr: (item: PrListItem) => void;
}

export function GlobalPrListSection({
  showSkeleton,
  loading,
  error,
  failedRepos,
  totalCount,
  prs,
  selectedIndex,
  onSelectIndex,
  onOpenPr,
}: GlobalPrListSectionProps) {
  const { t } = useLanguage();

  return (
    <div className="min-h-[260px] overflow-hidden rounded-lg border border-border bg-elevated">
      {(Boolean(failedRepos?.length) || (error && totalCount > 0)) && (
        <p role="status" className="m-0 border-b border-border-subtle px-4 py-2 text-xs text-ink-muted">
          {error ? t(error) : t('{0} 저장소의 PR 목록을 불러오지 못했어요.', failedRepos?.join(', '))}
        </p>
      )}
      {showSkeleton ? (
        <div
          className="flex flex-col divide-y divide-border-subtle"
          role="status"
          aria-label={t('목록 불러오는 중...')}
        >
          {[68, 56, 74, 48].map((w, idx) => (
            <div key={idx} className="flex items-start gap-3 px-4 py-3.5" aria-hidden="true">
              <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full bg-border-strong/40" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <span
                  className="h-3 rounded-full bg-border-strong/45"
                  style={{ width: `${w}%` }}
                />
                <div className="flex items-center justify-between gap-4">
                  <span
                    className="h-2.5 rounded-full bg-border-strong/30"
                    style={{ width: `${Math.max(28, w - 28)}%` }}
                  />
                  <span className="h-2.5 w-16 shrink-0 rounded-full bg-border-strong/30" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : error && totalCount === 0 ? (
        <div className="flex min-h-[260px] items-center justify-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
          <InfoIcon size={14} className="shrink-0 text-ink-faint" />
          <span>{t(error)}</span>
        </div>
      ) : prs.length === 0 ? (
        <div className="flex min-h-[260px] items-center justify-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
          <GitPullRequestIcon size={14} className="shrink-0 text-ink-faint" />
          <span>{t('조건에 맞는 열린 PR이 없어요.')}</span>
        </div>
      ) : (
        <ul
          className={cn(
            'm-0 flex list-none flex-col divide-y divide-border-subtle p-0 transition-opacity duration-150',
            loading && 'opacity-60',
          )}
        >
          {prs.map((item, idx) => (
            <li key={item.url ?? `${item.repoFullName ?? ''}-${item.number}`}>
              <PrListRow
                item={item}
                isHighlighted={idx === selectedIndex}
                onMouseEnter={() => onSelectIndex(idx)}
                onSelect={() => onOpenPr(item)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
