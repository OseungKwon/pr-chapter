import { useState } from 'react';
import { GitBranchIcon } from '@primer/octicons-react';
import { useLanguage } from '../../lib/i18n';
import { Button, ICON_SIZE, Input } from '../ui';

interface LocalGitSectionProps {
  onOpenGitDiff: (base: string) => Promise<void>;
}

export function LocalGitSection({ onOpenGitDiff }: LocalGitSectionProps) {
  const { t } = useLanguage();
  const [baseBranch, setBaseBranch] = useState('');

  return (
    <>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onOpenGitDiff(baseBranch.trim());
        }}
      >
        <Input
          id="home-git-base"
          value={baseBranch}
          onChange={(e) => setBaseBranch(e.target.value)}
          placeholder={t('기준 브랜치 (비우면 자동 감지)')}
          aria-label={t('기준 브랜치 (비우면 자동 감지)')}
          className="min-w-0 flex-1 bg-elevated font-mono text-xs placeholder:text-ink-muted"
        />
        <Button type="submit" variant="primary" className="h-9">
          <GitBranchIcon size={ICON_SIZE.xs} />
          <span>{t('열기')}</span>
        </Button>
      </form>

      <div className="overflow-hidden rounded-lg border border-border bg-elevated">
        <div className="flex items-center gap-2.5 bg-rail px-4 py-4 text-sm text-ink-muted">
          <GitBranchIcon size={14} className="shrink-0 text-ink-faint" />
          <span>
            {t('현재 저장소의 로컬 변경 내역을 기준 브랜치와 비교해 바로 열 수 있어요.')}
          </span>
        </div>
      </div>
    </>
  );
}
