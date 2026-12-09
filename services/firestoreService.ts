import { 
  collection, 
  doc, 
  getDocs, 
  addDoc, 
  updateDoc, 
  deleteDoc,
  runTransaction, 
  query, 
  where, 
  Timestamp,
  onSnapshot,
  setDoc,
  getDoc,
  arrayUnion,
  arrayRemove,
  orderBy,
  limit,
  startAfter,
  serverTimestamp
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { MenuItem, Order, OrderStatus, TimeSlot, ProductCategory, UserProfile } from '../types';
import { MAX_ORDERS_PER_SLOT } from '../constants';
import { AITS_DEFAULT_MENU_DATA } from '../data/defaultMenu';

const API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

function generateOrderDocId(): string {
  const bytes = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generatePickupOtp(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(1000 + (arr[0] % 9000));
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

// Authentic AITS Canteen Default Menu Items (In Rupees ₹)
export const AITS_CANTEEN_DEFAULT_ITEMS: MenuItem[] = AITS_DEFAULT_MENU_DATA.map((item) => ({
  ...item,
  category: item.category as ProductCategory,
}));

// --- SETTINGS ---

export const getStoreSettings = async (): Promise<boolean> => {
  const docRef = doc(db, 'settings', 'general');
  try {
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      return data.isStoreOpen !== undefined ? data.isStoreOpen : true;
    }
  } catch (error: any) {
    if (error.code !== 'permission-denied') {
      console.warn("Store settings fetch warning:", error.code);
    }
  }
  return true; // Default to open
};

export const updateStoreStatus = async (isOpen: boolean) => {
  const docRef = doc(db, 'settings', 'general');
  return setDoc(docRef, { isStoreOpen: isOpen }, { merge: true });
};

// --- MENU ---
let cachedMenuItems: MenuItem[] | null = null;
let lastMenuFetchTime: number = 0;
const MENU_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MENU_SESSION_CACHE_KEY = 'aits_menu_cache_v1';
const MENU_SESSION_TTL_MS = 2 * 60 * 1000; // 2 minutes

function writeMenuSessionCache(items: MenuItem[]) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(
        MENU_SESSION_CACHE_KEY,
        JSON.stringify({ timestamp: Date.now(), items })
      );
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getCachedMenuItemsSync(): MenuItem[] | null {
  const now = Date.now();
  if (cachedMenuItems && now - lastMenuFetchTime < MENU_CACHE_TTL_MS) {
    return cachedMenuItems;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(MENU_SESSION_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { timestamp?: number; items?: MenuItem[] };
        if (
          parsed &&
          typeof parsed.timestamp === 'number' &&
          now - parsed.timestamp < MENU_SESSION_TTL_MS &&
          Array.isArray(parsed.items) &&
          parsed.items.length > 0
        ) {
          cachedMenuItems = parsed.items;
          lastMenuFetchTime = parsed.timestamp;
          return parsed.items;
        }
      }
    }
  } catch {
    // Ignore corrupted cache
  }
  return null;
}

export function invalidateMenuCache() {
  cachedMenuItems = null;
  lastMenuFetchTime = 0;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(MENU_SESSION_CACHE_KEY);
    }
  } catch {
    // Ignore
  }
}

export const getMenuItems = async (forceRefresh = false): Promise<MenuItem[]> => {
  const now = Date.now();
  if (!forceRefresh) {
    const fastCached = getCachedMenuItemsSync();
    if (fastCached) {
      return fastCached;
    }
  }

  try {
    const q = query(collection(db, 'menuItems'), where('isAvailable', '==', true));
    const querySnapshot = await getDocs(q);
    
    if (!querySnapshot.empty) {
      const rawItems = querySnapshot.docs.map(d => ({ id: d.id, ...d.data() } as MenuItem));
      
      // Deduplicate items by normalized name & remove any legacy mock items
      const seen = new Set<string>();
      const deduplicated: MenuItem[] = [];
      for (const item of rawItems) {
        const norm = (item.name || '').trim().toLowerCase();
        // Skip legacy mock items if any still exist in Firestore
        if (norm.includes('avocado') || norm.includes('truffle') || norm.includes('quinoa') || norm.includes('acai')) {
          continue;
        }
        if (!seen.has(norm)) {
          seen.add(norm);
          deduplicated.push(item);
        }
      }

      cachedMenuItems = deduplicated;
      lastMenuFetchTime = now;
      writeMenuSessionCache(deduplicated);
      return deduplicated;
    }
    
    return AITS_CANTEEN_DEFAULT_ITEMS;
  } catch (error: any) {
    console.warn("Firestore access error, returning default AITS menu items.", error);
    return AITS_CANTEEN_DEFAULT_ITEMS;
  }
};

