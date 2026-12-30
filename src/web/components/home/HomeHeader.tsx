import { SearchIcon, SyncIcon } from '@primer/octicons-react';
import type { PrListState } from '../../../shared/types';
import { cn } from '../../lib/cn';
import { useLanguage } from '../../lib/i18n';
import { Button, ICON_SIZE } from '../ui';
import { PR_STATE_OPTIONS, type HomeSection } from './homeUtils';

interface HomeHeaderProps {
  section: HomeSection;
  search: string;
  onSearchChange: (value: string) => void;
  onSearchKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  pastedUrl: string | null;
  onSubmitUrl: (url: string) => void;
  prState: PrListState;
  onChangePrState: (next: PrListState) => void;
  hideDrafts: boolean;
  onToggleHideDrafts: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}

export function HomeHeader({
  section,
  search,
  onSearchChange,
  onSearchKeyDown,
  pastedUrl,
  onSubmitUrl,
  prState,
  onChangePrState,
  hideDrafts,
  onToggleHideDrafts,
  refreshing,
  onRefresh,
}: HomeHeaderProps) {
  const { t } = useLanguage();

  return (
    <header className="sticky top-0 z-[25] flex h-topbar shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-rail px-6 max-[960px]:gap-2 max-[960px]:px-3">
      <form
        className="flex min-w-0 flex-1 items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (pastedUrl) onSubmitUrl(pastedUrl);
        }}
      >
        <SearchIcon size={14} className="shrink-0 text-ink-muted" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={onSearchKeyDown}
          placeholder={
            section === 'repos'
              ? t('저장소 또는 PR 검색 · URL 붙여넣기...')
              : t('제목·번호·작성자·레포 검색 또는 URL 붙여넣기...')
          }
          aria-label={t('PR 번호 · URL 또는 검색')}
          className="w-full min-w-0 border-0 bg-transparent text-[13px] text-ink-primary outline-none placeholder:text-ink-muted"
        />
        {pastedUrl && (
          <Button type="submit" variant="primary" size="sm">
            {t('URL로 열기')}
          </Button>
        )}
      </form>

      <div className="flex shrink-0 items-center gap-2">
        <div
          className="inline-flex h-[28px] items-center rounded-sm border border-border bg-canvas p-0.5"
          role="group"
          aria-label={t('PR 상태')}
        >
          {PR_STATE_OPTIONS.map((opt) => {
            const active = prState === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => onChangePrState(opt.value)}
                className={cn(
                  'h-[22px] cursor-pointer rounded-[3px] border-0 px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'bg-surface font-semibold text-ink-primary'
                    : 'bg-transparent text-ink-muted hover:text-ink-primary',
                )}
              >
                {t(opt.label)}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-pressed={prState === 'open' && hideDrafts}
          disabled={prState !== 'open'}
          onClick={onToggleHideDrafts}
          className={cn(
            'h-[28px] rounded-sm border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-1',
            prState !== 'open'
              ? 'cursor-not-allowed border-border-subtle bg-transparent text-ink-faint opacity-45'
              : hideDrafts
                ? 'cursor-pointer border-accent-border bg-accent-soft font-semibold text-ink-primary'
                : 'cursor-pointer border-border bg-transparent text-ink-muted hover:border-border-strong hover:text-ink-primary',
          )}
        >
          {t('Draft 제외')}
        </button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t('목록 새로고침')}
          title={t('새로고침')}
          disabled={refreshing}
          onClick={onRefresh}
        >
          <SyncIcon size={ICON_SIZE.xs} className={cn(refreshing && 'spin')} />
        </Button>
      </div>
    </header>
  );
}
