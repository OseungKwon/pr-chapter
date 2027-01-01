import type { EnvironmentInfo } from '../../shared/types';
import { GlobalPrListSection } from './home/GlobalPrListSection';
import { HomeHeader } from './home/HomeHeader';
import { HomeSidebar } from './home/HomeSidebar';
import { RepoAccordionSection } from './home/RepoAccordionSection';
import type { HomeApplyPayload } from './home/homeUtils';
import { useHomeWorkspace } from './home/useHomeWorkspace';

interface HomeWorkspaceProps {
  envInfo: EnvironmentInfo | null;
  onOpenSettings: () => void;
  onChangeCwd: (cwd: string) => Promise<EnvironmentInfo>;
  onApply: (payload: HomeApplyPayload) => Promise<void>;
}

export function HomeWorkspace({
  envInfo,
  onOpenSettings,
  onChangeCwd,
  onApply,
}: HomeWorkspaceProps) {
  const home = useHomeWorkspace({ envInfo, onChangeCwd, onApply });

  return (
    <div className="flex min-h-screen w-full bg-canvas text-ink-primary max-[960px]:flex-col">
      <HomeSidebar
        section={home.section}
        onSelectSection={home.setSection}
        onOpenSettings={onOpenSettings}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <HomeHeader
          section={home.section}
          search={home.search}
          onSearchChange={home.setSearch}
          onSearchKeyDown={home.handleSearchKeyDown}
          pastedUrl={home.pastedUrl}
          onSubmitUrl={(prRef) => void onApply({ source: 'pr', prRef })}
          prState={home.prState}
          onChangePrState={home.handleChangePrState}
          hideDrafts={home.hideDrafts}
          onToggleHideDrafts={home.toggleHideDrafts}
          refreshing={home.isManualSpinning}
          onRefresh={home.handleRefreshVisible}
        />

        <div className="flex-1 overflow-y-auto px-6 py-6 max-[960px]:px-4">
          <div className="mx-auto flex w-full max-w-[780px] flex-col gap-3">
            {home.section === 'repos' && (
              <RepoAccordionSection
                activeCwd={envInfo?.cwd}
                model={home.repos}
                prState={home.prState}
                hideDrafts={home.hideDrafts}
                query={home.query}
                pastedUrl={home.pastedUrl}
              />
            )}

            {home.isPrSection && (
              <GlobalPrListSection
                showSkeleton={home.prs.showSkeleton}
                loading={home.prs.loading}
                error={home.prs.error}
                failedRepos={home.prs.failedRepos}
                totalCount={home.prs.list.length}
                prs={home.prs.filtered}
                selectedIndex={home.selectedIndex}
                onSelectIndex={home.setSelectedIndex}
                onOpenPr={(item) =>
                  void onApply({
                    source: 'pr',
                    prRef: item.repoFullName && item.url ? item.url : String(item.number),
                    headSha: item.cacheStatus === 'synced' ? item.headSha : undefined,
                  })
                }
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
