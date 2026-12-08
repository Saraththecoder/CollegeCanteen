import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Razorpay from 'razorpay';
import { AITS_DEFAULT_MENU_DATA } from './data/defaultMenu.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'studio-7053793264-2537e';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface VerifiedUser {
  uid: string;
  email: string;
  idToken: string;
}

interface AuthenticatedRequest extends Request {
  user?: VerifiedUser;
}

interface GoogleJwk {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

interface PendingOrderRecord {
  userId: string;
  amountPaise: number;
  createdAt: number;
}

let cachedJwks: { keys: GoogleJwk[]; expiresAt: number } | null = null;
const pendingRazorpayOrders = new Map<string, PendingOrderRecord>();
const verifiedPaymentIds = new Set<string>();

function pruneOrderCaches(): void {
  const oneHourAgo = Date.now() - 60 * 60 * 1000;
  for (const [orderId, record] of pendingRazorpayOrders.entries()) {
    if (record.createdAt < oneHourAgo) {
      pendingRazorpayOrders.delete(orderId);
    }
  }
  if (verifiedPaymentIds.size > 5000) {
    verifiedPaymentIds.clear();
  }
}

function getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) {
    return null;
  }
  return { keyId, keySecret };
}

function getRazorpayClient(): { client: Razorpay; keyId: string; keySecret: string; isTestMode: boolean } | null {
  const creds = getRazorpayCredentials();
  if (!creds) return null;
  const client = new Razorpay({
    key_id: creds.keyId,
    key_secret: creds.keySecret,
  });
  return {
    client,
    keyId: creds.keyId,
    keySecret: creds.keySecret,
    isTestMode: creds.keyId.startsWith('rzp_test_'),
  };
}

async function fetchGoogleJwks(): Promise<GoogleJwk[]> {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }

  const response = await fetch(GOOGLE_JWKS_URL);
  if (!response.ok) {
    throw new Error('Unable to fetch Firebase verification keys');
  }
  const data = (await response.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(data.keys) || data.keys.length === 0) {
    throw new Error('Invalid Firebase JWK response');
  }

  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]) * 1000, 3600_000) : 1800_000;

  cachedJwks = {
    keys: data.keys,
    expiresAt: Date.now() + ttlMs,
  };
  return data.keys;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const headerJson = Buffer.from(headerB64, 'base64url').toString('utf8');
  const payloadJson = Buffer.from(payloadB64, 'base64url').toString('utf8');

  const header = JSON.parse(headerJson) as { alg?: string; kid?: string };
  const payload = JSON.parse(payloadJson) as {
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
    exp?: number;
    iat?: number;
  };

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token header');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Invalid token issuer');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }

  const keys = await fetchGoogleJwks();
  let matchingKey = keys.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    // Force refresh once in case keys rotated
    cachedJwks = null;
    const refreshed = await fetchGoogleJwks();
    matchingKey = refreshed.find((k) => k.kid === header.kid);
  }
  if (!matchingKey) {
    throw new Error('Signing key not found');
  }

  const publicKey = crypto.createPublicKey({
    key: matchingKey,
    format: 'jwk',
  } as Parameters<typeof crypto.createPublicKey>[0]);

  const isSignatureValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    publicKey,
    Buffer.from(signatureB64, 'base64url')
  );

  if (!isSignatureValid) {
    throw new Error('Invalid token signature');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    idToken,
  };
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in again.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    req.user = await verifyFirebaseIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
}

interface FirestoreFieldValue {
  doubleValue?: number;
  integerValue?: string;
  booleanValue?: boolean;
  stringValue?: string;
  timestampValue?: string;
  nullValue?: null;
  mapValue?: { fields?: Record<string, FirestoreFieldValue> };
  arrayValue?: { values?: FirestoreFieldValue[] };
}

interface ResolvedOrderLineItem {
  menuItemId: string;
  name: string;
  price: number;
  unitPricePaise: number;
  quantity: number;
  dbUpdateTime?: string;
  currentStock: number | null;
}

