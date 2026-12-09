import React, { useEffect, useState } from 'react';
import { Order } from '../types';
import { verifyPickupCodeAndComplete } from '../services/firestoreService';
import { soundService } from '../utils/sound';
import { X, ShieldCheck, Check, Loader2, AlertCircle } from 'lucide-react';

interface Props {
  order: Order | null;
  onClose: () => void;
  onCompleted: () => void;
}

export const HandoverVerificationModal: React.FC<Props> = ({ order, onClose, onCompleted }) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!order) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [order, onClose]);

  if (!order) return null;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const clean = code.trim();
    if (!clean) {
      setError('Please enter the customer 4-digit OTP');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await verifyPickupCodeAndComplete(order.id, clean, order.pickupCode);
      if (!res.success) {
        setError(res.message);
        setIsSubmitting(false);
        return;
      }

      soundService.playSuccessTone();
      onCompleted();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Verification failed');
      setIsSubmitting(false);
    }
  };

  const handleBypass = async () => {
    if (!window.confirm('Override OTP verification and mark this order as handed over?')) return;
    setIsSubmitting(true);
    try {
      // Force complete without OTP check
      const { updateOrderStatus } = await import('../services/firestoreService');
      const { OrderStatus } = await import('../types');
      await updateOrderStatus(order.id, OrderStatus.COMPLETED);
      soundService.playSuccessTone();
      onCompleted();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Bypass failed');
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white dark:bg-zinc-900 text-black dark:text-white w-full sm:max-w-sm max-h-[92dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t sm:border border-zinc-200 dark:border-zinc-800 shadow-2xl relative rounded-t-2xl sm:rounded-lg animate-slide-up-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pb-3">
          <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden="true" />
        </div>
        <div className="flex justify-between items-center gap-2 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-xs font-mono uppercase font-bold tracking-wider text-emerald-700 dark:text-emerald-400 min-w-0">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span className="truncate">Counter Handover</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close verification modal" className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-black dark:text-zinc-400 dark:hover:text-white shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="my-4 text-center">
          <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 block">
            Customer / Token
          </span>
          <h3 className="text-xl font-bold font-serif break-words">{order.customerName}</h3>
          <p className="text-sm font-mono text-zinc-500 mt-0.5 tabular-nums">
            Token #{order.orderToken || order.id.slice(0, 4)} • {order.items.length} items
          </p>
        </div>

        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <label className="block text-center text-xs font-mono uppercase tracking-wider text-zinc-500 mb-2">
              Enter 4-Digit Customer OTP
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              value={code}
              onChange={(e) => {
                const numeric = e.target.value.replace(/\D/g, '');
                setCode(numeric);
                if (error) setError('');
              }}
              placeholder="••••"
              className="w-full text-center tracking-[0.5em] text-3xl font-mono font-black p-3 bg-zinc-50 dark:bg-black border border-zinc-300 dark:border-zinc-700 rounded text-black dark:text-white outline-none focus:border-black dark:focus:border-white"
            />
            {error && (
              <p className="text-red-600 dark:text-red-400 text-xs font-mono text-center mt-2 flex items-center justify-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" /> {error}
              </p>
            )}
          </div>

          <div className="pt-2 space-y-2">
            <button
              type="submit"
              disabled={code.length !== 4 || isSubmitting}
              className="w-full min-h-[48px] py-3.5 bg-black dark:bg-white text-white dark:text-black font-bold uppercase tracking-wider text-xs rounded hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors disabled:opacity-40 flex items-center justify-center gap-1.5"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Check className="w-4 h-4" /> Verify & Complete Handover
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleBypass}
              disabled={isSubmitting}
              className="w-full min-h-[44px] text-center py-2 text-[11px] font-mono uppercase text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
            >
              Staff Bypass (Skip OTP Check)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
