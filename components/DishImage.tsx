import React, { useState, useEffect, useRef } from 'react';
import { UtensilsCrossed } from 'lucide-react';

interface DishImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackClassName?: string;
}

const isSafeImageUrl = (url?: string): url is string => {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  );
};

export const DishImage: React.FC<DishImageProps> = ({
  src,
  alt,
  className = 'w-full h-full object-cover object-center',
  fallbackClassName = '',
}) => {
  const [hasError, setHasError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setHasError(false);
    const el = imgRef.current;
    setLoaded(Boolean(el && el.complete && el.naturalWidth > 0));
  }, [src]);

  const validUrl = isSafeImageUrl(src) ? src.trim() : null;

  if (!validUrl || hasError) {
    const initials = alt
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');

    return (
      <div
        role="img"
        aria-label={alt}
        className={`w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-zinc-100 via-zinc-50 to-zinc-200 dark:from-zinc-900 dark:via-zinc-950 dark:to-zinc-800 text-zinc-500 dark:text-zinc-400 p-3 select-none text-center ${fallbackClassName}`}
      >
        <UtensilsCrossed className="w-6 h-6 mb-1.5 opacity-70" />
        <span className="font-serif font-bold text-xs tracking-wider uppercase text-zinc-700 dark:text-zinc-300 line-clamp-1">
          {initials || 'AITS'}
        </span>
      </div>
    );
  }

  return (
    <img
      ref={imgRef}
      src={validUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setHasError(true)}
      className={`${className} transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
    />
  );
};