const FIRESTORE_DOC_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  FIREBASE_PROJECT_ID
)}/databases/(default)/documents`;
const DEFAULT_MAX_ORDERS_PER_SLOT = 50;

async function resolveAuthoritativeOrderLineItem(
  itemId: string,
  quantity: number,
  idToken: string
): Promise<ResolvedOrderLineItem> {
  const defaultItem = AITS_DEFAULT_MENU_DATA.find((m) => m.id === itemId);

  try {
    const url = `${FIRESTORE_DOC_BASE}/menuItems/${encodeURIComponent(itemId)}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });

    if (res.ok) {
      const docData = (await res.json()) as {
        updateTime?: string;
        fields?: Record<string, FirestoreFieldValue>;
      };
      const fields = docData.fields;
      if (!fields) {
        throw new Error(`Invalid menu item record: ${itemId}`);
      }

      const itemName = fields.name?.stringValue || defaultItem?.name || 'Selected item';

      if (fields.isAvailable && fields.isAvailable.booleanValue === false) {
        throw new Error(`OUT_OF_STOCK: ${itemName} is currently sold out`);
      }

      let currentStock: number | null = null;
      if (fields.stockCount && fields.stockCount.integerValue !== undefined) {
        const stock = Number(fields.stockCount.integerValue);
        if (Number.isFinite(stock)) {
          if (stock < quantity) {
            throw new Error(`OUT_OF_STOCK: Only ${stock} left for ${itemName}`);
          }
          currentStock = stock;
        }
      }

      const rawPrice =
        fields.price?.doubleValue !== undefined
          ? Number(fields.price.doubleValue)
          : fields.price?.integerValue !== undefined
          ? Number(fields.price.integerValue)
          : NaN;

      if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
        throw new Error(`Invalid price for menu item: ${itemId}`);
      }

      return {
        menuItemId: itemId,
        name: itemName,
        price: rawPrice,
        unitPricePaise: Math.round(rawPrice * 100),
        quantity,
        dbUpdateTime: docData.updateTime,
        currentStock,
      };
    }

    if (res.status === 404 && defaultItem) {
      return {
        menuItemId: defaultItem.id,
        name: defaultItem.name,
        price: defaultItem.price,
        unitPricePaise: Math.round(defaultItem.price * 100),
        quantity,
        currentStock: null,
      };
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith('OUT_OF_STOCK:')) {
      throw err;
    }
    if (defaultItem) {
      return {
        menuItemId: defaultItem.id,
        name: defaultItem.name,
        price: defaultItem.price,
        unitPricePaise: Math.round(defaultItem.price * 100),
        quantity,
        currentStock: null,
      };
    }
  }

  if (defaultItem) {
    return {
      menuItemId: defaultItem.id,
      name: defaultItem.name,
      price: defaultItem.price,
      unitPricePaise: Math.round(defaultItem.price * 100),
      quantity,
      currentStock: null,
    };
  }
  throw new Error(`Menu item not found: ${itemId}`);
}

