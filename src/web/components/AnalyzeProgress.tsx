import { useEffect, useRef, useState } from 'react';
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
import { Button, cn } from './ui';

const STAGE_ORDER: AnalyzeStageId[] = ['fetch', 'parse', 'cache', 'ai', 'validate'];

const STAGE_PROGRESS_BASE: Record<AnalyzeStageId, number> = {
  fetch: 0,
  parse: 20,
  cache: 40,
  ai: 60,
  validate: 80,
};

const AI_PROGRESS_SPAN = 20; // 60% -> 80% driven by real aiBlocks ratio
const AI_WAIT_CAP = 16; // while waiting for first block, ease smoothly 60% -> 76%

const STAGES = {
  fetch: { label: '변경 내역', title: '변경 내역을 불러오고 있어요', icon: FileDiffIcon },
  parse: { label: '코드 연결', title: '바뀐 코드가 어디에 연결되는지 살펴봐요', icon: GitBranchIcon },
  cache: { label: '이전 분석', title: '같은 변경 내역을 분석한 적이 있는지 확인해요', icon: DatabaseIcon },
  ai: { label: 'AI 분석', title: '프롬프트를 전달하고 응답을 준비해요', icon: CpuIcon },
  validate: { label: '결과 정리', title: '변경 사항을 리뷰에 담고 있어요', icon: ChecklistIcon },
} satisfies Record<AnalyzeStageId, { label: string; title: string; icon: typeof FileDiffIcon }>;

const AI_WAITING_CUES = [
  { title: '기능별 챕터와 요약을 구성하고 있어요', icon: HourglassIcon },
  { title: '공유 파일의 변경 구간을 기능별로 배정하고 있어요', icon: ClockIcon },
];

const AI_OUTPUT_CUES = [
  { title: 'AI 도구의 출력이 도착했어요', icon: TerminalIcon },
  { title: '지금까지 받은 출력은 로그에서 볼 수 있어요', icon: ListUnorderedIcon },
  { title: 'AI 분석 결과를 기다리고 있어요', icon: ClockIcon },
];

const AI_CUE_INTERVAL_MS = 12000;

function computeTargetPercent(
  stage: AnalyzeStageId,
  stageElapsedMs: number,
  aiBlocks?: AiBlockProgress,
  completed?: boolean,
): number {
  if (completed) return 100;
  if (stage === 'ai') {
    if (aiBlocks && aiBlocks.total > 0) {
      const ratio = Math.min(1, Math.max(0, aiBlocks.received / aiBlocks.total));
      return STAGE_PROGRESS_BASE.ai + AI_PROGRESS_SPAN * ratio;
    }
    const elapsedSec = Math.max(0, stageElapsedMs / 1000);
    return STAGE_PROGRESS_BASE.ai + AI_WAIT_CAP * (1 - Math.exp(-elapsedSec / 18));
  }
  if (stage === 'validate') return 90;
  return STAGE_PROGRESS_BASE[stage];
}

