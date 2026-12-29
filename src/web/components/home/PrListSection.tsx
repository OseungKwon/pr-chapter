import { GitPullRequestIcon, InfoIcon } from '@primer/octicons-react';
import type { PrListItem } from '../../../shared/types';
import { useLanguage } from '../../lib/i18n';
import { PrStateIcon } from '../PrStateIcon';
import { PrRowMeta } from '../PrRowMeta';
import { Skeleton } from '../ui';

interface PrListSectionProps {
  loading: boolean;
  error: string | null;
  prs: PrListItem[];
  onOpenPr: (prRef: string) => Promise<void>;
}

export function PrListSection({ loading, error, prs, onOpenPr }: PrListSectionProps) {
  const { t } = useLanguage();

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-elevated">
      {loading ? (
        <div
          className="flex flex-col divide-y divide-border-subtle"
          role="status"
          aria-label={t('목록 불러오는 중...')}
        >
          {[68, 56, 74, 48].map((w, idx) => (
            <div key={idx} className="flex items-start gap-3 px-4 py-3.5" aria-hidden="true">
              <Skeleton className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Skeleton className="h-3 bg-border-strong/45" style={{ width: `${w}%` }} />
                <div className="flex items-center justify-between gap-4">
                  <Skeleton
                    className="h-2.5 bg-border-strong/30"
                    style={{ width: `${Math.max(28, w - 28)}%` }}
                  />
                  <Skeleton className="h-2.5 w-16 shrink-0 bg-border-strong/30" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex items-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
          <InfoIcon size={14} className="shrink-0 text-ink-faint" />
          <span>{t(error)}</span>
        </div>
      ) : prs.length === 0 ? (
        <div className="flex items-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
          <GitPullRequestIcon size={14} className="shrink-0 text-ink-faint" />
          <span>{t('조건에 맞는 열린 PR이 없어요.')}</span>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle p-0">
          {prs.map((item) => {
            const targetRef = item.repoFullName && item.url ? item.url : String(item.number);
            return (
              <li key={item.url ?? `${item.repoFullName ?? ''}-${item.number}`}>
                <button
                  type="button"
                  onClick={() => void onOpenPr(targetRef)}
                  className="flex w-full cursor-pointer items-start gap-3 border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-rail focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-[-2px]"
                >
                  <span className="mt-0.5">
                    <PrStateIcon item={item} size={15} />
                  </span>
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
                      <PrRowMeta item={item} />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