export const getAllMenuItemsAdmin = async (): Promise<MenuItem[]> => {
  try {
    const q = query(collection(db, 'menuItems'));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(d => ({ id: d.id, ...d.data() } as MenuItem));
  } catch (error) {
    console.error("Admin menu fetch failed", error);
    return [];
  }
};

export const addMenuItem = async (item: Omit<MenuItem, 'id'>) => {
  const res = await addDoc(collection(db, 'menuItems'), item);
  invalidateMenuCache();
  return res;
};

export const updateMenuItem = async (id: string, data: Partial<MenuItem>) => {
  await updateDoc(doc(db, 'menuItems', id), data);
  invalidateMenuCache();
};

export const deleteMenuItem = async (id: string) => {
  await deleteDoc(doc(db, 'menuItems', id));
  invalidateMenuCache();
};

// --- FAVORITES ---
export const getUserFavorites = async (userId: string): Promise<string[]> => {
  try {
    const userDoc = await getDoc(doc(db, 'users', userId));
    if (userDoc.exists()) {
      return userDoc.data().favorites || [];
    }
    return [];
  } catch (e) {
    console.error("Error fetching favorites", e);
    return [];
  }
};

export const toggleFavorite = async (userId: string, itemId: string, isCurrentlyFavorite: boolean) => {
  const userRef = doc(db, 'users', userId);
  if (isCurrentlyFavorite) {
    await updateDoc(userRef, {
      favorites: arrayRemove(itemId)
    });
  } else {
    await updateDoc(userRef, {
      favorites: arrayUnion(itemId)
    });
  }
};

// --- SLOTS & ORDERS ---

export const ensureSlotExists = async (slotId: string, startTime: Date) => {
  try {
    const slotRef = doc(db, 'timeSlots', slotId);
    await setDoc(slotRef, {
      id: slotId,
      startTime: Timestamp.fromDate(startTime),
      maxOrders: MAX_ORDERS_PER_SLOT,
    }, { merge: true });
  } catch (e) {
    console.error("Failed to ensure slot exists", e);
  }
};

export const getTimeSlotStatuses = async (): Promise<Record<string, TimeSlot>> => {
  try {
    const q = query(collection(db, 'timeSlots'), limit(60));
    const snapshot = await getDocs(q);
    const map: Record<string, TimeSlot> = {};
    for (const d of snapshot.docs) {
      map[d.id] = { id: d.id, ...(d.data() as Omit<TimeSlot, 'id'>) };
    }
    return map;
  } catch (err) {
    console.warn('Could not load slot capacities:', err);
    return {};
  }
};

