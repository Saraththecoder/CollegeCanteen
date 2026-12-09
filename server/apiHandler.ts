import crypto from 'node:crypto';
import { AITS_DEFAULT_MENU_DATA } from '../data/defaultMenu.ts';
import { MAX_ORDERS_PER_SLOT } from '../constants.ts';
import {
  getIstDateKey,
  getIstDailyCounterId,
  computeShardedDailyToken,
} from '../utils/istTime.ts';

export interface ApiRequestInput {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: unknown;
}

export interface ApiResponseOutput {
  status: number;
  body: Record<string, unknown>;
}

interface VerifiedUser {
  uid: string;
  email: string;
  idToken: string;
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

interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
  notes?: Record<string, string>;
}

interface RazorpayPaymentResponse {
  id: string;
  order_id: string;
  currency: string;
  status: string;
  amount: number;
  method?: string;
}

const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  'studio-7053793264-2537e';
const FIREBASE_PROJECT_NUMBER =
  process.env.FIREBASE_PROJECT_NUMBER || '85567793047';
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const APP_CHECK_JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks';
const FIRESTORE_DOC_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  FIREBASE_PROJECT_ID
)}/databases/(default)/documents`;
const DEFAULT_MAX_ORDERS_PER_SLOT = MAX_ORDERS_PER_SLOT || 150;

interface JwksCacheEntry {
  keys: GoogleJwk[];
  expiresAt: number;
}

interface ServiceAccountConfig {
  clientEmail: string;
  privateKey: string;
}

const jwksCaches = new Map<string, JwksCacheEntry>();
const jwksInFlight = new Map<string, Promise<GoogleJwk[]>>();
let cachedServiceToken: { token: string; expiresAt: number } | null = null;
let serviceTokenInFlight: Promise<string | null> | null = null;
const pendingRazorpayOrders = new Map<string, PendingOrderRecord>();
const verifiedPaymentIds = new Set<string>();

function getServiceAccountConfig(): ServiceAccountConfig | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as { client_email?: string; private_key?: string };
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: parsed.client_email.trim(),
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      console.warn('Invalid FIREBASE_SERVICE_ACCOUNT_JSON ignored');
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (clientEmail && privateKey) {
    return { clientEmail, privateKey };
  }
  return null;
}

async function getServiceAccountAccessToken(): Promise<string | null> {
  const creds = getServiceAccountConfig();
  if (!creds) return null;

  if (cachedServiceToken && Date.now() < cachedServiceToken.expiresAt) {
    return cachedServiceToken.token;
  }
  if (serviceTokenInFlight) {
    return serviceTokenInFlight;
  }

  serviceTokenInFlight = (async () => {
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
      const claimB64 = Buffer.from(
        JSON.stringify({
          iss: creds.clientEmail,
          scope: 'https://www.googleapis.com/auth/datastore',
          aud: 'https://oauth2.googleapis.com/token',
          iat: nowSec,
          exp: nowSec + 3600,
        })
      ).toString('base64url');
      const unsignedJwt = `${headerB64}.${claimB64}`;
      const signature = crypto
        .sign('RSA-SHA256', Buffer.from(unsignedJwt, 'utf8'), creds.privateKey)
        .toString('base64url');
      const assertion = `${unsignedJwt}.${signature}`;

      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
      });

      if (!res.ok) {
        return null;
      }

      const data = (await res.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) return null;

      const ttlMs = Math.max(60_000, ((Number(data.expires_in) || 3600) - 120) * 1000);
      cachedServiceToken = {
        token: data.access_token,
        expiresAt: Date.now() + ttlMs,
      };
      return data.access_token;
    } catch {
      return null;
    } finally {
      serviceTokenInFlight = null;
    }
  })();

  return serviceTokenInFlight;
}

async function getFirestoreAuthToken(fallbackIdToken: string): Promise<string> {
  const saToken = await getServiceAccountAccessToken();
  return saToken || fallbackIdToken;
}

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

function getRazorpayCredentials(): { keyId: string; keySecret: string; isTestMode: boolean } | null {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) {
    return null;
  }
  return {
    keyId,
    keySecret,
    isTestMode: keyId.startsWith('rzp_test_'),
  };
}

function getRazorpayAuthHeader(keyId: string, keySecret: string): string {
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
}

async function razorpayApiRequest<T>(
  creds: { keyId: string; keySecret: string },
  endpoint: string,
  options: { method?: 'GET' | 'POST'; body?: Record<string, unknown> } = {}
): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${endpoint}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: getRazorpayAuthHeader(creds.keyId, creds.keySecret),
      'Content-Type': 'application/json',
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { description?: string; code?: string };
  } & T;

  if (!res.ok) {
    const desc = data?.error?.description || `Razorpay API error (${res.status})`;
    throw new Error(desc);
  }

  return data;
}

async function fetchJwks(url: string, forceRefresh = false): Promise<GoogleJwk[]> {
  const existing = jwksCaches.get(url);
  if (!forceRefresh && existing && Date.now() < existing.expiresAt) {
    return existing.keys;
  }

  const pending = jwksInFlight.get(url);
  if (pending) {
    return pending;
  }

  const fetchPromise = (async () => {
    try {
      const response = await fetch(url);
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

      jwksCaches.set(url, {
        keys: data.keys,
        expiresAt: Date.now() + ttlMs,
      });
      return data.keys;
    } finally {
      jwksInFlight.delete(url);
    }
  })();

  jwksInFlight.set(url, fetchPromise);
  return fetchPromise;
}

async function verifyRs256JwtWithJwks(
  token: string,
  jwksUrl: string
): Promise<Record<string, unknown>> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(
    Buffer.from(payloadB64, 'base64url').toString('utf8')
  ) as Record<string, unknown>;

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token header');
  }

  const keys = await fetchJwks(jwksUrl);
  let matchingKey = keys.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    const refreshed = await fetchJwks(jwksUrl, true);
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

  return payload;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedUser> {
  const payload = (await verifyRs256JwtWithJwks(idToken, GOOGLE_JWKS_URL)) as {
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
  };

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
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Invalid authentication time');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    idToken,
  };
}

async function verifyFirebaseAppCheckToken(appCheckToken: string): Promise<void> {
  const payload = (await verifyRs256JwtWithJwks(appCheckToken, APP_CHECK_JWKS_URL)) as {
    aud?: unknown;
    iss?: string;
    sub?: string;
    exp?: number;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedProjectResource = `projects/${FIREBASE_PROJECT_NUMBER}`;
  const audiences = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === 'string'
    ? [payload.aud]
    : [];

  if (!audiences.includes(expectedProjectResource)) {
    throw new Error('Invalid App Check audience');
  }
  if (payload.iss !== `https://firebaseappcheck.googleapis.com/${FIREBASE_PROJECT_NUMBER}`) {
    throw new Error('Invalid App Check issuer');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Invalid App Check subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('App Check token expired');
  }
}

