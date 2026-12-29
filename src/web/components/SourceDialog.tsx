import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import type { ReviewSession } from '../../shared/types';
import { CustomSelect } from './CustomSelect';

interface SourceDialogProps {
  open: boolean;
  session: ReviewSession;
  onClose: () => void;
  onApply: (payload: {
    source: 'current' | 'pr' | 'git' | 'demo';
    prRef?: string;
    base?: string;
    engine: 'auto' | 'claude' | 'gemini' | 'codex' | 'none';
    noCache: boolean;
  }) => Promise<void>;
}

export function SourceDialog({ open, session, onClose, onApply }: SourceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [source, setSource] = useState<'current' | 'pr' | 'git' | 'demo'>('current');
  const [prRef, setPrRef] = useState('');
  const [base, setBase] = useState('');
  const [engine, setEngine] = useState<'auto' | 'claude' | 'gemini' | 'codex' | 'none'>('auto');
  const [noCache, setNoCache] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setError(null);
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onApply({ source, prRef, base, engine, noCache });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '요청을 처리하지 못했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const has = (bin: 'claude' | 'gemini' | 'codex') => session.availableCliEngines.includes(bin);

  return (
    <dialog
      ref={dialogRef}
      className="source-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <form className="dialog-inner" onSubmit={handleSubmit}>
        <div className="dialog-head">
          <h2 className="dialog-title">PR 소스 및 로컬 AI CLI 설정</h2>
          <button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}>
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="field">
          <label htmlFor="pr-source-select">변경 내역 소스</label>
          <CustomSelect
            id="pr-source-select"
            value={source}
            onChange={setSource}
            options={[
              { value: 'current', label: '현재 열린 변경 내역 다시 분류' },
              { value: 'git', label: '현재 저장소 로컬 git diff 불러오기' },
              { value: 'pr', label: 'GitHub PR 번호 또는 URL (gh CLI)' },
              { value: 'demo', label: '샘플 데모 PR로 전환' },
            ]}
          />
        </div>

        {source === 'pr' && (
          <div className="field">
            <label htmlFor="pr-ref-input">PR 번호 또는 URL</label>
            <input
              id="pr-ref-input"
              type="text"
              placeholder="예: 418 또는 https://github.com/org/repo/pull/418"
              value={prRef}
              onChange={(e) => setPrRef(e.target.value)}
              required
            />
          </div>
        )}

        {source === 'git' && (
          <div className="field">
            <label htmlFor="git-base-input">기준 브랜치 (비우면 자동 감지)</label>
            <input
              id="git-base-input"
              type="text"
              placeholder="예: main 또는 origin/main"
              value={base}
              onChange={(e) => setBase(e.target.value)}
            />
          </div>
        )}

        {source !== 'demo' && (
          <>
            <div className="field">
              <label htmlFor="ai-engine-select">로컬 AI CLI 엔진</label>
              <CustomSelect
                id="ai-engine-select"
                value={engine}
                onChange={setEngine}
                options={[
                  {
                    value: 'auto',
                    label: `자동 선택 (${session.availableCliEngines.join(', ') || '규칙 기반'})`,
                  },
                  {
                    value: 'claude',
                    label: has('claude') ? 'Claude CLI' : 'Claude CLI (미설치)',
                    disabled: !has('claude'),
                  },
                  {
                    value: 'gemini',
                    label: has('gemini') ? 'Gemini CLI' : 'Gemini CLI (미설치)',
                    disabled: !has('gemini'),
                  },
                  {
                    value: 'codex',
                    label: has('codex') ? 'Codex CLI' : 'Codex CLI (미설치)',
                    disabled: !has('codex'),
                  },
                  {
                    value: 'none',
                    label: '규칙 기반 로컬 분류만 사용 (AI 호출 안 함)',
                  },
                ]}
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={noCache}
                onChange={(e) => setNoCache(e.target.checked)}
              />
              <span>로컬 분석 캐시 무시하고 다시 분석</span>
            </label>
          </>
        )}

        {error && <div className="error-banner">{error}</div>}

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={submitting}>
            취소
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <RefreshCw size={13} strokeWidth={2} />
            <span>{submitting ? '분석 중...' : '적용'}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
