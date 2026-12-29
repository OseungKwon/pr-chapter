import {
  CheckCircleIcon,
  FileDiffIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
} from '@primer/octicons-react';
import type { PrListItem } from '../../shared/types';
import { cn } from './ui';

interface PrStateIconProps {
  item: Pick<PrListItem, 'isDraft' | 'reviewDecision'>;
  size?: number;
  className?: string;
}

export function PrStateIcon({ item, size = 14, className }: PrStateIconProps) {
  if (item.isDraft) {
    return (
      <GitPullRequestDraftIcon
        size={size}
        className={cn('shrink-0 text-ink-muted', className)}
        aria-label="Draft"
      />
    );
  }
  if (item.reviewDecision === 'APPROVED') {
    return (
      <CheckCircleIcon
        size={size}
        className={cn('shrink-0 text-success', className)}
        aria-label="Approved"
      />
    );
  }
  if (item.reviewDecision === 'CHANGES_REQUESTED') {
    return (
      <FileDiffIcon
        size={size}
        className={cn('shrink-0 text-danger', className)}
        aria-label="Changes requested"
      />
    );
  }
  return (
    <GitPullRequestIcon
      size={size}
      className={cn('shrink-0 text-success', className)}
      aria-label="Open"
    />
  );
}
