import type { DiffHunk, FeatureGroup, RiskSignal } from '../shared/types.js';

interface SignalRule {
  id: string;
  label: string;
  tone: 'warn' | 'info';
  test: (hunk: DiffHunk, changedText: string) => boolean;
}

const RULES: SignalRule[] = [
  {
    id: 'signature',
    label: '공개 시그니처 변경',
    tone: 'warn',
    test: (h) => {
      const removedText = h.lines
        .filter((l) => l.type === 'del')
        .map((l) => l.content)
        .join('\n');
      return /\bexport\s+(?:async\s+)?(?:function|class|interface|type)\b/.test(removedText);
    },
  },
  {
    id: 'error-handling',
    label: '에러 처리 변경',
    tone: 'warn',
    test: (_h, text) => /\b(catch\s*\(|throw\s+new|reject\(|finally\s*\{)/.test(text),
  },
  {
    id: 'db-schema',
    label: 'DB·스키마 변경',
    tone: 'warn',
    test: (h, text) =>
      /\.(sql|prisma)$/i.test(h.filePath) ||
      /migration/i.test(h.filePath) ||
      /\b(ALTER\s+TABLE|DROP\s+TABLE|DELETE\s+FROM|TRUNCATE)\b/i.test(text),
  },
  {
    id: 'auth-security',
    label: '인증·서명 관련',
    tone: 'warn',
    test: (h, text) =>
      /(auth|permission|security|signature|token)/i.test(h.filePath) ||
      /\b(verifySignature|jwt|hmac|authorization|role|permission)\b/i.test(text),
  },
  {
    id: 'async-retry',
    label: '외부 I/O·재시도',
    tone: 'info',
    test: (_h, text) =>
      /\b(redis|fetch\(|axios|retry|backoff|dead_letter|timeout|queue)\b/i.test(text),
  },
];

/**
 * Computes objective, rule-based risk signals per feature group without LLM commentary.
 */
export function attachRiskSignals(
  groups: FeatureGroup[],
  hunkMap: Record<string, DiffHunk>,
): FeatureGroup[] {
  return groups.map((group) => {
    if (group.kind !== 'feature') return group;

    const logicHunks = group.logicHunkIds
      .map((id) => hunkMap[id])
      .filter((h): h is DiffHunk => Boolean(h));

    const signals: RiskSignal[] = [];

    if (logicHunks.length > 0 && group.testHunkIds.length === 0) {
      signals.push({
        id: 'no-tests',
        label: '테스트 미포함',
        tone: 'warn',
        hunkIds: group.logicHunkIds,
      });
    }

    for (const rule of RULES) {
      const matchedIds: string[] = [];
      for (const h of logicHunks) {
        const changedText = h.lines
          .filter((l) => l.type !== 'context')
          .map((l) => l.content)
          .join('\n');
        if (rule.test(h, changedText)) {
          matchedIds.push(h.id);
        }
      }
      if (matchedIds.length > 0) {
        signals.push({
          id: rule.id,
          label: rule.label,
          tone: rule.tone,
          hunkIds: matchedIds,
        });
      }
    }

    return signals.length > 0 ? { ...group, riskSignals: signals } : group;
  });
}
