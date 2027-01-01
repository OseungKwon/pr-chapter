import type { DecisionPoint, DiffHunk, FeatureGroup, RiskSignal } from '../shared/types.js';

const DECISION_TEMPLATES: Record<
  string,
  { question: string; rationale: string; category: DecisionPoint['category'] }
> = {
  signature: {
    question: '공개 시그니처 변경이 기존 호출부·외부 소비자와 호환되나요?',
    rationale: 'export된 함수·타입 변경은 PR 밖의 호출처를 깨뜨릴 수 있습니다.',
    category: 'compatibility',
  },
  'error-handling': {
    question: '예외를 삼키거나 fallback으로 넘기는 처리가 의도된 동작인가요?',
    rationale: '에러 처리 변경은 장애 원인 추적과 재시도 동작에 직접 영향을 줍니다.',
    category: 'error-handling',
  },
  'db-schema': {
    question: '기존 데이터 마이그레이션과 롤백 시나리오가 안전하게 고려되었나요?',
    rationale: '스키마 변경은 배포 직후 구버전 코드와의 호환성이 중요합니다.',
    category: 'compatibility',
  },
  'auth-security': {
    question: '인증·권한 검증이 누락되거나 우회될 경로는 없나요?',
    rationale: '보안·토큰 관련 로직은 엣지케이스 하나가 권한 이슈로 이어집니다.',
    category: 'security',
  },
  'async-retry': {
    question: '타임아웃·재시도 횟수·중복 실행 방어가 적절하게 설정되었나요?',
    rationale: '외부 I/O 및 재시도 로직은 부하 상황에서 장애를 증폭시킬 수 있습니다.',
    category: 'performance',
  },
  'no-tests': {
    question: '이 챕터의 핵심 분기나 엣지케이스에 대한 테스트가 빠져 있지 않나요?',
    rationale: '로직 변경에 대응하는 테스트 hunk가 묶이지 않았습니다.',
    category: 'behavior',
  },
};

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
    test: (_h, text) =>
      /\bexport\s+(?:async\s+)?(?:function|class|interface|type)\b/.test(text),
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

    const decisionPoints: DecisionPoint[] = signals
      .slice(0, 3)
      .map((sig) => {
        const tpl = DECISION_TEMPLATES[sig.id];
        if (!tpl) return null;
        return {
          id: `${group.id}-${sig.id}`,
          question: tpl.question,
          rationale: tpl.rationale,
          category: tpl.category,
          hunkId: sig.hunkIds[0],
        } as DecisionPoint;
      })
      .filter((dp): dp is DecisionPoint => dp !== null);

    if (signals.length === 0) return group;
    return {
      ...group,
      riskSignals: signals,
      decisionPoints: decisionPoints.length > 0 ? decisionPoints : undefined,
    };
  });
}
