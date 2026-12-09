import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  computeShardedDailyToken,
  generateIstTimeSlots,
  getIstDailyCounterId,
  getIstDateKey,
  getIstHoursAndMinutes,
  getIstSlotId,
  getIstStartOfDay,
} from '../utils/istTime.ts';

const PROJECT_ID = 'studio-7053793264-2537e';
const PROJECT_NUMBER = '85567793047';

process.env.FIREBASE_PROJECT_ID = PROJECT_ID;
process.env.FIREBASE_PROJECT_NUMBER = PROJECT_NUMBER;
process.env.ENFORCE_APP_CHECK = 'true';

const { handleApiRequest } = await import('../server/apiHandler.ts');

function signRs256Jwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid: string
): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString(
    'base64url'
  );
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.sign(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    privateKey
  );
  return `${headerB64}.${payloadB64}.${signature.toString('base64url')}`;
}

describe('IST Timezone & Sharded Daily Token Counter', () => {
  it('handles UTC midnight vs IST midnight boundary accurately (18:29 UTC vs 18:30 UTC)', () => {
    // 2026-12-09 18:29:00 UTC == 2026-12-09 23:59:00 IST
    const beforeIstMidnight = new Date('2026-12-09T18:29:00.000Z');
    assert.equal(getIstDateKey(beforeIstMidnight), '2026-12-09');
    assert.deepEqual(getIstHoursAndMinutes(beforeIstMidnight), { hour: 23, minute: 59 });

    // 2026-12-09 18:30:00 UTC == 2026-12-10 00:00:00 IST (daily reset!)
    const atIstMidnight = new Date('2026-12-09T18:30:00.000Z');
    assert.equal(getIstDateKey(atIstMidnight), '2026-12-10');
    assert.deepEqual(getIstHoursAndMinutes(atIstMidnight), { hour: 0, minute: 0 });
    assert.equal(getIstStartOfDay(atIstMidnight).toISOString(), '2026-12-09T18:30:00.000Z');

    // Counter ID resets at IST midnight, not UTC midnight
    assert.equal(getIstDailyCounterId(beforeIstMidnight, 3), 'ist_2026-12-09_s3');
    assert.equal(getIstDailyCounterId(atIstMidnight, 3), 'ist_2026-12-10_s3');
  });

  it('generates deterministic IST slot IDs and restricts generated slots to 08:00-19:45 IST', () => {
    const sample = new Date('2026-12-09T03:00:00.000Z'); // 08:30 IST
    const slots = generateIstTimeSlots(sample);
    assert.ok(slots.length > 0);
    for (const slot of slots) {
      const { hour } = getIstHoursAndMinutes(slot);
      assert.ok(hour >= 8 && hour < 20, `Slot hour ${hour} IST must be within 08..19`);
    }
    const firstSlotId = getIstSlotId(slots[0]);
    assert.match(firstSlotId, /^ist_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/);
    assert.equal(firstSlotId, 'ist_2026-12-09_08-30');
  });

  it('assigns strictly unique tokens across 10 shards through 999 -> 1000+ rollover within 101..9999', () => {
    const seen = new Set<number>();
    for (let count = 1; count <= 200; count++) {
      for (let shard = 0; shard < 10; shard++) {
        const token = computeShardedDailyToken(shard, count);
        assert.ok(token >= 101 && token <= 9999, `Token ${token} out of bounds`);
        assert.equal(seen.has(token), false, `Duplicate token ${token}`);
        seen.add(token);
      }
    }
    assert.equal(seen.size, 2000);
    assert.ok([...seen].some((t) => t > 999), 'Must roll past 999 cleanly without truncating');
  });
});

