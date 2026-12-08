import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { soundService } from '../utils/sound';

interface SuccessScreenProps {
  isVisible: boolean;
  message: string;
  subMessage?: string;
  onComplete: () => void;
}

export const SuccessScreen: React.FC<SuccessScreenProps> = ({ isVisible, message, subMessage, onComplete }) => {
  const [show, setShow] = useState(false);
  const [showStamp, setShowStamp] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (isVisible) {
      setShow(true);
      setShowStamp(false);
      document.body.style.overflow = 'hidden';

      const stampTimer = setTimeout(() => {
        setShowStamp(true);
        soundService.playStampThud();
      }, 420);

      const completeTimer = setTimeout(() => {
        onCompleteRef.current();
      }, 1550);

      return () => {
        clearTimeout(stampTimer);
        clearTimeout(completeTimer);
        document.body.style.overflow = 'unset';
      };
    } else {
      setShow(false);
      setShowStamp(false);
      document.body.style.overflow = 'unset';
    }
  }, [isVisible]);

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-white dark:bg-black px-6 text-center transition-colors duration-300 animate-fade-in">
      <div className="relative w-24 h-24 mb-7 animate-scale">
        <svg className="w-full h-full text-emerald-600 dark:text-emerald-400" viewBox="0 0 52 52">
          <circle
            className="stroke-current opacity-20"
            cx="26"
            cy="26"
            r="25"
            fill="none"
            strokeWidth="2"
          />
          <circle
            className="stroke-current animate-stroke"
            cx="26"
            cy="26"
            r="25"
            fill="none"
            strokeWidth="2"
            strokeDasharray="166"
            strokeDashoffset="166"
            style={{ animationDelay: '0.1s' }}
          />
          <path
            className="stroke-current animate-stroke"
            fill="none"
            d="M14.1 27.2l7.1 7.2 16.7-16.8"
            strokeWidth="2.5"
            strokeDasharray="48"
            strokeDashoffset="48"
            style={{ animationDelay: '0.2s' }}
          />
        </svg>
      </div>

      {showStamp && (
        <div className="mb-5 animate-stamp-slam select-none">
          <span className="inline-flex items-center gap-2 px-4 py-1.5 border-2 border-emerald-600 dark:border-emerald-400 text-emerald-700 dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-950/60 font-mono text-xs font-extrabold uppercase tracking-[0.22em] shadow-sm">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            PAID • VERIFIED
          </span>
        </div>
      )}

      <h2 className="text-3xl sm:text-4xl font-serif font-bold text-black dark:text-white mb-2 animate-fade-in" style={{ animationDelay: '0.25s' }}>
        {message}
      </h2>

      {subMessage && (
        <p className="text-zinc-600 dark:text-zinc-400 text-xs sm:text-sm font-mono uppercase tracking-widest animate-fade-in" style={{ animationDelay: '0.35s' }}>
          {subMessage}
        </p>
      )}

      <p className="mt-4 text-[11px] font-mono uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500 animate-pulse">
        Dispensing your order slip...
      </p>
    </div>
  );
};

