import { initializeApp, getApps, getApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { initializeAppCheck, ReCaptchaV3Provider, getToken } from 'firebase/app-check';
import type { AppCheck } from 'firebase/app-check';

// Helper to handle environment variables in different build environments
const getEnvVar = (key: string, fallback: string = "") => {
  // Check for Vite style
  try {
    // @ts-ignore
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[`VITE_${key}`]) {
      // @ts-ignore
      return import.meta.env[`VITE_${key}`];
    }
  } catch (e) { }

  // Check for Next.js / Create React App style
  try {
    if (typeof process !== 'undefined' && process.env) {
      return process.env[`NEXT_PUBLIC_${key}`] || process.env[`REACT_APP_${key}`] || fallback;
    }
  } catch (e) { }

  return fallback;
};

const firebaseConfig = {
  apiKey: getEnvVar("FIREBASE_API_KEY", "AIzaSyBVy9hRvP7h7cwI-8is6JSqOgZI9LMdYhY"),
  authDomain: getEnvVar("FIREBASE_AUTH_DOMAIN", "studio-7053793264-2537e.firebaseapp.com"),
  projectId: getEnvVar("FIREBASE_PROJECT_ID", "studio-7053793264-2537e"),
  storageBucket: getEnvVar("FIREBASE_STORAGE_BUCKET", "studio-7053793264-2537e.firebasestorage.app"),
  messagingSenderId: getEnvVar("FIREBASE_MESSAGING_SENDER_ID", "85567793047"),
  appId: getEnvVar("FIREBASE_APP_ID", "1:85567793047:web:4ac0793148965d3e6746d2")
};

export const isFirebaseConfigured = firebaseConfig.apiKey !== "AIzaSyDummyKey";

let app: FirebaseApp;

try {
  if (getApps().length === 0) {
    app = initializeApp(firebaseConfig);
  } else {
    app = getApp();
  }
} catch (error) {
  console.error("Firebase initialization error", error);
  throw error;
}

// --- SECURITY: APP CHECK (reCAPTCHA v3) ---
// Set VITE_RECAPTCHA_SITE_KEY in deployment env and enforce App Check in Firebase Console once verified.
let appCheckInstance: AppCheck | null = null;

if (typeof window !== 'undefined' && isFirebaseConfigured) {
  // @ts-ignore
  const siteKey = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_RECAPTCHA_SITE_KEY : "";
  if (siteKey) {
    try {
      appCheckInstance = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true
      });
    } catch (err) {
      console.warn("App Check initialization skipped:", err);
    }
  }
}

export async function getAppCheckHeader(): Promise<Record<string, string>> {
  if (!appCheckInstance) return {};
  try {
    const result = await getToken(appCheckInstance, false);
    if (result?.token) {
      return { 'X-Firebase-AppCheck': result.token };
    }
  } catch {
    // Allow non-blocking fallback when App Check is optional/preview-only
  }
  return {};
}

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(app);