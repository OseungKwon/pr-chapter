import { useLanguage } from '../lib/i18n';
import { FoldIcon, UnfoldIcon } from '@primer/octicons-react';
import type { DiffHunk, FeatureGroup, HunkLayer } from '../../shared/types';
import { cn } from './ui';

interface FeatureBriefProps {
  group: FeatureGroup;
  logicHunks: DiffHunk[];
  testCount: number;
  selectedLayer: HunkLayer | 'all';
  onSelectLayer: (layer: HunkLayer | 'all') => void;
  onJumpToTests: () => void;
  allCollapsed?: boolean;
  onToggleCollapseAll?: () => void;
}

const LAYER_LABELS: Record<HunkLayer, string> = {
  config: '설정',
  types: '타입',
  logic: '핵심 로직',
  caller: '사용처',
  test: '테스트',
  noise: '노이즈',
};

const FLOW_ORDER: HunkLayer[] = ['config', 'types', 'logic', 'caller'];

const FLOW_TAB_CLASS =
  'relative inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent px-0.5 pb-2.5 text-sm font-medium text-ink-muted transition-colors duration-120 hover:text-ink-primary aria-pressed:font-semibold aria-pressed:text-ink-primary aria-pressed:after:absolute aria-pressed:after:inset-x-0 aria-pressed:after:-bottom-px aria-pressed:after:h-0.5 aria-pressed:after:rounded-t-[2px] aria-pressed:after:bg-accent aria-pressed:after:content-[""]';

export function FeatureBrief({
  group,
  logicHunks,
  testCount,
  selectedLayer,
  onSelectLayer,
  onJumpToTests,
  allCollapsed = false,
  onToggleCollapseAll,
}: FeatureBriefProps) {
  const { t } = useLanguage();
  const layerCounts = new Map<HunkLayer, number>();
  for (const h of logicHunks) {
    layerCounts.set(h.layer, (layerCounts.get(h.layer) ?? 0) + 1);
  }
  const presentLayers = FLOW_ORDER.filter((l) => (layerCounts.get(l) ?? 0) > 0);

  return (
    <section className="px-0.5 pb-2" aria-label={t('기능 요약')}>
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="m-0 min-w-0 text-xl font-bold leading-[1.3] tracking-[-0.02em] text-ink-primary [overflow-wrap:anywhere]">
          {group.title}
        </h1>
      </div>

      {group.summary && (
        <p className="mt-2 break-keep text-base leading-[1.62] text-ink-body [overflow-wrap:break-word]">
          {group.summary}
        </p>
      )}

      {group.kind === 'feature' && (presentLayers.length > 0 || testCount > 0) && (
        <div
          className="mt-4 flex flex-wrap items-center gap-4 border-b border-border-subtle"
          role="group"
          aria-label={t('변경 계층 필터')}
        >
          <button
            type="button"
            className={FLOW_TAB_CLASS}
            aria-pressed={selectedLayer === 'all'}
            onClick={() => onSelectLayer('all')}
          >
            {t('전체')}{' '}
            <span
              className={cn(
                'font-mono text-xs',
                selectedLayer === 'all' ? 'text-accent' : 'text-ink-muted',
              )}
            >
              {logicHunks.length}
            </span>
          </button>

          {presentLayers.map((layer) => {
            const active = selectedLayer === layer;
            return (
              <button
                key={layer}
                type="button"
                className={FLOW_TAB_CLASS}
                aria-pressed={active}
                onClick={() => onSelectLayer(active ? 'all' : layer)}
              >
                {t(LAYER_LABELS[layer])}{' '}
                <span className={cn('font-mono text-xs', active ? 'text-accent' : 'text-ink-muted')}>
                  {layerCounts.get(layer)}
                </span>
              </button>
            );
          })}

          {testCount > 0 && (
            <>
              <span className="mb-2.5 h-3 w-px bg-border" aria-hidden="true" />
              <button
                type="button"
                className={cn(FLOW_TAB_CLASS, 'text-success hover:text-success')}
                onClick={onJumpToTests}
              >
                {t('테스트 접힘')} <span className="font-mono text-xs text-ink-muted">{testCount}</span>
              </button>
            </>
          )}

          {onToggleCollapseAll && logicHunks.length > 0 && (
            <button
              type="button"
              onClick={onToggleCollapseAll}
              className="ml-auto mb-2 inline-flex cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-accent-border"
            >
              {allCollapsed ? <UnfoldIcon size={12} /> : <FoldIcon size={12} />}
              <span>{allCollapsed ? t('모두 펼치기') : t('모두 접기')}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
