import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'canteen-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

let testEnv;

function futureSlotDate(minutesAhead = 30) {
  return new Date(Date.now() + minutesAhead * 60 * 1000);
}

function validOrderBase(uid, overrides = {}) {
  const scheduled = futureSlotDate(30);
  return {
    userId: uid,
    userEmail: `${uid}@aits-tpt.edu.in`,
    customerName: 'Test Student',
    customerMobile: '9876543210',
    items: [
      {
        menuItemId: 'biryani_1',
        name: 'Chicken Biryani',
        price: 120,
        quantity: 1,
      },
    ],
    totalAmount: 120,
    status: 'PENDING',
    scheduledTime: Timestamp.fromDate(scheduled),
    slotId: 'ist_2026-12-09_13-15',
    transactionId: '123456789012',
    pickupCode: '4821',
    orderToken: 101,
    paymentMethod: 'UPI_QR',
    refundStatus: 'NONE',
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

describe('Firestore Security Rules — Attack Cases & Concurrency Guards', () => {
  before(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
        port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080),
      },
    });
  });

  after(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'settings', 'general'), { isStoreOpen: true });
      await setDoc(doc(db, 'menuItems', 'biryani_1'), {
        name: 'Chicken Biryani',
        price: 120,
        category: 'lunch',
        isAvailable: true,
        stockCount: 25,
      });
      await setDoc(doc(db, 'menuItems', 'samosa_1'), {
        name: 'Samosa',
        price: 20,
        category: 'snacks',
        isAvailable: true,
        stockCount: 40,
      });
      await setDoc(doc(db, 'timeSlots', 'ist_2026-12-09_13-15'), {
        id: 'ist_2026-12-09_13-15',
        startTime: Timestamp.fromDate(futureSlotDate(30)),
        maxOrders: 150,
        currentOrders: 5,
        status: 'available',
      });
      await setDoc(doc(db, 'users', 'alice'), {
        uid: 'alice',
        email: 'alice@aits-tpt.edu.in',
        displayName: 'Alice',
        role: 'USER',
        verified: true,
        phone: '9876543210',
      });
      await setDoc(doc(db, 'users', 'bob'), {
        uid: 'bob',
        email: 'bob@aits-tpt.edu.in',
        displayName: 'Bob',
        role: 'USER',
        verified: true,
        phone: '9876543211',
      });
    });
  });

  it('Attack 1a: blocks non-admin from setting menu item stockCount to 0 standalone', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertFails(
      updateDoc(doc(aliceDb, 'menuItems', 'biryani_1'), {
        stockCount: 0,
        isAvailable: false,
      })
    );
  });

  it('Attack 1b: blocks setting stockCount to 0 by faking lastOrderTime without creating an order', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    const batch = writeBatch(aliceDb);
    batch.update(doc(aliceDb, 'users', 'alice'), {
      lastOrderTime: serverTimestamp(),
      lastOrderId: 'fake_nonexistent_order',
    });
    batch.update(doc(aliceDb, 'menuItems', 'biryani_1'), {
      stockCount: 0,
      isAvailable: false,
    });
    await assertFails(batch.commit());
  });

  it('Attack 1c: blocks draining unrelated high-value item stock to 0 alongside a tiny order', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    const batch = writeBatch(aliceDb);
    const orderId = 'order_tiny_attack_1';
    batch.set(
      doc(aliceDb, 'orders', orderId),
      validOrderBase('alice', {
        items: [{ menuItemId: 'samosa_1', name: 'Samosa', price: 20, quantity: 1 }],
        totalAmount: 20,
      })
    );
    batch.update(doc(aliceDb, 'users', 'alice'), {
      lastOrderTime: serverTimestamp(),
      lastOrderId: orderId,
    });
    // Attacker tries to zero out 25 Biryanis (₹3000) under cover of a ₹20 Samosa order
    batch.update(doc(aliceDb, 'menuItems', 'biryani_1'), {
      stockCount: 0,
      isAvailable: false,
    });
    await assertFails(batch.commit());
  });

  it('Attack 2a: blocks bumping timeSlots currentOrders without an order', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertFails(
      updateDoc(doc(aliceDb, 'timeSlots', 'ist_2026-12-09_13-15'), {
        id: 'ist_2026-12-09_13-15',
        maxOrders: 150,
        currentOrders: 6,
        status: 'available',
      })
    );
  });

  it('Attack 2b: blocks creating or bumping a different slot than the order slotId', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    const batch = writeBatch(aliceDb);
    const orderId = 'order_wrong_slot_1';
    batch.set(
      doc(aliceDb, 'orders', orderId),
      validOrderBase('alice', { slotId: 'ist_2026-12-09_13-15' })
    );
    batch.update(doc(aliceDb, 'users', 'alice'), {
      lastOrderTime: serverTimestamp(),
      lastOrderId: orderId,
    });
    batch.set(doc(aliceDb, 'timeSlots', 'ist_2026-12-09_14-00'), {
      id: 'ist_2026-12-09_14-00',
      startTime: Timestamp.fromDate(futureSlotDate(60)),
      maxOrders: 150,
      currentOrders: 1,
      status: 'available',
    });
    await assertFails(batch.commit());
  });

  it('Attack 3: blocks forging order totalAmount below catalog item price * quantity', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    const batch = writeBatch(aliceDb);
    const orderId = 'order_forged_total_1';
    batch.set(
      doc(aliceDb, 'orders', orderId),
      validOrderBase('alice', {
        items: [{ menuItemId: 'biryani_1', name: 'Chicken Biryani', price: 1, quantity: 2 }],
        totalAmount: 2, // real catalog price is 120 * 2 = 240
      })
    );
    batch.update(doc(aliceDb, 'users', 'alice'), {
      lastOrderTime: serverTimestamp(),
      lastOrderId: orderId,
    });
    batch.update(doc(aliceDb, 'timeSlots', 'ist_2026-12-09_13-15'), {
      id: 'ist_2026-12-09_13-15',
      maxOrders: 150,
      currentOrders: 6,
      status: 'available',
    });
    await assertFails(batch.commit());
  });

  it('Attack 4a: blocks user self-promoting to ADMIN on create or update', async () => {
    const eveDb = testEnv.authenticatedContext('eve').firestore();
    await assertFails(
      setDoc(doc(eveDb, 'users', 'eve'), {
        uid: 'eve',
        email: 'eve@aits-tpt.edu.in',
        displayName: 'Eve',
        role: 'ADMIN',
        verified: true,
      })
    );

    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertFails(
      updateDoc(doc(aliceDb, 'users', 'alice'), { role: 'ADMIN' })
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'users', 'alice'), { verified: false })
    );
  });

  it('Attack 4b: blocks reading another user PII document', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertFails(getDoc(doc(aliceDb, 'users', 'bob')));
  });

  it('Attack 5: allows cancel once and blocks cancelling twice / double restoring stock', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'orders', 'order_cancel_once'), {
        ...validOrderBase('alice'),
        createdAt: Timestamp.now(),
      });
    });

    const aliceDb = testEnv.authenticatedContext('alice').firestore();

    // First cancel MUST succeed (order -> CANCELLED, stock +1, slot -1, user lastCancelTime)
    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        tx.update(doc(aliceDb, 'orders', 'order_cancel_once'), {
          status: 'CANCELLED',
          cancellationReason: 'Changed mind',
          refundStatus: 'PENDING',
        });
        tx.update(doc(aliceDb, 'users', 'alice'), {
          lastCancelTime: serverTimestamp(),
          lastCancelledOrderId: 'order_cancel_once',
        });
        tx.update(doc(aliceDb, 'menuItems', 'biryani_1'), {
          stockCount: 26,
          isAvailable: true,
        });
        tx.update(doc(aliceDb, 'timeSlots', 'ist_2026-12-09_13-15'), {
          id: 'ist_2026-12-09_13-15',
          maxOrders: 150,
          currentOrders: 4,
          status: 'available',
        });
      })
    );

    // Second cancel MUST fail (cannot cancel twice or double-restore stock)
    await assertFails(
      runTransaction(aliceDb, async (tx) => {
        tx.update(doc(aliceDb, 'orders', 'order_cancel_once'), {
          status: 'CANCELLED',
          cancellationReason: 'Cancel again',
          refundStatus: 'PENDING',
        });
        tx.update(doc(aliceDb, 'users', 'alice'), {
          lastCancelTime: serverTimestamp(),
          lastCancelledOrderId: 'order_cancel_once',
        });
        tx.update(doc(aliceDb, 'menuItems', 'biryani_1'), {
          stockCount: 27,
          isAvailable: true,
        });
        tx.update(doc(aliceDb, 'timeSlots', 'ist_2026-12-09_13-15'), {
          id: 'ist_2026-12-09_13-15',
          maxOrders: 150,
          currentOrders: 3,
          status: 'available',
        });
      })
    );
  });

  it('Attack 6: blocks order creation when store is closed or slot time is in the past', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();

    // Past slot attack (1 hour in past)
    const pastBatch = writeBatch(aliceDb);
    const pastOrderId = 'order_past_slot_1';
    pastBatch.set(
      doc(aliceDb, 'orders', pastOrderId),
      validOrderBase('alice', {
        scheduledTime: Timestamp.fromDate(new Date(Date.now() - 60 * 60 * 1000)),
      })
    );
    pastBatch.update(doc(aliceDb, 'users', 'alice'), {
      lastOrderTime: serverTimestamp(),
      lastOrderId: pastOrderId,
    });
    await assertFails(pastBatch.commit());

    // Store closed attack
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'settings', 'general'), { isStoreOpen: false });
    });

    const closedBatch = writeBatch(aliceDb);
    const closedOrderId = 'order_closed_store_1';
    closedBatch.set(doc(aliceDb, 'orders', closedOrderId), validOrderBase('alice'));
    closedBatch.update(doc(aliceDb, 'users', 'alice'), {
      lastOrderTime: serverTimestamp(),
      lastOrderId: closedOrderId,
    });
    await assertFails(closedBatch.commit());
  });

  it('Attack 7: blocks forging dailyCounters or listing dailyCounters collection', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertFails(getDocs(collection(aliceDb, 'dailyCounters')));
    await assertFails(
      setDoc(doc(aliceDb, 'dailyCounters', 'ist_2026-12-09_s0'), {
        dateKey: '2026-12-09',
        shard: 0,
        count: 99,
      })
    );
  });

  it('Happy Path: legitimate atomic order with sharded token counter, stock decrement, and slot bump succeeds', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    const orderId = 'order_legit_1';
    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        tx.set(doc(aliceDb, 'orders', orderId), validOrderBase('alice'));
        tx.update(doc(aliceDb, 'users', 'alice'), {
          lastOrderTime: serverTimestamp(),
          lastOrderId: orderId,
        });
        tx.update(doc(aliceDb, 'menuItems', 'biryani_1'), {
          stockCount: 24,
          isAvailable: true,
        });
        tx.update(doc(aliceDb, 'timeSlots', 'ist_2026-12-09_13-15'), {
          id: 'ist_2026-12-09_13-15',
          maxOrders: 150,
          currentOrders: 6,
          status: 'available',
        });
        tx.set(doc(aliceDb, 'dailyCounters', 'ist_2026-12-09_s0'), {
          dateKey: '2026-12-09',
          shard: 0,
          count: 1,
        });
      })
    );
  });
});
