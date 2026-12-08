import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  signOut, 
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile
} from 'firebase/auth';
import { auth, googleProvider, db } from '../firebase';
import { ROUTES } from '../constants';
import { UserProfile, UserRole } from '../types';
import { doc, getDoc, setDoc, Timestamp, onSnapshot } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';

// --- Simple Router Implementation (Replaces react-router-dom) ---
const RouterContext = createContext<{ path: string; navigate: (path: string, options?: { replace?: boolean }) => void }>({ path: '/', navigate: () => {} });

export const HashRouter: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [path, setPath] = useState(window.location.hash.slice(1) || '/');

  useEffect(() => {
    const handleHashChange = () => {
      setPath(window.location.hash.slice(1) || '/');
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigate = useCallback((newPath: string, options?: { replace?: boolean }) => {
    if (options?.replace) {
      window.location.replace('#' + newPath);
    } else {
      window.location.hash = newPath;
    }
  }, []);

  const value = useMemo(() => ({ path, navigate }), [path, navigate]);

  return (
    <RouterContext.Provider value={value}>
      {children}
    </RouterContext.Provider>
  );
};

export const useLocation = () => {
  const { path } = useContext(RouterContext);
  return { pathname: path };
};

export const useNavigate = () => {
  const { navigate } = useContext(RouterContext);
  return useCallback((to: string | number, options?: { replace?: boolean }) => {
    if (typeof to === 'number') {
      window.history.go(to);
    } else {
      navigate(to, options);
    }
  }, [navigate]);
};

export const Link: React.FC<{
  to: string;
  children: React.ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}> = ({ to, children, className, onClick }) => {
  return (
    <a href={`#${to}`} className={className} onClick={onClick}>
      {children}
    </a>
  );
};

export const Routes: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { path } = useContext(RouterContext);
  let matchedElement: React.ReactNode = null;

  React.Children.forEach(children, (child) => {
    if (matchedElement) return;
    if (React.isValidElement(child)) {
      const props = child.props as Record<string, any>;
      if (props.path === path) {
        matchedElement = props.element;
      }
    }
  });
  
  return <>{matchedElement}</>;
};

export const Route: React.FC<{ path: string; element: React.ReactNode }> = () => null;

export const Navigate: React.FC<{ to: string; replace?: boolean }> = ({ to, replace }) => {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, { replace });
  }, [to, replace, navigate]);
  return null;
};

