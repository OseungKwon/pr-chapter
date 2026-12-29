import { useLanguage } from '../lib/i18n';
import { CACHE_TTL_DAYS } from '../../shared/cacheSettings';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SyncIcon, XIcon } from '@primer/octicons-react';
import type { AppSettings, CliEngineId, EnvironmentInfo, ReasoningEffort, ReviewSession } from '../../shared/types';
import { CustomSelect, type SelectOption } from './CustomSelect';
import { Button, ICON_SIZE } from './ui';

interface SettingsDialogProps {
  open: boolean;
  session: ReviewSession;
  settings: AppSettings;
  envInfo: EnvironmentInfo | null;
  envLoading: boolean;
  envError: string | null;
  onRefreshEnvironment: () => Promise<void>;
  onClose: () => void;
  onSave: (next: AppSettings, reanalyze: boolean) => Promise<void>;
  onChangeCwd: (cwd: string) => Promise<EnvironmentInfo>;
}

const EFFORT_OPTIONS: Array<{ value: ReasoningEffort; label: string }> = [
  { value: 'default', label: '기본' },
  { value: 'low', label: '낮음' },
  { value: 'medium', label: '보통' },
  { value: 'high', label: '높음' },
];

const CUSTOM_MODEL_VALUE = '__custom__';

