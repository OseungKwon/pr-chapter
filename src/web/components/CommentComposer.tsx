import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { CommentDiscussionIcon } from '@primer/octicons-react';
import type { CommentSide } from '../../shared/types';
import { MarkdownBody } from './MarkdownBody';
import { Button, Kbd, SegmentedControl, Textarea } from './ui';

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
const SUBMIT_SHORTCUT = IS_MAC ? '⌘↵' : 'Ctrl↵';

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
        <div className="inline-flex min-w-0 items-center gap-1.5 font-mono text-xs text-ink-muted">
          <CommentDiscussionIcon size={13} className="shrink-0" />
          <span className="truncate">
            {filePath}:{rangeLabel} · {sideLabel}
          </span>
        </div>

        <SegmentedControl
          value={tab}
          role="tablist"
          ariaLabel={t('코멘트 편집 모드')}
          className="shrink-0"
          options={[
            { value: 'write', label: t('작성') },
            { value: 'preview', label: t('미리보기') },
          ]}
          onChange={setTab}
        />
      </div>

      {tab === 'write' ? (
        <Textarea
          ref={textareaRef}
          className="resize-none"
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
        <Button variant="secondary" onClick={onCancel} className="gap-1.5">
          <span>{t('취소')}</span>
          <Kbd
            size="sm"
            aria-hidden="true"
            className="text-ink-muted max-[640px]:hidden"
          >
            Esc
          </Kbd>
        </Button>
        <Button
          variant="primary"
          disabled={!body.trim()}
          onClick={submit}
          className="gap-1.5"
        >
          <span>{initialBody ? t('수정 저장') : t('코멘트 추가')}</span>
          <Kbd
            size="sm"
            aria-hidden="true"
            className="border-current/25 bg-transparent text-current opacity-80 max-[640px]:hidden"
          >
            {SUBMIT_SHORTCUT}
          </Kbd>
        </Button>
      </div>
    </div>
  );
}
