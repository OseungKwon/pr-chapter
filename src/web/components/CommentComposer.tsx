import { useEffect, useRef, useState } from 'react';
import { CommentDiscussionIcon } from '@primer/octicons-react';
import type { CommentSide } from '../../shared/types';
import { MarkdownBody } from './MarkdownBody';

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
  const rangeLabel = hasRange ? `${startLine}-${line} (${lineCount}줄)` : `${line}번 줄`;
  const sideLabel = side === 'LEFT' ? '변경 전' : '변경 후';

  const submit = () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    onSave(trimmed);
  };

  return (
    <div className="comment-composer">
      <div className="comment-composer-top">
        <div className="comment-composer-meta">
          <CommentDiscussionIcon size={13} />
          <span>
            {filePath}:{rangeLabel} · {sideLabel}
          </span>
        </div>

        <div className="composer-tabs" role="tablist" aria-label="코멘트 편집 모드">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'write'}
            className={`composer-tab${tab === 'write' ? ' active' : ''}`}
            onClick={() => setTab('write')}
          >
            작성
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preview'}
            className={`composer-tab${tab === 'preview' ? ' active' : ''}`}
            onClick={() => setTab('preview')}
          >
            미리보기
          </button>
        </div>
      </div>

      {tab === 'write' ? (
        <textarea
          ref={textareaRef}
          className="comment-textarea"
          aria-label="코멘트 내용"
          rows={4}
          placeholder="Markdown 지원: ```ts 코드 블록, 표, 체크리스트, ![설명](URL) (Cmd+Enter 저장, Esc 취소)"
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
        <div className="composer-preview">
          {body.trim() ? (
            <MarkdownBody content={body} />
          ) : (
            <span className="composer-preview-empty">미리 볼 내용이 없습니다.</span>
          )}
        </div>
      )}

      <div className="comment-composer-actions">
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!body.trim()}
          onClick={submit}
        >
          {initialBody ? '수정 저장' : '코멘트 추가'}
        </button>
      </div>
    </div>
  );
}
