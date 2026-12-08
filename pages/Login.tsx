import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Navigate } from '../contexts/AuthContext';
import { ROUTES } from '../constants';
import { AlertTriangle } from 'lucide-react';
import { checkRateLimit, resetRateLimit, validatePassword, validateEmail } from '../utils/security';
import { UserRole } from '../types';
import { SuccessScreen } from '../components/SuccessScreen';

type Tab = 'login' | 'signup';

export const Login: React.FC = () => {
  const { user, signInWithGoogle, loginWithEmail, signupWithEmail, resetPassword, loading, error: authError } = useAuth();
  
  const [activeTab, setActiveTab] = useState<Tab>('login');
  const [isResetMode, setIsResetMode] = useState(false);
  const [resetSentMessage, setResetSentMessage] = useState('');
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [localError, setLocalError] = useState('');
  
  // Animation state
  const [showSuccess, setShowSuccess] = useState(false);
  const [redirectPath, setRedirectPath] = useState<string | null>(null);

  if (loading) return null;
  
  // Redirect logic handled via state now to allow animation
  if (redirectPath) {
    return <Navigate to={redirectPath} replace />;
  }

  // Automatic Redirect for already logged in users (skip animation if just visiting page)
  if (user && !showSuccess) {
    return <Navigate to={user.role === UserRole.ADMIN ? ROUTES.ADMIN : ROUTES.HOME} replace />;
  }

  const handleTabChange = (tab: Tab) => {
    setActiveTab(tab);
    setIsResetMode(false);
    setResetSentMessage('');
    setLocalError('');
  };

  const handleAuthSuccess = () => {
    setShowSuccess(true);
  };

  const onAnimationComplete = () => {
    if (user) {
      setRedirectPath(user.role === UserRole.ADMIN ? ROUTES.ADMIN : ROUTES.HOME);
    } else {
      setRedirectPath(ROUTES.HOME);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setResetSentMessage('');

    if (!validateEmail(email)) {
       setLocalError("Please enter a valid email address.");
       return;
    }

    if (isResetMode) {
      setIsSubmitting(true);
      try {
        await resetPassword(email);
        setResetSentMessage("If an account exists for that email, a password reset link has been sent. Please check your inbox and spam folder.");
      } catch (err: any) {
        setLocalError(err.message || "Unable to send reset email.");
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // --- Validation & Security Checks ---
    if (activeTab === 'login') {
      const rateLimit = checkRateLimit(email);
      if (!rateLimit.allowed) {
        setLocalError(`Too many attempts. Please try again in ${rateLimit.waitTimeMinutes} minutes.`);
        return;
      }
    }

    if (activeTab === 'signup') {
      const passValidation = validatePassword(password);
      if (!passValidation.isValid) {
        setLocalError(passValidation.message || "Invalid password.");
        return;
      }
      if (!name.trim()) {
        setLocalError("Name is required");
        return;
      }
    }

    setIsSubmitting(true);

    try {
      if (activeTab === 'signup') {
        await signupWithEmail(email, password, name);
      } else {
        await loginWithEmail(email, password);
        resetRateLimit(email);
      }
      handleAuthSuccess();
    } catch (err: any) {
      setLocalError(err.message || "Action failed");
      setIsSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLocalError('');
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
      handleAuthSuccess();
    } catch (err: any) {
      setLocalError(err.message);
      setIsGoogleLoading(false);
    }
  };

  const displayError = localError || authError;
  const isUnauthorizedDomain = displayError && (
    displayError.toLowerCase().includes('unauthorized-domain') || 
    displayError.toLowerCase().includes('domain unauthorized')
  );
  const userFacingError = isUnauthorizedDomain
    ? 'Google Sign-In is unavailable on this address. Please sign in or register with Email & Password below.'
    : displayError;

  return (
    <div className="min-h-[65dvh] flex items-center justify-center px-1 sm:px-4 py-4 sm:py-12">
      <SuccessScreen 
        isVisible={showSuccess} 
        message={activeTab === 'signup' ? "Welcome Aboard" : "Welcome Back"} 
        subMessage={activeTab === 'signup' ? "Your account has been created" : "Signing you in..."}
        onComplete={onAnimationComplete}
      />

      <div className="max-w-md w-full bg-white dark:bg-black p-5 sm:p-8 shadow-2xl border border-gray-100 dark:border-gray-800 transition-colors duration-300">
        
        <div className="text-center mb-6 sm:mb-8">
          <h1 className="text-3xl sm:text-4xl font-serif font-bold text-black dark:text-white mb-2">
            {isResetMode ? 'Reset Password' : activeTab === 'signup' ? 'Join Us' : 'Welcome Back'}
          </h1>
          <p className="text-gray-500 font-light text-sm">
            {isResetMode
              ? 'Receive a secure password reset link via email'
              : activeTab === 'signup'
              ? 'Create your account'
              : 'Access your account'}
          </p>
        </div>

        {/* Tab switch */}
        <div className="flex border-b border-gray-200 dark:border-gray-800 mb-6">
          <button
            type="button"
            onClick={() => handleTabChange('login')}
            className={`min-h-[44px] flex-1 pb-3 text-xs font-bold uppercase tracking-widest transition-colors ${activeTab === 'login' ? 'text-black dark:text-white border-b-2 border-black dark:border-white' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('signup')}
            className={`min-h-[44px] flex-1 pb-3 text-xs font-bold uppercase tracking-widest transition-colors ${activeTab === 'signup' ? 'text-black dark:text-white border-b-2 border-black dark:border-white' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
          >
            Register
          </button>
        </div>

        <div>
          {userFacingError && (
            <div className="mb-6 p-4 border border-red-300 dark:border-red-800 flex items-start text-left bg-red-50 dark:bg-red-950/40 rounded-sm">
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 mr-3 flex-shrink-0" />
              <p className="text-sm font-medium text-red-700 dark:text-red-300">{userFacingError}</p>
            </div>
          )}

          {resetSentMessage && (
            <div className="mb-6 p-4 border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 rounded-sm text-sm text-emerald-800 dark:text-emerald-200">
              {resetSentMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isResetMode && activeTab === 'signup' && (
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-widest text-gray-500">Full Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-black border border-gray-300 dark:border-gray-700 focus:border-black dark:focus:border-white text-black dark:text-white outline-none transition-colors text-base sm:text-sm"
                  required
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-widest text-gray-500">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@aits-tpt.edu.in"
                className="w-full px-4 py-3 bg-gray-50 dark:bg-black border border-gray-300 dark:border-gray-700 focus:border-black dark:focus:border-white text-black dark:text-white outline-none transition-colors disabled:bg-gray-100 dark:disabled:bg-gray-900 disabled:text-gray-500 text-base sm:text-sm"
                required
              />
            </div>

            {!isResetMode && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-widest text-gray-500">Password</label>
                  {activeTab === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsResetMode(true);
                        setLocalError('');
                        setResetSentMessage('');
                      }}
                      className="min-h-[44px] px-1 inline-flex items-center text-xs font-mono text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white underline underline-offset-4"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-black border border-gray-300 dark:border-gray-700 focus:border-black dark:focus:border-white text-black dark:text-white outline-none transition-colors text-base sm:text-sm"
                  required
                  minLength={6}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[48px] bg-black dark:bg-white text-white dark:text-black py-3.5 font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors disabled:opacity-50 text-xs mt-2"
            >
              {isSubmitting
                ? 'Processing...'
                : isResetMode
                ? 'Send Reset Link'
                : activeTab === 'signup'
                ? 'Create Account'
                : 'Enter with Email'}
            </button>

            {isResetMode && (
              <button
                type="button"
                onClick={() => {
                  setIsResetMode(false);
                  setResetSentMessage('');
                  setLocalError('');
                }}
                className="w-full min-h-[44px] py-2.5 text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white transition-colors"
              >
                Back to Login
              </button>
            )}
          </form>

          <div className="relative my-6 flex items-center justify-center">
            <div className="absolute w-full border-t border-gray-200 dark:border-gray-800"></div>
            <span className="bg-white dark:bg-black px-4 text-xs text-gray-400 uppercase tracking-widest relative z-10">or</span>
          </div>

          <div className="space-y-3">
            {/* Google OAuth Button */}
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isGoogleLoading || isSubmitting}
              className="w-full min-h-[48px] flex items-center justify-center gap-3 border border-gray-300 dark:border-gray-700 py-3.5 text-xs font-bold uppercase tracking-widest hover:bg-gray-50 dark:hover:bg-gray-900 transition-all text-black dark:text-white disabled:opacity-50"
            >
              <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google" className="w-4 h-4 bg-white rounded-full p-0.5" />
              {isGoogleLoading ? 'Connecting to Google...' : 'Continue with Google'}
            </button>


            <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-800 p-3 text-center space-y-1">
              <p className="text-[10px] text-zinc-500 leading-relaxed font-mono">
                <span className="text-black dark:text-white font-medium">@aits-tpt.edu.in</span> emails verified automatically.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};