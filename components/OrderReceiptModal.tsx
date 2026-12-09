import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Order } from '../types';
import { formatPrice, formatTime, formatDate } from '../utils/formatters';
import { QRCodeSVG } from 'qrcode.react';
import { APP_NAME } from '../constants';
import { soundService } from '../utils/sound';
import { downloadReceiptSlipImage } from '../utils/receiptImage';
import thermalPrinterImg from '../src/assets/images/thermal_printer_unit.webp';
import { X, Printer, RotateCcw, Download, Check, Loader2, Volume2, VolumeX } from 'lucide-react';

// Eagerly preload the compressed printer visual so opening any receipt feels instant
if (typeof window !== 'undefined') {
  const preload = new Image();
  preload.decoding = 'async';
  preload.src = thermalPrinterImg;
}

interface Props {
  order: Order | null;
  onClose: () => void;
  autoPlayPrint?: boolean;
}

const PRE_ROLL_MS = 160;
const FEED_DURATION_MS = 1850;
const FEED_STEPS = 18;

export const OrderReceiptModal: React.FC<Props> = ({
  order,
  onClose,
  autoPlayPrint = true,
}) => {
  const [isPrinting, setIsPrinting] = useState(false);
  const [isCut, setIsCut] = useState(!autoPlayPrint);
  const [isPrinterImgReady, setIsPrinterImgReady] = useState(false);
  const [isSavingImage, setIsSavingImage] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [soundOn, setSoundOn] = useState(() => soundService.isEnabled());

  useEffect(() => {
    return soundService.subscribe(setSoundOn);
  }, []);

  const printerImgRef = useRef<HTMLImageElement | null>(null);
  const paperInnerRef = useRef<HTMLDivElement | null>(null);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const cutTimerRef = useRef<number | null>(null);
  const imgWaitTimerRef = useRef<number | null>(null);
  const hasPlayedInitialRef = useRef<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stopAnimations = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (cutTimerRef.current !== null) {
      window.clearTimeout(cutTimerRef.current);
      cutTimerRef.current = null;
    }
    if (imgWaitTimerRef.current !== null) {
      window.clearTimeout(imgWaitTimerRef.current);
      imgWaitTimerRef.current = null;
    }
    soundService.stopThermalPrintSound();
  };

  const setPaperPositionPercent = (progress: number) => {
    if (!paperInnerRef.current) return;
    const clamped = Math.min(1, Math.max(0, progress));
    const translateY = -(1 - clamped) * 100;
    paperInnerRef.current.style.transform = `translate3d(0, ${translateY.toFixed(3)}%, 0)`;
  };

  const startDispenseAnimation = (playAudio: boolean) => {
    stopAnimations();

    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });

    setIsCut(false);
    setIsPrinting(true);
    setPaperPositionPercent(0);

    if (playAudio && soundService.isEnabled()) {
      void soundService.playThermalPrintSound(PRE_ROLL_MS, FEED_DURATION_MS, FEED_STEPS);
    }

    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;

      if (elapsed < PRE_ROLL_MS) {
        rafRef.current = window.requestAnimationFrame(tick);
        return;
      }

      const feedElapsed = elapsed - PRE_ROLL_MS;
      const raw = Math.min(1, feedElapsed / FEED_DURATION_MS);

      // Continuous smooth feed with subtle mechanical stepper cadence (never stalls)
      const baseProgress = 1 - Math.pow(1 - raw, 1.35);
      const stepperRipple = Math.sin(raw * FEED_STEPS * Math.PI * 2) * (0.004 * (1 - raw));
      const progress = Math.min(1, Math.max(0, baseProgress + stepperRipple));

      setPaperPositionPercent(progress);

      if (raw < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        setPaperPositionPercent(1);
        setIsPrinting(false);
        cutTimerRef.current = window.setTimeout(() => {
          setIsCut(true);
        }, 65);
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
  };

  // Detect cached printer image immediately when modal mounts
  useEffect(() => {
    if (!order) {
      setIsPrinterImgReady(false);
      return;
    }
    const imgEl = printerImgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      setIsPrinterImgReady(true);
    } else {
      setIsPrinterImgReady(false);
      // Fallback timer so animation never stays blocked even if image decode takes longer
      imgWaitTimerRef.current = window.setTimeout(() => {
        setIsPrinterImgReady(true);
      }, 900);
    }
    return () => {
      if (imgWaitTimerRef.current !== null) {
        window.clearTimeout(imgWaitTimerRef.current);
        imgWaitTimerRef.current = null;
      }
    };
  }, [order?.id]);

  // Modal lifecycle & keyboard escape
  useEffect(() => {
    if (!order) {
      stopAnimations();
      hasPlayedInitialRef.current = null;
      setIsPrinting(false);
      setIsCut(false);
      return;
    }

    setSavedSuccess(false);
    hasPlayedInitialRef.current = null;

    if (!autoPlayPrint) {
      stopAnimations();
      setIsPrinting(false);
      setIsCut(true);
    } else {
      setIsCut(false);
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      stopAnimations();
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [order?.id, autoPlayPrint]);

  // Keep non-animating paper positions synced cleanly without interfering with live rAF frames
  useLayoutEffect(() => {
    const el = paperInnerRef.current;
    if (!el || isPrinting) return;
    if (isCut) {
      el.style.transform = 'translate3d(0, 10px, 0)';
    } else if (autoPlayPrint) {
      el.style.transform = 'translate3d(0, -100%, 0)';
    } else {
      el.style.transform = 'translate3d(0, 0, 0)';
    }
  }, [order?.id, autoPlayPrint, isPrinting, isCut]);

  // Kick off printing only once the printer image is visible (prevents paper printing over blank space)
  useEffect(() => {
    if (!order || !autoPlayPrint || !isPrinterImgReady) return;
    if (hasPlayedInitialRef.current === order.id) return;
    hasPlayedInitialRef.current = order.id;
    startDispenseAnimation(true);
  }, [order?.id, autoPlayPrint, isPrinterImgReady]);

  if (!order) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleReplayPrint = () => {
    startDispenseAnimation(true);
  };

  const handleSaveSlipImage = async () => {
    if (isSavingImage) return;
    setIsSavingImage(true);
    try {
      const svgEl = qrContainerRef.current?.querySelector('svg') ?? null;
      await downloadReceiptSlipImage(order, svgEl);
      setSavedSuccess(true);
      window.setTimeout(() => setSavedSuccess(false), 2000);
    } catch (err) {
      console.error('Could not save receipt image:', err);
    } finally {
      setIsSavingImage(false);
    }
  };

  const verifyPayload = JSON.stringify({
    orderId: order.id,
    token: order.orderToken || order.id.slice(0, 4),
    otp: order.pickupCode || '0000',
    total: order.totalAmount,
  });

  const paymentLabel =
    order.paymentMethod === 'RAZORPAY'
      ? 'Razorpay Online'
      : order.paymentMethod || 'UPI QR';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4 print:static print:inset-auto print:block print:bg-white print:p-0 print:backdrop-blur-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div
        className="bg-[#050505] text-white w-full sm:max-w-lg h-[92dvh] sm:h-[min(88dvh,860px)] flex flex-col rounded-t-2xl sm:rounded-xl border-t sm:border border-zinc-800 shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden print:h-auto print:bg-white print:text-black print:max-h-none print:max-w-none print:rounded-none print:border-none print:shadow-none print:overflow-visible"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile sheet handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0 bg-[#0a0a0a] print:hidden">
          <span className="w-10 h-1 rounded-full bg-zinc-700" aria-hidden="true" />
        </div>

        {/* Sticky Header Actions (hidden in print) */}
        <div className="shrink-0 flex justify-between items-center gap-2 px-2.5 py-2 sm:px-5 sm:py-3 border-b border-zinc-800/90 bg-[#0a0a0a] print:hidden">
          <div className="flex-1 min-w-0 flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={handleReplayPrint}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-mono uppercase tracking-wider bg-zinc-900 text-zinc-100 border border-zinc-700 px-3 py-2 rounded-md hover:border-zinc-500 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className={`w-3.5 h-3.5 shrink-0 ${isPrinting ? 'animate-spin' : ''}`} />
              <span>{isPrinting ? 'Printing' : 'Replay'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveSlipImage}
              disabled={isSavingImage}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-mono uppercase tracking-wider bg-white text-black px-3 py-2 rounded-md hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 font-semibold"
            >
              {isSavingImage ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : savedSuccess ? (
                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{savedSuccess ? 'Saved PNG' : 'Save Slip'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-mono uppercase tracking-wider bg-zinc-900 text-zinc-100 border border-zinc-700 px-3 py-2 rounded-md hover:border-zinc-500 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>Print</span>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !soundOn;
                soundService.setEnabled(next);
                setSoundOn(next);
                if (!next) {
                  soundService.stopThermalPrintSound();
                }
              }}
              aria-label={soundOn ? 'Mute printer sound' : 'Unmute printer sound'}
              title={soundOn ? 'Printer sound on' : 'Printer sound muted'}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors shrink-0"
            >
              {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-zinc-500" />}
            </button>
            <button
              type="button"
              onClick={() => {
                soundService.playSoftTick();
                onClose();
              }}
              aria-label="Close receipt slip"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Thermal Printer Stage + Printable Slip */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto overscroll-contain bg-[#050505] pb-[max(1.75rem,env(safe-area-inset-bottom))] print:bg-white print:overflow-visible print:p-0"
        >
          <div className="w-full max-w-[390px] sm:max-w-[400px] mx-auto px-2 sm:px-3 pt-1.5 sm:pt-2 pb-8 print:max-w-none print:p-0">
            <div
              className={`relative w-full overflow-x-clip print:overflow-visible ${
                isPrinting ? 'animate-printer-rumble print:animate-none' : ''
              }`}
            >
              {/* LAYER 1 (z-0): Full Matte-Black Thermal Printer Unit Backdrop */}
              <div
                className="relative z-0 w-full h-0 pb-[91.5%] overflow-hidden pointer-events-none select-none rounded-t-xl bg-[#0b0b0c] print:hidden"
                aria-hidden="true"
              >
                <img
                  ref={printerImgRef}
                  src={thermalPrinterImg}
                  alt=""
                  loading="eager"
                  decoding="sync"
                  onLoad={() => setIsPrinterImgReady(true)}
                  onError={() => setIsPrinterImgReady(true)}
                  className={`absolute left-1/2 top-0 w-[196%] max-w-none aspect-[16/9] object-cover transition-opacity duration-150 ${
                    isPrinterImgReady ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{ transform: 'translate(-50%, -8%)' }}
                />
                {!isPrinterImgReady && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="w-5 h-5 text-zinc-500 animate-spin" />
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#050505] via-[#050505]/75 to-transparent" />
              </div>

              {/* LAYER 3 (z-20): Upper Printer Housing Mask (covers top down into dark slot cavity above steel teeth) */}
              <div
                className="pointer-events-none select-none absolute inset-x-0 top-0 z-20 h-0 pb-[63.5%] overflow-hidden rounded-t-xl print:hidden"
                aria-hidden="true"
              >
                <img
                  src={thermalPrinterImg}
                  alt=""
                  loading="eager"
                  decoding="sync"
                  className={`absolute left-1/2 top-0 w-[196%] max-w-none aspect-[16/9] object-cover transition-opacity duration-150 ${
                    isPrinterImgReady ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{ transform: 'translate(-50%, -8%)' }}
                />
                <div
                  className={`absolute inset-x-[17%] bottom-0 h-3 transition-opacity duration-150 ${
                    isPrinting
                      ? 'bg-gradient-to-t from-amber-300/60 via-emerald-300/20 to-transparent opacity-100'
                      : 'bg-gradient-to-t from-black/95 via-black/60 to-transparent opacity-100'
                  }`}
                />
              </div>

              {/* ACTIVE LED PULSE OVERLAY (z-30) aligned with printer hardware LED */}
              <div
                className="pointer-events-none absolute inset-x-0 top-0 z-30 h-0 pb-[91.5%] print:hidden"
                aria-hidden="true"
              >
                <span
                  className={`absolute w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 ${
                    isPrinting
                      ? 'bg-amber-300 shadow-[0_0_16px_6px_rgba(252,211,77,0.95)] animate-ping'
                      : 'bg-emerald-400/90 shadow-[0_0_9px_3px_rgba(52,211,153,0.6)]'
                  }`}
                  style={{ left: '93.7%', top: '71.1%' }}
                />
                <span
                  className={`absolute w-2 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                    isPrinting ? 'bg-amber-200' : 'bg-emerald-300'
                  }`}
                  style={{ left: '93.7%', top: '71.1%' }}
                />
              </div>

              {/* LAYER 2 (z-10): GPU-Composited Thermal Paper Receipt (zero layout reflow during print) */}
              <div className="relative z-10 w-[66%] mx-auto -mt-[28%] overflow-hidden print:!h-auto print:w-full print:mt-0 print:overflow-visible">
                <div
                  ref={paperInnerRef}
                  className={`will-change-transform pb-3 print:pb-0 print:!transform-none ${
                    isCut ? 'transition-transform duration-200 ease-out' : ''
                  }`}
                >
                  {/* Serrated top cut edge revealed right after the cutter snaps */}
                  <div
                    className={`thermal-serrated-top transition-opacity duration-150 print:hidden ${
                      isCut ? 'opacity-100' : 'opacity-0'
                    }`}
                    aria-hidden="true"
                  />

                  {/* White Thermal Paper Body */}
                  <div className="relative bg-white text-black px-3 py-4 sm:px-5 sm:py-5 shadow-[0_24px_48px_rgba(0,0,0,0.9)] border-x border-zinc-200 print:shadow-none print:border-none print:p-0">
                    {/* Top lip shadow casting from inside slot mouth while attached */}
                    {!isCut && (
                      <div
                        className="pointer-events-none absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-black/35 via-black/10 to-transparent print:hidden"
                        aria-hidden="true"
                      />
                    )}

                    <div className="text-center pb-4 border-b-2 border-dashed border-zinc-300">
                      <h2
                        id="receipt-modal-title"
                        className="font-serif text-base sm:text-xl font-black uppercase tracking-widest break-words"
                      >
                        {APP_NAME}
                      </h2>
                      <p className="font-mono text-[9px] sm:text-[10px] tracking-widest text-zinc-500 uppercase mt-0.5">
                        Official Campus Order Slip
                      </p>

                      <div className="mt-3 py-1.5 px-3.5 bg-zinc-100 border border-zinc-200 inline-block rounded">
                        <span className="text-[9px] sm:text-[10px] font-mono tracking-widest uppercase text-zinc-500 block">
                          Token #
                        </span>
                        <span className="text-lg sm:text-2xl font-serif font-black tracking-wider tabular-nums">
                          #{order.orderToken || order.id.slice(0, 4)}
                        </span>
                      </div>
                    </div>

                    {/* Pickup OTP & QR Code */}
                    <div className="my-3.5 p-2.5 sm:p-3.5 bg-zinc-50 border border-zinc-200 rounded flex flex-col sm:flex-row items-center sm:justify-between gap-2.5 text-center sm:text-left">
                      <div className="min-w-0">
                        <span className="text-[9px] sm:text-[10px] font-mono tracking-widest uppercase text-zinc-500 block">
                          Pickup Code (OTP)
                        </span>
                        <span className="text-xl sm:text-2xl font-mono font-black tracking-widest text-black tabular-nums">
                          {order.pickupCode || 'N/A'}
                        </span>
                        <span className="text-[9px] sm:text-[10px] text-zinc-500 block mt-0.5">
                          Show this code at counter
                        </span>
                      </div>

                      <div
                        ref={qrContainerRef}
                        className="bg-white p-1.5 border border-zinc-200 rounded shrink-0"
                      >
                        <QRCodeSVG value={verifyPayload} size={58} />
                      </div>
                    </div>

                    {/* Metadata */}
                    <div className="space-y-1.5 text-[10px] sm:text-xs font-mono border-b border-zinc-200 pb-3.5 mb-3.5 text-zinc-600">
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="shrink-0">Order ID:</span>
                        <span className="font-semibold text-black text-right tabular-nums">
                          #{order.id.slice(0, 8)}
                        </span>
                      </div>
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="shrink-0">Date:</span>
                        <span className="text-right tabular-nums">{formatDate(order.scheduledTime)}</span>
                      </div>
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="shrink-0">Slot:</span>
                        <span className="text-right tabular-nums">{formatTime(order.scheduledTime)}</span>
                      </div>
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="shrink-0">Customer:</span>
                        <span className="text-black font-semibold text-right min-w-0 break-words">
                          {order.customerName}
                        </span>
                      </div>
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="shrink-0">Phone:</span>
                        <span className="text-right tabular-nums">{order.customerMobile}</span>
                      </div>
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="shrink-0">Payment:</span>
                        <span className="uppercase text-[10px] font-semibold text-black text-right min-w-0 break-words">
                          {paymentLabel}
                          {order.paymentVerified ? ' • VERIFIED' : ''}
                        </span>
                      </div>
                      {order.transactionId && (
                        <div className="flex justify-between items-baseline gap-2">
                          <span className="shrink-0">Ref ID:</span>
                          <span className="font-mono text-black text-right min-w-0 break-all">
                            {order.transactionId}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Item Breakdown */}
                    <div className="space-y-2 border-b border-zinc-200 pb-3.5 mb-3.5">
                      <div className="flex justify-between gap-2 text-[10px] font-mono uppercase text-zinc-400 font-semibold">
                        <span>Item</span>
                        <span className="shrink-0">Amount</span>
                      </div>
                      {order.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between items-start gap-2 text-[10px] sm:text-xs font-mono"
                        >
                          <span className="min-w-0 break-words text-zinc-800">
                            <span className="font-semibold text-black tabular-nums">
                              {item.quantity}x
                            </span>{' '}
                            {item.name}
                          </span>
                          <span className="font-semibold text-black tabular-nums shrink-0">
                            {formatPrice(item.price * item.quantity)}
                          </span>
                        </div>
                      ))}
                      {order.cookingNote && (
                        <div className="pt-2 border-t border-dashed border-zinc-200 text-[10px] font-mono text-zinc-700 break-words">
                          <span className="font-semibold uppercase text-black">Note:</span>{' '}
                          {order.cookingNote}
                        </div>
                      )}
                    </div>

                    {/* Total */}
                    <div className="flex flex-wrap justify-between items-baseline gap-2 text-[11px] sm:text-sm font-mono font-bold pt-0.5 mb-4">
                      <span className="uppercase tracking-wider">Grand Total (Incl. Taxes)</span>
                      <span className="text-base sm:text-xl tabular-nums shrink-0">
                        {formatPrice(order.totalAmount)}
                      </span>
                    </div>

                    {/* Footer */}
                    <div className="text-center text-[9px] sm:text-[10px] font-mono text-zinc-400 border-t border-dashed border-zinc-300 pt-3">
                      <p>Thank you for dining with us!</p>
                      <p className="mt-0.5">Keep this receipt handy until meal collection.</p>
                    </div>
                  </div>

                  {/* Serrated Tear-off Bottom Edge */}
                  <div className="thermal-serrated-bottom print:hidden" aria-hidden="true" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
