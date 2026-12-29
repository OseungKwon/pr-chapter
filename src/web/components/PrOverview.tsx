import { useLanguage } from '../lib/i18n';
import { useState } from 'react';
import {
  ArrowRightIcon,
  ChevronRightIcon,
  FileIcon,
  GitCommitIcon,
  GitMergeIcon,
  LinkExternalIcon,
} from '@primer/octicons-react';
import type { ReviewSession } from '../../shared/types';
import { MarkdownBody } from './MarkdownBody';
import { Button, ICON_SIZE } from './ui';

export const OVERVIEW_GROUP_ID = '__pr-overview__';

interface PrOverviewProps {
  session: ReviewSession;
  onStartReview: () => void;
  onOpenPrStatusDialog?: () => void;
}

export function PrOverview({ session, onStartReview, onOpenPrStatusDialog }: PrOverviewProps) {
  const { t } = useLanguage();
  const { meta, coverage } = session;
  const commits = meta.commitMessages ?? [];
  const [commitsOpen, setCommitsOpen] = useState(commits.length > 0 && !meta.body);

  const firstFeature = session.groups.find((g) => g.kind === 'feature') ?? session.groups[0];
  const branchText =
    meta.baseRef && meta.headRef ? `${meta.headRef} → ${meta.baseRef}` : meta.subtitle;

  return (
    <article className="flex w-full max-w-[1080px] flex-col gap-6 pt-1 pb-12" aria-label={t('PR 개요')}>
      <header className="flex flex-col gap-2.5 border-b border-border-subtle pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="m-0 text-[19px] leading-[1.35] font-bold tracking-[-0.02em] text-ink-primary">
            {meta.title}
          </h1>
          <div className="flex shrink-0 items-center gap-1">
            {meta.kind === 'github-pr' && onOpenPrStatusDialog && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onOpenPrStatusDialog}
              >
                <GitMergeIcon size={ICON_SIZE.xs} />
                <span>{t('상태 · 머지')}</span>
              </button>
            )}
            {meta.prUrl && (
              <a
                href={meta.prUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary"
              >
                <span>GitHub</span>
                <LinkExternalIcon size={ICON_SIZE.xs} />
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-ink-muted">
          {meta.kind === 'github-pr' && meta.prNumber && (
            <>
              <span className="font-semibold text-ink-primary">#{meta.prNumber}</span>
              <span className="text-ink-faint" aria-hidden="true">·</span>
            </>
          )}
          {meta.author && (
            <>
              <span>@{meta.author}</span>
              <span className="text-ink-faint" aria-hidden="true">·</span>
            </>
          )}
          <span>{branchText}</span>
          <span className="text-ink-faint" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="stat-add">+{coverage.totalAdditions}</span>
            <span className="stat-del">-{coverage.totalDeletions}</span>
          </span>
        </div>
      </header>

      <section className="flex w-full flex-col gap-3">
        {meta.body ? (
          <div className="pr-overview-body w-full">
            <MarkdownBody content={meta.body} />
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-md border border-dashed border-border px-4 py-6 text-sm text-ink-muted">
            <FileIcon size={ICON_SIZE.sm} className="shrink-0 text-ink-faint" />
            <span>{t('작성된 PR 본문이 없습니다.')}</span>
          </div>
        )}
      </section>

      {commits.length > 0 && (
        <section className="drawer w-full">
          <button
            type="button"
            className="drawer-trigger"
            aria-expanded={commitsOpen}
            onClick={() => setCommitsOpen((v) => !v)}
          >
            <span className="drawer-trigger-left">
              <ChevronRightIcon
                size={ICON_SIZE.sm}
                className={`drawer-chevron${commitsOpen ? ' open' : ''}`}
              />
              <GitCommitIcon size={ICON_SIZE.sm} className="text-ink-muted" />
              <span>{t('커밋 {0}개', commits.length)}</span>
            </span>
            <span className="drawer-trigger-right">{commitsOpen ? t('접기') : t('펼치기')}</span>
          </button>

          <div className={`drawer-panel${commitsOpen ? ' open' : ''}`} aria-hidden={!commitsOpen}>
            <div className="drawer-panel-inner">
              <ul className="drawer-body overview-commit-list">
                {commits.map((msg, idx) => (
                  <li key={`${idx}-${msg}`} className="overview-commit-item">
                    {msg}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {firstFeature && (
        <div className="flex w-full justify-end pt-2">
          <Button variant="secondary" onClick={onStartReview}>
            <span>{t('{0}부터 보기', firstFeature.title)}</span>
            <ArrowRightIcon size={ICON_SIZE.xs} />
          </Button>
        </div>
      )}
    </article>
  );
}