async function createUpiOrderViaFirestoreTransaction(
  userId: string,
  userEmail: string,
  items: MenuItem[],
  quantities: Record<string, number>,
  slotId: string,
  slotDate: Date,
  transactionId: string,
  customerName: string,
  customerMobile: string,
  cookingNote?: string
): Promise<string> {
  const cleanUtr = transactionId.trim();
  if (!/^\d{12}$/.test(cleanUtr)) {
    throw new Error('Valid 12-digit UPI UTR is required.');
  }

  const cleanName = customerName.trim().slice(0, 100);
  const digitsOnlyMobile = customerMobile.replace(/\D/g, '');
  const cleanMobile =
    customerMobile.trim().length >= 10 && customerMobile.trim().length <= 15
      ? customerMobile.trim()
      : digitsOnlyMobile.slice(-10);
  if (!cleanName) throw new Error('Customer name is required.');
  if (cleanMobile.length < 10) throw new Error('Valid 10-digit mobile number is required.');

  // Check duplicate UTR for this user before committing
  try {
    const dupSnap = await getDocs(
      query(
        collection(db, 'orders'),
        where('userId', '==', userId),
        where('transactionId', '==', cleanUtr),
        limit(1)
      )
    );
    if (!dupSnap.empty) {
      throw new Error('This UPI UTR has already been submitted for an order.');
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('already been submitted')) {
      throw err;
    }
  }

  const orderId = generateOrderDocId();
  const pickupCode = generatePickupOtp();
  const orderToken = (Math.floor(Date.now() / 1000) % 899) + 101;
  const expireAt = Timestamp.fromDate(new Date(Date.now() + 180 * 24 * 60 * 60 * 1000));
  const cleanNote = cookingNote ? cookingNote.trim().slice(0, 200) : '';

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, 'users', userId);
    const slotRef = doc(db, 'timeSlots', slotId);
    const itemRefs = items.map((item) => ({
      item,
      qty: quantities[item.id] || 1,
      ref: doc(db, 'menuItems', item.id),
    }));

    // Read all documents BEFORE any writes
    const [userSnap, slotSnap, ...itemSnaps] = await Promise.all([
      transaction.get(userRef),
      transaction.get(slotRef),
      ...itemRefs.map((entry) => transaction.get(entry.ref)),
    ]);

    if (userSnap.exists()) {
      const lastOrderTs = userSnap.data()?.lastOrderTime as Timestamp | undefined;
      if (lastOrderTs && typeof lastOrderTs.toMillis === 'function') {
        if (Date.now() - lastOrderTs.toMillis() < 15_000) {
          throw new Error('Please wait a few seconds before placing another order.');
        }
      }
    }

    let currentOrders = 0;
    let maxOrders = MAX_ORDERS_PER_SLOT;
    let slotStartTime = Timestamp.fromDate(slotDate);
    if (slotSnap.exists()) {
      const sData = slotSnap.data() as TimeSlot;
      currentOrders = Number(sData.currentOrders || 0);
      maxOrders = Number(sData.maxOrders || MAX_ORDERS_PER_SLOT);
      if (sData.startTime) slotStartTime = sData.startTime;
      if ((sData.status && sData.status !== 'available') || currentOrders >= maxOrders) {
        throw new Error('SLOT_FULL');
      }
    }

    const resolvedItems: Array<{
      menuItemId: string;
      name: string;
      price: number;
      quantity: number;
      ref?: ReturnType<typeof doc>;
      nextStock?: number;
    }> = [];

    for (let i = 0; i < itemRefs.length; i++) {
      const { item, qty, ref } = itemRefs[i];
      const snap = itemSnaps[i];
      const defaultItem = AITS_CANTEEN_DEFAULT_ITEMS.find((d) => d.id === item.id);

      if (snap.exists()) {
        const data = snap.data() as Partial<MenuItem>;
        const name = data.name || defaultItem?.name || item.name;
        if (data.isAvailable === false) {
          throw new Error(`OUT_OF_STOCK: ${name} is currently sold out`);
        }
        let nextStock: number | undefined;
        if (typeof data.stockCount === 'number') {
          if (data.stockCount < qty) {
            throw new Error(`OUT_OF_STOCK: Only ${data.stockCount} left for ${name}`);
          }
          nextStock = data.stockCount - qty;
        }
        const price = Number(data.price || defaultItem?.price || item.price);
        resolvedItems.push({ menuItemId: item.id, name, price, quantity: qty, ref, nextStock });
      } else {
        const price = Number(defaultItem?.price || item.price);
        const name = defaultItem?.name || item.name;
        resolvedItems.push({ menuItemId: item.id, name, price, quantity: qty });
      }
    }

    const totalAmount = resolvedItems.reduce((sum, entry) => sum + entry.price * entry.quantity, 0);
    if (totalAmount <= 0 || totalAmount >= 10000) {
      throw new Error('Order amount exceeds allowed canteen limits (₹1 - ₹9,999).');
    }

    // 1. Update stock counts
    for (const entry of resolvedItems) {
      if (entry.ref && typeof entry.nextStock === 'number') {
        transaction.update(entry.ref, {
          stockCount: entry.nextStock,
          isAvailable: entry.nextStock > 0,
        });
      }
    }

    // 2. Update slot count
    const nextSlotCount = currentOrders + 1;
    transaction.set(
      slotRef,
      {
        id: slotId,
        startTime: slotStartTime,
        maxOrders,
        currentOrders: nextSlotCount,
        status: nextSlotCount >= maxOrders ? 'full' : 'available',
      },
      { merge: true }
    );

    // 3. Create order document
    const orderPayload: Record<string, unknown> = {
      userId,
      userEmail,
      customerName: cleanName,
      customerMobile: cleanMobile,
      items: resolvedItems.map(({ menuItemId, name, price, quantity }) => ({
        menuItemId,
        name,
        price,
        quantity,
      })),
      totalAmount,
      status: OrderStatus.PENDING,
      scheduledTime: Timestamp.fromDate(slotDate),
      slotId,
      transactionId: cleanUtr,
      pickupCode,
      orderToken,
      paymentMethod: 'UPI_QR',
      refundStatus: 'NONE',
      createdAt: serverTimestamp(),
      expireAt,
    };
    if (cleanNote) {
      orderPayload.cookingNote = cleanNote;
    }
    transaction.set(doc(db, 'orders', orderId), orderPayload);

    // 4. Update or create user rate-limit timestamp
    if (userSnap.exists()) {
      transaction.update(userRef, {
        lastOrderTime: serverTimestamp(),
        phone: cleanMobile,
      });
    } else {
      transaction.set(userRef, {
        uid: userId,
        email: userEmail,
        displayName: cleanName || 'Student',
        role: 'USER',
        verified: true,
        phone: cleanMobile,
        createdAt: serverTimestamp(),
        lastOrderTime: serverTimestamp(),
      });
    }
  });

  return orderId;
}

