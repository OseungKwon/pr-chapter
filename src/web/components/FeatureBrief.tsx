import { useLanguage } from '../lib/i18n';
import type { DiffHunk, FeatureGroup, HunkLayer } from '../../shared/types';

interface FeatureBriefProps {
  group: FeatureGroup;
  logicHunks: DiffHunk[];
  testCount: number;
  selectedLayer: HunkLayer | 'all';
  onSelectLayer: (layer: HunkLayer | 'all') => void;
  onJumpToTests: () => void;
}

const LAYER_LABELS: Record<HunkLayer, string> = {
  config: '설정',
  types: '타입',
  logic: '핵심 로직',
  caller: '호출부',
  test: '테스트',
  noise: '노이즈',
};

const FLOW_ORDER: HunkLayer[] = ['config', 'types', 'logic', 'caller'];

export function FeatureBrief({
  group,
  logicHunks,
  testCount,
  selectedLayer,
  onSelectLayer,
  onJumpToTests,
}: FeatureBriefProps) {
  const { t } = useLanguage();
  const layerCounts = new Map<HunkLayer, number>();
  for (const h of logicHunks) {
    layerCounts.set(h.layer, (layerCounts.get(h.layer) ?? 0) + 1);
  }
  const presentLayers = FLOW_ORDER.filter((l) => (layerCounts.get(l) ?? 0) > 0);

  return (
    <section className="brief-card" aria-label={t('기능 요약')}>
      <div className="brief-head">
        <h1 className="brief-title">{group.title}</h1>
        {group.kind === 'feature' && testCount === 0 && (
          <span className="brief-test-missing">{t('테스트 미포함')}</span>
        )}
      </div>

      {group.summary && <p className="brief-summary">{group.summary}</p>}

      {group.kind === 'feature' && (presentLayers.length > 0 || testCount > 0) && (
        <div className="flow-strip" role="group" aria-label={t('변경 계층 필터')}>
          <button
            type="button"
            className="flow-tab"
            aria-pressed={selectedLayer === 'all'}
            onClick={() => onSelectLayer('all')}
          >
            {t('전체')}{' '}<span className="flow-tab-num">{logicHunks.length}</span>
          </button>

          {presentLayers.map((layer) => (
            <button
              key={layer}
              type="button"
              className="flow-tab"
              aria-pressed={selectedLayer === layer}
              onClick={() => onSelectLayer(selectedLayer === layer ? 'all' : layer)}
            >
              {t(LAYER_LABELS[layer])} <span className="flow-tab-num">{layerCounts.get(layer)}</span>
            </button>
          ))}

          {testCount > 0 && (
            <>
              <span className="flow-tab-sep" aria-hidden="true" />
              <button type="button" className="flow-tab flow-tab-test" onClick={onJumpToTests}>
                {t('테스트 접힘')}{' '}<span className="flow-tab-num">{testCount}</span>
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
