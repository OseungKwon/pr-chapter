import type { DiffHunk, FeatureGroup, ReviewSession } from '../../src/shared/types.js';
import { parseUnifiedDiff } from '../../src/cli/diffParser.js';
import { detectAvailableCliEngines, enforceCompleteMapping } from '../../src/cli/aiGrouper.js';
import { computeDiffHash } from '../../src/cli/cacheStore.js';
import { buildSymbolGraph } from '../../src/cli/symbolGraph.js';
import { attachRiskSignals } from '../../src/cli/riskSignals.js';

const DEMO_UNIFIED_DIFF = `diff --git a/src/billing/webhook.types.ts b/src/billing/webhook.types.ts
--- a/src/billing/webhook.types.ts
+++ b/src/billing/webhook.types.ts
@@ -12,6 +12,13 @@ export interface WebhookEvent {
   orderId: string;
   amount: number;
   currency: 'KRW' | 'USD';
+  idempotencyKey: string;
+  attempt?: number;
+}
+
+export interface WebhookHandleResult {
+  status: 200 | 202 | 409;
+  duplicate: boolean;
+  queuedRetry?: boolean;
 }
diff --git a/src/billing/webhookHandler.ts b/src/billing/webhookHandler.ts
--- a/src/billing/webhookHandler.ts
+++ b/src/billing/webhookHandler.ts
@@ -1,6 +1,7 @@
 import { redis } from '../infra/redis';
 import { orderService } from '../orders/orderService';
-import { logger } from '../infra/logger';
+import { retryQueue } from './retryQueue';
+import { metrics } from '../infra/metrics';
+import { logger } from '../infra/logger';
@@ -38,11 +39,24 @@ export async function handlePaymentWebhook(event: WebhookEvent) {
-export async function handlePaymentWebhook(event: WebhookEvent) {
-  logger.info('processing payment webhook', { orderId: event.orderId });
-  await orderService.capture(event.orderId);
-  return { status: 200 };
+export async function handlePaymentWebhook(
+  event: WebhookEvent,
+): Promise<WebhookHandleResult> {
+  const lockKey = \`webhook:idem:\${event.idempotencyKey}\`;
+  const acquired = await redis.set(lockKey, '1', 'EX', 86_400, 'NX');
+  if (!acquired) {
+    metrics.increment('webhook.duplicate', { provider: 'toss' });
+    return { status: 200, duplicate: true };
+  }
+
+  try {
+    await orderService.captureOnce(event.orderId, event.idempotencyKey);
+    return { status: 200, duplicate: false };
+  } catch (err) {
+    await redis.del(lockKey);
+    await retryQueue.enqueue(event, { reason: String(err) });
+    metrics.increment('webhook.retry_enqueued', { orderId: event.orderId });
+    return { status: 202, duplicate: false, queuedRetry: true };
+  }
 }
diff --git a/src/routes/webhooks.ts b/src/routes/webhooks.ts
--- a/src/routes/webhooks.ts
+++ b/src/routes/webhooks.ts
@@ -16,8 +16,9 @@ router.post('/payments', verifySignature, async (req, res) => {
   const event = req.body as WebhookEvent;
-  const result = await handlePaymentWebhook(event);
-  res.status(200).json(result);
+  if (!event.idempotencyKey) {
+    return res.status(400).json({ error: 'missing_idempotency_key' });
+  }
+  const result = await handlePaymentWebhook(event);
+  return res.status(result.status).json(result);
 });
diff --git a/src/billing/retryQueue.ts b/src/billing/retryQueue.ts
--- a/src/billing/retryQueue.ts
+++ b/src/billing/retryQueue.ts
@@ -1,5 +1,29 @@
+import { redis } from '../infra/redis';
+import type { WebhookEvent } from './webhook.types';
+
+const MAX_ATTEMPTS = 5;
+const BASE_DELAY_MS = 1_500;
+
+export function computeBackoffMs(attempt: number): number {
+  const clamped = Math.max(1, Math.min(attempt, MAX_ATTEMPTS));
+  const jitter = Math.floor(Math.random() * 250);
+  return BASE_DELAY_MS * 2 ** (clamped - 1) + jitter;
+}
+
+export const retryQueue = {
+  async enqueue(event: WebhookEvent, meta: { reason: string }) {
+    const nextAttempt = (event.attempt ?? 0) + 1;
+    if (nextAttempt > MAX_ATTEMPTS) {
+      await redis.lpush('webhook:dead_letter', JSON.stringify({ event, meta }));
+      return { deadLettered: true };
+    }
+    const runAt = Date.now() + computeBackoffMs(nextAttempt);
+    const payload = JSON.stringify({ ...event, attempt: nextAttempt });
+    await redis.zadd('webhook:retry_zset', runAt, payload);
+    return { deadLettered: false, runAt };
+  },
+};
diff --git a/src/infra/metrics.ts b/src/infra/metrics.ts
--- a/src/infra/metrics.ts
+++ b/src/infra/metrics.ts
@@ -22,6 +22,14 @@ export const metrics = {
   increment(name: string, tags: Record<string, string> = {}) {
     statsd.increment(name, tags);
   },
+  gaugeDeadLetterDepth(depth: number) {
+    statsd.gauge('webhook.dead_letter.depth', depth);
+    if (depth >= 20) {
+      alertClient.notify('slack:#billing-alerts', {
+        message: \`Dead-letter webhook queue reached \${depth} items\`,
+      });
+    }
+  },
 };
diff --git a/src/billing/__tests__/webhookHandler.test.ts b/src/billing/__tests__/webhookHandler.test.ts
--- a/src/billing/__tests__/webhookHandler.test.ts
+++ b/src/billing/__tests__/webhookHandler.test.ts
@@ -14,6 +14,26 @@ describe('handlePaymentWebhook', () => {
+  it('returns 200 duplicate without calling captureOnce twice', async () => {
+    redis.set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
+
+    const first = await handlePaymentWebhook(sampleEvent);
+    const second = await handlePaymentWebhook(sampleEvent);
+
+    expect(first).toEqual({ status: 200, duplicate: false });
+    expect(second).toEqual({ status: 200, duplicate: true });
+    expect(orderService.captureOnce).toHaveBeenCalledTimes(1);
+  });
+
+  it('releases lock and enqueues retry when captureOnce throws', async () => {
+    redis.set.mockResolvedValueOnce('OK');
+    orderService.captureOnce.mockRejectedValueOnce(new Error('PG timeout'));
+
+    const res = await handlePaymentWebhook(sampleEvent);
+    expect(res).toEqual({ status: 202, duplicate: false, queuedRetry: true });
+    expect(redis.del).toHaveBeenCalledWith('webhook:idem:idem_991');
+    expect(retryQueue.enqueue).toHaveBeenCalledTimes(1);
+  });
 });
diff --git a/src/billing/__tests__/retryQueue.test.ts b/src/billing/__tests__/retryQueue.test.ts
--- a/src/billing/__tests__/retryQueue.test.ts
+++ b/src/billing/__tests__/retryQueue.test.ts
@@ -1,4 +1,22 @@
+describe('retryQueue', () => {
+  it('doubles backoff delay per attempt up to MAX_ATTEMPTS', () => {
+    expect(computeBackoffMs(1)).toBeGreaterThanOrEqual(1500);
+    expect(computeBackoffMs(3)).toBeGreaterThanOrEqual(6000);
+  });
+
+  it('moves event to dead-letter list after 5th failure', async () => {
+    const res = await retryQueue.enqueue({ ...sampleEvent, attempt: 5 }, { reason: 'timeout' });
+    expect(res.deadLettered).toBe(true);
+    expect(redis.lpush).toHaveBeenCalledWith('webhook:dead_letter', expect.any(String));
+  });
+});
diff --git a/src/orders/orderService.ts b/src/orders/orderService.ts
--- a/src/orders/orderService.ts
+++ b/src/orders/orderService.ts
@@ -62,5 +62,5 @@ export const orderService = {
-  async capture(orderId: string) {
-    return db.orders.update({ where: { id: orderId }, data: { status: 'PAID' } });
-  },
+  async capture(orderId: string) {
+    return db.orders.update({ where: { id: orderId }, data: { status: 'PAID' } });
+  },
diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml
--- a/pnpm-lock.yaml
+++ b/pnpm-lock.yaml
@@ -410,4 +410,6 @@ packages:
   ioredis@5.4.2:
     resolution: { integrity: sha512-example-hash }
+  statsd-client@1.2.0:
+    resolution: { integrity: sha512-example-statsd }
diff --git a/src/billing/legacyUtils.ts b/src/billing/legacyUtils.ts
--- a/src/billing/legacyUtils.ts
+++ b/src/billing/legacyUtils.ts
@@ -8,5 +8,1 @@ export function normalizeCurrency(code: string) {
-export function normalizeCurrency(code: string): 'KRW' | 'USD' {
-  const trimmed = code.trim().toUpperCase();
-  if (trimmed === 'KRW') return 'KRW';
-  return 'USD';
-}
diff --git a/src/billing/currency.ts b/src/billing/currency.ts
--- a/src/billing/currency.ts
+++ b/src/billing/currency.ts
@@ -1,1 +1,5 @@
+export function normalizeCurrency(code: string): 'KRW' | 'USD' {
+  const trimmed = code.trim().toUpperCase();
+  if (trimmed === 'KRW') return 'KRW';
+  return 'USD';
+}
diff --git a/src/billing/signature.ts b/src/billing/signature.ts
--- a/src/billing/signature.ts
+++ b/src/billing/signature.ts
@@ -12,4 +12,4 @@ export function verifyWebhookHeader(rawBody: string, header: string) {
-  const expectedDigest = hmacSha256(rawBody, secretKey);
-  return timingSafeEqual(expectedDigest, header);
+  const computedSignature = hmacSha256(rawBody, secretKey);
+  return timingSafeEqual(computedSignature, header);
`;

