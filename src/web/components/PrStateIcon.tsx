import {
  CheckCircleIcon,
  FileDiffIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
} from '@primer/octicons-react';
import type { PrListItem } from '../../shared/types';
import { cn } from './ui';

interface PrStateIconProps {
  item: Pick<PrListItem, 'state' | 'isDraft' | 'reviewDecision'>;
  size?: number;
  className?: string;
}

export function PrStateIcon({ item, size = 14, className }: PrStateIconProps) {
  const upperState = item.state?.toUpperCase();
  if (upperState === 'MERGED') {
    return (
      <span title="Merged" className="inline-flex shrink-0">
        <GitMergeIcon
          size={size}
          className={cn('text-merged', className)}
          aria-label="Merged"
        />
      </span>
    );
  }
  if (upperState === 'CLOSED') {
    return (
      <span title="Closed" className="inline-flex shrink-0">
        <GitPullRequestClosedIcon
          size={size}
          className={cn('text-danger', className)}
          aria-label="Closed"
        />
      </span>
    );
  }
  if (item.isDraft) {
    return (
      <span title="Draft" className="inline-flex shrink-0">
        <GitPullRequestDraftIcon
          size={size}
          className={cn('text-ink-muted', className)}
          aria-label="Draft"
        />
      </span>
    );
  }
  if (item.reviewDecision === 'APPROVED') {
    return (
      <span title="Approved" className="inline-flex shrink-0">
        <CheckCircleIcon
          size={size}
          className={cn('text-success', className)}
          aria-label="Approved"
        />
      </span>
    );
  }
  if (item.reviewDecision === 'CHANGES_REQUESTED') {
    return (
      <span title="Changes requested" className="inline-flex shrink-0">
        <FileDiffIcon
          size={size}
          className={cn('text-danger', className)}
          aria-label="Changes requested"
        />
      </span>
    );
  }
  return (
    <span title="Open" className="inline-flex shrink-0">
      <GitPullRequestIcon
        size={size}
        className={cn('text-success', className)}
        aria-label="Open"
      />
    </span>
  );
}
