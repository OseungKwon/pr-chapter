import { useState } from 'react';
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  GitBranchIcon,
  LinkExternalIcon,
} from '@primer/octicons-react';
import type { DiffHunk, HunkLayer } from '../../../shared/types';
import { useLanguage } from '../../lib/i18n';
import { highlightLine } from '../../lib/highlight';
import { cn } from '../ui';

const LAYER_LABEL: Record<HunkLayer, string> = {
  config: '설정',
  types: '타입',
  logic: '핵심 로직',
  caller: '호출부',
  test: '테스트',
  noise: '노이즈',
};

const LAYER_TEXT_CLASS: Partial<Record<HunkLayer, string>> = {
  types: 'text-warn',
  logic: 'text-accent',
  test: 'text-success',
};

const ICON_BTN_CLASS =
  'inline-flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary max-[960px]:h-8 max-[960px]:w-8';

interface HunkHeaderProps {
  hunk: DiffHunk;
  repoRoot?: string;
  isDeltaChanged: boolean;
  collapsed: boolean;
  onToggleCollapse?: () => void;
}

export function HunkHeader({
  hunk,
  repoRoot,
  isDeltaChanged,
  collapsed,
  onToggleCollapse,
}: HunkHeaderProps) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [callersOpen, setCallersOpen] = useState(false);

  const editorHref = repoRoot
    ? `vscode://file/${repoRoot.replace(/\/+$/, '')}/${hunk.filePath}:${hunk.newStart}`
    : null;

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(`${hunk.filePath}:${hunk.newStart}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <>
      <header
        className={cn(
          'flex min-h-10 items-center justify-between gap-2 bg-surface px-4',
          collapsed ? 'rounded-lg' : 'rounded-t-lg border-b border-border-subtle',
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 font-mono text-sm">
          {onToggleCollapse ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={!collapsed}
              aria-label={collapsed ? t('코드 펼치기') : t('코드 접기')}
              title={collapsed ? t('코드 펼치기') : t('코드 접기')}
              className="flex min-w-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-2"
            >
              <ChevronDownIcon
                size={14}
                className={cn(
                  'shrink-0 text-ink-muted transition-transform duration-150',
                  collapsed && '-rotate-90',
                )}
              />
              <span
                className="overflow-hidden text-ellipsis whitespace-nowrap font-semibold text-ink-primary"
                title={hunk.filePath}
              >
                {hunk.filePath}
              </span>
            </button>
          ) : (
            <span
              className="overflow-hidden text-ellipsis whitespace-nowrap font-semibold text-ink-primary"
              title={hunk.filePath}
            >
              {hunk.filePath}
            </span>
          )}
          <span className="shrink-0 text-xs text-ink-muted max-[960px]:hidden">
            {hunk.header}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              'whitespace-nowrap font-mono text-xs font-medium text-ink-muted max-[640px]:hidden',
              LAYER_TEXT_CLASS[hunk.layer],
            )}
          >
            {t(hunk.isNoise && hunk.noiseReason ? hunk.noiseReason : LAYER_LABEL[hunk.layer])}
          </span>
          <span className="inline-flex gap-1.5 font-mono text-xs">
            <span className="text-success">+{hunk.additions}</span>
            <span className="text-danger">-{hunk.deletions}</span>
          </span>
          {isDeltaChanged && (
            <span className="inline-flex items-center gap-[5px] whitespace-nowrap text-xs font-medium text-success">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              {t('새 변경')}
            </span>
          )}
          {hunk.externalCallers && hunk.externalCallers.length > 0 && (
            <button
              type="button"
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-sm border-0 bg-transparent px-1.5 py-0.5 font-mono text-xs text-ink-muted transition-colors duration-120 hover:bg-accent-soft hover:text-accent',
                callersOpen && 'bg-accent-soft text-accent',
              )}
              aria-expanded={callersOpen}
              onClick={() => setCallersOpen((v) => !v)}
              title={t('PR에 포함되지 않은 저장소 내 외부 호출부 보기')}
            >
              <GitBranchIcon size={12} />
              <span>{t('외부 호출부 {0}', hunk.externalCallers.length)}</span>
            </button>
          )}
          <span className="inline-flex items-center gap-0.5 opacity-[0.72] transition-opacity duration-120 group-hover/card:opacity-100 group-focus-within/card:opacity-100 max-[960px]:ms-auto max-[960px]:opacity-100">
            {editorHref && (
              <a
                href={editorHref}
                className={ICON_BTN_CLASS}
                title={t('VS Code에서 바로 열기')}
                aria-label={t('VS Code에서 바로 열기')}
              >
                <LinkExternalIcon size={13} />
              </a>
            )}
            <button
              type="button"
              className={ICON_BTN_CLASS}
              onClick={handleCopyPath}
              title={t('파일 경로와 줄 번호 복사')}
              aria-label={t('파일 경로와 줄 번호 복사')}
            >
              {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
            </button>
          </span>
        </div>
      </header>

      {!collapsed && callersOpen && hunk.externalCallers && hunk.externalCallers.length > 0 && (
        <div
          className="flex animate-[panel-enter_200ms_cubic-bezier(0.16,1,0.3,1)] flex-col gap-2 border-b border-border bg-subtle px-4 py-3 motion-reduce:duration-[1ms]"
          aria-label={t('PR 밖 외부 호출부')}
        >
          <div className="text-xs font-semibold text-ink-muted">
            {t('PR에 포함되지 않은 외부 참조 ({0}곳)', hunk.externalCallers.length)}
          </div>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {hunk.externalCallers.map((ref, idx) => {
              const refHref = repoRoot
                ? `vscode://file/${repoRoot.replace(/\/+$/, '')}/${ref.filePath}:${ref.line}`
                : null;
              return (
                <li
                  key={`${ref.filePath}:${ref.line}:${idx}`}
                  className="flex flex-col gap-1 rounded-sm border border-border-subtle bg-elevated px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-mono text-xs text-ink-primary">
                      <code>
                        {ref.filePath}:{ref.line}
                      </code>
                      <span className="rounded-sm bg-accent-soft px-1.5 py-px text-accent">
                        {ref.symbol}
                      </span>
                      {ref.kind === 'test' && (
                        <span className="rounded-sm bg-success-soft px-1.5 py-px text-[10.5px] font-medium text-success">
                          {t('테스트')}
                        </span>
                      )}
                    </span>
                    {refHref && (
                      <a
                        href={refHref}
                        className="inline-flex items-center gap-1 text-xs text-ink-muted no-underline hover:text-accent"
                      >
                        {t('열기')} <LinkExternalIcon size={11} />
                      </a>
                    )}
                  </div>
                  <div
                    className="overflow-x-auto whitespace-pre font-mono text-sm text-syn-plain"
                    dangerouslySetInnerHTML={{
                      __html: highlightLine(ref.preview, hunk.language),
                    }}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!collapsed &&
        (hunk.movedFrom || (hunk.renameSummary && hunk.renameSummary.length > 0)) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle bg-subtle px-4 py-2 text-sm text-ink-muted">
            {hunk.movedFrom && (
              <span>
                {t('이동 원본:')}{' '}
                <code className="font-mono text-xs text-ink-primary">
                  {hunk.movedFrom.filePath}:{hunk.movedFrom.oldStart}
                </code>{' '}
                {t('(유사도 {0}%)', hunk.movedFrom.similarity)}
              </span>
            )}
            {hunk.renameSummary && hunk.renameSummary.length > 0 && (
              <span className="inline-flex flex-wrap gap-1.5">
                {hunk.renameSummary.map((r, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1 rounded-sm bg-surface px-[7px] py-0.5"
                  >
                    <code className="font-mono text-xs text-ink-primary">{r.from}</code>
                    <ArrowRightIcon size={11} />
                    <code className="font-mono text-xs text-ink-primary">{r.to}</code>
                  </span>
                ))}
              </span>
            )}
          </div>
        )}
    </>
  );
}
