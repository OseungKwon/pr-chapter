import {
  ChecklistIcon,
  CpuIcon,
  DatabaseIcon,
  FileDiffIcon,
  GitBranchIcon,
  TerminalIcon,
} from '@primer/octicons-react';
import type { AnalyzeStageId } from '../../shared/types';

const STAGES = {
  fetch: { label: '변경 내역', title: '변경 내역을 불러오고 있어요', icon: FileDiffIcon },
  parse: { label: '코드 연결', title: '바뀐 코드가 어디에 연결되는지 살펴봐요', icon: GitBranchIcon },
  cache: { label: '이전 분석', title: '같은 변경 내역을 분석한 적이 있는지 확인해요', icon: DatabaseIcon },
  ai: { label: 'AI 분석', title: 'AI에 변경 내역을 보내고 응답을 기다려요', icon: CpuIcon },
  validate: { label: '결과 정리', title: '변경 사항을 리뷰에 담고 있어요', icon: ChecklistIcon },
} satisfies Record<AnalyzeStageId, { label: string; title: string; icon: typeof FileDiffIcon }>;

export interface AnalyzeProgressState {
  targetLabel: string;
  mode: 'switch' | 'reanalyze';
  stage: AnalyzeStageId;
  completedStages: AnalyzeStageId[];
  startedAt: number;
  stageStartedAt: number;
  label?: string;
  detail?: string;
  receivedBytes: number;
  logs: string[];
}

export function AnalyzeProgress({ progress, now }: { progress: AnalyzeProgressState; now: number }) {
  const {
    targetLabel, mode, stage, completedStages, startedAt, stageStartedAt,
    label, detail, receivedBytes, logs,
  } = progress;
  const presentation = STAGES[stage];
  const hasAiOutput = stage === 'ai' && receivedBytes > 0;
  const Icon = hasAiOutput ? TerminalIcon : presentation.icon;
  let title = presentation.title;
  if (hasAiOutput) {
    title = 'AI 도구에서 출력이 들어오고 있어요';
  } else if (stage === 'ai' && now - stageStartedAt >= 8000) {
    title = '아직 첫 출력이 도착하지 않았어요';
  } else if (stage === 'cache' && detail) {
    title = '이전에 분석한 결과를 불러오고 있어요';
  }

  let stageDetail = detail;
  if (stage === 'validate') {
    stageDetail = label;
  } else if (stage === 'ai') {
    stageDetail = hasAiOutput ? undefined : [label, detail].filter(Boolean).join(' · ');
  } else if (stage === 'cache') {
    stageDetail = undefined;
  }
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const outputSize = receivedBytes < 1024
    ? `${receivedBytes} B`
    : `${(receivedBytes / 1024).toFixed(1)} KB`;

  return (
    <section className={`analyzing-stage is-${mode}`} aria-label="분석 진행">
      <div className="analyzing-stage-head">
        <span className="analyzing-stage-mark" key={`${stage}-${hasAiOutput}`} aria-hidden="true">
          <Icon size={22} />
        </span>
        <div className="analyzing-stage-copy">
          <p className="analyzing-stage-target">{targetLabel}</p>
          <div role="status">
            <h2 className="analyzing-stage-title">{title}</h2>
          </div>
          {stageDetail && <p className="analyzing-stage-sub">{stageDetail}</p>}
        </div>
        <span className="analyzing-stage-time">경과 {elapsed}초</span>
      </div>

      {completedStages.length > 0 && (
        <ol className="analyzing-steps" aria-label="분석 진행 단계">
          {[...completedStages, stage].map((id) => (
            <li key={id} className="analyzing-step" aria-current={id === stage ? 'step' : undefined}>
              {STAGES[id].label}
            </li>
          ))}
        </ol>
      )}

      {(receivedBytes > 0 || logs.length > 0) && (
        <details className="analyzing-log-wrap">
          <summary>실시간 로그 <span>{outputSize}</span></summary>
          <pre className="analyzing-log-box" tabIndex={0}>
            {logs.join('\n') || '표시할 로그가 아직 없어요.'}
          </pre>
        </details>
      )}
    </section>
  );
}