export const createOrder = async (
  _userId: string,
  _userEmail: string,
  items: MenuItem[],
  quantities: Record<string, number>,
  slotId: string,
  slotDate: Date,
  transactionId: string,
  customerName: string,
  customerMobile: string,
  paymentMethod: 'RAZORPAY' | 'UPI_QR' | 'COUNTER_CASH' = 'UPI_QR',
  razorpayMeta?: { razorpayOrderId: string; razorpayPaymentId: string },
  cookingNote?: string
): Promise<string> => {
  if (items.length === 0) throw new Error('Order must contain items');
  if (slotDate < new Date(Date.now() - 5 * 60 * 1000)) {
    throw new Error('Cannot book past time slots');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to complete your order.');
  }

  const idToken = await currentUser.getIdToken();
  let response: Response | null = null;
  let isJson = false;
  let payload: { orderId?: string; error?: string } = {};

  try {
    response = await fetch(apiUrl('/api/orders/create'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        items: items.map((item) => ({
          id: item.id,
          quantity: quantities[item.id] || 1,
        })),
        slotId,
        scheduledTimeIso: slotDate.toISOString(),
        transactionId,
        customerName,
        customerMobile,
        paymentMethod,
        ...(cookingNote && cookingNote.trim()
          ? { cookingNote: cookingNote.trim().slice(0, 200) }
          : {}),
        ...(razorpayMeta
          ? {
              razorpayOrderId: razorpayMeta.razorpayOrderId,
              razorpayPaymentId: razorpayMeta.razorpayPaymentId,
            }
          : {}),
      }),
    });

    const contentType = response.headers.get('content-type') || '';
    isJson = contentType.toLowerCase().includes('application/json');
    if (isJson) {
      payload = (await response.json().catch(() => ({}))) as {
        orderId?: string;
        error?: string;
      };
    }
  } catch {
    response = null;
  }

  // If API endpoint is missing on static hosting (404/405/non-JSON HTML), handle UPI_QR directly in Firestore
  const backendUnavailable =
    !response || response.status === 404 || response.status === 405 || !isJson;

  if (backendUnavailable && paymentMethod === 'UPI_QR') {
    const orderId = await createUpiOrderViaFirestoreTransaction(
      currentUser.uid,
      currentUser.email || _userEmail || '',
      items,
      quantities,
      slotId,
      slotDate,
      transactionId,
      customerName,
      customerMobile,
      cookingNote
    );
    invalidateMenuCache();
    return orderId;
  }

  if (!response || !response.ok || !payload.orderId) {
    throw new Error(payload.error || 'Failed to place order. Please try again.');
  }

  // Invalidate local menu cache so updated stock counts reflect immediately
  invalidateMenuCache();

  return payload.orderId;
};

