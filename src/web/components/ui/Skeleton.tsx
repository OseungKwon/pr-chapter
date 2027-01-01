import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      aria-hidden="true"
      className={cn('block rounded-full bg-border-strong/40', className)}
      {...props}
    />
  );
}

export function ReviewPageSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-reading flex-col gap-4 transition-opacity duration-150 motion-reduce:duration-[1ms]"
      aria-hidden="true"
    >
      <div className="grid gap-3 p-4">
        <Skeleton className="h-3.5 w-[36%] bg-border-strong" />
        <Skeleton className="h-2 w-[76%] bg-border-strong" />
        <Skeleton className="h-2 w-[54%] bg-border-strong" />
      </div>
      <div className="rounded-lg border border-border-subtle">
        <div className="grid gap-3 rounded-t-lg border-b border-border-subtle bg-surface p-4">
          <Skeleton className="h-2 w-[30%] bg-border-strong" />
        </div>
        <div className="grid gap-3 p-4">
          <Skeleton className="h-2 w-[46%] bg-border-strong" />
          <Skeleton className="ms-[4%] h-2 w-[60%] bg-border-strong" />
          <Skeleton className="ms-[8%] h-2 w-[37%] bg-border-strong" />
          <Skeleton className="ms-[8%] h-2 w-[49%] bg-border-strong" />
          <Skeleton className="ms-[4%] h-2 w-[24%] bg-border-strong" />
        </div>
      </div>
    </div>
  );
}

export function HomePageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-col gap-3" aria-hidden="true">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-3 w-16" />
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-[26px] w-20 rounded-sm" />
          <Skeleton className="h-[26px] w-20 rounded-sm" />
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-elevated">
        <div className="flex flex-col divide-y divide-border-subtle">
          {[48, 56, 44].map((w, idx) => (
            <div key={idx} className="flex items-center gap-3 px-4 py-3.5">
              <span className="h-4 w-4 shrink-0 rounded bg-border-strong/40" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Skeleton className="h-3" style={{ width: `${w}%` }} />
                <Skeleton className="h-2.5 bg-border-strong/30" style={{ width: `${Math.min(82, w + 22)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AppBootSkeleton({
  ariaLabel,
  variant = 'review',
}: {
  ariaLabel: string;
  variant?: 'review' | 'home';
}) {
  return (
    <div
      className="grid min-h-screen grid-cols-[var(--rail-width)_minmax(0,1fr)] bg-canvas max-[960px]:grid-cols-1"
      role="status"
      aria-label={ariaLabel}
    >
      <aside className="border-r border-border-subtle bg-rail p-4 max-[960px]:hidden" aria-hidden="true">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      </aside>
      <div className="flex min-h-screen min-w-0 flex-col bg-canvas" aria-hidden="true">
        <header className="h-[var(--topbar-height)] border-b border-border-subtle bg-rail" />
        <main className={cn('flex-1 max-[960px]:px-3 max-[960px]:pt-4', variant === 'home' ? 'px-6 py-6' : 'px-8 pt-6 pb-[72px]')}>
          {variant === 'home' ? <HomePageSkeleton /> : <ReviewPageSkeleton />}
        </main>
      </div>
    </div>
  );
}
