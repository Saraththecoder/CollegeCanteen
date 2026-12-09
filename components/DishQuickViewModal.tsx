import React, { useEffect } from 'react';
import { MenuItem } from '../types';
import { formatPrice } from '../utils/formatters';
import { DishImage } from './DishImage';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { toggleFavorite } from '../services/firestoreService';
import { soundService } from '../utils/sound';
import { X, Clock, Flame, Heart, Plus, Minus, ShoppingBag } from 'lucide-react';

interface DishQuickViewModalProps {
  item: MenuItem | null;
  isFavorite: boolean;
  onToggleFavorite?: (itemId: string) => void;
  onClose: () => void;
}

export const DishQuickViewModal: React.FC<DishQuickViewModalProps> = ({
  item,
  isFavorite,
  onToggleFavorite,
  onClose,
}) => {
  const { addToCart, updateQuantity, quantities, toggleCart, totalItems } = useCart();
  const { user } = useAuth();

  useEffect(() => {
    if (!item) return;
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
  }, [item, onClose]);

  if (!item) return null;

  const qtyInCart = quantities[item.id] || 0;
  const maxStock = typeof item.stockCount === 'number' ? item.stockCount : null;
  const atStockLimit = maxStock !== null && qtyInCart >= maxStock;

  const handleAdd = () => {
    if (!item.isAvailable) return;
    if (atStockLimit) {
      soundService.playErrorBuzz();
      return;
    }
    soundService.playTapPop();
    addToCart(item, false);
  };

  const handleDecrease = () => {
    soundService.playSoftTick();
    updateQuantity(item.id, -1);
  };

  const handleFavorite = async () => {
    if (!user) return;
    soundService.playTapPop();
    onToggleFavorite?.(item.id);
    try {
      await toggleFavorite(user.uid, item.id, isFavorite);
    } catch {
      // Revert silently handled if needed
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dish-quickview-title"
    >
      <div
        className="bg-white dark:bg-zinc-950 text-black dark:text-white w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-xl border-t sm:border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden animate-slide-up-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1.5 shrink-0 bg-white dark:bg-zinc-950">
          <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden="true" />
        </div>

        {/* Hero Photo */}
        <div className="relative aspect-[16/10] w-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden shrink-0">
          <DishImage
            src={item.imageUrl}
            alt={item.name}
            className="w-full h-full object-cover object-center"
          />

          <div className="absolute top-3 left-3 flex items-center gap-2">
            <span className="px-2.5 py-1 bg-black/80 text-white text-[10px] font-mono uppercase tracking-widest backdrop-blur-sm">
              {item.category}
            </span>
          </div>

          <div className="absolute top-3 right-3 flex items-center gap-2">
            {user && (
              <button
                type="button"
                onClick={handleFavorite}
                aria-label={isFavorite ? `Remove ${item.name} from favorites` : `Save ${item.name} to favorites`}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/90 dark:bg-black/85 border border-black/10 dark:border-white/20 text-black dark:text-white hover:scale-105 transition-transform shadow-sm"
              >
                <Heart className={`w-4 h-4 ${isFavorite ? 'fill-red-500 text-red-500' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                soundService.playSoftTick();
                onClose();
              }}
              aria-label="Close dish details"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/90 dark:bg-black/85 border border-black/10 dark:border-white/20 text-black dark:text-white hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black transition-colors shadow-sm"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!item.isAvailable && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-black/70 backdrop-blur-[1px]">
              <span className="bg-black dark:bg-white text-white dark:text-black text-xs font-bold px-4 py-2 uppercase tracking-widest border border-black dark:border-white">
                Sold Out
              </span>
            </div>
          )}
        </div>

        {/* Details Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div className="flex justify-between items-start gap-3 sm:gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2">
                {item.isVegetarian !== undefined && (
                  <span
                    className={`w-4 h-4 border-2 inline-flex items-center justify-center shrink-0 ${
                      item.isVegetarian ? 'border-green-600' : 'border-red-600'
                    }`}
                    title={item.isVegetarian ? 'Vegetarian' : 'Non-Vegetarian'}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        item.isVegetarian ? 'bg-green-600' : 'bg-red-600'
                      }`}
                    />
                  </span>
                )}
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {item.isVegetarian ? 'Pure Veg' : 'Non-Veg'}
                </span>
                {item.isSpicy && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-orange-600 dark:text-orange-400">
                    <Flame className="w-3.5 h-3.5 fill-orange-500" /> Spicy
                  </span>
                )}
              </div>
              <h2
                id="dish-quickview-title"
                className="text-2xl sm:text-3xl font-serif font-bold text-black dark:text-white leading-tight break-words"
              >
                {item.name}
              </h2>
            </div>

            <span className="font-mono text-xl sm:text-2xl font-bold text-black dark:text-white tabular-nums shrink-0">
              {formatPrice(item.price)}
            </span>
          </div>

          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {item.description}
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              Prep time: {item.preparationTime} mins
            </span>

            {maxStock !== null && (
              <span
                className={
                  maxStock <= 0
                    ? 'text-red-700 dark:text-red-400 font-semibold'
                    : maxStock <= 5
                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                    : ''
                }
              >
                · {maxStock <= 0 ? 'Out of stock' : maxStock <= 5 ? `Only ${maxStock} left` : `${maxStock} available`}
              </span>
            )}
          </div>
        </div>

        {/* Sticky Action Bar */}
        <div className="shrink-0 p-4 sm:px-6 sm:py-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 pb-[max(1rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-3">
          {!item.isAvailable ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[48px] bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-bold uppercase tracking-widest cursor-not-allowed"
            >
              Currently Unavailable
            </button>
          ) : qtyInCart > 0 ? (
            <>
              <div className="inline-flex items-center border border-black dark:border-white bg-white dark:bg-black text-black dark:text-white shrink-0">
                <button
                  type="button"
                  onClick={handleDecrease}
                  aria-label={`Decrease quantity of ${item.name}`}
                  className="min-w-[44px] min-h-[48px] flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="min-w-[36px] text-center text-sm font-mono font-bold tabular-nums">
                  {qtyInCart}
                </span>
                <button
                  type="button"
                  onClick={handleAdd}
                  disabled={atStockLimit}
                  aria-label={`Increase quantity of ${item.name}`}
                  className="min-w-[44px] min-h-[48px] flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  soundService.playSwipeSnap();
                  onClose();
                  toggleCart();
                }}
                className="flex-1 min-w-0 min-h-[48px] px-3 sm:px-4 bg-black dark:bg-white text-white dark:text-black text-xs font-bold uppercase tracking-widest inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
              >
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span className="truncate">View Cart ({totalItems})</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleAdd}
              disabled={atStockLimit}
              className="w-full min-h-[48px] px-4 sm:px-5 bg-black dark:bg-white text-white dark:text-black text-xs font-bold uppercase tracking-widest inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-40"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="truncate">Add to Cart · {formatPrice(item.price)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
