import React, { useState, useMemo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { UPI_VPA, UPI_PAYEE_NAME, APP_NAME } from '../constants';
import { formatPrice } from '../utils/formatters';
import { Loader2, Send, Smartphone, Copy, Check, ShieldCheck, ArrowLeft } from 'lucide-react';

interface UPIPaymentProps {
  amount: number;
  onSuccess: (transactionId: string, method?: 'UPI_QR') => Promise<void>;
  onCancel: () => void;
}

export const UPIPayment: React.FC<UPIPaymentProps> = ({ amount, onSuccess, onCancel }) => {
  const [transactionId, setTransactionId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  // Generate a unique transaction reference for this session
  const transactionRef = useMemo(() => `T${Date.now()}`, []);

  // Construct standard UPI deep link URL
  const upiUrl = `upi://pay?pa=${UPI_VPA}&pn=${encodeURIComponent(UPI_PAYEE_NAME)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order at ${APP_NAME}`)}&tr=${transactionRef}`;

  // Direct UPI UTR submission with 12-digit format validation
  const handleUpiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUtr = transactionId.trim().replace(/\s+/g, '');

    if (!cleanUtr) {
      setError("Please enter the 12-digit UPI Transaction ID / UTR");
      return;
    }

    if (!/^\d{12}$/.test(cleanUtr)) {
      setError("UTR must be exactly 12 numeric digits (found on your payment receipt)");
      return;
    }

    setError('');
    setIsSubmitting(true);
    try {
      await onSuccess(cleanUtr, 'UPI_QR');
    } catch (err: any) {
      setError(err?.message || "Failed to process order. Please try again.");
      setIsSubmitting(false);
    }
  };

  const copyVpa = () => {
    navigator.clipboard.writeText(UPI_VPA);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="animate-fade-in space-y-5 sm:space-y-6">
      
      {/* Real UPI QR Card */}
      <div className="bg-white dark:bg-zinc-900 text-black dark:text-white p-4 sm:p-8 border border-gray-200 dark:border-zinc-800 shadow-sm transition-colors duration-300">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 sm:pb-6 border-b border-gray-100 dark:border-zinc-800 mb-5 sm:mb-6">
          <div className="min-w-0">
            <span className="inline-flex items-center text-[10px] font-mono tracking-widest uppercase bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 rounded-sm mb-1">
              <ShieldCheck className="w-3 h-3 mr-1 shrink-0" /> Merchant UPI Payment
            </span>
            <h3 className="font-serif font-bold text-lg sm:text-xl text-black dark:text-white">Scan &amp; Pay</h3>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <span className="text-xs uppercase tracking-widest text-gray-500 block">Total Due</span>
            <span className="text-xl sm:text-2xl font-mono font-bold text-black dark:text-white tabular-nums">{formatPrice(amount)}</span>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center space-y-5 sm:space-y-6">
          {/* Dynamic UPI QR Code */}
          <div className="bg-white p-3.5 sm:p-5 border-2 border-dashed border-gray-300 rounded-lg relative shadow-sm max-w-full flex items-center justify-center">
            <QRCodeSVG value={upiUrl} size={180} level="M" className="max-w-full h-auto" />
          </div>

          {/* Quick Pay on Mobile */}
          <div className="w-full space-y-2 md:hidden">
            <a 
              href={upiUrl}
              className="flex items-center justify-center text-center w-full min-h-[48px] px-4 py-3 bg-black dark:bg-white text-white dark:text-black font-bold uppercase tracking-widest text-xs hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors rounded"
            >
              <Smartphone className="w-4 h-4 mr-2 shrink-0" />
              <span>Open in UPI App</span>
            </a>
          </div>
          
          <div className="text-center w-full space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
              <span className="text-xs text-gray-500 uppercase tracking-widest">Payee:</span>
              <span className="text-xs font-bold text-black dark:text-white uppercase tracking-wider break-words">{UPI_PAYEE_NAME}</span>
            </div>
            
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
              <span className="text-xs text-gray-500 uppercase tracking-widest">UPI ID:</span>
              <button 
                type="button"
                onClick={copyVpa}
                className="min-h-[40px] flex items-center gap-2 text-xs font-mono bg-gray-100 dark:bg-black border border-gray-200 dark:border-gray-800 px-3 py-1.5 rounded hover:bg-gray-200 dark:hover:bg-zinc-900 transition-colors text-black dark:text-gray-300 max-w-full"
                title="Click to copy UPI ID"
              >
                <span className="break-all text-left">{UPI_VPA}</span>
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Copy className="w-3.5 h-3.5 text-gray-500 shrink-0" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* UTR Verification Form */}
      <form onSubmit={handleUpiSubmit} className="bg-white dark:bg-black border border-gray-200 dark:border-zinc-800 p-4 sm:p-6 space-y-4 shadow-sm">
        <div>
          <h4 className="text-black dark:text-white font-serif font-bold text-base mb-1">Enter UPI Reference (UTR)</h4>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            After completing the transfer in your UPI app, copy the 12-digit UTR / Transaction ID from the payment receipt.
          </p>
        </div>
        
        <div>
          <label className="block text-xs font-bold uppercase tracking-widest text-gray-500 mb-2">
            12-Digit Transaction ID / UTR <span className="text-red-500">*</span>
          </label>
          <input 
            type="text" 
            inputMode="numeric"
            maxLength={12}
            value={transactionId}
            onChange={(e) => {
              const numeric = e.target.value.replace(/\D/g, '');
              setTransactionId(numeric);
              if (error) setError('');
            }}
            placeholder="e.g. 428901234567"
            className="w-full bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 px-4 py-3.5 focus:border-black dark:focus:border-white text-black dark:text-white outline-none transition-colors font-mono tracking-widest text-base"
            required
          />
          {error && <p className="text-red-600 dark:text-red-400 text-xs mt-2 font-medium">{error}</p>}
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-3 sm:gap-4 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="w-full sm:flex-1 min-h-[48px] py-3.5 sm:py-4 text-xs font-bold uppercase tracking-widest text-gray-500 hover:text-black dark:hover:text-white transition-colors border border-gray-200 dark:border-zinc-800 flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <button
            type="submit"
            disabled={transactionId.length !== 12 || isSubmitting}
            className="w-full sm:flex-[2] min-h-[48px] bg-black dark:bg-white text-white dark:text-black py-3.5 sm:py-4 text-xs font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors disabled:opacity-50 flex justify-center items-center gap-2 shadow-md"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Verifying Order...
              </>
            ) : (
              <>
                Submit Order <Send className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