// --- Auth Context ---

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  signupWithEmail: (email: string, password: string, name: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  error: string | null;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Session Timeout Logic (Security)
  useEffect(() => {
    if (!user) return;

    const SESSION_TIMEOUT = 30 * 60 * 1000; // 30 minutes
    let timeoutId: any;

    const resetTimeout = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        signOut(auth);
        console.log("Session expired due to inactivity");
      }, SESSION_TIMEOUT);
    };

    const activityEvents = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    activityEvents.forEach(event => window.addEventListener(event, resetTimeout));

    resetTimeout();

    return () => {
      clearTimeout(timeoutId);
      activityEvents.forEach(event => window.removeEventListener(event, resetTimeout));
    };
  }, [user]);

  useEffect(() => {
    let unsubscribeUserDoc: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          const userSnap = await getDoc(userRef);
          
          let role = UserRole.USER;
          if (userSnap.exists() && userSnap.data().role) {
            role = userSnap.data().role;
          }

          const verified = userSnap.exists() && userSnap.data().verified !== undefined 
            ? userSnap.data().verified 
            : true;

          const existingData = userSnap.exists() ? userSnap.data() : undefined;

          // Define profile data without undefined fields (Firestore rejects undefined values)
          const profile: UserProfile = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName:
              (existingData?.displayName && String(existingData.displayName).trim()) ||
              firebaseUser.displayName?.trim() ||
              firebaseUser.email?.split('@')[0] ||
              'Student',
            role,
            verified,
            ...(existingData?.phone ? { phone: String(existingData.phone) } : {}),
            createdAt: existingData?.createdAt || Timestamp.now(),
          };

          // If new user (or just created via Auth), ensure doc exists
          if (!userSnap.exists()) {
            await setDoc(userRef, profile);
          } else {
            setUser(profile);
          }

          // Listen for real-time updates to the user profile (e.g., admin verification)
          unsubscribeUserDoc = onSnapshot(userRef, (docSnap) => {
            if (docSnap.exists()) {
              setUser(docSnap.data() as UserProfile);
            }
          });

          setError(null);
        } catch (err: any) {
          console.error("Error syncing user profile:", err);
        }
      } else {
        setUser(null);
        if (unsubscribeUserDoc) {
          unsubscribeUserDoc();
          unsubscribeUserDoc = null;
        }
      }
      setLoading(false);
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeUserDoc) unsubscribeUserDoc();
    };
  }, []);

  const handleError = (err: any) => {
    // Only log unexpected system errors to console.error; expected auth/config notices use console.warn
    const expectedNotices = [
      'auth/wrong-password',
      'auth/user-not-found',
      'auth/invalid-credential',
      'auth/email-already-in-use',
      'auth/weak-password',
      'auth/unauthorized-domain',
      'auth/popup-closed-by-user',
      'auth/cancelled-popup-request',
      'auth/popup-blocked',
      'auth/too-many-requests',
    ];
    
    if (expectedNotices.includes(err.code)) {
      console.warn("Auth Notice:", err.code);
    } else {
      console.error("Auth Error:", err.code, err.message);
    }

    let friendlyMessage = err.message || "Authentication failed.";

    if (err.code === 'auth/api-key-not-valid.-please-pass-a-valid-api-key.') {
      friendlyMessage = "Configuration Error: Invalid Firebase API Key.";
    } else if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') {
      friendlyMessage = "Sign in cancelled.";
    } else if (err.code === 'auth/popup-blocked') {
      friendlyMessage = "Sign-in popup was blocked by your browser. Please allow popups or sign in with Email & Password.";
    } else if (err.code === 'auth/unauthorized-domain') {
      friendlyMessage = "Google Sign-In is unavailable on this address. Please sign in or register with Email & Password below.";
    } else if (err.code === 'auth/email-already-in-use') {
      friendlyMessage = "This email is already registered. Please login.";
    } else if (err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
      friendlyMessage = "Incorrect email or password.";
    } else if (err.code === 'auth/too-many-requests') {
      friendlyMessage = "Access to this account has been temporarily disabled due to many failed login attempts. You can immediately restore it by resetting your password or trying again later.";
    } else if (err.code === 'auth/network-request-failed') {
      friendlyMessage = "Network error. Please check your internet connection.";
    }
    
    setError(friendlyMessage);
    throw new Error(friendlyMessage);
  };

  const signInWithGoogle = async () => {
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      handleError(err);
    }
  };

  const loginWithEmail = async (email: string, password: string) => {
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err: any) {
      handleError(err);
    }
  };

  const signupWithEmail = async (email: string, password: string, name: string) => {
    setError(null);
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(userCredential.user, {
        displayName: name
      });
    } catch (err: any) {
      handleError(err);
    }
  };

  const resetPassword = async (email: string) => {
    setError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err: any) {
      if (err?.code === 'auth/user-not-found') {
        // Return cleanly or let Login show a clear confirmation without leaking accounts
        return;
      }
      handleError(err);
    }
  };

  const logout = async () => {
    setUser(null);
    try {
      await signOut(auth);
    } catch {
      // Ignore
    }
  };

  const isAdmin = user?.role === UserRole.ADMIN;

  return (
    <AuthContext.Provider value={{ user, loading, signInWithGoogle, loginWithEmail, signupWithEmail, resetPassword, logout, isAdmin, error }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

// --- Protected Route Component ---
interface ProtectedRouteProps {
  children: React.ReactNode;
  requireAdmin?: boolean;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, requireAdmin = false }) => {
  const { user, loading, isAdmin } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading) {
      if (!user) {
        navigate(ROUTES.LOGIN);
      } else if (requireAdmin && !isAdmin) {
        navigate(ROUTES.HOME);
      }
    }
  }, [user, loading, isAdmin, requireAdmin, navigate]);

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-black dark:text-white" />
      </div>
    );
  }

  if (!user) return null;
  if (requireAdmin && !isAdmin) return null;

  return <>{children}</>;
};