export const cancelUserOrder = async (
  orderId: string,
  reason = 'Cancelled by customer before preparation'
): Promise<{ cancelled: boolean; refundStatus: 'NONE' | 'PENDING' | 'REFUNDED' }> => {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to cancel your order.');
  }

  const idToken = await currentUser.getIdToken();
  let response: Response | null = null;
  let isJson = false;
  let payload: {
    cancelled?: boolean;
    refundStatus?: 'NONE' | 'PENDING' | 'REFUNDED';
    error?: string;
  } = {};

  try {
    response = await fetch(apiUrl(`/api/orders/${encodeURIComponent(orderId)}/cancel`), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ reason }),
    });
    const contentType = response.headers.get('content-type') || '';
    isJson = contentType.toLowerCase().includes('application/json');
    if (isJson) {
      payload = (await response.json().catch(() => ({}))) as typeof payload;
    }
  } catch {
    response = null;
  }

  if (!response || response.status === 404 || response.status === 405 || !isJson) {
    await cancelOrderWithReason(orderId, reason, 'PENDING');
    return { cancelled: true, refundStatus: 'PENDING' };
  }

  if (!response.ok || !payload.cancelled) {
    throw new Error(payload.error || 'Unable to cancel order.');
  }

  invalidateMenuCache();

  return {
    cancelled: true,
    refundStatus: payload.refundStatus || 'PENDING',
  };
};

// --- USER ORDERS ---
export const subscribeToOrder = (orderId: string, callback: (order: Order | null) => void) => {
  return onSnapshot(doc(db, 'orders', orderId), (docSnapshot) => {
    if (docSnapshot.exists()) {
      callback({ id: docSnapshot.id, ...docSnapshot.data() } as Order);
    } else {
      callback(null);
    }
  }, (error) => {
    console.error("Order doc subscription failed", error);
    callback(null);
  });
};

export const getUserOrders = async (userId: string): Promise<Order[]> => {
  const q = query(
    collection(db, 'orders'), 
    where('userId', '==', userId)
  );
  
  try {
    const snapshot = await getDocs(q);
    const orders = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Order));
    orders.sort((a, b) => {
       const tA = a.createdAt?.toMillis() || 0;
       const tB = b.createdAt?.toMillis() || 0;
       return tB - tA;
    });
    return orders;
  } catch (error) {
    console.error("Order fetch failed", error);
    return [];
  }
};

export const getOrderById = async (orderId: string): Promise<Order | null> => {
  try {
    const snap = await getDoc(doc(db, 'orders', orderId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as Order;
  } catch (error) {
    console.error("Single order fetch failed", error);
    return null;
  }
};

export const submitOrderFeedback = async (
  orderId: string,
  rating: number,
  feedbackNote = ''
): Promise<void> => {
  const safeRating = Math.min(5, Math.max(1, Math.round(rating)));
  const cleanNote = feedbackNote.trim().slice(0, 200);
  await updateDoc(doc(db, 'orders', orderId), {
    rating: safeRating,
    ...(cleanNote ? { feedbackNote: cleanNote } : {}),
  });
};

// --- USER VERIFICATION ---
export const getUnverifiedUsers = async (): Promise<UserProfile[]> => {
  const usersRef = collection(db, 'users');
  const q = query(usersRef, where('verified', '==', false));
  const snapshot = await getDocs(q);
  return snapshot.docs.map(doc => ({ ...doc.data(), uid: doc.id } as UserProfile));
};

export const verifyUserAccount = async (userId: string): Promise<void> => {
  const userRef = doc(db, 'users', userId);
  await updateDoc(userRef, { verified: true });
};

// --- ADMIN ---
export const subscribeToActiveOrders = (callback: (orders: Order[]) => void) => {
  const q = query(
    collection(db, 'orders'),
    where('status', 'in', [OrderStatus.PENDING, OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY])
  );
  
  return onSnapshot(q, (snapshot) => {
    const orders = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Order));
    orders.sort((a, b) => {
       const tA = a.createdAt?.toMillis() || 0;
       const tB = b.createdAt?.toMillis() || 0;
       return tB - tA;
    });
    callback(orders);
  }, (error) => {
    console.error("Admin active orders subscription failed", error);
    callback([]);
  });
};

