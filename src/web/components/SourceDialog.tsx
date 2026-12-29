import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { XIcon } from '@primer/octicons-react';
import type { EnvironmentInfo, PrListItem, ReviewSession } from '../../shared/types';
import { CustomSelect } from './CustomSelect';
import { Button, ICON_SIZE } from './ui';

interface SourceDialogProps {
  open: boolean;
  session: ReviewSession;
  envInfo: EnvironmentInfo | null;
  onClose: () => void;
  onOpenSettings: () => void;
  onApply: (payload: {
    source: 'pr' | 'git' | 'demo';
    prRef?: string;
    base?: string;
  }) => Promise<void>;
}

export function SourceDialog({
  open,
  session,
  envInfo,
  onClose,
  onOpenSettings,
  onApply,
}: SourceDialogProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [source, setSource] = useState<'pr' | 'git' | 'demo'>('pr');
  const [prRef, setPrRef] = useState('');
  const [base, setBase] = useState('');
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
        if (!res.ok) throw new Error(data.error ?? "PR 목록을 불러오지 못했습니다.");
        return data.prs ?? [];
      })
      .then((list) => {
        if (active) setPrList(list);
      })
      .catch((err) => {
        if (active) {
          setPrList([]);
          setPrListError(err instanceof Error ? err.message : "PR 목록 조회 실패");
        }
      })
      .finally(() => {
        if (active) setPrListLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, source, prFilter, envInfo?.cwd]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setError(null);
      if (session.meta.kind === 'github-pr' && session.meta.prNumber) {
        setPrRef(String(session.meta.prNumber));
      }
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open, session.meta.kind, session.meta.prNumber]);

  const submitSource = (nextSource: 'pr' | 'git' | 'demo', nextPrRef?: string) => {
    const ref = (nextPrRef ?? prRef).trim();
    if (nextSource === 'pr' && !ref) {
      setError(t('PR 번호 또는 URL을 입력하거나 목록에서 선택하세요.'));
      return;
    }
    setError(null);
    onClose();
    void onApply({ source: nextSource, prRef: ref, base: base.trim() });
  };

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
      <form
        className="dialog-inner"
        onSubmit={(e) => {
          e.preventDefault();
          submitSource(source);
        }}
      >
        <div className="dialog-head">
          <h2 className="dialog-title">{t('PR 전환')}</h2>
          <button type="button" className="icon-btn" aria-label={t('닫기')} onClick={onClose}>
            <XIcon size={ICON_SIZE.md} />
          </button>
        </div>

        <div className="field">
          <label htmlFor="pr-source-select">{t('소스')}</label>
          <CustomSelect
            id="pr-source-select"
            value={source}
            onChange={(value) => {
              setError(null);
              setSource(value);
            }}
            options={[
              { value: 'pr', label: 'GitHub PR (gh CLI)' },
              { value: 'git', label: t('로컬 git diff') },
              { value: 'demo', label: t('샘플 데모 PR') },
            ]}
          />
        </div>

        {source === 'pr' && (
          <div className="field">
            <label htmlFor="pr-ref-input">{t('PR 번호 또는 URL')}</label>
            <input
              id="pr-ref-input"
              type="text"
              placeholder={t('예: 418 또는 아래 목록에서 선택')}
              value={prRef}
              onChange={(e) => {
                setError(null);
                setPrRef(e.target.value);
              }}
            />

            {envInfo && (
              <div className="flex items-center justify-between gap-2 px-0.5 text-xs text-ink-faint">
                <span className="truncate font-mono">
                  {envInfo.repoFullName ?? envInfo.repoName}
                  {envInfo.githubUser ? ` · @${envInfo.githubUser}` : ''}
                </span>
                <button
                  type="button"
                  className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-ink-muted hover:text-ink-primary hover:underline"
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                >
                  {t('변경')}
                </button>
              </div>
            )}

            <div className="pr-picker">
              <div className="pr-picker-tabs">
                <button
                  type="button"
                  className={`pr-picker-tab${prFilter === 'review-requested' ? ' active' : ''}`}
                  onClick={() => setPrFilter('review-requested')}
                >
                  {t('리뷰 요청됨')}
                </button>
                <button
                  type="button"
                  className={`pr-picker-tab${prFilter === 'all' ? ' active' : ''}`}
                  onClick={() => setPrFilter('all')}
                >
                  {t('전체 열린 PR')}
                </button>
              </div>
              {prListLoading ? (
                <div className="pr-picker-note">{t('목록 불러오는 중...')}</div>
              ) : prListError ? (
                <div className="pr-picker-note">{t(prListError)}</div>
              ) : prList.length === 0 ? (
                <div className="pr-picker-note">{t('해당 조건의 열린 PR이 없습니다.')}</div>
              ) : (
                <ul className="pr-picker-list">
                  {prList.map((item) => (
                    <li key={item.number}>
                      <button
                        type="button"
                        className={`pr-picker-item${prRef === String(item.number) ? ' active' : ''}`}
                        onClick={() => submitSource('pr', String(item.number))}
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
            <label htmlFor="git-base-input">{t('기준 브랜치 (비우면 자동 감지)')}</label>
            <input
              id="git-base-input"
              type="text"
              placeholder={t('예: main 또는 origin/main')}
              value={base}
              onChange={(e) => setBase(e.target.value)}
            />
          </div>
        )}

        {error && <div className="error-banner">{t(error)}</div>}

        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>
            {t('취소')}
          </Button>
          <Button type="submit" variant="primary">
            {t('열기')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
