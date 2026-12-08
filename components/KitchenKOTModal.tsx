import React, { useEffect } from 'react';
import { Order } from '../types';
import { formatTime, formatDate } from '../utils/formatters';
import { APP_NAME } from '../constants';
import { X, Printer, Flame } from 'lucide-react';

interface Props {
  order: Order | null;
  onClose: () => void;
}

export const KitchenKOTModal: React.FC<Props> = ({ order, onClose }) => {
  useEffect(() => {
    if (!order) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [order, onClose]);

  if (!order) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4 animate-fade-in print:static print:inset-auto print:block print:bg-white print:p-0 print:backdrop-blur-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="kot-modal-title"
    >
      <div
        className="bg-white text-black w-full sm:max-w-sm max-h-[92dvh] sm:max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-lg border-t-2 sm:border-2 border-dashed border-zinc-400 shadow-2xl overflow-hidden font-mono print:max-h-none print:max-w-none print:rounded-none print:border-none print:shadow-none print:overflow-visible"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile sheet handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0 bg-white print:hidden">
          <span className="w-10 h-1 rounded-full bg-zinc-300" aria-hidden="true" />
        </div>

        {/* Screen Controls */}
        <div className="shrink-0 flex justify-between items-center gap-3 px-4 py-3 border-b border-dashed border-zinc-300 bg-white print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 text-xs font-bold uppercase bg-black text-white px-4 py-2.5 rounded hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4 shrink-0" /> Print Thermal KOT
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close kitchen order ticket"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-zinc-500 hover:text-black hover:bg-zinc-100 rounded-lg transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable 58mm/80mm ESC/POS Formatted KOT */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] print:overflow-visible print:p-0">
          <div className="text-center border-b-2 border-black pb-3 mb-3">
            <div
              id="kot-modal-title"
              className="flex items-center justify-center gap-1.5 font-bold uppercase text-xs tracking-wider"
            >
              <Flame className="w-3.5 h-3.5 shrink-0" /> KITCHEN ORDER TICKET (KOT)
            </div>
            <p className="text-[10px] text-zinc-600 mt-0.5">{APP_NAME}</p>

            <div className="mt-2 py-1.5 px-4 bg-black text-white inline-block">
              <span className="text-[9px] uppercase tracking-widest block">TOKEN NUMBER</span>
              <span className="text-2xl sm:text-3xl font-black tabular-nums">
                #{order.orderToken || order.id.slice(0, 4)}
              </span>
            </div>
          </div>

          {/* Timing & Customer Info */}
          <div className="text-xs space-y-1.5 border-b border-dashed border-zinc-400 pb-3 mb-3">
            <div className="flex justify-between items-baseline gap-3">
              <span className="shrink-0">SLOT TIME:</span>
              <span className="font-bold text-right tabular-nums">{formatTime(order.scheduledTime)}</span>
            </div>
            <div className="flex justify-between items-baseline gap-3">
              <span className="shrink-0">CUSTOMER:</span>
              <span className="font-bold text-right min-w-0 break-words">{order.customerName}</span>
            </div>
            <div className="flex justify-between items-baseline gap-3">
              <span className="shrink-0">PHONE:</span>
              <span className="text-right tabular-nums">{order.customerMobile}</span>
            </div>
            <div className="flex justify-between items-baseline gap-3">
              <span className="shrink-0">OTP CODE:</span>
              <span className="font-bold underline text-right tabular-nums">{order.pickupCode || 'N/A'}</span>
            </div>
          </div>

          {/* Items List (Large & Clear for Kitchen Staff) */}
          <div className="border-b-2 border-black pb-4 mb-3">
            <div className="flex justify-between gap-3 text-[11px] font-bold uppercase border-b border-zinc-300 pb-1 mb-2">
              <span>QTY</span>
              <span>ITEM DESCRIPTION</span>
            </div>

            <div className="space-y-2">
              {order.items.map((item, idx) => (
                <div key={idx} className="flex items-start gap-2 text-sm font-bold">
                  <span className="w-8 shrink-0 text-base tabular-nums">{item.quantity}x</span>
                  <span className="leading-tight min-w-0 break-words">{item.name}</span>
                </div>
              ))}
            </div>

            {order.cookingNote && (
              <div className="mt-3 pt-2 border-t border-dashed border-zinc-400 text-xs">
                <span className="font-bold uppercase block">KITCHEN NOTE:</span>
                <p className="font-semibold break-words mt-0.5">{order.cookingNote}</p>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="text-center text-[10px] text-zinc-500">
            <p className="tabular-nums">Order #{order.id.slice(0, 8)} • {formatDate(order.createdAt)}</p>
            <p className="mt-1 font-semibold text-black uppercase">EXPEDITE & VERIFY OTP BEFORE HANDOVER</p>
          </div>
        </div>
      </div>
    </div>
  );
};

