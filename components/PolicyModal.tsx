import React, { useEffect } from 'react';
import { X, Shield, RotateCcw } from 'lucide-react';
import { APP_NAME } from '../constants';

export type PolicyTab = 'privacy' | 'refund';

interface PolicyModalProps {
  isOpen: boolean;
  activeTab: PolicyTab;
  onTabChange: (tab: PolicyTab) => void;
  onClose: () => void;
}

export const PolicyModal: React.FC<PolicyModalProps> = ({
  isOpen,
  activeTab,
  onTabChange,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="policy-modal-title"
    >
      <div
        className="bg-white dark:bg-zinc-950 text-black dark:text-white w-full sm:max-w-xl max-h-[90dvh] flex flex-col border-t sm:border border-zinc-200 dark:border-zinc-800 shadow-2xl rounded-t-2xl sm:rounded-lg overflow-hidden animate-slide-up-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile sheet drag bar */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0 bg-white dark:bg-zinc-950">
          <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <h2
            id="policy-modal-title"
            className="text-base sm:text-lg font-serif font-bold tracking-wide text-black dark:text-white truncate min-w-0"
          >
            {APP_NAME} Policies
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policy dialog"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-black dark:text-zinc-400 dark:hover:text-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 shrink-0">
          <button
            type="button"
            onClick={() => onTabChange('privacy')}
            className={`min-h-[44px] px-2 sm:px-4 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest flex items-center justify-center gap-1.5 sm:gap-2 border-b-2 transition-colors min-w-0 ${
              activeTab === 'privacy'
                ? 'border-black dark:border-white text-black dark:text-white bg-white dark:bg-zinc-950'
                : 'border-transparent text-zinc-500 hover:text-black dark:text-zinc-400 dark:hover:text-white'
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Privacy Policy</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('refund')}
            className={`min-h-[44px] px-2 sm:px-4 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest flex items-center justify-center gap-1.5 sm:gap-2 border-b-2 transition-colors min-w-0 ${
              activeTab === 'refund'
                ? 'border-black dark:border-white text-black dark:text-white bg-white dark:bg-zinc-950'
                : 'border-transparent text-zinc-500 hover:text-black dark:text-zinc-400 dark:hover:text-white'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Refund &amp; Cancel</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 p-4 sm:p-6 overflow-y-auto overscroll-contain space-y-5 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          {activeTab === 'privacy' ? (
            <>
              <div>
                <h3 className="font-serif font-bold text-base text-black dark:text-white mb-1.5">
                  1. Information We Collect
                </h3>
                <p>
                  {APP_NAME} collects your account display name, email address, and mobile number at checkout solely to prepare your meal, coordinate pickup time slots, and notify you if there is an issue with your order.
                </p>
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-black dark:text-white mb-1.5">
                  2. Payment Security
                </h3>
                <p>
                  Online card, UPI, and netbanking transactions are processed directly through Razorpay. We never store your card numbers, UPI PINs, or banking passwords—only payment reference IDs needed to verify your order and issue refunds.
                </p>
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-black dark:text-white mb-1.5">
                  3. Pickup OTP &amp; Access Control
                </h3>
                <p>
                  Your order history, receipts, and 4-digit Pickup OTP are private to your signed-in account and authorized canteen kitchen staff. We do not sell or share personal contact details with third parties.
                </p>
              </div>
            </>
          ) : (
            <>
              <div>
                <h3 className="font-serif font-bold text-base text-black dark:text-white mb-1.5">
                  1. Self-Service Cancellation
                </h3>
                <p>
                  You can cancel an order directly from your Live Kitchen Status page while its status is <strong className="text-black dark:text-white">Pending Approval</strong>. Once kitchen staff accept or start preparing your meal, online cancellation is disabled to avoid food waste.
                </p>
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-black dark:text-white mb-1.5">
                  2. Canteen-Initiated Cancellations
                </h3>
                <p>
                  If an item sells out unexpectedly or a payment UTR cannot be verified, the canteen team may cancel the order with a stated reason. Item stock and pickup slot reservations are automatically released.
                </p>
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-black dark:text-white mb-1.5">
                  3. Refund Timelines
                </h3>
                <p>
                  For verified Razorpay or UPI payments on cancelled orders, refunds are marked <strong className="text-black dark:text-white">Refund Initiated</strong> immediately and credited back to the original payment source within 5–7 business days. Please keep your Order Token handy if you contact the canteen desk.
                </p>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] px-6 py-2 bg-black dark:bg-white text-white dark:text-black text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity rounded-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