async function authenticateRequest(
  headers: Record<string, string | undefined>
): Promise<{ user: VerifiedUser } | { errorResponse: ApiResponseOutput }> {
  const authHeader = headers.authorization || headers.Authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      errorResponse: {
        status: 401,
        body: { error: 'Authentication required. Please sign in again.' },
      },
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      errorResponse: {
        status: 401,
        body: { error: 'Missing authentication token.' },
      },
    };
  }

  const appCheckHeader =
    headers['x-firebase-appcheck'] || headers['X-Firebase-AppCheck'] || '';

  if (ENFORCE_APP_CHECK && !appCheckHeader) {
    return {
      errorResponse: {
        status: 401,
        body: { error: 'App verification required.' },
      },
    };
  }

  if (appCheckHeader) {
    try {
      await verifyFirebaseAppCheckToken(appCheckHeader.trim());
    } catch {
      return {
        errorResponse: {
          status: 401,
          body: { error: 'Invalid App Check verification token.' },
        },
      };
    }
  }

  try {
    const user = await verifyFirebaseIdToken(token);
    return { user };
  } catch {
    return {
      errorResponse: {
        status: 401,
        body: { error: 'Invalid or expired session. Please sign in again.' },
      },
    };
  }
}

async function assertStoreIsOpen(idToken: string): Promise<ApiResponseOutput | null> {
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}/settings/general`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      return {
        status: 503,
        body: { error: 'Unable to verify canteen availability. Please try again.' },
      };
    }
    const doc = (await res.json()) as { fields?: Record<string, FirestoreFieldValue> };
    if (doc.fields?.isStoreOpen?.booleanValue === false) {
      return {
        status: 403,
        body: {
          code: 'STORE_CLOSED',
          error: 'The canteen is currently closed and not accepting orders.',
        },
      };
    }
    return null;
  } catch {
    return {
      status: 503,
      body: { error: 'Unable to verify canteen availability. Please try again.' },
    };
  }
}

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

async function handleRazorpayCreateOrder(
  user: VerifiedUser,
  rawBody: unknown
): Promise<ApiResponseOutput> {
  const creds = getRazorpayCredentials();
  if (!creds) {
    return {
      status: 503,
      body: {
        code: 'RAZORPAY_NOT_CONFIGURED',
        error:
          'Razorpay credentials are not configured on the server yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in your deployment environment variables.',
      },
    };
  }

  const dbToken = await getFirestoreAuthToken(user.idToken);
  const storeClosedError = await assertStoreIsOpen(dbToken);
  if (storeClosedError) return storeClosedError;

  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as {
    items?: Array<{ id?: unknown; quantity?: unknown }>;
    customerName?: unknown;
  };

  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) {
    return { status: 400, body: { error: 'Order must contain between 1 and 20 items.' } };
  }

  let totalPaise = 0;

  try {
    for (const entry of body.items) {
      if (typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.id)) {
        return { status: 400, body: { error: 'Invalid menu item identifier.' } };
      }
      if (
        typeof entry.quantity !== 'number' ||
        !Number.isInteger(entry.quantity) ||
        entry.quantity < 1 ||
        entry.quantity > 50
      ) {
        return { status: 400, body: { error: 'Invalid item quantity.' } };
      }

      const resolvedItem = await resolveAuthoritativeOrderLineItem(
        entry.id,
        entry.quantity,
        dbToken
      );
      totalPaise += resolvedItem.unitPricePaise * entry.quantity;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to validate menu pricing';
    return { status: 400, body: { error: msg } };
  }

  if (totalPaise <= 0 || totalPaise >= 1_000_000) {
    return {
      status: 400,
      body: { error: 'Order amount exceeds allowed canteen limits (₹1 - ₹9,999).' },
    };
  }

  const customerName =
    typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 80) : '';

  try {
    pruneOrderCaches();
    const receipt = `aits_${Date.now()}_${user.uid.slice(0, 8)}`.slice(0, 40);
    const rzpOrder = await razorpayApiRequest<RazorpayOrderResponse>(creds, '/orders', {
      method: 'POST',
      body: {
        amount: totalPaise,
        currency: 'INR',
        receipt,
        notes: {
          userId: user.uid,
          customerName,
          itemCount: String(body.items.length),
        },
      },
    });

    pendingRazorpayOrders.set(rzpOrder.id, {
      userId: user.uid,
      amountPaise: Number(rzpOrder.amount),
      createdAt: Date.now(),
    });

    return {
      status: 200,
      body: {
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        keyId: creds.keyId,
        isTestMode: creds.isTestMode,
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to create Razorpay order';
    console.error('Razorpay order creation error:', message);
    return { status: 502, body: { error: message } };
  }
}

async function handleRazorpayVerifyPayment(
  user: VerifiedUser,
  rawBody: unknown
): Promise<ApiResponseOutput> {
  const creds = getRazorpayCredentials();
  if (!creds) {
    return {
      status: 503,
      body: {
        code: 'RAZORPAY_NOT_CONFIGURED',
        error: 'Razorpay credentials are not configured on the server.',
      },
    };
  }

  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as {
    razorpay_order_id?: unknown;
    razorpay_payment_id?: unknown;
    razorpay_signature?: unknown;
  };

  const orderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
  const paymentId =
    typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
  const signature =
    typeof body.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

  if (
    !orderId ||
    !paymentId ||
    !signature ||
    orderId.length > 128 ||
    paymentId.length > 128 ||
    signature.length > 256
  ) {
    return { status: 400, body: { error: 'Invalid payment verification payload.' } };
  }

  const pending = pendingRazorpayOrders.get(orderId);
  if (pending && pending.userId !== user.uid) {
    return { status: 403, body: { error: 'Order ownership mismatch.' } };
  }

  const dbToken = await getFirestoreAuthToken(user.idToken);
  if (
    verifiedPaymentIds.has(paymentId) ||
    (await hasExistingTransactionForUser(user.uid, paymentId, dbToken))
  ) {
    return { status: 409, body: { error: 'This payment has already been processed.' } };
  }

  const expectedSignature = crypto
    .createHmac('sha256', creds.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  const receivedBuf = Buffer.from(signature, 'utf8');

  if (
    expectedBuf.length !== receivedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, receivedBuf)
  ) {
    return { status: 400, body: { error: 'Payment signature verification failed.' } };
  }

  try {
    const payment = await razorpayApiRequest<RazorpayPaymentResponse>(
      creds,
      `/payments/${encodeURIComponent(paymentId)}`
    );

    if (payment.order_id !== orderId) {
      return { status: 400, body: { error: 'Payment does not match the created order.' } };
    }
    if (payment.currency !== 'INR') {
      return { status: 400, body: { error: 'Unexpected payment currency.' } };
    }
    if (payment.status !== 'captured' && payment.status !== 'authorized') {
      return {
        status: 400,
        body: { error: `Payment is not completed (status: ${payment.status}).` },
      };
    }

    if (pending) {
      if (Number(payment.amount) !== pending.amountPaise) {
        return { status: 400, body: { error: 'Paid amount does not match order amount.' } };
      }
    } else {
      // Serverless cold-start safe verification: verify order notes & amount directly with Razorpay
      const rzpOrder = await razorpayApiRequest<RazorpayOrderResponse>(
        creds,
        `/orders/${encodeURIComponent(orderId)}`
      );
      if (rzpOrder.notes?.userId && rzpOrder.notes.userId !== user.uid) {
        return { status: 403, body: { error: 'Order ownership mismatch.' } };
      }
      if (Number(payment.amount) !== Number(rzpOrder.amount)) {
        return { status: 400, body: { error: 'Paid amount does not match order amount.' } };
      }
    }

    verifiedPaymentIds.add(paymentId);
    pendingRazorpayOrders.delete(orderId);

    return {
      status: 200,
      body: {
        verified: true,
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        amountPaise: Number(payment.amount),
        method: payment.method || 'razorpay',
        status: payment.status,
      },
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to confirm payment with Razorpay';
    console.error('Razorpay payment verification fetch error:', message);
    return { status: 502, body: { error: message } };
  }
}

async function handleOrderCreate(user: VerifiedUser, rawBody: unknown): Promise<ApiResponseOutput> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as {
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
    return { status: 400, body: { error: 'Order must contain between 1 and 20 items.' } };
  }

  const slotId = typeof body.slotId === 'string' ? body.slotId.trim() : '';
  const scheduledTimeIso =
    typeof body.scheduledTimeIso === 'string' ? body.scheduledTimeIso.trim() : '';
  const customerName =
    typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 100) : '';
  const customerMobile =
    typeof body.customerMobile === 'string' ? body.customerMobile.trim().slice(0, 15) : '';
  const cookingNote =
    typeof body.cookingNote === 'string' ? body.cookingNote.trim().slice(0, 200) : '';
  const paymentMethod =
    body.paymentMethod === 'RAZORPAY' || body.paymentMethod === 'COUNTER_CASH'
      ? body.paymentMethod
      : 'UPI_QR';
  const transactionId =
    typeof body.transactionId === 'string' ? body.transactionId.trim().slice(0, 128) : '';

  const saToken = await getServiceAccountAccessToken();
  const usingServiceAccount = Boolean(saToken);
  const dbToken = saToken || user.idToken;
  const storeClosedError = await assertStoreIsOpen(dbToken);
  if (storeClosedError) return storeClosedError;

  if (!slotId || slotId.length > 64 || !/^[a-zA-Z0-9_\-:.]+$/.test(slotId)) {
    return { status: 400, body: { error: 'Invalid pickup time slot.' } };
  }
  const slotDate = new Date(scheduledTimeIso || slotId);
  if (
    Number.isNaN(slotDate.getTime()) ||
    slotDate.getTime() < Date.now() - 5 * 60 * 1000 ||
    slotDate.getTime() > Date.now() + 7 * 24 * 60 * 60 * 1000
  ) {
    return { status: 400, body: { error: 'Pickup time slot must be between now and 7 days ahead.' } };
  }
  if (!customerName) {
    return { status: 400, body: { error: 'Customer name is required.' } };
  }
  if (customerMobile.replace(/\D/g, '').length < 10) {
    return { status: 400, body: { error: 'Valid 10-digit mobile number is required.' } };
  }

  const resolvedItems: ResolvedOrderLineItem[] = [];
  const seenIds = new Set<string>();
  try {
    for (const entry of body.items) {
      if (typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.id)) {
        return { status: 400, body: { error: 'Invalid menu item identifier.' } };
      }
      if (seenIds.has(entry.id)) {
        return { status: 400, body: { error: 'Duplicate menu item entry in payload.' } };
      }
      seenIds.add(entry.id);

      if (
        typeof entry.quantity !== 'number' ||
        !Number.isInteger(entry.quantity) ||
        entry.quantity < 1 ||
        entry.quantity > 50
      ) {
        return { status: 400, body: { error: 'Invalid item quantity.' } };
      }

      const resolved = await resolveAuthoritativeOrderLineItem(
        entry.id,
        entry.quantity,
        dbToken
      );
      resolvedItems.push(resolved);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Menu validation failed';
    return { status: 400, body: { error: msg } };
  }

  const totalPaise = resolvedItems.reduce(
    (sum, item) => sum + item.unitPricePaise * item.quantity,
    0
  );
  const totalAmount = totalPaise / 100;
  if (totalAmount <= 0 || totalAmount >= 10000) {
    return {
      status: 400,
      body: { error: 'Order amount exceeds allowed canteen limits (₹1 - ₹9,999).' },
    };
  }

  let paymentVerified = false;
  let razorpayOrderId = '';
  let razorpayPaymentId = '';

  if (paymentMethod === 'RAZORPAY') {
    razorpayOrderId =
      typeof body.razorpayOrderId === 'string' ? body.razorpayOrderId.trim() : '';
    razorpayPaymentId =
      typeof body.razorpayPaymentId === 'string' ? body.razorpayPaymentId.trim() : '';

    const creds = getRazorpayCredentials();
    if (!creds || !razorpayOrderId || !razorpayPaymentId) {
      return { status: 400, body: { error: 'Missing Razorpay payment confirmation.' } };
    }

    if (await hasExistingTransactionForUser(user.uid, razorpayPaymentId, dbToken)) {
      return {
        status: 409,
        body: { error: 'An order for this payment has already been created.' },
      };
    }

    try {
      const payment = await razorpayApiRequest<RazorpayPaymentResponse>(
        creds,
        `/payments/${encodeURIComponent(razorpayPaymentId)}`
      );
      if (
        payment.order_id !== razorpayOrderId ||
        (payment.status !== 'captured' && payment.status !== 'authorized') ||
        Number(payment.amount) !== totalPaise
      ) {
        return { status: 400, body: { error: 'Razorpay payment amount or order status mismatch.' } };
      }
      paymentVerified = true;
    } catch {
      return {
        status: 502,
        body: { error: 'Unable to confirm Razorpay payment before creating order.' },
      };
    }
  } else if (paymentMethod === 'UPI_QR') {
    if (!/^\d{12}$/.test(transactionId)) {
      return { status: 400, body: { error: 'Valid 12-digit UPI UTR is required.' } };
    }
    if (await hasExistingTransactionForUser(user.uid, transactionId, dbToken)) {
      return {
        status: 409,
        body: { error: 'This UPI UTR has already been submitted for an order.' },
      };
    }
  }

  let currentSlotOrders = 0;
  let maxSlotOrders = DEFAULT_MAX_ORDERS_PER_SLOT;
  let slotUpdateTime: string | undefined;

  try {
    const slotRes = await fetch(`${FIRESTORE_DOC_BASE}/timeSlots/${encodeURIComponent(slotId)}`, {
      headers: { Authorization: `Bearer ${dbToken}` },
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
        return { status: 409, body: { error: 'SLOT_FULL' } };
      }
    }
  } catch {
    // Proceed with default open slot if unreadable
  }

  let userDocExists = false;
  let existingUserPhone = '';
  try {
    const userRes = await fetch(`${FIRESTORE_DOC_BASE}/users/${encodeURIComponent(user.uid)}`, {
      headers: { Authorization: `Bearer ${dbToken}` },
    });
    if (userRes.ok) {
      userDocExists = true;
      const userDoc = (await userRes.json()) as { fields?: Record<string, FirestoreFieldValue> };
      existingUserPhone = userDoc.fields?.phone?.stringValue || '';
      const lastOrderIso = userDoc.fields?.lastOrderTime?.timestampValue;
      if (lastOrderIso) {
        const lastMs = Date.parse(lastOrderIso);
        if (Number.isFinite(lastMs) && Date.now() - lastMs < 15_000) {
          return {
            status: 429,
            body: { error: 'Please wait a few seconds before placing another order.' },
          };
        }
      }
    }
  } catch {
    // Firestore rules also enforce rate limiting atomically on commit
  }

  const now = new Date();
  const pickupCode = String(crypto.randomInt(1000, 10000));
  const generatedOrderId = crypto.randomBytes(10).toString('hex');
  const expireIso = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();
  const slotExpireIso = new Date(slotDate.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const counterExpireIso = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const istDateKey = getIstDateKey(now);
  const docPrefix = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

  const baseWrites: Array<Record<string, unknown>> = [];

  for (const item of resolvedItems) {
    if (item.currentStock !== null && item.dbUpdateTime) {
      const remaining = item.currentStock - item.quantity;
      baseWrites.push({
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
  baseWrites.push({
    update: {
      name: `${docPrefix}/timeSlots/${slotId}`,
      fields: {
        id: { stringValue: slotId },
        startTime: { timestampValue: slotDate.toISOString() },
        maxOrders: { integerValue: String(maxSlotOrders) },
        currentOrders: { integerValue: String(nextSlotCount) },
        status: { stringValue: nextSlotCount >= maxSlotOrders ? 'full' : 'available' },
        expireAt: { timestampValue: slotExpireIso },
      },
    },
    updateMask: { fieldPaths: ['id', 'startTime', 'maxOrders', 'currentOrders', 'status', 'expireAt'] },
    currentDocument: slotUpdateTime ? { updateTime: slotUpdateTime } : { exists: false },
  });

  if (userDocExists) {
    baseWrites.push({
      update: {
        name: `${docPrefix}/users/${user.uid}`,
        fields: {
          lastOrderId: { stringValue: generatedOrderId },
        },
      },
      updateMask: { fieldPaths: ['lastOrderId'] },
      updateTransforms: [{ fieldPath: 'lastOrderTime', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: true },
    });
  } else {
    baseWrites.push({
      update: {
        name: `${docPrefix}/users/${user.uid}`,
        fields: {
          uid: { stringValue: user.uid },
          email: { stringValue: user.email },
          displayName: { stringValue: customerName || 'Student' },
          role: { stringValue: 'USER' },
          verified: { booleanValue: true },
          phone: { stringValue: customerMobile },
          lastOrderId: { stringValue: generatedOrderId },
        },
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'lastOrderTime', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    });
  }

  const shardOffset = crypto.randomInt(0, 10);
  let lastOrderToken = 101;
  let lastCommitStatus = 500;
  let lastCommitErrText = '';

  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const shard = (shardOffset + attempt * 3) % 10;
      const counterId = getIstDailyCounterId(now, shard);
      let nextCounterCount = 1;
      let counterUpdateTime: string | undefined;

      try {
        const counterRes = await fetch(
          `${FIRESTORE_DOC_BASE}/dailyCounters/${encodeURIComponent(counterId)}`,
          { headers: { Authorization: `Bearer ${dbToken}` } }
        );
        if (counterRes.ok) {
          const counterDoc = (await counterRes.json()) as {
            updateTime?: string;
            fields?: Record<string, FirestoreFieldValue>;
          };
          counterUpdateTime = counterDoc.updateTime;
          const existingCount = Number(
            counterDoc.fields?.count?.integerValue ?? counterDoc.fields?.count?.doubleValue ?? 0
          );
          nextCounterCount = Math.max(1, existingCount + 1);
        }
      } catch {
        nextCounterCount = 1;
      }

      const orderToken = computeShardedDailyToken(shard, nextCounterCount);
      lastOrderToken = orderToken;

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
        if (usingServiceAccount) {
          orderFields.paymentVerified = { booleanValue: paymentVerified };
        }
      }

      if (cookingNote) {
        orderFields.cookingNote = { stringValue: cookingNote };
      }

      const counterWrite: Record<string, unknown> = {
        update: {
          name: `${docPrefix}/dailyCounters/${counterId}`,
          fields: {
            dateKey: { stringValue: istDateKey },
            shard: { integerValue: String(shard) },
            count: { integerValue: String(nextCounterCount) },
            expireAt: { timestampValue: counterExpireIso },
          },
        },
        updateMask: { fieldPaths: ['dateKey', 'shard', 'count', 'expireAt'] },
        currentDocument: counterUpdateTime ? { updateTime: counterUpdateTime } : { exists: false },
      };

      const orderWrite: Record<string, unknown> = {
        update: {
          name: `${docPrefix}/orders/${generatedOrderId}`,
          fields: orderFields,
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false },
      };

      const writes = [...baseWrites, counterWrite, orderWrite];

      const commitRes = await fetch(`${FIRESTORE_DOC_BASE}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${dbToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      });

      if (commitRes.ok) {
        lastCommitStatus = 200;
        break;
      }

      lastCommitStatus = commitRes.status;
      lastCommitErrText = await commitRes.text();
      const isConflict =
        commitRes.status === 409 ||
        lastCommitErrText.includes('FAILED_PRECONDITION') ||
        lastCommitErrText.includes('ABORTED');

      if (!isConflict || attempt === 2) {
        break;
      }
    }

    if (lastCommitStatus !== 200) {
      if (
        lastCommitStatus === 409 ||
        lastCommitErrText.includes('FAILED_PRECONDITION') ||
        lastCommitErrText.includes('ABORTED')
      ) {
        return {
          status: 409,
          body: { error: 'Menu stock or pickup slot just updated. Please review and try again.' },
        };
      }
      const compactErr = lastCommitErrText.replace(/\s+/g, ' ').slice(0, 600);
      console.error(`Firestore order commit failed (${lastCommitStatus}): ${compactErr}`);
      if (lastCommitStatus === 403 || lastCommitErrText.includes('PERMISSION_DENIED')) {
        return {
          status: 403,
          body: {
            error:
              'Firestore rejected saving the order (403 PERMISSION_DENIED). Please make sure the latest firestore.rules are published in Firebase Console -> Firestore Database -> Rules.',
          },
        };
      }
      return {
        status: 400,
        body: { error: 'Unable to persist order. Please verify details and try again.' },
      };
    }

    const orderToken = lastOrderToken;

    if (userDocExists && existingUserPhone !== customerMobile) {
      fetch(
        `${FIRESTORE_DOC_BASE}/users/${encodeURIComponent(user.uid)}?updateMask.fieldPaths=phone`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${dbToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: { phone: { stringValue: customerMobile } },
          }),
        }
      ).catch(() => {});
    }

    return {
      status: 200,
      body: {
        orderId: generatedOrderId,
        orderToken,
        pickupCode,
        totalAmount,
      },
    };
  } catch (err: unknown) {
    console.error('Order creation commit error:', err);
    return {
      status: 502,
      body: { error: 'Temporary database connectivity issue. Please try again.' },
    };
  }
}

