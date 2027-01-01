import { useLanguage } from '../lib/i18n';
import { setEditorOpenMode } from '../lib/editorLink';
import { CACHE_TTL_DAYS } from '../../shared/cacheSettings';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SyncIcon, XIcon } from '@primer/octicons-react';
import type { AppSettings, CliEngineId, EnvironmentInfo, ReasoningEffort, ReviewSession } from '../../shared/types';
import { CustomSelect, type SelectOption } from './CustomSelect';
import {
  Button,
  Callout,
  cn,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTitle,
  FieldLabel,
  ICON_SIZE,
  Input,
  Kbd,
  SegmentedControl,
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
}

const EFFORT_OPTIONS: Array<{ value: ReasoningEffort; label: string }> = [
  { value: 'default', label: '기본' },
  { value: 'low', label: '낮음' },
  { value: 'medium', label: '보통' },
  { value: 'high', label: '높음' },
];

const CUSTOM_MODEL_VALUE = '__custom__';

const SECTION_CLASS = 'flex flex-col gap-3 py-4';

const SECTION_TITLE_CLASS = 'm-0 text-sm font-bold tracking-[-0.01em] text-ink-primary';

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
}: SettingsDialogProps) {
  const { preference, setPreference, t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [draft, setDraft] = useState<AppSettings>(settings);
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
      const list = engineModels[settings.defaultEngine] ?? [];
      const isPreset = !settings.model || list.some((o) => o.value === settings.model);
      setCustomMode(Boolean(settings.model) && list.length > 0 && !isPreset);
      setError(null);
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open, settings, engineModels]);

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
      setEditorOpenMode(draft.editorOpenMode ?? 'vscode-url', draft.editorCustomTemplate ?? '');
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
          <section className={SECTION_CLASS} aria-label={t('일반')}>
            <h3 className={SECTION_TITLE_CLASS}>{t('일반')}</h3>

            <div className="grid grid-cols-[minmax(156px,0.72fr)_minmax(0,1.28fr)] items-start gap-3 max-[640px]:grid-cols-1">
              <div className="flex flex-col gap-[7px]">
                <FieldLabel htmlFor="settings-language">
                  {t('언어')}
                </FieldLabel>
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
                <FieldLabel htmlFor="settings-editor-mode">
                  {t('에디터 열기 방식')}
                </FieldLabel>
                {(() => {
                  const detected = new Set(envInfo?.detectedEditors ?? []);
                  const presets: Array<{ value: NonNullable<AppSettings['editorOpenMode']>; label: string }> = [
                    { value: 'vscode-url', label: 'VS Code (vscode://)' },
                    { value: 'cursor-url', label: 'Cursor (cursor://)' },
                    { value: 'antigravity-url', label: 'Antigravity (antigravity://)' },
                    { value: 'windsurf-url', label: 'Windsurf (windsurf://)' },
                    { value: 'zed-url', label: 'Zed (zed://)' },
                  ];
                  const sortedPresets = [
                    ...presets.filter((p) => detected.has(p.value)),
                    ...presets.filter((p) => !detected.has(p.value)),
                  ].map((p) => ({
                    value: p.value,
                    label: detected.has(p.value) ? `${p.label} · ${t('감지됨')}` : p.label,
                  }));
                  return (
                    <CustomSelect
                      id="settings-editor-mode"
                      value={draft.editorOpenMode ?? 'vscode-url'}
                      onChange={(v) =>
                        setDraft((prev) => ({
                          ...prev,
                          editorOpenMode: v as NonNullable<AppSettings['editorOpenMode']>,
                        }))
                      }
                      options={[
                        ...sortedPresets,
                        { value: 'custom', label: t('직접 입력 (URL 스킴/템플릿)') },
                        { value: 'copy', label: t('경로 복사') },
                      ]}
                    />
                  );
                })()}
                {draft.editorOpenMode === 'custom' && (
                  <input
                    type="text"
                    value={draft.editorCustomTemplate ?? ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, editorCustomTemplate: e.target.value }))
                    }
                    placeholder="vscode-insiders 또는 idea://open?file={path}&line={line}"
                    aria-label={t('에디터 URL 스킴 또는 템플릿')}
                    className="h-9 w-full rounded-md border border-border bg-canvas px-3 font-mono text-xs text-ink-primary outline-none transition-colors placeholder:text-ink-faint focus:border-border-strong focus:shadow-[0_0_0_3px_var(--accent-soft)]"
                  />
                )}
              </div>

              <div className="flex flex-col gap-[7px]">
                <FieldLabel>{t('GitHub 계정')}</FieldLabel>
                <div className="flex h-9 min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-canvas pr-1.5 pl-3">
                  <span role="status" className="inline-flex min-w-0 items-center truncate text-xs">
                    {envLoading ? (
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
                    disabled={envLoading}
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
                <FieldLabel className="self-start" htmlFor="settings-engine">
                  {t('기본 AI CLI 엔진')}
                </FieldLabel>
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
                  <FieldLabel htmlFor="settings-ai-timeout">
                    {t('AI 분석 시간 제한')}
                  </FieldLabel>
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
                  <FieldLabel className="self-start" htmlFor="settings-model-select">
                    {t('기본 모델')}
                  </FieldLabel>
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
                    <Input
                      id="settings-model"
                      placeholder={t('모델 ID 직접 입력 (예: claude-sonnet-4-5)')}
                      value={draft.model}
                      onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                    />
                  )}
                </div>

                {draft.defaultEngine === 'claude' || draft.defaultEngine === 'codex' ? (
                  <div className="flex flex-col gap-[7px]">
                    <FieldLabel>{t('추론 강도')}</FieldLabel>
                    <SegmentedControl
                      value={draft.reasoningEffort}
                      size="md"
                      fullWidth
                      ariaLabel={t('추론 강도')}
                      options={EFFORT_OPTIONS.map((opt) => ({
                        value: opt.value,
                        label: t(opt.label),
                      }))}
                      onChange={(value) =>
                        setDraft((prev) => ({ ...prev, reasoningEffort: value }))
                      }
                    />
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
                <Kbd>j / k</Kbd>
                <span>{t('이전·다음 기능 이동')}</span>
              </div>
              <div className="flex items-center gap-[7px] whitespace-nowrap text-xs text-ink-muted">
                <Kbd>t</Kbd>
                <span>{t('관련 테스트 접기/펼치기')}</span>
              </div>
              <div className="flex items-center gap-[7px] whitespace-nowrap text-xs text-ink-muted">
                <Kbd>⌘K</Kbd>
                <span>{t('기능·파일 빠른 검색')}</span>
              </div>
            </div>
          </section>

          {error && (
            <Callout variant="danger" className="mb-4">
              {t(error)}
            </Callout>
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
