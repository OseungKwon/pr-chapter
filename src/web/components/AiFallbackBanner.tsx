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
    <section className="ai-fallback-banner" aria-label={t('AI 분석 상태')}>
      <AlertIcon size={ICON_SIZE.md} className="ai-fallback-icon" aria-hidden="true" />
      <div className="ai-fallback-content">
        <div className="ai-fallback-summary" role="alert">
          <strong>{summarizeFallbackReason(reason, t)}</strong>
          <p>{t('변경 내역은 규칙 기반으로 분류했어요.')}</p>
        </div>
        <div className="ai-fallback-actions">
          <Button size="sm" variant="primary" onClick={onRetry}>
            <SyncIcon size={ICON_SIZE.xs} aria-hidden="true" />
            {t('재시도')}
          </Button>
          <Button size="sm" onClick={onChangeEngine}>{t('엔진 변경')}</Button>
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
        <pre id={detailsId} className="ai-fallback-detail" hidden={!detailsOpen}>
          {reason}
        </pre>
      </div>
      <Button size="sm" variant="ghost" iconOnly aria-label={t('경고 닫기')} onClick={() => setDismissed(true)}>
        <XIcon size={ICON_SIZE.sm} aria-hidden="true" />
      </Button>
    </section>
  );
}