export function SettingsDialog({
  open,
  session,
  settings,
  envInfo,
  envLoading,
  envError,
  onRefreshEnvironment,
  onClose,
  onSave,
  onChangeCwd,
}: SettingsDialogProps) {
  const { preference, setPreference, t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [cwdDraft, setCwdDraft] = useState(envInfo?.cwd ?? '');
  const [cwdBusy, setCwdBusy] = useState(false);
  const [cwdStatus, setCwdStatus] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [customMode, setCustomMode] = useState(false);
  const [engineModels, setEngineModels] = useState<Record<string, Array<SelectOption<string>>>>({});
  const [modelsLoading, setModelsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canFetchModels =
    draft.defaultEngine === 'agy' ||
    draft.defaultEngine === 'gemini' ||
    draft.defaultEngine === 'codex' ||
    draft.defaultEngine === 'claude';

  useEffect(() => {
    if (!open || !canFetchModels) return;
    const key = draft.defaultEngine;
    if (engineModels[key]) return;
    let active = true;
    setModelsLoading(true);
    fetch(`/api/models?engine=${encodeURIComponent(key)}`)
      .then(async (res) => {
        if (!res.ok) return [];
        const data = (await res.json()) as { models?: Array<{ value: string; label: string }> };
        return data.models ?? [];
      })
      .then((list) => {
        if (!active) return;
        setEngineModels((prev) => ({
          ...prev,
          [key]: list.map((m) => ({
            value: m.value,
            label: m.label,
            description: m.label !== m.value ? m.value : undefined,
          })),
        }));
      })
      .catch(() => {
        if (active) {
          setEngineModels((prev) => ({ ...prev, [key]: [] }));
        }
      })
      .finally(() => {
        if (active) setModelsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, canFetchModels, draft.defaultEngine, engineModels]);

  const presets = useMemo(() => {
    if (!canFetchModels) {
      return [{ value: '', label: t('CLI 기본 모델 사용') }];
    }
    const fetched = engineModels[draft.defaultEngine] ?? [];
    return [
      {
        value: '',
        label: modelsLoading && !engineModels[draft.defaultEngine]
          ? t('모델 목록 불러오는 중...')
          : t('CLI 기본 모델 사용'),
      },
      ...fetched.map((option) => ({ ...option, label: t(option.label) })),
    ];
  }, [canFetchModels, draft.defaultEngine, engineModels, modelsLoading, t]);

  const modelSelectOptions = useMemo<Array<SelectOption<string>>>(
    () => [
      ...presets,
      { value: CUSTOM_MODEL_VALUE, label: t('직접 입력...') },
    ],
    [presets, t],
  );

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setDraft(settings);
      setCwdDraft(envInfo?.cwd ?? '');
      setCwdStatus(null);
      const list = engineModels[settings.defaultEngine] ?? [];
      const isPreset = !settings.model || list.some((o) => o.value === settings.model);
      setCustomMode(Boolean(settings.model) && list.length > 0 && !isPreset);
      setError(null);
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open, settings, engineModels, envInfo?.cwd]);

  const handleApplyCwd = async () => {
    const trimmed = cwdDraft.trim();
    if (!trimmed) {
      setCwdStatus({ tone: 'err', text: t('저장소 경로를 입력하세요.') });
      return;
    }
    setCwdBusy(true);
    setCwdStatus(null);
    try {
      const updated = await onChangeCwd(trimmed);
      setCwdDraft(updated.cwd);
      setCwdStatus({
        tone: 'ok',
        text: updated.repoFullName
          ? t('{0}로 변경되었습니다.', updated.repoFullName)
          : t('{0} 폴더로 변경되었습니다.', updated.repoName),
      });
    } catch (err) {
      setCwdStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : t('경로를 변경하지 못했습니다.'),
      });
    } finally {
      setCwdBusy(false);
    }
  };

  const has = (bin: CliEngineId) => session.availableCliEngines.includes(bin);

  const handleEngineChange = (nextEngine: AppSettings['defaultEngine']) => {
    const nextList = engineModels[nextEngine] ?? [];
    const stillValid = nextList.some((o) => o.value === draft.model);
    setDraft((prev) => ({
      ...prev,
      defaultEngine: nextEngine,
      model: nextEngine === 'none' ? '' : stillValid ? prev.model : '',
    }));
    if (!stillValid || nextEngine === 'none') {
      setCustomMode(false);
    }
  };

  const handleSave = async (reanalyze: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(draft, reanalyze);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('설정을 저장하지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  const selectedModelValue = customMode ? CUSTOM_MODEL_VALUE : draft.model;

  return (
    <dialog
      ref={dialogRef}
      className="source-dialog settings-dialog"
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
          void handleSave(false);
        }}
      >
        <div className="dialog-head">
          <h2 className="dialog-title">{t('설정')}</h2>
          <button type="button" className="icon-btn" aria-label={t('닫기')} onClick={onClose}>
            <XIcon size={ICON_SIZE.md} />
          </button>
        </div>

        <div className="field">
          <label htmlFor="settings-language">{t('언어')}</label>
          <CustomSelect
            id="settings-language"
            value={preference}
            onChange={setPreference}
            options={[
              { value: 'system', label: t('브라우저 언어 사용') },
              { value: 'en', label: 'English' },
              { value: 'ko', label: '한국어' },
            ]}
          />
        </div>

        <section className="flex flex-col gap-3 border-b border-border-subtle pb-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="text-xs font-semibold text-ink-body">{t('GitHub 계정')}</span>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span role="status" className="text-xs">
                {envLoading || cwdBusy ? (
                  <span className="text-ink-muted">{t('확인 중...')}</span>
                ) : !envError && envInfo?.githubUser ? (
                  <span className="font-mono text-ink-primary">
                    @{envInfo.githubUser}
                    {envInfo.githubHost ? ` · ${envInfo.githubHost}` : ''}
                  </span>
                ) : (
                  <span className="text-warn">
                    {t(envError ?? envInfo?.githubError ?? "GitHub 계정 상태를 확인하지 못했어요.")}
                  </span>
                )}
              </span>
              <Button
                size="sm"
                aria-label={t('GitHub 계정 상태 새로고침')}
                disabled={envLoading || cwdBusy}
                onClick={() => void onRefreshEnvironment()}
              >
                <SyncIcon size={ICON_SIZE.xs} className={envLoading ? 'spin' : undefined} />
                {t('새로고침')}
              </Button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="settings-cwd">{t('기준 저장소 경로')}</label>
            <div className="flex items-center gap-2">
              <input
                id="settings-cwd"
                type="text"
                className="min-w-0 flex-1 font-mono text-xs"
                placeholder="/path/to/repo"
                value={cwdDraft}
                onChange={(e) => {
                  setCwdDraft(e.target.value);
                  setCwdStatus(null);
                }}
              />
              <Button
                variant="secondary"
                disabled={envLoading || cwdBusy || !cwdDraft.trim() || cwdDraft.trim() === envInfo?.cwd}
                onClick={() => void handleApplyCwd()}
              >
                {cwdBusy ? t('확인 중') : t('적용')}
              </Button>
            </div>
            {cwdStatus ? (
              <p
                className={`m-0 text-xs ${
                  cwdStatus.tone === 'ok' ? 'text-success' : 'text-danger'
                }`}
              >
                {t(cwdStatus.text)}
              </p>
            ) : envInfo?.repoFullName ? (
              <p className="m-0 font-mono text-xs text-ink-faint">
                {t('연결된 원격: {0}', envInfo.repoFullName)}
              </p>
            ) : null}
          </div>
        </section>

        <div className="field">
          <label className="self-start" htmlFor="settings-engine">{t('기본 AI CLI 엔진')}</label>
          <CustomSelect
            id="settings-engine"
            value={draft.defaultEngine}
            onChange={handleEngineChange}
            options={[
              {
                value: 'auto',
                label: t('자동 선택 ({0})', session.availableCliEngines.join(', ') || t('규칙 기반')),
              },
              {
                value: 'agy',
                label: has('agy') ? 'Antigravity CLI (agy)' : t('Antigravity CLI (미설치)'),
                disabled: !has('agy'),
              },
              {
                value: 'claude',
                label: has('claude') ? 'Claude CLI' : t('Claude CLI (미설치)'),
                disabled: !has('claude'),
              },
              {
                value: 'gemini',
                label: has('gemini') ? 'Gemini CLI' : t('Gemini CLI (미설치)'),
                disabled: !has('gemini'),
              },
              {
                value: 'codex',
                label: has('codex') ? 'Codex CLI' : t('Codex CLI (미설치)'),
                disabled: !has('codex'),
              },
              {
                value: 'none',
                label: t('규칙 기반 로컬 분류만 사용 (AI 호출 안 함)'),
              },
            ]}
          />
        </div>

        {draft.defaultEngine !== 'none' && (
          <>
            <div className="field">
              <label htmlFor="settings-ai-timeout">{t('AI 분석 시간 제한')}</label>
              <CustomSelect
                id="settings-ai-timeout"
                value={draft.aiTimeoutSeconds === null ? 'unlimited' : draft.aiTimeoutSeconds === 300 ? '300' : '180'}
                options={[
                  { value: '180', label: t('180초 (기본)') },
                  { value: '300', label: t('5분') },
                  { value: 'unlimited', label: t('제한 없음') },
                ]}
                onChange={(value) => setDraft((prev) => ({
                  ...prev,
                  aiTimeoutSeconds: value === 'unlimited' ? null : value === '300' ? 300 : 180,
                }))}
              />
            </div>

            <div className="field">
              <label className="self-start" htmlFor="settings-model-select">{t('기본 모델')}</label>
              <CustomSelect
                id="settings-model-select"
                value={selectedModelValue}
                onChange={(value) => {
                  if (value === CUSTOM_MODEL_VALUE) {
                    setCustomMode(true);
                    return;
                  }
                  setCustomMode(false);
                  setDraft((prev) => ({ ...prev, model: value }));
                }}
                options={modelSelectOptions}
              />
              {customMode && (
                <input
                  id="settings-model"
                  type="text"
                  placeholder={t('모델 ID 직접 입력 (예: claude-sonnet-4-5)')}
                  value={draft.model}
                  onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                />
              )}
            </div>

            {draft.defaultEngine === 'claude' || draft.defaultEngine === 'codex' ? (
              <div className="field">
                <label>{t('추론 강도')}</label>
                <div className="grid grid-cols-4 gap-1 rounded-sm border border-border bg-subtle p-1">
                  {EFFORT_OPTIONS.map((opt) => {
                    const active = draft.reasoningEffort === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDraft((prev) => ({ ...prev, reasoningEffort: opt.value }))}
                        className={[
                          'h-7 cursor-pointer rounded-[4px] border-0 text-xs font-medium transition-colors',
                          active
                            ? 'bg-surface font-semibold text-ink-primary'
                            : 'bg-transparent text-ink-muted hover:text-ink-primary',
                        ].join(' ')}
                      >
                        {t(opt.label)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </>
        )}

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={draft.useCache}
            onChange={(e) => setDraft((prev) => ({ ...prev, useCache: e.target.checked }))}
          />
          <span>{t('로컬 분석 캐시 기본 사용')}</span>
        </label>
        <div className="field">
          <label className="self-start" htmlFor="settings-cache-ttl">{t('분석 캐시 보관 기간')}</label>
          <CustomSelect
            id="settings-cache-ttl"
            value={String(draft.cacheTtlDays)}
            onChange={(value) => {
              const days = CACHE_TTL_DAYS.find((candidate) => String(candidate) === value);
              if (days !== undefined) setDraft((prev) => ({ ...prev, cacheTtlDays: days }));
            }}
            options={CACHE_TTL_DAYS.map((days) => ({
              value: String(days),
              label: days === 1 ? t('1일') : t('{0}일', days),
            }))}
          />
        </div>

        <section className="settings-shortcuts" aria-label={t('키보드 단축키')}>
          <span className="text-xs font-semibold text-ink-body">{t('키보드 단축키')}</span>
          <div className="settings-shortcut-list">
            <div className="settings-shortcut-item">
              <kbd>j / k</kbd>
              <span>{t('이전·다음 기능 이동')}</span>
            </div>
            <div className="settings-shortcut-item">
              <kbd>t</kbd>
              <span>{t('관련 테스트 접기/펼치기')}</span>
            </div>
            <div className="settings-shortcut-item">
              <kbd>⌘K</kbd>
              <span>{t('기능·파일 빠른 검색')}</span>
            </div>
          </div>
        </section>

        {error && <div className="error-banner">{t(error)}</div>}

        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {t('취소')}
          </Button>
          <Button
            variant="secondary"
            disabled={saving}
            onClick={() => void handleSave(true)}
          >
            {t('저장 후 다시 분석')}
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {t('저장')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
