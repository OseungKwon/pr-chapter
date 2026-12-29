import type { ReviewSession } from '../../shared/types';
import { useLanguage } from '../lib/i18n';
import { Button, Callout } from './ui';

interface PrHeadUpdate {
  sha: string;
  latestMessage?: string;
}

interface WorkspaceBannersProps {
  session: ReviewSession;
  prUpdate: PrHeadUpdate | null;
  refreshBlocked: boolean;
  deltaOnly: boolean;
  deltaCount: number;
  cancelledTarget: string | null;
  analyzeError: { message: string; target?: string } | null;
  onRefreshLatest: () => void;
  onDismissUpdate: () => void;
  onShowAllDelta: () => void;
  onMarkDeltaSeen: () => void;
  onDismissCancelled: () => void;
  onRetryAnalysis: () => void;
  onDismissError: () => void;
}

const LINK_BTN_MUTED =
  'ml-auto inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-medium text-ink-muted hover:underline hover:underline-offset-2';

const LINK_BTN_ACCENT =
  'inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-accent hover:underline hover:underline-offset-2';

export function WorkspaceBanners({
  session,
  prUpdate,
  refreshBlocked,
  deltaOnly,
  deltaCount,
  cancelledTarget,
  analyzeError,
  onRefreshLatest,
  onDismissUpdate,
  onShowAllDelta,
  onMarkDeltaSeen,
  onDismissCancelled,
  onRetryAnalysis,
  onDismissError,
}: WorkspaceBannersProps) {
  const { t } = useLanguage();

  return (
    <>
      {prUpdate && session.meta.prUrl && (
        <div className="grid animate-[pr-update-enter_380ms_cubic-bezier(0.22,1,0.36,1)_both] grid-rows-[1fr] motion-reduce:duration-[1ms]">
          <div className="min-h-0 overflow-hidden">
            <div className="sticky top-[calc(var(--topbar-height)+8px)] z-[5] flex animate-[pr-update-inner-enter_380ms_cubic-bezier(0.22,1,0.36,1)_both] flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink-primary motion-reduce:duration-[1ms]">
              <span role="status" className="me-auto min-w-0 truncate font-semibold">
                {t('새 커밋이 올라왔어요')}
                {prUpdate.latestMessage && (
                  <span className="ml-2 font-mono text-xs text-ink-muted">
                    {prUpdate.sha.slice(0, 7)} {prUpdate.latestMessage}
                  </span>
                )}
              </span>
              <Button variant="primary" onClick={onRefreshLatest}>
                {t('다시 분석')}
              </Button>
              <Button variant="ghost" onClick={onDismissUpdate}>
                {t('나중에')}
              </Button>
              {refreshBlocked && (
                <span className="basis-full text-ink-body" role="status">
                  {t('코멘트를 먼저 마무리해 주세요.')}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {deltaOnly && deltaCount > 0 && (
        <Callout
          variant="success"
          className="flex flex-wrap items-center justify-between gap-2 border border-border px-3 py-2 text-ink-body"
          role="status"
        >
          <span>
            {t('이전 확인 이후 새로 바뀐 블록 {0}만 보고 있어요.', t('{0}개', deltaCount))}
          </span>
          <div className="inline-flex shrink-0 items-center gap-3">
            <button type="button" className={LINK_BTN_MUTED} onClick={onShowAllDelta}>
              {t('전체 보기')}
            </button>
            <button
              type="button"
              className={LINK_BTN_ACCENT}
              onClick={onMarkDeltaSeen}
              title={t('지금 상태를 기준으로 저장해서 다음 새 커밋만 다시 보여줘요')}
            >
              {t('모두 확인함')}
            </button>
          </div>
        </Callout>
      )}

      {cancelledTarget && (
        <div className="flex items-center gap-2 text-sm text-ink-body">
          <span role="status">{t('{0} 분석을 취소했어요.', cancelledTarget)}</span>
          <button type="button" className={LINK_BTN_MUTED} onClick={onDismissCancelled}>
            {t('닫기')}
          </button>
        </div>
      )}

      {analyzeError && (
        <Callout
          variant="danger"
          className="flex items-center justify-between gap-3"
          role="alert"
        >
          <span>
            {analyzeError.target
              ? t('{0} 분석 실패. {1}', analyzeError.target, t(analyzeError.message))
              : t(analyzeError.message)}
          </span>
          <div className="inline-flex shrink-0 items-center gap-3">
            <button type="button" className={LINK_BTN_ACCENT} onClick={onRetryAnalysis}>
              {t('재시도')}
            </button>
            <button type="button" className={LINK_BTN_MUTED} onClick={onDismissError}>
              {t('닫기')}
            </button>
          </div>
        </Callout>
      )}
    </>
  );
}
