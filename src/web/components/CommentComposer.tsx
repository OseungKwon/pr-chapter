import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { CommentDiscussionIcon } from '@primer/octicons-react';
import type { CommentSide } from '../../shared/types';
import { MarkdownBody } from './MarkdownBody';
import { Button, cn } from './ui';

interface CommentComposerProps {
  filePath: string;
  startLine?: number;
  line: number;
  side: CommentSide;
  initialBody?: string;
  onSave: (body: string) => void;
  onCancel: () => void;
}

export function CommentComposer({
  filePath,
  startLine,
  line,
  side,
  initialBody = '',
  onSave,
  onCancel,
}: CommentComposerProps) {
  const { t } = useLanguage();
  const [body, setBody] = useState(initialBody);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (tab === 'write') {
      textareaRef.current?.focus();
    }
  }, [tab]);

  const hasRange = startLine !== undefined && startLine !== line;
  const lineCount = hasRange ? Math.abs(line - startLine) + 1 : 1;
  const rangeLabel = hasRange ? t('{0}-{1} ({2}줄)', startLine, line, lineCount) : t('{0}번 줄', line);
  const sideLabel = side === 'LEFT' ? t('변경 전') : t('변경 후');

  const submit = () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    onSave(trimmed);
  };

  return (
    <div
      data-comment-composer
      className="flex flex-col gap-2 rounded-md border border-accent-border bg-rail p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-muted">
          <CommentDiscussionIcon size={13} />
          <span>
            {filePath}:{rangeLabel} · {sideLabel}
          </span>
        </div>

        <div
          className="inline-flex gap-0.5 rounded-sm border border-border bg-subtle p-0.5"
          role="tablist"
          aria-label={t('코멘트 편집 모드')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'write'}
            className={cn(
              'cursor-pointer rounded-[4px] border-0 px-[9px] py-[3px] text-xs',
              tab === 'write'
                ? 'bg-surface font-semibold text-ink-primary'
                : 'bg-transparent font-medium text-ink-muted',
            )}
            onClick={() => setTab('write')}
          >
            {t('작성')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preview'}
            className={cn(
              'cursor-pointer rounded-[4px] border-0 px-[9px] py-[3px] text-xs',
              tab === 'preview'
                ? 'bg-surface font-semibold text-ink-primary'
                : 'bg-transparent font-medium text-ink-muted',
            )}
            onClick={() => setTab('preview')}
          >
            {t('미리보기')}
          </button>
        </div>
      </div>

      {tab === 'write' ? (
        <textarea
          ref={textareaRef}
          className="w-full resize-none rounded-sm border border-border bg-canvas px-3 py-2.5 text-md leading-[1.55] text-ink-primary transition-colors duration-120 placeholder:text-ink-faint focus:border-accent focus:outline-none"
          aria-label={t('코멘트 내용')}
          rows={4}
          placeholder={t('Markdown 지원: ```ts 코드 블록, 표, 체크리스트, ![설명](URL) (Cmd+Enter 저장, Esc 취소)')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
        />
      ) : (
        <div className="min-h-[92px] rounded-sm border border-border bg-canvas px-3 py-2">
          {body.trim() ? (
            <MarkdownBody content={body} />
          ) : (
            <span className="text-sm text-ink-faint">{t('미리 볼 내용이 없어요.')}</span>
          )}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {t('취소')}
        </Button>
        <Button variant="primary" disabled={!body.trim()} onClick={submit}>
          {initialBody ? t('수정 저장') : t('코멘트 추가')}
        </Button>
      </div>
    </div>
  );
}
