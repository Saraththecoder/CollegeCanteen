import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  AlertTriangle,
  QrCode,
} from 'lucide-react';
import { MenuItem } from '../types';
import { APP_NAME } from '../constants';
import { formatPrice } from '../utils/formatters';
import {
  createRazorpayOrder,
  getRazorpayConfig,
  loadRazorpayScript,
  RazorpayConfigResponse,
  verifyRazorpayPayment,
} from '../services/paymentService';

interface RazorpayPaymentProps {
  amount: number;
  items: MenuItem[];
  quantities: Record<string, number>;
  customerName: string;
  customerEmail: string;
  customerMobile: string;
  onSuccess: (
    transactionId: string,
    paymentMethod: 'RAZORPAY',
    razorpayMeta: { razorpayOrderId: string; razorpayPaymentId: string }
  ) => Promise<void>;
  onCancel: () => void;
  onSwitchToManualUpi: () => void;
}

export const RazorpayPayment: React.FC<RazorpayPaymentProps> = ({
  amount,
  items,
  quantities,
  customerName,
  customerEmail,
  customerMobile,
  onSuccess,
  onCancel,
  onSwitchToManualUpi,
}) => {
  const [config, setConfig] = useState<RazorpayConfigResponse | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [statusMessage, setStatusMessage] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getRazorpayConfig()
      .then((res) => {
        if (active) setConfig(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to reach payment server.');
        }
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleRazorpayCheckout = async () => {
    setError('');
    setIsProcessing(true);
    setStatusMessage('Initializing secure order...');

    try {
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay Checkout script. Please check your internet connection.');
      }

      const orderData = await createRazorpayOrder(items, quantities, customerName);

      setStatusMessage('Opening Razorpay Checkout...');

      const rzp = new window.Razorpay({
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: APP_NAME,
        description: `Order payment (${items.length} item${items.length > 1 ? 's' : ''})`,
        order_id: orderData.orderId,
        prefill: {
          name: customerName,
          email: customerEmail,
          contact: customerMobile.replace(/\D/g, '').slice(-10),
        },
        notes: {
          source: 'AITS Canteen Web',
        },
        theme: {
          color: '#000000',
        },
        modal: {
          ondismiss: () => {
            setIsProcessing(false);
            setStatusMessage('');
          },
        },
        handler: async (paymentResponse) => {
          setStatusMessage('Verifying payment signature...');
          try {
            const verification = await verifyRazorpayPayment(paymentResponse);
            setStatusMessage('Confirming canteen order...');
            await onSuccess(verification.razorpayPaymentId, 'RAZORPAY', {
              razorpayOrderId: verification.razorpayOrderId,
              razorpayPaymentId: verification.razorpayPaymentId,
            });
          } catch (verifyErr: unknown) {
            setError(
              verifyErr instanceof Error
                ? verifyErr.message
                : 'Payment verification failed. Please contact support.'
            );
            setIsProcessing(false);
            setStatusMessage('');
          }
        },
      });

      rzp.on('payment.failed', (failedResp: unknown) => {
        const errObj = failedResp as { error?: { description?: string; reason?: string } };
        setError(errObj?.error?.description || 'Payment failed or was declined. Please try again or use Direct UPI QR.');
        setIsProcessing(false);
        setStatusMessage('');
      });

      rzp.open();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start Razorpay checkout.');
      setIsProcessing(false);
      setStatusMessage('');
    }
  };

  if (loadingConfig) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 p-10 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-black dark:text-white" />
        <p className="text-xs font-mono uppercase tracking-widest text-gray-500">
          Checking Razorpay Gateway...
        </p>
      </div>
    );
  }

  return (
    <div className="animate-fade-in space-y-5 sm:space-y-6">
      <div className="bg-white dark:bg-zinc-900 text-black dark:text-white p-4 sm:p-8 border border-gray-200 dark:border-zinc-800 shadow-sm space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-4 sm:pb-6 border-b border-gray-100 dark:border-zinc-800">
          <div className="min-w-0">
            <span
              className={`inline-flex items-center text-[10px] font-mono tracking-widest uppercase px-2.5 py-1 mb-2 border ${
                config?.configured
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
              }`}
            >
              <ShieldCheck className="w-3 h-3 mr-1.5 shrink-0" />
              {config?.configured ? 'Verified Gateway' : 'Direct UPI Recommended'}
            </span>
            <h3 className="font-serif font-bold text-lg sm:text-xl text-black dark:text-white break-words">
              Online Checkout (Cards, UPI, Netbanking)
            </h3>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <span className="text-xs uppercase tracking-widest text-gray-500 block">Total Due</span>
            <span className="text-xl sm:text-2xl font-mono font-bold text-black dark:text-white tabular-nums">
              {formatPrice(amount)}
            </span>
          </div>
        </div>

        {!config?.configured ? (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                  Online Gateway Unavailable
                </p>
                <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  {config?.unavailableReason
                    ? `${config.unavailableReason} Please pay instantly using Direct UPI QR instead.`
                    : 'Razorpay online checkout is not configured yet on this deployment. Please pay using Direct UPI QR instead.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSwitchToManualUpi}
              className="w-full min-h-[44px] py-3 px-4 bg-black dark:bg-white text-white dark:text-black font-bold uppercase tracking-widest text-[11px] flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" /> Pay via Direct UPI QR
            </button>
          </div>
        ) : (
          <div className="space-y-2 text-xs text-gray-600 dark:text-gray-400 font-mono">
            <div className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>Server-verified menu pricing and instant payment confirmation.</span>
            </div>
            <div className="flex items-start gap-2">
              <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>Supports UPI QR, UPI Apps, Visa/Mastercard/RuPay Cards &amp; Netbanking.</span>
            </div>
          </div>
        )}

        {error && config?.configured && (
          <div className="p-3.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-3 sm:gap-4 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isProcessing}
            className="w-full sm:flex-1 min-h-[48px] py-3.5 sm:py-4 text-xs font-bold uppercase tracking-widest text-gray-500 hover:text-black dark:hover:text-white transition-colors border border-gray-200 dark:border-zinc-800 flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>

          {config?.configured && (
            <button
              type="button"
              onClick={handleRazorpayCheckout}
              disabled={isProcessing}
              className="w-full sm:flex-[2] min-h-[48px] bg-black dark:bg-white text-white dark:text-black py-3.5 sm:py-4 px-4 text-xs font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors disabled:opacity-50 flex justify-center items-center gap-2 shadow-md"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{statusMessage || 'Processing...'}</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Pay {formatPrice(amount)} with Razorpay</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
