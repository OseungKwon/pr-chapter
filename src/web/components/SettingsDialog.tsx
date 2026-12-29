import { useLanguage } from '../lib/i18n';
import { CACHE_TTL_DAYS } from '../../shared/cacheSettings';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SyncIcon, XIcon } from '@primer/octicons-react';
import type { AppSettings, CliEngineId, EnvironmentInfo, ReasoningEffort, ReviewSession } from '../../shared/types';
import { CustomSelect, type SelectOption } from './CustomSelect';
import {
  Button,
  cn,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTitle,
  ICON_SIZE,
} from './ui';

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

const INPUT_CLASS =
  'h-9 rounded-md border border-border bg-canvas px-3 text-md text-ink-primary transition-[border-color,background-color,box-shadow] duration-120 hover:border-border-strong focus:border-border-strong focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none';

const FIELD_LABEL_CLASS = 'text-sm font-medium text-ink-muted';

const SECTION_CLASS = 'flex flex-col gap-3 py-4';

const SECTION_TITLE_CLASS = 'm-0 text-sm font-bold tracking-[-0.01em] text-ink-primary';

const KBD_CLASS =
  'inline-flex h-[21px] min-w-[22px] shrink-0 items-center justify-center rounded-[5px] border border-border bg-canvas px-1.5 font-mono text-xs text-ink-primary';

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
      setCwdStatus({ tone: 'err', text: t('저장소 경로를 입력해 주세요.') });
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
          ? t('{0}로 변경됐어요.', updated.repoFullName)
          : t('{0} 폴더로 변경됐어요.', updated.repoName),
      });
    } catch (err) {
      setCwdStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : t('경로를 변경하지 못했어요.'),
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
      setError(err instanceof Error ? err.message : t('설정을 저장하지 못했어요.'));
    } finally {
      setSaving(false);
    }
  };

  const selectedModelValue = customMode ? CUSTOM_MODEL_VALUE : draft.model;

  return (
    <DialogShell
      ref={dialogRef}
      size="lg"
      className="max-h-[min(86vh,720px)] w-[min(600px,calc(100vw-32px))] overflow-hidden"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <form
        className="flex max-h-[min(86vh,720px)] flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave(false);
        }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{t('설정')}</DialogTitle>
          <Button variant="ghost" size="sm" iconOnly aria-label={t('닫기')} onClick={onClose}>
            <XIcon size={ICON_SIZE.md} />
          </Button>
        </DialogHeader>

        <DialogBody className="min-h-0 flex-1 gap-0 overflow-y-auto overscroll-contain px-5 py-0">
          <section className={SECTION_CLASS} aria-label={t('일반 · 저장소')}>
            <h3 className={SECTION_TITLE_CLASS}>{t('일반 · 저장소')}</h3>

            <div className="grid grid-cols-[minmax(156px,0.72fr)_minmax(0,1.28fr)] items-start gap-3 max-[640px]:grid-cols-1">
              <div className="flex flex-col gap-[7px]">
                <label htmlFor="settings-language" className={FIELD_LABEL_CLASS}>
                  {t('언어')}
                </label>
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

              <div className="flex flex-col gap-[7px]">
                <label className={FIELD_LABEL_CLASS}>{t('GitHub 계정')}</label>
                <div className="flex h-9 min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-canvas pr-1.5 pl-3">
                  <span role="status" className="inline-flex min-w-0 items-center truncate text-xs">
                    {envLoading || cwdBusy ? (
                      <>
                        <span className="sr-only">{t('확인 중...')}</span>
                        <span
                          className="block h-[11px] w-[112px] rounded-full bg-border-strong opacity-45"
                          aria-hidden="true"
                        />
                      </>
                    ) : !envError && envInfo?.githubUser ? (
                      <span className="truncate font-mono text-ink-primary">
                        @{envInfo.githubUser}
                        {envInfo.githubHost ? ` · ${envInfo.githubHost}` : ''}
                      </span>
                    ) : (
                      <span className="truncate text-warn">
                        {t(envError ?? envInfo?.githubError ?? 'GitHub 계정 상태를 확인하지 못했어요.')}
                      </span>
                    )}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconOnly
                    aria-label={t('GitHub 계정 상태 새로고침')}
                    title={t('새로고침')}
                    disabled={envLoading || cwdBusy}
                    onClick={() => void onRefreshEnvironment()}
                  >
                    <SyncIcon
                      size={ICON_SIZE.xs}
                      className={cn(envLoading && 'animate-[pr-chapter-spin_0.9s_linear_infinite]')}
                    />
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-[7px]">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="settings-cwd" className={FIELD_LABEL_CLASS}>
                  {t('기준 저장소 경로')}
                </label>
                {cwdStatus ? (
                  <span
                    className={cn(
                      'truncate text-xs',
                      cwdStatus.tone === 'ok' ? 'text-success' : 'text-danger',
                    )}
                  >
                    {t(cwdStatus.text)}
                  </span>
                ) : envInfo?.repoFullName ? (
                  <span className="truncate font-mono text-xs text-ink-muted">
                    {envInfo.repoFullName}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="settings-cwd"
                  type="text"
                  className={cn(INPUT_CLASS, 'min-w-0 flex-1 font-mono text-xs')}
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
            </div>
          </section>

          <section className={cn(SECTION_CLASS, 'border-t border-border-subtle')} aria-label={t('AI 분석')}>
            <h3 className={SECTION_TITLE_CLASS}>{t('AI 분석')}</h3>

            <div
              className={
                draft.defaultEngine !== 'none'
                  ? 'grid grid-cols-[minmax(0,1.4fr)_minmax(150px,0.85fr)] items-start gap-3 max-[640px]:grid-cols-1'
                  : undefined
              }
            >
              <div className="flex flex-col gap-[7px]">
                <label className={cn(FIELD_LABEL_CLASS, 'self-start')} htmlFor="settings-engine">
                  {t('기본 AI CLI 엔진')}
                </label>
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
                <div className="flex flex-col gap-[7px]">
                  <label htmlFor="settings-ai-timeout" className={FIELD_LABEL_CLASS}>
                    {t('AI 분석 시간 제한')}
                  </label>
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
              )}
            </div>

            {draft.defaultEngine !== 'none' && (
              <>
                <div className="flex flex-col gap-[7px]">
                  <label className={cn(FIELD_LABEL_CLASS, 'self-start')} htmlFor="settings-model-select">
                    {t('기본 모델')}
                  </label>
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
                      className={INPUT_CLASS}
                      placeholder={t('모델 ID 직접 입력 (예: claude-sonnet-4-5)')}
                      value={draft.model}
                      onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                    />
                  )}
                </div>

                {draft.defaultEngine === 'claude' || draft.defaultEngine === 'codex' ? (
                  <div className="flex flex-col gap-[7px]">
                    <label className={FIELD_LABEL_CLASS}>{t('추론 강도')}</label>
                    <div className="grid grid-cols-4 gap-1 rounded-md border border-border bg-canvas p-1">
                      {EFFORT_OPTIONS.map((opt) => {
                        const active = draft.reasoningEffort === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setDraft((prev) => ({ ...prev, reasoningEffort: opt.value }))}
                            className={cn(
                              'h-7 cursor-pointer rounded-[5px] border-0 text-xs transition-colors',
                              active
                                ? 'bg-surface font-semibold text-ink-primary'
                                : 'bg-transparent font-medium text-ink-muted hover:text-ink-primary',
                            )}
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
          </section>

          <section className={cn(SECTION_CLASS, 'border-t border-border-subtle')} aria-label={t('분석 캐시')}>
            <h3 className={SECTION_TITLE_CLASS}>{t('분석 캐시')}</h3>

            <div className="flex flex-wrap items-center justify-between gap-3 max-[640px]:flex-col max-[640px]:items-stretch">
              <label className="inline-flex w-fit cursor-pointer select-none items-center gap-[9px] text-md text-ink-body">
                <input
                  type="checkbox"
                  checked={draft.useCache}
                  onChange={(e) => setDraft((prev) => ({ ...prev, useCache: e.target.checked }))}
                />
                <span>{t('로컬 분석 캐시 기본 사용')}</span>
              </label>

              <div className="flex items-center gap-2.5 max-[640px]:justify-between">
                <label htmlFor="settings-cache-ttl" className="whitespace-nowrap text-xs text-ink-muted">
                  {t('분석 캐시 보관 기간')}
                </label>
                <div className="w-[100px] shrink-0">
                  <CustomSelect
                    id="settings-cache-ttl"
                    menuPlacement="top"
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
              </div>
            </div>
          </section>

          <section
            className="flex flex-col gap-2.5 border-t border-border-subtle pt-4 pb-[18px]"
            aria-label={t('키보드 단축키')}
          >
            <h3 className={SECTION_TITLE_CLASS}>{t('키보드 단축키')}</h3>
            <div className="grid grid-cols-3 gap-2 max-[960px]:grid-cols-1">
              <div className="flex items-center gap-[7px] whitespace-nowrap text-xs text-ink-muted">
                <kbd className={KBD_CLASS}>j / k</kbd>
                <span>{t('이전·다음 기능 이동')}</span>
              </div>
              <div className="flex items-center gap-[7px] whitespace-nowrap text-xs text-ink-muted">
                <kbd className={KBD_CLASS}>t</kbd>
                <span>{t('관련 테스트 접기/펼치기')}</span>
              </div>
              <div className="flex items-center gap-[7px] whitespace-nowrap text-xs text-ink-muted">
                <kbd className={KBD_CLASS}>⌘K</kbd>
                <span>{t('기능·파일 빠른 검색')}</span>
              </div>
            </div>
          </section>

          {error && (
            <div className="mb-4 rounded-md bg-danger-soft p-3 text-sm text-danger">
              {t(error)}
            </div>
          )}
        </DialogBody>

        <DialogFooter className="shrink-0 rounded-b-[11px] bg-rail">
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
        </DialogFooter>
      </form>
    </DialogShell>
  );
}
