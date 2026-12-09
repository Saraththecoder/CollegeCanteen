import React, { useEffect, useState } from 'react';
import { Order } from '../types';
import { cancelOrderWithReason } from '../services/firestoreService';
import { X, AlertTriangle, Loader2 } from 'lucide-react';

interface Props {
  order: Order | null;
  onClose: () => void;
  onCancelled: () => void;
}

export const OrderCancellationModal: React.FC<Props> = ({ order, onClose, onCancelled }) => {
  const [reason, setReason] = useState('Out of stock / ingredients');
  const [customReason, setCustomReason] = useState('');
  const [refundStatus, setRefundStatus] = useState<'PENDING' | 'REFUNDED' | 'NONE'>('PENDING');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalReason = reason === 'Other' ? customReason.trim() : reason;
    if (!finalReason) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await cancelOrderWithReason(order.id, finalReason, refundStatus);
      onCancelled();
      onClose();
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err?.message || 'Failed to cancel order. Please try again.');
    } finally {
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
        className="bg-white dark:bg-zinc-900 text-black dark:text-white w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t sm:border border-zinc-200 dark:border-zinc-800 shadow-2xl relative rounded-t-2xl sm:rounded-lg animate-slide-up-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pb-3">
          <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden="true" />
        </div>
        <div className="flex justify-between items-center gap-2 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-bold uppercase text-xs tracking-wider min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">Cancel Order #{order.id.slice(0, 6)}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close cancellation modal" className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-black dark:text-zinc-400 dark:hover:text-white shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs font-mono">
          <div>
            <label className="block text-zinc-500 uppercase tracking-wider mb-2 font-bold">
              Cancellation Reason
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full min-h-[44px] bg-zinc-50 dark:bg-black border border-zinc-300 dark:border-zinc-700 p-3 rounded text-base sm:text-xs text-black dark:text-white outline-none"
            >
              <option value="Out of stock / ingredients">Out of stock / ingredients</option>
              <option value="Payment verification rejected (fake UTR)">Payment verification rejected (fake UTR)</option>
              <option value="Customer requested cancellation">Customer requested cancellation</option>
              <option value="Kitchen overloaded / urgent closure">Kitchen overloaded / urgent closure</option>
              <option value="Other">Other (custom note)</option>
            </select>
          </div>

          {reason === 'Other' && (
            <div>
              <input
                type="text"
                placeholder="Enter specific cancellation reason..."
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                required
                className="w-full bg-zinc-50 dark:bg-black border border-zinc-300 dark:border-zinc-700 p-3 rounded text-base sm:text-xs text-black dark:text-white outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-zinc-500 uppercase tracking-wider mb-2 font-bold">
              Refund Status
            </label>
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="radio"
                  name="refund"
                  value="PENDING"
                  checked={refundStatus === 'PENDING'}
                  onChange={() => setRefundStatus('PENDING')}
                  className="accent-black dark:accent-white w-4 h-4"
                />
                <span>Refund Initiated</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="radio"
                  name="refund"
                  value="NONE"
                  checked={refundStatus === 'NONE'}
                  onChange={() => setRefundStatus('NONE')}
                  className="accent-black dark:accent-white w-4 h-4"
                />
                <span>No Refund (Payment Failed)</span>
              </label>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 rounded text-xs">
              {errorMsg}
            </div>
          )}

          <div className="pt-4 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 min-h-[48px] py-3 border border-zinc-300 dark:border-zinc-700 rounded text-zinc-600 dark:text-zinc-400 font-bold uppercase tracking-wider"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 min-h-[48px] py-3 bg-red-600 hover:bg-red-700 text-white font-bold uppercase tracking-wider rounded flex items-center justify-center gap-1.5"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Cancel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
