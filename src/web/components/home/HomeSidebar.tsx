import { GearIcon } from '@primer/octicons-react';
import { cn } from '../../lib/cn';
import { useLanguage } from '../../lib/i18n';
import { ICON_SIZE } from '../ui';
import { NAV_ITEMS, type HomeSection } from './homeUtils';

interface HomeSidebarProps {
  section: HomeSection;
  onSelectSection: (section: HomeSection) => void;
  onOpenSettings: () => void;
}

export function HomeSidebar({ section, onSelectSection, onOpenSettings }: HomeSidebarProps) {
  const { t } = useLanguage();

  return (
    <aside
      className="sticky top-0 flex h-screen w-rail shrink-0 flex-col border-r border-border-subtle bg-rail max-[960px]:static max-[960px]:h-auto max-[960px]:w-full max-[960px]:border-r-0 max-[960px]:border-b"
      aria-label={t('PR 홈')}
    >
      <div className="px-4 pt-4 pb-3">
        <div className="flex min-h-[26px] items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold tracking-[-0.01em] text-ink-primary">
            pr-chapter
          </span>
          <button
            type="button"
            className="hidden h-[28px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-sm border border-transparent bg-transparent px-2 text-sm font-medium text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary max-[960px]:inline-flex"
            title={t('저장소 · AI · 단축키 설정')}
            aria-label={t('설정')}
            onClick={onOpenSettings}
          >
            <GearIcon size={ICON_SIZE.xs} />
            <span>{t('설정')}</span>
          </button>
        </div>
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 px-3 py-1 max-[960px]:flex-row max-[960px]:flex-wrap max-[960px]:gap-1.5 max-[960px]:pb-3">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectSection(id)}
              className={cn(
                'flex h-[32px] w-full cursor-pointer items-center gap-2.5 rounded-sm border border-transparent px-2.5 text-left text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-[-1px] max-[960px]:w-auto',
                active
                  ? 'border-border-subtle bg-surface font-semibold text-ink-primary'
                  : 'bg-transparent text-ink-muted hover:bg-hover hover:text-ink-primary',
              )}
            >
              <Icon size={14} className="shrink-0" />
              <span className="truncate">{t(label)}</span>
            </button>
          );
        })}
      </nav>

      <div className="mt-auto border-t border-border-subtle p-2.5 max-[960px]:hidden">
        <button
          type="button"
          className="inline-flex h-[30px] w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-sm border border-transparent bg-transparent px-2 text-sm font-medium text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary"
          title={t('저장소 · AI · 단축키 설정')}
          onClick={onOpenSettings}
        >
          <GearIcon size={ICON_SIZE.xs} />
          <span>{t('설정')}</span>
        </button>
      </div>
    </aside>
  );
}
