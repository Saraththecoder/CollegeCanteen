import React, { useState } from 'react';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-white dark:bg-zinc-900 text-black dark:text-white w-full max-w-md p-6 border border-zinc-200 dark:border-zinc-800 shadow-2xl relative rounded-lg">
        <div className="flex justify-between items-center pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-bold uppercase text-xs tracking-wider">
            <AlertTriangle className="w-4 h-4" /> Cancel Order #{order.id.slice(0, 6)}
          </div>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-500 hover:text-black dark:text-zinc-400 dark:hover:text-white">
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
              className="w-full bg-zinc-50 dark:bg-black border border-zinc-300 dark:border-zinc-700 p-2.5 rounded text-black dark:text-white outline-none"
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
                className="w-full bg-zinc-50 dark:bg-black border border-zinc-300 dark:border-zinc-700 p-2.5 rounded text-black dark:text-white outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-zinc-500 uppercase tracking-wider mb-2 font-bold">
              Refund Status
            </label>
            <div className="flex gap-4">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="refund"
                  value="PENDING"
                  checked={refundStatus === 'PENDING'}
                  onChange={() => setRefundStatus('PENDING')}
                  className="accent-black dark:accent-white"
                />
                <span>Refund Initiated</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="refund"
                  value="NONE"
                  checked={refundStatus === 'NONE'}
                  onChange={() => setRefundStatus('NONE')}
                  className="accent-black dark:accent-white"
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
              className="flex-1 py-3 border border-zinc-300 dark:border-zinc-700 rounded text-zinc-600 dark:text-zinc-400 font-bold uppercase tracking-wider"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white font-bold uppercase tracking-wider rounded flex items-center justify-center gap-1.5"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Cancel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