export const getPaginatedOrders = async (
  dateRange: 'today' | 'week' | 'all',
  lastDoc: any = null
): Promise<{ orders: Order[], lastVisible: any }> => {
  let q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(50));
  
  if (dateRange === 'today') {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    q = query(q, where('createdAt', '>=', Timestamp.fromDate(startOfDay)));
  } else if (dateRange === 'week') {
    const startOfWeek = new Date();
    startOfWeek.setDate(startOfWeek.getDate() - 7);
    startOfWeek.setHours(0, 0, 0, 0);
    q = query(q, where('createdAt', '>=', Timestamp.fromDate(startOfWeek)));
  }

  if (lastDoc) {
    q = query(q, startAfter(lastDoc));
  }

  try {
    const snapshot = await getDocs(q);
    const orders = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Order));
    const lastVisible = snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;
    return { orders, lastVisible };
  } catch (error) {
    console.error("Paginated orders fetch failed", error);
    return { orders: [], lastVisible: null };
  }
};

export const updateOrderStatus = async (orderId: string, status: OrderStatus) => {
  return updateDoc(doc(db, 'orders', orderId), { status });
};

export const cancelOrderWithReason = async (
  orderId: string,
  reason: string,
  refundStatus: 'NONE' | 'PENDING' | 'REFUNDED' = 'PENDING'
) => {
  await runTransaction(db, async (transaction) => {
    const orderRef = doc(db, 'orders', orderId);
    const orderSnap = await transaction.get(orderRef);

    if (!orderSnap.exists()) {
      throw new Error('Order not found');
    }

    const orderData = orderSnap.data() as Order;
    if (orderData.status === OrderStatus.CANCELLED || orderData.status === OrderStatus.COMPLETED) {
      throw new Error('Order is already finalized');
    }

    // Read all menuItems and slot BEFORE any writes
    const itemRefsAndQty: Array<{ ref: ReturnType<typeof doc>; qty: number }> = [];
    for (const item of orderData.items || []) {
      if (item.menuItemId && !item.menuItemId.startsWith('mock')) {
        itemRefsAndQty.push({
          ref: doc(db, 'menuItems', item.menuItemId),
          qty: Number(item.quantity) || 0,
        });
      }
    }

    const itemSnaps = await Promise.all(
      itemRefsAndQty.map(async (entry) => ({
        ref: entry.ref,
        qty: entry.qty,
        snap: await transaction.get(entry.ref),
      }))
    );

    const slotRef = orderData.slotId ? doc(db, 'timeSlots', orderData.slotId) : null;
    const slotSnap = slotRef ? await transaction.get(slotRef) : null;

    // Writes: 1. Mark order cancelled
    transaction.update(orderRef, {
      status: OrderStatus.CANCELLED,
      cancellationReason: reason,
      refundStatus,
    });

    // Writes: 2. Restore finite stock counts
    for (const { ref, qty, snap } of itemSnaps) {
      if (snap.exists() && qty > 0) {
        const data = snap.data();
        if (typeof data.stockCount === 'number') {
          const restored = data.stockCount + qty;
          transaction.update(ref, {
            stockCount: restored,
            isAvailable: restored > 0,
          });
        }
      }
    }

    // Writes: 3. Free pickup slot capacity
    if (slotRef && slotSnap && slotSnap.exists()) {
      const slotData = slotSnap.data() as TimeSlot;
      const nextCount = Math.max(0, (slotData.currentOrders || 0) - 1);
      const maxOrders = slotData.maxOrders || MAX_ORDERS_PER_SLOT;
      transaction.update(slotRef, {
        currentOrders: nextCount,
        status: nextCount >= maxOrders ? 'full' : 'available',
      });
    }
  });

  invalidateMenuCache();
};