async function handleOrderCancel(
  user: VerifiedUser,
  orderId: string,
  rawBody: unknown
): Promise<ApiResponseOutput> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as { reason?: unknown };
  const reason =
    typeof body.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 280)
      : 'Cancelled by customer before preparation';

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
    return { status: 400, body: { error: 'Invalid order identifier.' } };
  }

  try {
    const dbToken = await getFirestoreAuthToken(user.idToken);
    const orderRes = await fetch(`${FIRESTORE_DOC_BASE}/orders/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${dbToken}` },
    });

    if (!orderRes.ok) {
      return {
        status: orderRes.status === 404 ? 404 : 403,
        body: { error: 'Order not found or access denied.' },
      };
    }

    const orderDoc = (await orderRes.json()) as {
      updateTime?: string;
      fields?: Record<string, FirestoreFieldValue>;
    };
    const fields = orderDoc.fields;
    if (!fields) {
      return { status: 404, body: { error: 'Order record unavailable.' } };
    }

    if (fields.userId?.stringValue !== user.uid) {
      return { status: 403, body: { error: 'You can only cancel your own orders.' } };
    }

    const currentStatus = fields.status?.stringValue || '';
    if (currentStatus === 'CANCELLED') {
      return {
        status: 200,
        body: {
          cancelled: true,
          alreadyCancelled: true,
          refundStatus: fields.refundStatus?.stringValue || 'PENDING',
        },
      };
    }

    if (currentStatus !== 'PENDING' && currentStatus !== 'CONFIRMED') {
      return {
        status: 409,
        body: {
          error:
            'Orders already in preparation or ready cannot be cancelled online. Please contact the counter.',
        },
      };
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
      {
        update: {
          name: `${docPrefix}/users/${user.uid}`,
          fields: {
            lastCancelledOrderId: { stringValue: orderId },
          },
        },
        updateMask: { fieldPaths: ['lastCancelledOrderId'] },
        updateTransforms: [{ fieldPath: 'lastCancelTime', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: true },
      },
    ];

    for (const itemVal of rawItems) {
      const itemFields = itemVal.mapValue?.fields;
      const menuItemId = itemFields?.menuItemId?.stringValue;
      const qty = Number(itemFields?.quantity?.integerValue || 0);
      if (!menuItemId || !/^[a-zA-Z0-9_-]{1,128}$/.test(menuItemId) || qty <= 0) continue;

      try {
        const itemRes = await fetch(
          `${FIRESTORE_DOC_BASE}/menuItems/${encodeURIComponent(menuItemId)}`,
          {
            headers: { Authorization: `Bearer ${dbToken}` },
          }
        );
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

    if (slotId && /^[a-zA-Z0-9_\-:.]{1,64}$/.test(slotId)) {
      try {
        const slotRes = await fetch(
          `${FIRESTORE_DOC_BASE}/timeSlots/${encodeURIComponent(slotId)}`,
          {
            headers: { Authorization: `Bearer ${dbToken}` },
          }
        );
        if (slotRes.ok) {
          const slotDoc = (await slotRes.json()) as {
            updateTime?: string;
            fields?: Record<string, FirestoreFieldValue>;
          };
          const currentOrders = Number(slotDoc.fields?.currentOrders?.integerValue || 0);
          const maxOrders = Number(
            slotDoc.fields?.maxOrders?.integerValue || DEFAULT_MAX_ORDERS_PER_SLOT
          );
          const nextOrders = Math.max(0, currentOrders - 1);
          if (slotDoc.updateTime && nextOrders < currentOrders) {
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
        Authorization: `Bearer ${dbToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });

    if (!commitRes.ok) {
      const errText = await commitRes.text();
      console.error('Order cancel commit error:', commitRes.status, errText);

      // Race check: re-read order to distinguish concurrent double-cancel (idempotent) from kitchen transition
      try {
        const latestRes = await fetch(`${FIRESTORE_DOC_BASE}/orders/${encodeURIComponent(orderId)}`, {
          headers: { Authorization: `Bearer ${dbToken}` },
        });
        if (latestRes.ok) {
          const latestDoc = (await latestRes.json()) as { fields?: Record<string, FirestoreFieldValue> };
          const latestStatus = latestDoc.fields?.status?.stringValue || '';
          if (latestStatus === 'CANCELLED') {
            return {
              status: 200,
              body: {
                cancelled: true,
                alreadyCancelled: true,
                refundStatus: latestDoc.fields?.refundStatus?.stringValue || refundStatus,
              },
            };
          }
          if (latestStatus && latestStatus !== 'PENDING' && latestStatus !== 'CONFIRMED') {
            return {
              status: 409,
              body: {
                error: 'Order was just moved into preparation by the kitchen and can no longer be cancelled.',
              },
            };
          }
        }
      } catch {
        // Ignore re-read errors
      }

      return {
        status: 409,
        body: { error: 'Order status changed concurrently. Please refresh and try again.' },
      };
    }

    return { status: 200, body: { cancelled: true, refundStatus } };
  } catch (err: unknown) {
    console.error('Cancel order error:', err);
    return { status: 502, body: { error: 'Unable to cancel order right now.' } };
  }
}

export async function handleApiRequest(req: ApiRequestInput): Promise<ApiResponseOutput> {
  const method = req.method.toUpperCase();
  const cleanPath = req.path.split('?')[0].replace(/\/+$/, '') || '/';

  if (method === 'GET' && cleanPath === '/api/health') {
    return { status: 200, body: { ok: true } };
  }

  if (method === 'GET' && cleanPath === '/api/razorpay/config') {
    const creds = getRazorpayCredentials();
    if (!creds) {
      return {
        status: 200,
        body: {
          configured: false,
          keyId: null,
          isTestMode: false,
        },
      };
    }
    return {
      status: 200,
      body: {
        configured: true,
        keyId: creds.keyId,
        isTestMode: creds.isTestMode,
      },
    };
  }

  if (method === 'POST' && cleanPath === '/api/razorpay/create-order') {
    const authResult = await authenticateRequest(req.headers);
    if ('errorResponse' in authResult) return authResult.errorResponse;
    return handleRazorpayCreateOrder(authResult.user, req.body);
  }

  if (method === 'POST' && cleanPath === '/api/razorpay/verify-payment') {
    const authResult = await authenticateRequest(req.headers);
    if ('errorResponse' in authResult) return authResult.errorResponse;
    return handleRazorpayVerifyPayment(authResult.user, req.body);
  }

  if (method === 'POST' && cleanPath === '/api/orders/create') {
    const authResult = await authenticateRequest(req.headers);
    if ('errorResponse' in authResult) return authResult.errorResponse;
    return handleOrderCreate(authResult.user, req.body);
  }

  const cancelMatch = cleanPath.match(/^\/api\/orders\/([^/]+)\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    const authResult = await authenticateRequest(req.headers);
    if ('errorResponse' in authResult) return authResult.errorResponse;
    return handleOrderCancel(authResult.user, decodeURIComponent(cancelMatch[1]), req.body);
  }

  return { status: 404, body: { error: 'API route not found.' } };
}
