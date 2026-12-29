import { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import type { CommentSide } from '../../shared/types';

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
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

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
      <div className="comment-composer-meta">
        <MessageSquarePlus size={13} strokeWidth={1.75} />
        <span>
          {filePath}:{rangeLabel} · {sideLabel}
        </span>
      </div>
      <textarea
        ref={textareaRef}
        className="comment-textarea"
        rows={3}
        placeholder="리뷰 코멘트 입력 (⌘↵ 저장, Esc 취소)"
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
      <div className="comment-composer-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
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