export const verifyPickupCodeAndComplete = async (
  orderId: string,
  enteredCode: string,
  orderActualCode?: string
): Promise<{ success: boolean; message: string }> => {
  const cleanInput = enteredCode.trim();
  
  if (orderActualCode) {
    if (orderActualCode !== cleanInput) {
      return { success: false, message: 'Invalid 4-digit Pickup OTP code' };
    }
  } else {
    // If orderActualCode was not cached on client, verify against Firestore doc
    const snap = await getDoc(doc(db, 'orders', orderId));
    if (!snap.exists()) {
      return { success: false, message: 'Order document not found' };
    }
    const orderData = snap.data() as Order;
    if (orderData.pickupCode && orderData.pickupCode !== cleanInput) {
      return { success: false, message: 'Invalid 4-digit Pickup OTP code' };
    }
  }

  await updateDoc(doc(db, 'orders', orderId), {
    status: OrderStatus.COMPLETED
  });
  return { success: true, message: 'Pickup verified and order marked completed' };
};

export const updateMenuItemStock = async (itemId: string, stockCount: number | null) => {
  const safeStock =
    stockCount === null
      ? null
      : Math.max(0, Math.min(10000, Math.round(Number(stockCount) || 0)));
  const isAvailable = safeStock === null ? true : safeStock > 0;
  const itemRef = doc(db, 'menuItems', itemId);

  try {
    await updateDoc(itemRef, {
      stockCount: safeStock,
      isAvailable,
    });
    invalidateMenuCache();
  } catch (err) {
    // Fallback for missing docs or legacy documents with extra/invalid fields rejected by rules
    const snap = await getDoc(itemRef).catch(() => null);
    const defaultItem = AITS_CANTEEN_DEFAULT_ITEMS.find((d) => d.id === itemId);
    const raw = (snap && snap.exists() ? snap.data() : defaultItem) as Partial<MenuItem> | undefined;

    if (!raw) {
      throw err;
    }

    const validCategories = ['breakfast', 'lunch', 'snacks', 'beverages'];
    const rawCat = String(raw.category || 'snacks').toLowerCase().trim();
    const category = (validCategories.includes(rawCat) ? rawCat : 'snacks') as ProductCategory;
    const numericPrice = Number(raw.price);
    const numericPrep = Number(raw.preparationTime);

    const sanitizedPayload = {
      name: String(raw.name || 'Canteen Item').trim().slice(0, 120) || 'Canteen Item',
      description: String(raw.description || '').trim().slice(0, 500),
      price: Number.isFinite(numericPrice) && numericPrice > 0 && numericPrice < 10000 ? numericPrice : 40,
      category,
      imageUrl: String(raw.imageUrl || '').trim().slice(0, 500),
      preparationTime:
        Number.isFinite(numericPrep) && numericPrep >= 0 && numericPrep <= 240
          ? Math.round(numericPrep)
          : 10,
      isAvailable,
      isVegetarian: typeof raw.isVegetarian === 'boolean' ? raw.isVegetarian : true,
      isSpicy: typeof raw.isSpicy === 'boolean' ? raw.isSpicy : false,
      stockCount: safeStock,
    };

    await setDoc(itemRef, sanitizedPayload);
    invalidateMenuCache();
  }
};

export const cleanupDuplicateMenuItems = async (): Promise<{ deletedCount: number; remainingCount: number }> => {
  try {
    const q = query(collection(db, 'menuItems'));
    const querySnapshot = await getDocs(q);
    
    const seenNames = new Set<string>();
    let deletedCount = 0;

    for (const docSnap of querySnapshot.docs) {
      const data = docSnap.data();
      const normName = (data.name || '').trim().toLowerCase();
      
      // Delete legacy mock items or duplicate documents
      const isLegacyMock = normName.includes('avocado') || normName.includes('truffle') || normName.includes('quinoa') || normName.includes('acai');
      
      if (isLegacyMock || seenNames.has(normName)) {
        await deleteDoc(doc(db, 'menuItems', docSnap.id));
        deletedCount++;
      } else {
        seenNames.add(normName);
      }
    }

    // Invalidate cache
    invalidateMenuCache();

    return { deletedCount, remainingCount: seenNames.size };
  } catch (error) {
    console.error("Failed to clean duplicate menu items:", error);
    throw error;
  }
};

export const seedMenu = async () => {
  try {
    for (const item of AITS_CANTEEN_DEFAULT_ITEMS) {
      const { id, ...itemData } = item;
      await addDoc(collection(db, 'menuItems'), itemData);
    }
    invalidateMenuCache();
  } catch (e) {
    console.warn("Seeding menu failed:", e);
    throw e;
  }
};