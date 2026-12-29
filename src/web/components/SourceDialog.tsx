import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import type { PrListItem, ReviewSession } from '../../shared/types';
import { CustomSelect } from './CustomSelect';

interface SourceDialogProps {
  open: boolean;
  session: ReviewSession;
  onClose: () => void;
  onApply: (payload: {
    source: 'current' | 'pr' | 'git' | 'demo';
    prRef?: string;
    base?: string;
    engine: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
    noCache: boolean;
  }) => Promise<void>;
}

export function SourceDialog({ open, session, onClose, onApply }: SourceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [source, setSource] = useState<'current' | 'pr' | 'git' | 'demo'>('pr');
  const [prRef, setPrRef] = useState('');
  const [base, setBase] = useState('');
  const [engine, setEngine] = useState<'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none'>('auto');
  const [noCache, setNoCache] = useState(false);
  const [submitting] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [prFilter, setPrFilter] = useState<'all' | 'review-requested'>('review-requested');
  const [prList, setPrList] = useState<PrListItem[]>([]);
  const [prListLoading, setPrListLoading] = useState(false);
  const [prListError, setPrListError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || source !== 'pr') return;
    let active = true;
    setPrListLoading(true);
    setPrListError(null);
    fetch(`/api/prs?filter=${prFilter}`)
      .then(async (res) => {
        const data = (await res.json()) as { prs?: PrListItem[]; error?: string };
        if (!res.ok) throw new Error(data.error ?? 'PR 목록을 불러오지 못했습니다.');
        return data.prs ?? [];
      })
      .then((list) => {
        if (active) setPrList(list);
      })
      .catch((err) => {
        if (active) {
          setPrList([]);
          setPrListError(err instanceof Error ? err.message : 'PR 목록 조회 실패');
        }
      })
      .finally(() => {
        if (active) setPrListLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, source, prFilter]);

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

  useEffect(() => {
    if (!submitting) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [submitting]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload = { source, prRef, base, engine, noCache };
    onClose();
    void onApply(payload);
  };

  const has = (bin: 'agy' | 'claude' | 'gemini' | 'codex') =>
    session.availableCliEngines.includes(bin);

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
              placeholder="예: 418 또는 아래 목록에서 선택"
              value={prRef}
              onChange={(e) => setPrRef(e.target.value)}
              required
            />

            <div className="pr-picker">
              <div className="pr-picker-tabs">
                <button
                  type="button"
                  className={`pr-picker-tab${prFilter === 'review-requested' ? ' active' : ''}`}
                  onClick={() => setPrFilter('review-requested')}
                >
                  리뷰 요청됨
                </button>
                <button
                  type="button"
                  className={`pr-picker-tab${prFilter === 'all' ? ' active' : ''}`}
                  onClick={() => setPrFilter('all')}
                >
                  전체 열린 PR
                </button>
              </div>
              {prListLoading ? (
                <div className="pr-picker-note">목록 불러오는 중...</div>
              ) : prListError ? (
                <div className="pr-picker-note">{prListError}</div>
              ) : prList.length === 0 ? (
                <div className="pr-picker-note">해당 조건의 열린 PR이 없습니다.</div>
              ) : (
                <ul className="pr-picker-list">
                  {prList.map((item) => (
                    <li key={item.number}>
                      <button
                        type="button"
                        className={`pr-picker-item${prRef === String(item.number) ? ' active' : ''}`}
                        onClick={() => setPrRef(String(item.number))}
                      >
                        <span className="pr-picker-title">
                          #{item.number} {item.title}
                        </span>
                        <span className="pr-picker-meta">
                          {item.author} · {item.headRefName}
                          {item.isDraft ? ' · Draft' : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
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
                    value: 'agy',
                    label: has('agy') ? 'Antigravity CLI (agy)' : 'Antigravity CLI (미설치)',
                    disabled: !has('agy'),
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
            <RefreshCw size={13} strokeWidth={2} className={submitting ? 'spin' : undefined} />
            <span>
              {submitting
                ? `${engine === 'none' ? '규칙 기반 분류' : engine === 'auto' ? 'AI 분석' : `${engine} 분석`} 중 · ${elapsedSec}s`
                : '적용'}
            </span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
