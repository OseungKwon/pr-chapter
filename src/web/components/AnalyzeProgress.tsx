import { useEffect, useState } from 'react';
import { useLanguage } from '../lib/i18n';
import {
  ChecklistIcon,
  ClockIcon,
  CpuIcon,
  DatabaseIcon,
  FileDiffIcon,
  GitBranchIcon,
  HourglassIcon,
  ListUnorderedIcon,
  TerminalIcon,
} from '@primer/octicons-react';
import type { AiBlockProgress, AnalyzeStageId } from '../../shared/types';

const STAGES = {
  fetch: { label: '변경 내역', title: '변경 내역을 불러오고 있어요', icon: FileDiffIcon },
  parse: { label: '코드 연결', title: '바뀐 코드가 어디에 연결되는지 살펴봐요', icon: GitBranchIcon },
  cache: { label: '이전 분석', title: '같은 변경 내역을 분석한 적이 있는지 확인해요', icon: DatabaseIcon },
  ai: { label: 'AI 분석', title: 'AI에 변경 내역을 보내고 응답을 기다려요', icon: CpuIcon },
  validate: { label: '결과 정리', title: '변경 사항을 리뷰에 담고 있어요', icon: ChecklistIcon },
} satisfies Record<AnalyzeStageId, { label: string; title: string; icon: typeof FileDiffIcon }>;

const AI_WAITING_CUES = [
  { title: '아직 첫 출력이 도착하지 않았어요', icon: HourglassIcon },
  { title: 'AI 도구가 출력을 보내길 기다리고 있어요', icon: ClockIcon },
];

const AI_OUTPUT_CUES = [
  { title: 'AI 도구의 출력이 도착했어요', icon: TerminalIcon },
  { title: '지금까지 받은 출력은 로그에서 볼 수 있어요', icon: ListUnorderedIcon },
  { title: 'AI 분석 결과를 기다리고 있어요', icon: ClockIcon },
];

const AI_CUE_INTERVAL_MS = 7000;

export interface AnalyzeProgressState {
  targetLabel: string;
  mode: 'switch' | 'reanalyze';
  stage: AnalyzeStageId;
  completedStages: AnalyzeStageId[];
  startedAt: number;
  stageStartedAt: number;
  firstOutputAt?: number;
  aiBlocks?: AiBlockProgress;
  label?: { message: string; values?: Array<string | number> };
  detail?: { message: string; values?: Array<string | number> };
  receivedBytes: number;
  logs: string[];
}

export function AnalyzeProgress({
  progress,
  onCancel,
}: {
  progress: AnalyzeProgressState;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const {
    targetLabel, mode, stage, completedStages, startedAt, stageStartedAt,
    firstOutputAt, aiBlocks, label, detail, receivedBytes, logs,
  } = progress;
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const presentation = STAGES[stage];
  const hasAiOutput = stage === 'ai' && receivedBytes > 0;
  const stageElapsed = Math.max(0, now - stageStartedAt);
  let { title, icon: Icon } = presentation;
  let announcement = title;
  if (hasAiOutput) {
    const outputElapsed = Math.max(0, now - (firstOutputAt ?? stageStartedAt));
    const cueIndex = Math.floor(outputElapsed / AI_CUE_INTERVAL_MS) % AI_OUTPUT_CUES.length;
    ({ title, icon: Icon } = AI_OUTPUT_CUES[cueIndex]);
    announcement = AI_OUTPUT_CUES[0].title;
  } else if (stage === 'ai' && stageElapsed >= 8000) {
    const cueIndex = Math.floor((stageElapsed - 8000) / AI_CUE_INTERVAL_MS) % AI_WAITING_CUES.length;
    ({ title, icon: Icon } = AI_WAITING_CUES[cueIndex]);
    announcement = AI_WAITING_CUES[0].title;
  } else if (stage === 'cache' && detail) {
    title = '이전에 분석한 결과를 불러오고 있어요';
    announcement = title;
  }

  const stageLabel = label && t(label.message, ...(label.values ?? []));
  let stageDetail = detail && t(detail.message, ...(detail.values ?? []));
  if (stage === 'validate') {
    stageDetail = stageLabel;
  } else if (stage === 'ai') {
    stageDetail = hasAiOutput ? undefined : [stageLabel, stageDetail].filter(Boolean).join(' · ');
  } else if (stage === 'cache') {
    stageDetail = undefined;
  }
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const outputSize = receivedBytes < 1024
    ? `${receivedBytes} B`
    : `${(receivedBytes / 1024).toFixed(1)} KB`;

  return (
    <section className={`analyzing-stage is-${mode}`} aria-label={t('분석 진행')}>
      <div className="analyzing-stage-head">
        <span className="analyzing-stage-mark" key={title} aria-hidden="true">
          <Icon size={22} />
        </span>
        <div className="analyzing-stage-copy">
          <p className="analyzing-stage-target">{targetLabel}</p>
          <h2 className="analyzing-stage-title">{t(title)}</h2>
          <span className="sr-only" role="status">{t(announcement)}</span>
          {stageDetail && <p className="analyzing-stage-sub">{stageDetail}</p>}
        </div>
        <div className="analyzing-stage-actions">
          <span className="analyzing-stage-time">{t('경과 {0}초', elapsed)}</span>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t('분석 취소')}
          </button>
        </div>
      </div>

      {stage === 'ai' && aiBlocks && (
        <div className="analyzing-block-progress">
          <span>
            {t('AI 배정 수신 {0}/{1}개 · {2}%', aiBlocks.received, aiBlocks.total,
              Math.floor(100 * aiBlocks.received / aiBlocks.total))}
          </span>
          <progress aria-label={t('AI 배정 수신 블록')} max={aiBlocks.total} value={aiBlocks.received} />
        </div>
      )}

      {completedStages.length > 0 && (
        <ol className="analyzing-steps" aria-label={t('분석 진행 단계')}>
          {[...completedStages, stage].map((id) => (
            <li key={id} className="analyzing-step" aria-current={id === stage ? 'step' : undefined}>
              {t(STAGES[id].label)}
            </li>
          ))}
        </ol>
      )}

      {(receivedBytes > 0 || logs.length > 0) && (
        <details className="analyzing-log-wrap">
          <summary>{t('실시간 로그')}{' '}<span>{outputSize}</span></summary>
          <pre className="analyzing-log-box" tabIndex={0}>
            {logs.join('\n') || t('표시할 로그가 아직 없어요.')}
          </pre>
        </details>
      )}
    </section>
  );
}
