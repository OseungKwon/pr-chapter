import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_CACHE_TTL_DAYS } from '../../shared/cacheSettings';
import type { AppSettings, EnvironmentInfo } from '../../shared/types';
import { useLanguage } from '../lib/i18n';
import { setEditorOpenMode } from '../lib/editorLink';

const DEFAULT_SETTINGS: AppSettings = {
  defaultEngine: 'auto',
  model: '',
  reasoningEffort: 'default',
  aiTimeoutSeconds: 180,
  useCache: true,
  cacheTtlDays: DEFAULT_CACHE_TTL_DAYS,
};

export function useEnvironmentAndSettings() {
  const { t } = useLanguage();
  const [envInfo, setEnvInfo] = useState<EnvironmentInfo | null>(null);
  const [envLoading, setEnvLoading] = useState(true);
  const [envError, setEnvError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const refreshEnvironment = useCallback(async (signal?: AbortSignal, forceRefresh = true) => {
    setEnvLoading(true);
    setEnvError(null);
    try {
      const url = forceRefresh ? '/api/environment?refresh=1' : '/api/environment';
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as EnvironmentInfo;
      if (!signal?.aborted) setEnvInfo(data);
    } catch {
      if (!signal?.aborted) setEnvError('GitHub 계정 상태를 확인하지 못했어요.');
    } finally {
      if (!signal?.aborted) setEnvLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshEnvironment(controller.signal, false);

    fetch('/api/settings', { signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as AppSettings) : null))
      .then((data) => {
        if (!controller.signal.aborted && data) {
          setSettings(data);
          if (data.editorOpenMode) {
            setEditorOpenMode(data.editorOpenMode, data.editorCustomTemplate ?? '');
          }
        }
      })
      .catch(() => {
        // fallback to default settings
      });

    return () => controller.abort();
  }, [refreshEnvironment]);

  const changeCwd = useCallback(
    async (cwd: string): Promise<EnvironmentInfo> => {
      const res = await fetch('/api/environment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd }),
      });
      const data = (await res.json()) as EnvironmentInfo & { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? t('저장소 경로를 변경하지 못했어요.'));
      }
      setEnvInfo(data);
      setEnvError(null);
      return data;
    },
    [t],
  );

  const saveSettings = useCallback(
    async (next: AppSettings): Promise<AppSettings> => {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      const data = (await res.json()) as AppSettings & { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? t('설정을 저장하지 못했어요.'));
      }
      setSettings(data);
      if (data.editorOpenMode) {
        setEditorOpenMode(data.editorOpenMode, data.editorCustomTemplate ?? '');
      }
      return data;
    },
    [t],
  );

  return {
    envInfo,
    envLoading,
    envError,
    settings,
    refreshEnvironment,
    changeCwd,
    saveSettings,
  };
}