async function hasExistingTransactionForUser(
  userId: string,
  transactionId: string,
  idToken: string
): Promise<boolean> {
  if (!transactionId) return false;
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'orders' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'userId' },
                    op: 'EQUAL',
                    value: { stringValue: userId },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'transactionId' },
                    op: 'EQUAL',
                    value: { stringValue: transactionId },
                  },
                },
              ],
            },
          },
          limit: 1,
        },
      }),
    });
    if (!res.ok) return false;
    const rows = (await res.json()) as Array<{ document?: unknown }>;
    return Array.isArray(rows) && rows.some((row) => Boolean(row.document));
  } catch {
    return false;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/razorpay/config', (_req: Request, res: Response) => {
    const creds = getRazorpayCredentials();
    if (!creds) {
      res.json({
        configured: false,
        keyId: null,
        isTestMode: false,
      });
      return;
    }

    res.json({
      configured: true,
      keyId: creds.keyId,
      isTestMode: creds.keyId.startsWith('rzp_test_'),
    });
  });

  app.post('/api/razorpay/create-order', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const rzp = getRazorpayClient();
    if (!rzp) {
      res.status(503).json({
        code: 'RAZORPAY_NOT_CONFIGURED',
        error: 'Razorpay credentials are not configured on the server yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings -> Secrets.',
      });
      return;
    }

    const body = req.body as {
      items?: Array<{ id?: unknown; quantity?: unknown }>;
      customerName?: unknown;
    };

    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) {
      res.status(400).json({ error: 'Order must contain between 1 and 20 items.' });
      return;
    }

    const user = req.user!;
    let totalPaise = 0;

    try {
      for (const entry of body.items) {
        if (typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.id)) {
          res.status(400).json({ error: 'Invalid menu item identifier.' });
          return;
        }
        if (
          typeof entry.quantity !== 'number' ||
          !Number.isInteger(entry.quantity) ||
          entry.quantity < 1 ||
          entry.quantity > 50
        ) {
          res.status(400).json({ error: 'Invalid item quantity.' });
          return;
        }

        const resolvedItem = await resolveAuthoritativeOrderLineItem(
          entry.id,
          entry.quantity,
          user.idToken
        );
        totalPaise += resolvedItem.unitPricePaise * entry.quantity;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to validate menu pricing';
      res.status(400).json({ error: msg });
      return;
    }

    if (totalPaise <= 0 || totalPaise >= 1_000_000) {
      res.status(400).json({ error: 'Order amount exceeds allowed canteen limits (₹1 - ₹9,999).' });
      return;
    }

    const customerName =
      typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 80) : '';

    try {
      pruneOrderCaches();
      const receipt = `aits_${Date.now()}_${user.uid.slice(0, 8)}`.slice(0, 40);
      const rzpOrder = await rzp.client.orders.create({
        amount: totalPaise,
        currency: 'INR',
        receipt,
        notes: {
          userId: user.uid,
          customerName,
          itemCount: String(body.items.length),
        },
      });

      pendingRazorpayOrders.set(rzpOrder.id, {
        userId: user.uid,
        amountPaise: Number(rzpOrder.amount),
        createdAt: Date.now(),
      });

      res.json({
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        keyId: rzp.keyId,
        isTestMode: rzp.isTestMode,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'error' in err
          ? String((err as { error?: { description?: string } }).error?.description || 'Razorpay order creation failed')
          : 'Failed to create Razorpay order';
      console.error('Razorpay order creation error:', message);
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/razorpay/verify-payment', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const rzp = getRazorpayClient();
    if (!rzp) {
      res.status(503).json({
        code: 'RAZORPAY_NOT_CONFIGURED',
        error: 'Razorpay credentials are not configured on the server.',
      });
      return;
    }

    const body = req.body as {
      razorpay_order_id?: unknown;
      razorpay_payment_id?: unknown;
      razorpay_signature?: unknown;
    };

    const orderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
    const paymentId = typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
    const signature = typeof body.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

    if (
      !orderId ||
      !paymentId ||
      !signature ||
      orderId.length > 128 ||
      paymentId.length > 128 ||
      signature.length > 256
    ) {
      res.status(400).json({ error: 'Invalid payment verification payload.' });
      return;
    }

    const user = req.user!;
    const pending = pendingRazorpayOrders.get(orderId);
    if (pending && pending.userId !== user.uid) {
      res.status(403).json({ error: 'Order ownership mismatch.' });
      return;
    }

    if (
      verifiedPaymentIds.has(paymentId) ||
      (await hasExistingTransactionForUser(user.uid, paymentId, user.idToken))
    ) {
      res.status(409).json({ error: 'This payment has already been processed.' });
      return;
    }

    const expectedSignature = crypto
      .createHmac('sha256', rzp.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedSignature, 'utf8');
    const receivedBuf = Buffer.from(signature, 'utf8');

    if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
      res.status(400).json({ error: 'Payment signature verification failed.' });
      return;
    }

    try {
      const payment = await rzp.client.payments.fetch(paymentId);
      if (payment.order_id !== orderId) {
        res.status(400).json({ error: 'Payment does not match the created order.' });
        return;
      }
      if (payment.currency !== 'INR') {
        res.status(400).json({ error: 'Unexpected payment currency.' });
        return;
      }
      if (payment.status !== 'captured' && payment.status !== 'authorized') {
        res.status(400).json({ error: `Payment is not completed (status: ${payment.status}).` });
        return;
      }
      if (pending && Number(payment.amount) !== pending.amountPaise) {
        res.status(400).json({ error: 'Paid amount does not match order amount.' });
        return;
      }

      verifiedPaymentIds.add(paymentId);
      pendingRazorpayOrders.delete(orderId);

      res.json({
        verified: true,
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        amountPaise: Number(payment.amount),
        method: payment.method || 'razorpay',
        status: payment.status,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to confirm payment with Razorpay';
      console.error('Razorpay payment verification fetch error:', message);
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/orders/create', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const body = req.body as {
      items?: Array<{ id?: unknown; quantity?: unknown }>;
      slotId?: unknown;
      scheduledTimeIso?: unknown;
      transactionId?: unknown;
      customerName?: unknown;
      customerMobile?: unknown;
      paymentMethod?: unknown;
      razorpayOrderId?: unknown;
      razorpayPaymentId?: unknown;
      cookingNote?: unknown;
    };

    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) {
      res.status(400).json({ error: 'Order must contain between 1 and 20 items.' });
      return;
    }

    const slotId = typeof body.slotId === 'string' ? body.slotId.trim() : '';
    const scheduledTimeIso = typeof body.scheduledTimeIso === 'string' ? body.scheduledTimeIso.trim() : '';
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 100) : '';
    const customerMobile = typeof body.customerMobile === 'string' ? body.customerMobile.trim().slice(0, 15) : '';
    const cookingNote = typeof body.cookingNote === 'string' ? body.cookingNote.trim().slice(0, 200) : '';
    const paymentMethod =
      body.paymentMethod === 'RAZORPAY' || body.paymentMethod === 'COUNTER_CASH'
        ? body.paymentMethod
        : 'UPI_QR';
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim().slice(0, 128) : '';

    if (!slotId || slotId.length > 64 || !/^[a-zA-Z0-9_\-:.]+$/.test(slotId)) {
      res.status(400).json({ error: 'Invalid pickup time slot.' });
      return;
    }
    const slotDate = new Date(scheduledTimeIso || slotId);
    if (Number.isNaN(slotDate.getTime()) || slotDate.getTime() < Date.now() - 5 * 60 * 1000) {
      res.status(400).json({ error: 'Cannot book past pickup time slots.' });
      return;
    }
    if (!customerName) {
      res.status(400).json({ error: 'Customer name is required.' });
      return;
    }
    if (customerMobile.replace(/\D/g, '').length < 10) {
      res.status(400).json({ error: 'Valid 10-digit mobile number is required.' });
      return;
    }

    // 1. Resolve authoritative menu prices & stock from Firestore / defaults
    const resolvedItems: ResolvedOrderLineItem[] = [];
    const seenIds = new Set<string>();
    try {
      for (const entry of body.items) {
        if (typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.id)) {
          res.status(400).json({ error: 'Invalid menu item identifier.' });
          return;
        }
        if (seenIds.has(entry.id)) {
          res.status(400).json({ error: 'Duplicate menu item entry in payload.' });
          return;
        }
        seenIds.add(entry.id);

        if (
          typeof entry.quantity !== 'number' ||
          !Number.isInteger(entry.quantity) ||
          entry.quantity < 1 ||
          entry.quantity > 50
        ) {
          res.status(400).json({ error: 'Invalid item quantity.' });
          return;
        }

        const resolved = await resolveAuthoritativeOrderLineItem(entry.id, entry.quantity, user.idToken);
        resolvedItems.push(resolved);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Menu validation failed';
      res.status(400).json({ error: msg });
      return;
    }

    const totalPaise = resolvedItems.reduce((sum, item) => sum + item.unitPricePaise * item.quantity, 0);
    const totalAmount = totalPaise / 100;
    if (totalAmount <= 0 || totalAmount >= 10000) {
      res.status(400).json({ error: 'Order amount exceeds allowed canteen limits (₹1 - ₹9,999).' });
      return;
    }

    // 2. Payment validation for Razorpay or UPI QR
    let paymentVerified = false;
    let razorpayOrderId = '';
    let razorpayPaymentId = '';

    if (paymentMethod === 'RAZORPAY') {
      razorpayOrderId = typeof body.razorpayOrderId === 'string' ? body.razorpayOrderId.trim() : '';
      razorpayPaymentId = typeof body.razorpayPaymentId === 'string' ? body.razorpayPaymentId.trim() : '';

      const rzp = getRazorpayClient();
      if (!rzp || !razorpayOrderId || !razorpayPaymentId) {
        res.status(400).json({ error: 'Missing Razorpay payment confirmation.' });
        return;
      }

      if (await hasExistingTransactionForUser(user.uid, razorpayPaymentId, user.idToken)) {
        res.status(409).json({ error: 'An order for this payment has already been created.' });
        return;
      }

      try {
        const payment = await rzp.client.payments.fetch(razorpayPaymentId);
        if (
          payment.order_id !== razorpayOrderId ||
          (payment.status !== 'captured' && payment.status !== 'authorized') ||
          Number(payment.amount) !== totalPaise
        ) {
          res.status(400).json({ error: 'Razorpay payment amount or order status mismatch.' });
          return;
        }
        paymentVerified = true;
      } catch {
        res.status(502).json({ error: 'Unable to confirm Razorpay payment before creating order.' });
        return;
      }
    } else if (paymentMethod === 'UPI_QR') {
      if (!/^\d{12}$/.test(transactionId)) {
        res.status(400).json({ error: 'Valid 12-digit UPI UTR is required.' });
        return;
      }
      if (await hasExistingTransactionForUser(user.uid, transactionId, user.idToken)) {
        res.status(409).json({ error: 'This UPI UTR has already been submitted for an order.' });
        return;
      }
    }

    // 3. Verify timeSlot capacity & user rate limit
    let currentSlotOrders = 0;
    let maxSlotOrders = DEFAULT_MAX_ORDERS_PER_SLOT;
    let slotUpdateTime: string | undefined;

    try {
      const slotRes = await fetch(`${FIRESTORE_DOC_BASE}/timeSlots/${encodeURIComponent(slotId)}`, {
        headers: { Authorization: `Bearer ${user.idToken}` },
      });
      if (slotRes.ok) {
        const slotDoc = (await slotRes.json()) as {
          updateTime?: string;
          fields?: Record<string, FirestoreFieldValue>;
        };
        slotUpdateTime = slotDoc.updateTime;
        const fields = slotDoc.fields || {};
        currentSlotOrders = Number(
          fields.currentOrders?.integerValue ?? fields.currentOrders?.doubleValue ?? 0
        );
        maxSlotOrders = Number(
          fields.maxOrders?.integerValue ??
            fields.maxOrders?.doubleValue ??
            DEFAULT_MAX_ORDERS_PER_SLOT
        );
        const slotStatus = fields.status?.stringValue || 'available';
        if (slotStatus !== 'available' || currentSlotOrders >= maxSlotOrders) {
          res.status(409).json({ error: 'SLOT_FULL' });
          return;
        }
      }
    } catch {
      // Proceed with default open slot if unread
    }

    let userDocExists = false;
    let existingUserPhone = '';
    try {
      const userRes = await fetch(`${FIRESTORE_DOC_BASE}/users/${encodeURIComponent(user.uid)}`, {
        headers: { Authorization: `Bearer ${user.idToken}` },
      });
      if (userRes.ok) {
        userDocExists = true;
        const userDoc = (await userRes.json()) as { fields?: Record<string, FirestoreFieldValue> };
        existingUserPhone = userDoc.fields?.phone?.stringValue || '';
        const lastOrderIso = userDoc.fields?.lastOrderTime?.timestampValue;
        if (lastOrderIso) {
          const lastMs = Date.parse(lastOrderIso);
          if (Number.isFinite(lastMs) && Date.now() - lastMs < 15_000) {
            res.status(429).json({ error: 'Please wait a few seconds before placing another order.' });
            return;
          }
        }
      }
    } catch {
      // Rules will still enforce rate limiting atomically on commit
    }

    // 4. Generate OTP, token, and commit atomic Firestore batch
    const pickupCode = String(crypto.randomInt(1000, 10000));
    const orderToken = (Math.floor(Date.now() / 1000) % 899) + 101;
    const generatedOrderId = crypto.randomBytes(10).toString('hex');
    const expireIso = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
    const docPrefix = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

    const writes: Array<Record<string, unknown>> = [];

    for (const item of resolvedItems) {
      if (item.currentStock !== null && item.dbUpdateTime) {
        const remaining = item.currentStock - item.quantity;
        writes.push({
          update: {
            name: `${docPrefix}/menuItems/${item.menuItemId}`,
            fields: {
              stockCount: { integerValue: String(remaining) },
              isAvailable: { booleanValue: remaining > 0 },
            },
          },
          updateMask: { fieldPaths: ['stockCount', 'isAvailable'] },
          currentDocument: { updateTime: item.dbUpdateTime },
        });
      }
    }

    const nextSlotCount = currentSlotOrders + 1;
    writes.push({
      update: {
        name: `${docPrefix}/timeSlots/${slotId}`,
        fields: {
          id: { stringValue: slotId },
          startTime: { timestampValue: slotDate.toISOString() },
          maxOrders: { integerValue: String(maxSlotOrders) },
          currentOrders: { integerValue: String(nextSlotCount) },
          status: { stringValue: nextSlotCount >= maxSlotOrders ? 'full' : 'available' },
        },
      },
      updateMask: { fieldPaths: ['id', 'startTime', 'maxOrders', 'currentOrders', 'status'] },
      currentDocument: slotUpdateTime ? { updateTime: slotUpdateTime } : { exists: false },
    });

    const orderFields: Record<string, FirestoreFieldValue> = {
      userId: { stringValue: user.uid },
      userEmail: { stringValue: user.email },
      customerName: { stringValue: customerName },
      customerMobile: { stringValue: customerMobile },
      items: {
        arrayValue: {
          values: resolvedItems.map((item) => ({
            mapValue: {
              fields: {
                menuItemId: { stringValue: item.menuItemId },
                name: { stringValue: item.name },
                price: { doubleValue: item.price },
                quantity: { integerValue: String(item.quantity) },
              },
            },
          })),
        },
      },
      totalAmount: { doubleValue: totalAmount },
      status: { stringValue: 'PENDING' },
      scheduledTime: { timestampValue: slotDate.toISOString() },
      slotId: { stringValue: slotId },
      transactionId: { stringValue: paymentMethod === 'RAZORPAY' ? razorpayPaymentId : transactionId },
      pickupCode: { stringValue: pickupCode },
      orderToken: { integerValue: String(orderToken) },
      paymentMethod: { stringValue: paymentMethod },
      refundStatus: { stringValue: 'NONE' },
      expireAt: { timestampValue: expireIso },
    };

    if (paymentMethod === 'RAZORPAY') {
      orderFields.razorpayOrderId = { stringValue: razorpayOrderId };
      orderFields.razorpayPaymentId = { stringValue: razorpayPaymentId };
      orderFields.paymentVerified = { booleanValue: paymentVerified };
    }

    if (cookingNote) {
      orderFields.cookingNote = { stringValue: cookingNote };
    }

    writes.push({
      update: {
        name: `${docPrefix}/orders/${generatedOrderId}`,
        fields: orderFields,
      },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    });

    if (userDocExists) {
      writes.push({
        transform: {
          document: `${docPrefix}/users/${user.uid}`,
          fieldTransforms: [{ fieldPath: 'lastOrderTime', setToServerValue: 'REQUEST_TIME' }],
        },
      });
    } else {
      writes.push({
        update: {
          name: `${docPrefix}/users/${user.uid}`,
          fields: {
            uid: { stringValue: user.uid },
            email: { stringValue: user.email },
            displayName: { stringValue: customerName || 'Student' },
            role: { stringValue: 'USER' },
            verified: { booleanValue: true },
            phone: { stringValue: customerMobile },
          },
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'lastOrderTime', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: false },
      });
    }

    try {
      const commitRes = await fetch(`${FIRESTORE_DOC_BASE}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${user.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      });

      if (!commitRes.ok) {
        const errText = await commitRes.text();
        if (commitRes.status === 409 || errText.includes('FAILED_PRECONDITION') || errText.includes('ABORTED')) {
          res.status(409).json({ error: 'Menu stock or pickup slot just updated. Please review and try again.' });
          return;
        }
        const compactErr = errText.replace(/\s+/g, ' ').slice(0, 600);
        console.error(`Firestore order commit failed (${commitRes.status}): ${compactErr}`);
        if (commitRes.status === 403 || errText.includes('PERMISSION_DENIED')) {
          res.status(403).json({
            error:
              'Firestore rejected saving the order (403 PERMISSION_DENIED). Please make sure the latest firestore.rules are published in Firebase Console -> Firestore Database -> Rules.',
          });
          return;
        }
        res.status(400).json({ error: 'Unable to persist order. Please verify details and try again.' });
        return;
      }

      // Best-effort save customer phone for future checkouts without risking order commit
      if (userDocExists && existingUserPhone !== customerMobile) {
        fetch(
          `${FIRESTORE_DOC_BASE}/users/${encodeURIComponent(user.uid)}?updateMask.fieldPaths=phone`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${user.idToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              fields: { phone: { stringValue: customerMobile } },
            }),
          }
        ).catch(() => {});
      }

      res.json({
        orderId: generatedOrderId,
        orderToken,
        pickupCode,
        totalAmount,
      });
    } catch (err: unknown) {
      console.error('Order creation commit error:', err);
      res.status(502).json({ error: 'Temporary database connectivity issue. Please try again.' });
    }
  });

  app.post('/api/orders/:orderId/cancel', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const orderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
    const body = req.body as { reason?: unknown };
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 280)
        : 'Cancelled by customer before preparation';

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      res.status(400).json({ error: 'Invalid order identifier.' });
      return;
    }

    try {
      const orderRes = await fetch(`${FIRESTORE_DOC_BASE}/orders/${encodeURIComponent(orderId)}`, {
        headers: { Authorization: `Bearer ${user.idToken}` },
      });

      if (!orderRes.ok) {
        res.status(orderRes.status === 404 ? 404 : 403).json({ error: 'Order not found or access denied.' });
        return;
      }

      const orderDoc = (await orderRes.json()) as {
        updateTime?: string;
        fields?: Record<string, FirestoreFieldValue>;
      };
      const fields = orderDoc.fields;
      if (!fields) {
        res.status(404).json({ error: 'Order record unavailable.' });
        return;
      }

      if (fields.userId?.stringValue !== user.uid) {
        res.status(403).json({ error: 'You can only cancel your own orders.' });
        return;
      }

      const currentStatus = fields.status?.stringValue || '';
      if (currentStatus !== 'PENDING' && currentStatus !== 'CONFIRMED') {
        res.status(409).json({
          error: 'Orders already in preparation or ready cannot be cancelled online. Please contact the counter.',
        });
        return;
      }

      const paymentMethod = fields.paymentMethod?.stringValue || 'UPI_QR';
      const refundStatus = paymentMethod === 'COUNTER_CASH' ? 'NONE' : 'PENDING';
      const slotId = fields.slotId?.stringValue || '';
      const rawItems = fields.items?.arrayValue?.values || [];

      const docPrefix = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
      const writes: Array<Record<string, unknown>> = [
        {
          update: {
            name: `${docPrefix}/orders/${orderId}`,
            fields: {
              status: { stringValue: 'CANCELLED' },
              cancellationReason: { stringValue: reason },
              refundStatus: { stringValue: refundStatus },
            },
          },
          updateMask: { fieldPaths: ['status', 'cancellationReason', 'refundStatus'] },
          currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : { exists: true },
        },
      ];

      // Restore finite stock counts for each ordered item
      for (const itemVal of rawItems) {
        const itemFields = itemVal.mapValue?.fields;
        const menuItemId = itemFields?.menuItemId?.stringValue;
        const qty = Number(itemFields?.quantity?.integerValue || 0);
        if (!menuItemId || !/^[a-zA-Z0-9_-]{1,128}$/.test(menuItemId) || qty <= 0) continue;

        try {
          const itemRes = await fetch(`${FIRESTORE_DOC_BASE}/menuItems/${encodeURIComponent(menuItemId)}`, {
            headers: { Authorization: `Bearer ${user.idToken}` },
          });
          if (itemRes.ok) {
            const itemDoc = (await itemRes.json()) as {
              updateTime?: string;
              fields?: Record<string, FirestoreFieldValue>;
            };
            const stockRaw = itemDoc.fields?.stockCount?.integerValue;
            if (stockRaw !== undefined && itemDoc.updateTime) {
              const restoredStock = Number(stockRaw) + qty;
              writes.push({
                update: {
                  name: `${docPrefix}/menuItems/${menuItemId}`,
                  fields: {
                    stockCount: { integerValue: String(restoredStock) },
                    isAvailable: { booleanValue: restoredStock > 0 },
                  },
                },
                updateMask: { fieldPaths: ['stockCount', 'isAvailable'] },
                currentDocument: { updateTime: itemDoc.updateTime },
              });
            }
          }
        } catch {
          // Best-effort stock restoration
        }
      }

      // Free slot reservation
      if (slotId && /^[a-zA-Z0-9_\-:.]{1,64}$/.test(slotId)) {
        try {
          const slotRes = await fetch(`${FIRESTORE_DOC_BASE}/timeSlots/${encodeURIComponent(slotId)}`, {
            headers: { Authorization: `Bearer ${user.idToken}` },
          });
          if (slotRes.ok) {
            const slotDoc = (await slotRes.json()) as {
              updateTime?: string;
              fields?: Record<string, FirestoreFieldValue>;
            };
            const currentOrders = Number(slotDoc.fields?.currentOrders?.integerValue || 0);
            const maxOrders = Number(slotDoc.fields?.maxOrders?.integerValue || DEFAULT_MAX_ORDERS_PER_SLOT);
            const nextOrders = Math.max(0, currentOrders - 1);
            if (slotDoc.updateTime) {
              writes.push({
                update: {
                  name: `${docPrefix}/timeSlots/${slotId}`,
                  fields: {
                    id: { stringValue: slotId },
                    maxOrders: { integerValue: String(maxOrders) },
                    currentOrders: { integerValue: String(nextOrders) },
                    status: { stringValue: nextOrders >= maxOrders ? 'full' : 'available' },
                  },
                },
                updateMask: { fieldPaths: ['id', 'maxOrders', 'currentOrders', 'status'] },
                currentDocument: { updateTime: slotDoc.updateTime },
              });
            }
          }
        } catch {
          // Best-effort slot restoration
        }
      }

      const commitRes = await fetch(`${FIRESTORE_DOC_BASE}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${user.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      });

      if (!commitRes.ok) {
        const errText = await commitRes.text();
        console.error('Order cancel commit error:', commitRes.status, errText);
        res.status(409).json({ error: 'Order status changed concurrently. Please refresh and try again.' });
        return;
      }

      res.json({ cancelled: true, refundStatus });
    } catch (err: unknown) {
      console.error('Cancel order error:', err);
      res.status(502).json({ error: 'Unable to cancel order right now.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AITS Canteen server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