export async function createDemoSession(): Promise<ReviewSession> {
  const parsedHunks = parseUnifiedDiff(DEMO_UNIFIED_DIFF);
  const symbolGraph = buildSymbolGraph(parsedHunks);
  const hunks = parsedHunks.map((h) => {
    const base = {
      ...h,
      canExpandContext: false,
      symbols: symbolGraph.hunkSymbols.get(h.id),
    };
    if (h.filePath.endsWith('webhookHandler.ts') && !h.isNoise) {
      return {
        ...base,
        externalCallers: [
          {
            symbol: 'handlePaymentWebhook',
            filePath: 'src/workers/webhookReplayWorker.ts',
            line: 47,
            preview: 'const res = await handlePaymentWebhook(job.payload);',
          },
          {
            symbol: 'handlePaymentWebhook',
            filePath: 'src/jobs/reconcilePayments.ts',
            line: 112,
            preview: 'await handlePaymentWebhook(missedEvent);',
          },
        ],
      };
    }
    if (h.filePath.endsWith('retryQueue.ts') && !h.isNoise) {
      return {
        ...base,
        externalCallers: [
          {
            symbol: 'retryQueue',
            filePath: 'src/workers/retryConsumer.ts',
            line: 29,
            preview: 'const due = await redis.zrangebyscore("webhook:retry_zset", 0, Date.now());',
          },
        ],
      };
    }
    return base;
  });
  const availableCliEngines = await detectAvailableCliEngines();
  const diffHash = computeDiffHash(hunks);

  const findIds = (pred: (h: DiffHunk) => boolean) => hunks.filter(pred).map((h) => h.id);

  const rawGroups: FeatureGroup[] = [
    {
      id: 'grp-idempotency',
      title: '웹훅 멱등성 키 검증',
      summary:
        '중복 결제 웹훅이 동시에 들어올 때 같은 주문이 이중 승인되지 않도록 Redis NX 락을 먼저 확보하고, 이미 처리된 요청은 즉시 200 duplicate로 응답하도록 바꿨습니다.',
      kind: 'feature',
      logicHunkIds: findIds(
        (h) =>
          !h.isNoise &&
          !h.isTest &&
          (h.filePath.endsWith('webhook.types.ts') ||
            h.filePath.endsWith('webhookHandler.ts') ||
            h.filePath.endsWith('webhooks.ts')),
      ),
      testHunkIds: findIds((h) => h.filePath.endsWith('webhookHandler.test.ts')),
      noiseHunkIds: [],
    },
    {
      id: 'grp-retry-queue',
      title: '지수 백오프 재시도 큐 및 DLQ',
      summary:
        '결제 승인 실패 시 1.5초부터 지수 백오프와 지터를 더해 Sorted Set으로 재시도를 예약하고, 5회 초과 실패 건은 dead-letter 큐로 격리합니다.',
      kind: 'feature',
      logicHunkIds: findIds((h) => h.filePath.endsWith('retryQueue.ts')),
      testHunkIds: findIds((h) => h.filePath.endsWith('retryQueue.test.ts')),
      noiseHunkIds: [],
    },
    {
      id: 'grp-metrics',
      title: '데드레터 적체 알림 메트릭',
      summary:
        'DLQ 길이가 20건 이상 쌓이면 결제 알림 채널로 슬랙 경보를 보내 장애를 즉시 감지하도록 지표를 추가했습니다.',
      kind: 'feature',
      logicHunkIds: findIds((h) => h.filePath.endsWith('metrics.ts')),
      testHunkIds: [],
      noiseHunkIds: [],
    },
  ];

  const { groups: mappedGroups, coverage } = enforceCompleteMapping(rawGroups, hunks);
  const hunkRecord: Record<string, DiffHunk> = {};
  for (const h of hunks) hunkRecord[h.id] = h;
  const groups = attachRiskSignals(mappedGroups, hunkRecord);

  const handlerHunk = hunks.find((h) => h.filePath.endsWith('webhookHandler.ts') && !h.isNoise);
  const retryHunk = hunks.find((h) => h.filePath.endsWith('retryQueue.ts') && !h.isNoise);

  return {
    id: 'demo-418',
    diffHash,
    cached: false,
    headSha: 'demo-head-sha',
    repoRoot: process.cwd(),
    generatedAt: new Date().toISOString(),
    engine: 'heuristic',
    engineLabel: '휴리스틱 (파일·심볼 기반)',
    availableCliEngines,
    meta: {
      kind: 'git-diff',
      title: '결제 웹훅 멱등성 키 검증 및 지수 백오프 재시도 추가',
      subtitle: 'main ← feat/webhook-idempotency',
      body: [
        '## 배경',
        '',
        'PG사 웹훅이 네트워크 지연으로 중복 전송될 때 결제가 두 번 승인되는 이슈를 막고, 일시적 실패 건은 유실 없이 재시도하도록 처리 구조를 보강했습니다.',
        '',
        '## 변경 사항',
        '',
        '- `WebhookEvent` / `WebhookHandleResult` 타입에 `idempotencyKey`, `duplicate`, `queuedRetry` 필드 추가',
        '- Redis `SET NX EX 86400` 기반 멱등성 락으로 중복 웹훅을 `200 { duplicate: true }`로 즉시 응답',
        '- 처리 실패 시 락을 해제하고 지수 백오프(`1.5s * 2^(n-1) + jitter`, 최대 5회) 재시도 큐에 적재',
        '- 5회 초과 실패 건은 `webhook:dead_letter` 큐로 격리하고 20건 이상 적체 시 `#billing-alerts` 경보 발송',
        '',
        '## 확인 항목',
        '',
        '- [x] 중복 웹훅 수신 시 `captureOnce`가 1회만 호출되는지 단위 테스트 추가',
        '- [x] 5회 초과 실패 시 DLQ 이동 경로 검증',
        '- [ ] 스테이징 환경에서 Redis 타임아웃 시 락 해제 동작 점검',
      ].join('\n'),
      commitMessages: [
        'feat(billing): 웹훅 멱등성 키 타입 및 핸들러 락 추가',
        'feat(billing): Redis Sorted Set 기반 지수 백오프 재시도 큐 구현',
        'feat(metrics): 데드레터 적체 건수 경보 지표 추가',
        'test(billing): 중복 수신 및 DLQ 격리 단위 테스트 추가',
      ],
      prNumber: 418,
      baseRef: 'main',
      headRef: 'feat/webhook-idempotency',
      author: 'sample-dev',
      repoName: 'billing-service (demo)',
      isSynthetic: true,
    },
    coverage,
    groups,
    hunks: hunkRecord,
    existingComments: [
      {
        id: 9001,
        filePath: 'src/billing/webhookHandler.ts',
        line: 43,
        side: 'RIGHT',
        author: 'minji-k',
        body: [
          'Redis NX 락 TTL 24시간이면 PG 재전송 주기는 충분해 보입니다. 다만 `captureOnce` 타임아웃 시 락 해제까지 실패하면 어떻게 되나요?',
          '',
          '```ts',
          'await redis.del(lockKey).catch((e) => logger.warn("unlock failed", { e }));',
          '```',
        ].join('\n'),
        createdAt: '2026-12-29T10:15:00Z',
      },
    ],
    delta: {
      previousSha: 'a1b2c3d',
      previousSeenAt: '2026-12-29T09:30:00Z',
      changedHunkIds: [handlerHunk?.id, retryHunk?.id].filter((x): x is string => Boolean(x)),
    },
    symbolNotes: {
      WebhookEvent: '결제 웹훅 페이로드 타입. 멱등성 키와 재시도 횟수 필드 포함',
      WebhookHandleResult: '웹훅 처리 결과 응답 스키마 (200/202/409 상태 및 중복 여부)',
      handlePaymentWebhook: 'Redis NX 락으로 중복 웹훅을 막고 실패 시 재시도 큐에 적재',
      computeBackoffMs: '시도 횟수에 따라 1.5초 기준 지수 백오프 + 지터 지연 계산',
      retryQueue: 'Redis Sorted Set 기반 재시도 예약 및 5회 초과 시 DLQ 격리',
      gaugeDeadLetterDepth: 'DLQ 적체 건수를 기록하고 20건 이상이면 슬랙 경보 발송',
      normalizeCurrency: '통화 코드를 KRW/USD로 정규화하는 유틸 함수',
      verifyWebhookHeader: 'HMAC-SHA256 서명을 타이밍 세이프 방식으로 검증',
    },
  };
}