describe('API Security, JWT/AppCheck Verification, Price Integrity & Cancel Concurrency', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, string>;
  const kid = 'test-key-1';

  const originalFetch = globalThis.fetch;

  interface MockDbState {
    isStoreOpen: boolean;
    menuItems: Record<string, { price: number; name: string; stockCount: number }>;
    orders: Record<
      string,
      {
        userId: string;
        status: string;
        slotId: string;
        paymentMethod: string;
        refundStatus: string;
        items: Array<{ menuItemId: string; quantity: number }>;
      }
    >;
    slots: Record<string, { currentOrders: number; maxOrders: number; status: string }>;
    conflictFirstCounterAttempt: boolean;
    cancelCommitRaceResult: 'NONE' | 'CONCURRENT_CANCEL' | 'KITCHEN_PREPARING';
    lastCommittedOrderBody: Record<string, unknown> | null;
    cancelCommitsAttempted: number;
  }

  let dbState: MockDbState;

  function makeValidIdToken(uid = 'student-1', overrides: Record<string, unknown> = {}) {
    const nowSec = Math.floor(Date.now() / 1000);
    return signRs256Jwt(
      {
        aud: PROJECT_ID,
        iss: `https://securetoken.google.com/${PROJECT_ID}`,
        sub: uid,
        email: `${uid}@aits-tpt.edu.in`,
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 3600,
        ...overrides,
      },
      privateKey,
      kid
    );
  }

  function makeValidAppCheckToken(overrides: Record<string, unknown> = {}) {
    const nowSec = Math.floor(Date.now() / 1000);
    return signRs256Jwt(
      {
        aud: [`projects/${PROJECT_NUMBER}`],
        iss: `https://firebaseappcheck.googleapis.com/${PROJECT_NUMBER}`,
        sub: 'app-id-web',
        exp: nowSec + 3600,
        ...overrides,
      },
      privateKey,
      kid
    );
  }

  function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });
  }

  before(() => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('googleapis.com/service_accounts') || url.includes('firebaseappcheck.googleapis.com')) {
        return jsonResponse({ keys: [{ ...jwk, kid, alg: 'RS256', use: 'sig' }] }, 200, {
          'cache-control': 'public, max-age=3600',
        });
      }

      if (url.endsWith('/settings/general')) {
        return jsonResponse({
          fields: { isStoreOpen: { booleanValue: dbState.isStoreOpen } },
        });
      }

      if (url.includes(':runQuery')) {
        return jsonResponse([]);
      }

      if (url.includes('/menuItems/')) {
        const id = decodeURIComponent(url.split('/menuItems/')[1].split('?')[0]);
        const item = dbState.menuItems[id];
        if (!item) return jsonResponse({ error: 'not found' }, 404);
        return jsonResponse({
          updateTime: '2026-12-09T00:00:00.000Z',
          fields: {
            name: { stringValue: item.name },
            price: { doubleValue: item.price },
            isAvailable: { booleanValue: item.stockCount > 0 },
            stockCount: { integerValue: String(item.stockCount) },
          },
        });
      }

      if (url.includes('/timeSlots/')) {
        const id = decodeURIComponent(url.split('/timeSlots/')[1].split('?')[0]);
        const slot = dbState.slots[id];
        if (!slot) return jsonResponse({ error: 'not found' }, 404);
        return jsonResponse({
          updateTime: '2026-12-09T00:00:00.000Z',
          fields: {
            id: { stringValue: id },
            maxOrders: { integerValue: String(slot.maxOrders) },
            currentOrders: { integerValue: String(slot.currentOrders) },
            status: { stringValue: slot.status },
          },
        });
      }

      if (url.includes('/users/')) {
        return jsonResponse({
          updateTime: '2026-12-09T00:00:00.000Z',
          fields: { phone: { stringValue: '9876543210' } },
        });
      }

      if (url.includes('/dailyCounters/')) {
        return jsonResponse({ error: 'not found' }, 404);
      }

      if (url.includes('/orders/')) {
        const id = decodeURIComponent(url.split('/orders/')[1].split('?')[0]);
        const ord = dbState.orders[id];
        if (!ord) return jsonResponse({ error: 'not found' }, 404);
        return jsonResponse({
          updateTime: '2026-12-09T00:00:00.000Z',
          fields: {
            userId: { stringValue: ord.userId },
            status: { stringValue: ord.status },
            slotId: { stringValue: ord.slotId },
            paymentMethod: { stringValue: ord.paymentMethod },
            refundStatus: { stringValue: ord.refundStatus },
            items: {
              arrayValue: {
                values: ord.items.map((it) => ({
                  mapValue: {
                    fields: {
                      menuItemId: { stringValue: it.menuItemId },
                      quantity: { integerValue: String(it.quantity) },
                    },
                  },
                })),
              },
            },
          },
        });
      }

      if (url.endsWith(':commit')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as {
          writes?: Array<{ update?: { name?: string; fields?: Record<string, unknown> } }>;
        };
        const writes = parsed.writes || [];
        const orderWrite = writes.find((w) => w.update?.name?.includes('/orders/'));
        const isCancelCommit =
          orderWrite?.update?.fields &&
          (orderWrite.update.fields.status as { stringValue?: string })?.stringValue === 'CANCELLED';

        if (isCancelCommit) {
          dbState.cancelCommitsAttempted += 1;
          const targetId = orderWrite.update!.name!.split('/orders/')[1];
          if (dbState.cancelCommitRaceResult === 'CONCURRENT_CANCEL') {
            dbState.orders[targetId].status = 'CANCELLED';
            return jsonResponse({ error: { status: 'ABORTED' } }, 409);
          }
          if (dbState.cancelCommitRaceResult === 'KITCHEN_PREPARING') {
            dbState.orders[targetId].status = 'PREPARING';
            return jsonResponse({ error: { status: 'ABORTED' } }, 409);
          }
          dbState.orders[targetId].status = 'CANCELLED';
          return jsonResponse({ writeResults: [] }, 200);
        }

        if (dbState.conflictFirstCounterAttempt) {
          dbState.conflictFirstCounterAttempt = false;
          return jsonResponse({ error: { status: 'ABORTED' } }, 409);
        }

        if (orderWrite?.update?.fields) {
          dbState.lastCommittedOrderBody = orderWrite.update.fields;
        }
        return jsonResponse({ writeResults: [] }, 200);
      }

      return jsonResponse({ error: 'unhandled url' }, 500);
    }) as typeof fetch;
  });

  after(() => {
    globalThis.fetch = originalFetch;
  });

  function resetDb() {
    dbState = {
      isStoreOpen: true,
      menuItems: {
        biryani_1: { name: 'Chicken Biryani', price: 120, stockCount: 25 },
      },
      orders: {
        ord_pending: {
          userId: 'student-1',
          status: 'PENDING',
          slotId: 'ist_2026-12-09_13-15',
          paymentMethod: 'UPI_QR',
          refundStatus: 'NONE',
          items: [{ menuItemId: 'biryani_1', quantity: 2 }],
        },
        ord_cancelled: {
          userId: 'student-1',
          status: 'CANCELLED',
          slotId: 'ist_2026-12-09_13-15',
          paymentMethod: 'UPI_QR',
          refundStatus: 'PENDING',
          items: [{ menuItemId: 'biryani_1', quantity: 2 }],
        },
      },
      slots: {
        'ist_2026-12-09_13-15': { currentOrders: 5, maxOrders: 150, status: 'available' },
      },
      conflictFirstCounterAttempt: false,
      cancelCommitRaceResult: 'NONE',
      lastCommittedOrderBody: null,
      cancelCommitsAttempted: 0,
    };
  }

  it('rejects missing, expired, wrong-aud, wrong-iss JWTs and missing/invalid App Check', async () => {
    resetDb();
    const futureIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const body = {
      items: [{ id: 'biryani_1', quantity: 1 }],
      slotId: 'ist_2026-12-09_13-15',
      scheduledTimeIso: futureIso,
      transactionId: '123456789012',
      customerName: 'Student',
      customerMobile: '9876543210',
      paymentMethod: 'UPI_QR',
    };

    // Missing App Check when ENFORCE_APP_CHECK=true
    const noAppCheck = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: { authorization: `Bearer ${makeValidIdToken()}` },
      body,
    });
    assert.equal(noAppCheck.status, 401);

    // Wrong aud JWT
    const badAud = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: {
        authorization: `Bearer ${makeValidIdToken('student-1', { aud: 'wrong-project' })}`,
        'x-firebase-appcheck': makeValidAppCheckToken(),
      },
      body,
    });
    assert.equal(badAud.status, 401);

    // Wrong iss JWT
    const badIss = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: {
        authorization: `Bearer ${makeValidIdToken('student-1', {
          iss: 'https://evil.example.com',
        })}`,
        'x-firebase-appcheck': makeValidAppCheckToken(),
      },
      body,
    });
    assert.equal(badIss.status, 401);

    // Expired JWT
    const expiredJwt = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: {
        authorization: `Bearer ${makeValidIdToken('student-1', {
          exp: Math.floor(Date.now() / 1000) - 60,
        })}`,
        'x-firebase-appcheck': makeValidAppCheckToken(),
      },
      body,
    });
    assert.equal(expiredJwt.status, 401);

    // Bad App Check aud
    const badAppCheck = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: {
        authorization: `Bearer ${makeValidIdToken()}`,
        'x-firebase-appcheck': makeValidAppCheckToken({ aud: ['projects/999999'] }),
      },
      body,
    });
    assert.equal(badAppCheck.status, 401);
  });

  it('rejects closed store, rejects past slots, ignores forged prices, and retries shard conflict', async () => {
    resetDb();
    const validHeaders = {
      authorization: `Bearer ${makeValidIdToken()}`,
      'x-firebase-appcheck': makeValidAppCheckToken(),
    };

    // Closed store check
    dbState.isStoreOpen = false;
    const closedRes = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: validHeaders,
      body: {
        items: [{ id: 'biryani_1', quantity: 2 }],
        slotId: 'ist_2026-12-09_13-15',
        scheduledTimeIso: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        transactionId: '123456789012',
        customerName: 'Student',
        customerMobile: '9876543210',
        paymentMethod: 'UPI_QR',
      },
    });
    assert.equal(closedRes.status, 403);
    assert.equal(closedRes.body.code, 'STORE_CLOSED');

    // Past slot check
    dbState.isStoreOpen = true;
    const pastRes = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: validHeaders,
      body: {
        items: [{ id: 'biryani_1', quantity: 2 }],
        slotId: 'ist_2026-12-09_13-15',
        scheduledTimeIso: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
        transactionId: '123456789012',
        customerName: 'Student',
        customerMobile: '9876543210',
        paymentMethod: 'UPI_QR',
      },
    });
    assert.equal(pastRes.status, 400);

    // Authoritative server pricing + shard retry on conflict
    dbState.conflictFirstCounterAttempt = true;
    const createRes = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/create',
      headers: validHeaders,
      body: {
        items: [{ id: 'biryani_1', quantity: 2 }],
        totalAmount: 1, // forged total ignored by server
        slotId: 'ist_2026-12-09_13-15',
        scheduledTimeIso: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        transactionId: '123456789012',
        customerName: 'Student',
        customerMobile: '9876543210',
        paymentMethod: 'UPI_QR',
      },
    });
    assert.equal(createRes.status, 200);
    assert.equal(createRes.body.totalAmount, 240);
    assert.ok(
      Number(createRes.body.orderToken) >= 101 && Number(createRes.body.orderToken) <= 9999
    );
  });

  it('handles double-cancel idempotently and fails cleanly if kitchen moved to PREPARING', async () => {
    resetDb();
    const validHeaders = {
      authorization: `Bearer ${makeValidIdToken('student-1')}`,
      'x-firebase-appcheck': makeValidAppCheckToken(),
    };

    // Already cancelled order -> idempotent 200 with zero Firestore commits
    const alreadyRes = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/ord_cancelled/cancel',
      headers: validHeaders,
      body: { reason: 'Double tap' },
    });
    assert.equal(alreadyRes.status, 200);
    assert.equal(alreadyRes.body.alreadyCancelled, true);
    assert.equal(dbState.cancelCommitsAttempted, 0);

    // Concurrent double-cancel commit conflict -> re-reads CANCELLED -> idempotent 200
    dbState.cancelCommitRaceResult = 'CONCURRENT_CANCEL';
    const raceCancelRes = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/ord_pending/cancel',
      headers: validHeaders,
      body: { reason: 'Double tap race' },
    });
    assert.equal(raceCancelRes.status, 200);
    assert.equal(raceCancelRes.body.alreadyCancelled, true);

    // Kitchen PREPARING race -> 409 Conflict
    resetDb();
    dbState.cancelCommitRaceResult = 'KITCHEN_PREPARING';
    const kitchenRaceRes = await handleApiRequest({
      method: 'POST',
      path: '/api/orders/ord_pending/cancel',
      headers: validHeaders,
      body: { reason: 'Late cancel' },
    });
    assert.equal(kitchenRaceRes.status, 409);
  });
});
