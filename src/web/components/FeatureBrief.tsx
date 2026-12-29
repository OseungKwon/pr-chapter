import { AlertTriangle, Info } from 'lucide-react';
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
  const layerCounts = new Map<HunkLayer, number>();
  for (const h of logicHunks) {
    layerCounts.set(h.layer, (layerCounts.get(h.layer) ?? 0) + 1);
  }
  const presentLayers = FLOW_ORDER.filter((l) => (layerCounts.get(l) ?? 0) > 0);

  return (
    <section className="brief-card" aria-label="기능 요약">
      <div className="brief-head">
        <h1 className="brief-title">{group.title}</h1>
        <div className="brief-counts">
          {group.kind === 'noise' ? (
            <span>노이즈 {group.noiseHunkIds.length}개</span>
          ) : (
            <span>
              로직 {logicHunks.length}
              {testCount > 0 ? ` · 테스트 ${testCount} 접힘` : ''}
            </span>
          )}
        </div>
      </div>

      {group.summary && <p className="brief-summary">{group.summary}</p>}

      {group.riskSignals && group.riskSignals.length > 0 && (
        <div className="risk-meta-line" aria-label="정적 주의 신호">
          {group.riskSignals.map((sig, idx) => (
            <span key={sig.id} className="risk-meta-item">
              {idx > 0 && (
                <span className="risk-meta-sep" aria-hidden="true">
                  ·
                </span>
              )}
              <button
                type="button"
                className={`risk-link tone-${sig.tone}`}
                title="클릭하면 관련 변경 블록으로 이동합니다"
                onClick={() => {
                  const targetId = sig.hunkIds[0];
                  if (targetId) {
                    document.getElementById(targetId)?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }
                }}
              >
                {sig.tone === 'warn' ? (
                  <AlertTriangle size={11} strokeWidth={2} />
                ) : (
                  <Info size={11} strokeWidth={2} />
                )}
                <span>{sig.label}</span>
              </button>
            </span>
          ))}
        </div>
      )}

      {group.kind === 'feature' && (presentLayers.length > 0 || testCount > 0) && (
        <div className="flow-strip" role="group" aria-label="변경 계층 필터">
          <button
            type="button"
            className="flow-tab"
            aria-pressed={selectedLayer === 'all'}
            onClick={() => onSelectLayer('all')}
          >
            전체 <span className="flow-tab-num">{logicHunks.length}</span>
          </button>

          {presentLayers.map((layer) => (
            <button
              key={layer}
              type="button"
              className="flow-tab"
              aria-pressed={selectedLayer === layer}
              onClick={() => onSelectLayer(selectedLayer === layer ? 'all' : layer)}
            >
              {LAYER_LABELS[layer]} <span className="flow-tab-num">{layerCounts.get(layer)}</span>
            </button>
          ))}

          {testCount > 0 && (
            <button type="button" className="flow-tab flow-tab-test" onClick={onJumpToTests}>
              테스트 접힘 <span className="flow-tab-num">{testCount}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