export interface AnalyzeProgressState {
  targetLabel: string;
  mode: 'switch' | 'reanalyze';
  stage: AnalyzeStageId;
  completedStages: AnalyzeStageId[];
  completed?: boolean;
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
    targetLabel, mode, stage, completedStages, completed, startedAt, stageStartedAt,
    firstOutputAt, aiBlocks, label, detail, receivedBytes, logs,
  } = progress;
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 250);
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
  const rawTarget = computeTargetPercent(stage, stageElapsed, aiBlocks, completed);
  const maxTargetRef = useRef(0);
  if (rawTarget > maxTargetRef.current) {
    maxTargetRef.current = rawTarget;
  }
  const targetPercent = completed ? 100 : maxTargetRef.current;

  const [displayPercent, setDisplayPercent] = useState(() => targetPercent);
  const displayRef = useRef(targetPercent);
  useEffect(() => {
    let rafId = 0;
    const step = () => {
      const diff = targetPercent - displayRef.current;
      if (Math.abs(diff) < 0.25) {
        displayRef.current = targetPercent;
        setDisplayPercent(targetPercent);
        return;
      }
      displayRef.current += diff * (completed ? 0.35 : 0.14);
      setDisplayPercent(displayRef.current);
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [targetPercent, completed]);

  const roundedPercent = Math.min(100, Math.round(displayPercent));
  const completedSet = new Set(completedStages);
  const outputSize = receivedBytes < 1024
    ? `${receivedBytes} B`
    : `${(receivedBytes / 1024).toFixed(1)} KB`;

  return (
    <section
      className={cn(
        'mx-auto w-full max-w-reading rounded-lg border border-border-subtle bg-surface p-4',
        mode === 'switch' ? 'mb-5' : 'sticky top-[calc(var(--topbar-height)+8px)] z-[5] mb-4',
      )}
      aria-label={t('분석 진행')}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 max-[480px]:grid-cols-[auto_minmax(0,1fr)]">
        <span
          className="grid h-11 w-11 place-items-center rounded-md bg-accent-soft text-accent"
          aria-hidden="true"
        >
          <Icon size={22} />
        </span>
        <div className="min-w-0">
          <p className="m-0 text-xs text-ink-muted">{targetLabel}</p>
          <h2 className="mt-0.5 text-lg font-semibold leading-[1.4] text-ink-primary">
            {t(title)}
          </h2>
          <span className="sr-only" role="status">{t(announcement)}</span>
          <p className="mt-1 min-h-4 truncate text-xs text-ink-muted">{stageDetail ?? ''}</p>
        </div>
        <div className="flex items-center gap-2 max-[480px]:col-start-2 max-[480px]:justify-between">
          <span className="whitespace-nowrap font-mono text-xs text-ink-muted">
            {t('경과 {0}초', elapsed)}
          </span>
          <Button variant="ghost" onClick={onCancel}>
            {t('분석 취소')}
          </Button>
        </div>
      </div>

      <div className="mt-3 grid gap-1.5 font-mono text-xs text-ink-muted">
        <div className="flex min-h-4 items-center justify-between gap-2 tabular-nums">
          <span className="truncate">
            {stage === 'ai' && aiBlocks && aiBlocks.total > 0 && !completed
              ? t('AI가 배정한 변경 구간 {0}/{1}개 · {2}%', aiBlocks.received, aiBlocks.total,
                Math.floor(100 * aiBlocks.received / aiBlocks.total))
              : `${roundedPercent}%`}
          </span>
        </div>
        <progress
          aria-label={t('분석 진행')}
          max={100}
          value={displayPercent}
          className="h-1.5 w-full appearance-none overflow-hidden rounded-full border-0 bg-subtle [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-subtle [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent"
        />
      </div>

      <ol
        className="mt-3 flex list-none flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border-subtle pt-2.5"
        aria-label={t('분석 진행 단계')}
      >
        {STAGE_ORDER.map((id, idx, arr) => {
          const isLast = idx === arr.length - 1;
          const currentIdx = STAGE_ORDER.indexOf(stage);
          const current = id === stage;
          const done = !current && (completedSet.has(id) || idx < currentIdx);
          return (
            <li
              key={id}
              aria-current={current ? 'step' : undefined}
              className={cn(
                'inline-flex items-center gap-3 text-xs transition-colors',
                current
                  ? 'font-semibold text-accent'
                  : done
                    ? 'font-normal text-ink-body'
                    : 'font-normal text-ink-faint opacity-60',
                !isLast && 'after:h-[5px] after:w-[5px] after:rotate-[-45deg] after:border-b after:border-r after:border-current after:content-[""]',
              )}
            >
              {t(STAGES[id].label)}
            </li>
          );
        })}
      </ol>

      {(receivedBytes > 0 || logs.length > 0) && (
        <details className="mt-2.5 text-xs text-ink-muted">
          <summary className="w-fit cursor-pointer py-[3px]">
            {t('실시간 로그')}{' '}
            <span className="ms-1 whitespace-nowrap font-mono">{outputSize}</span>
          </summary>
          <pre
            className="mt-1.5 max-h-[min(180px,25vh)] w-full overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border-subtle bg-subtle px-3 py-2.5 text-left font-mono text-xs leading-[1.5] text-ink-muted"
            tabIndex={0}
          >
            {logs.join('\n') || t('표시할 로그가 아직 없어요.')}
          </pre>
        </details>
      )}
    </section>
  );
}
