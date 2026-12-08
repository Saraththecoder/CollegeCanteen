import { auth } from '../firebase';
import { MenuItem } from '../types';

export interface RazorpayConfigResponse {
  configured: boolean;
  keyId: string | null;
  isTestMode: boolean;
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

let razorpayScriptPromise: Promise<boolean> | null = null;

export const loadRazorpayScript = (): Promise<boolean> => {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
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
  const idToken = await currentUser.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  };
}

export const getRazorpayConfig = async (): Promise<RazorpayConfigResponse> => {
  const res = await fetch('/api/razorpay/config');
  if (!res.ok) {
    throw new Error('Unable to check Razorpay gateway configuration.');
  }
  return res.json();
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

  const res = await fetch('/api/razorpay/create-order', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to create Razorpay order.');
  }
  return data;
};

export const verifyRazorpayPayment = async (
  payload: RazorpayVerifyPayload
): Promise<RazorpayVerifyResponse> => {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/razorpay/verify-payment', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok || !data.verified) {
    throw new Error(data.error || 'Razorpay payment verification failed.');
  }
  return data;
};