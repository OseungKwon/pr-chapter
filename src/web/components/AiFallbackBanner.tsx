import { useId, useState } from 'react';
import { AlertIcon, SyncIcon, XIcon } from '@primer/octicons-react';
import { useLanguage, type Translate } from '../lib/i18n';
import { Button, ICON_SIZE } from './ui';

function summarizeFallbackReason(reason: string, t: Translate): string {
  const engineNames: Record<string, string> = {
    agy: 'Antigravity',
    claude: 'Claude',
    codex: 'Codex',
    gemini: 'Gemini',
  };
  const engineId = reason.match(/^\s*(agy|claude|codex|gemini)\b/i)?.[1]?.toLowerCase();
  if (!engineId) return t('AI 분석에 실패했어요');
  const engine = engineNames[engineId];
  if (reason.includes('서버 실행 환경에서 찾을 수 없어')) {
    return t('{0} CLI를 찾을 수 없어요', engine);
  }
  if (/oauth|authenticate|login/i.test(reason)) return t('{0} 인증을 확인해 주세요', engine);
  if (/시간 초과|timed out|timeout/i.test(reason)) return t('{0} 응답 시간이 초과되었어요', engine);
  if (/json|parse/i.test(reason)) return t('{0} 응답 형식을 읽지 못했어요', engine);
  return t('{0} 분석에 실패했어요', engine);
}

export function AiFallbackBanner({
  reason,
  onRetry,
  onChangeEngine,
}: {
  reason: string;
  onRetry: () => void;
  onChangeEngine: () => void;
}) {
  const { t } = useLanguage();
  const detailsId = useId();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <section
      className="sticky top-topbar z-[15] grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border-subtle bg-subtle px-[clamp(12px,2.5vw,32px)] py-2 text-ink-primary"
      aria-label={t('AI 분석 상태')}
    >
      <AlertIcon size={ICON_SIZE.md} className="shrink-0 text-warn" aria-hidden="true" />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_230px] text-sm leading-[1.4]" role="alert">
          <strong>{summarizeFallbackReason(reason, t)}</strong>
          <p className="mt-0.5 text-xs text-ink-body">{t('변경 내역은 규칙 기반으로 분류했어요.')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <SyncIcon size={ICON_SIZE.xs} aria-hidden="true" />
            {t('재시도')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-controls={detailsId}
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {detailsOpen ? t('오류 상세 접기') : t('오류 상세')}
          </Button>
        </div>
        <div
          id={detailsId}
          hidden={!detailsOpen}
          className="m-0 max-h-[26vh] min-w-0 basis-full overflow-auto whitespace-pre-wrap break-words rounded-sm border border-border bg-canvas p-2 font-mono text-xs leading-[1.45] text-ink-body [overflow-wrap:anywhere]"
        >
          <pre className="m-0 whitespace-pre-wrap break-words font-mono text-xs">{reason}</pre>
          <div className="mt-2 flex justify-end">
            <Button size="sm" variant="secondary" onClick={onChangeEngine}>
              {t('엔진 변경')}
            </Button>
          </div>
        </div>
      </div>
      <Button size="sm" variant="ghost" iconOnly aria-label={t('경고 닫기')} onClick={() => setDismissed(true)}>
        <XIcon size={ICON_SIZE.sm} aria-hidden="true" />
      </Button>
    </section>
  );
}
