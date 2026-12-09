import { auth, getAppCheckHeader } from '../firebase';
import { MenuItem } from '../types';

export interface RazorpayConfigResponse {
  configured: boolean;
  keyId: string | null;
  isTestMode: boolean;
  unavailableReason?: string;
}

export interface RazorpayCreateOrderResponse {
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
  isTestMode: boolean;
}

export interface RazorpayVerifyPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayVerifyResponse {
  verified: boolean;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountPaise: number;
  method: string;
  status: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => {
      open: () => void;
      on: (event: string, handler: (response: unknown) => void) => void;
    };
  }
}

export interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  notes?: Record<string, string>;
  theme?: {
    color?: string;
  };
  modal?: {
    ondismiss?: () => void;
  };
  handler: (response: RazorpayVerifyPayload) => void;
}

const API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

let razorpayScriptPromise: Promise<boolean> | null = null;

export const loadRazorpayScript = (): Promise<boolean> => {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => {
        razorpayScriptPromise = null;
        resolve(false);
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
};

async function getAuthHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to continue with Razorpay payment.');
  }
  const [idToken, appCheckHeaders] = await Promise.all([
    currentUser.getIdToken(),
    getAppCheckHeader(),
  ]);
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
    ...appCheckHeaders,
  };
}

export const getRazorpayConfig = async (): Promise<RazorpayConfigResponse> => {
  try {
    const res = await fetch(apiUrl('/api/razorpay/config'));
    const data = await parseJsonSafe<RazorpayConfigResponse>(res);
    if (!res.ok || !data) {
      return {
        configured: false,
        keyId: null,
        isTestMode: false,
        unavailableReason: 'Payment backend route is not active on this host yet.',
      };
    }
    return data;
  } catch {
    return {
      configured: false,
      keyId: null,
      isTestMode: false,
      unavailableReason: 'Unable to reach Razorpay payment gateway.',
    };
  }
};

export const createRazorpayOrder = async (
  items: MenuItem[],
  quantities: Record<string, number>,
  customerName: string
): Promise<RazorpayCreateOrderResponse> => {
  const headers = await getAuthHeaders();
  const payload = {
    items: items.map((item) => ({
      id: item.id,
      quantity: quantities[item.id] || 1,
    })),
    customerName,
  };

  const res = await fetch(apiUrl('/api/razorpay/create-order'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await parseJsonSafe<RazorpayCreateOrderResponse & { error?: string }>(res);
  if (!res.ok || !data || !data.orderId) {
    throw new Error(
      data?.error ||
        'Razorpay payment service is unavailable on this deployment. Please pay using Direct UPI QR.'
    );
  }
  return data;
};

export const verifyRazorpayPayment = async (
  payload: RazorpayVerifyPayload
): Promise<RazorpayVerifyResponse> => {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/razorpay/verify-payment'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await parseJsonSafe<RazorpayVerifyResponse & { error?: string }>(res);
  if (!res.ok || !data || !data.verified) {
    throw new Error(data?.error || 'Razorpay payment verification failed.');
  }
  return data;
};