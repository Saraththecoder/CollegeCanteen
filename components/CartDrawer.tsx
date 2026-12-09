import React, { useEffect, useState } from 'react';
import { useCart } from '../contexts/CartContext';
import { formatPrice } from '../utils/formatters';
import { X, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useNavigate } from '../contexts/AuthContext';
import { ROUTES } from '../constants';
import { DishImage } from './DishImage';
import { soundService } from '../utils/sound';

const QUICK_KITCHEN_NOTES = [
  'Make it parcel',
  'Less spicy',
  'Extra chutney',
  'No onion/garlic',
];

export const CartDrawer: React.FC = () => {
  const {
    items,
    quantities,
    orderNote,
    setOrderNote,
    updateQuantity,
    clearCart,
    totalPrice,
    isCartOpen,
    toggleCart,
  } = useCart();
  const navigate = useNavigate();
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!isCartOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggleCart();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [isCartOpen, toggleCart]);

  if (!isCartOpen) return null;

  const toggleQuickNote = (phrase: string) => {
    soundService.playTapPop();
    const parts = orderNote
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = parts.some((p) => p.toLowerCase() === phrase.toLowerCase());
    const nextParts = exists
      ? parts.filter((p) => p.toLowerCase() !== phrase.toLowerCase())
      : [...parts, phrase];
    const nextNote = nextParts.join(', ').slice(0, 200);
    setOrderNote(nextNote);
  };

  const hasPhrase = (phrase: string) =>
    orderNote
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .includes(phrase.toLowerCase());

  return (
    <div className="fixed inset-0 z-50 overflow-hidden flex items-end sm:items-stretch justify-end">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm animate-fade-in" onClick={toggleCart} />

      <div className="relative z-10 w-full sm:max-w-md max-h-[88dvh] sm:max-h-none sm:h-full flex">
        <div
          className="w-full h-full bg-white dark:bg-black rounded-t-2xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-gray-200 dark:border-white flex flex-col animate-slide-up-sheet sm:animate-slide-in shadow-2xl overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping cart"
        >
          {/* Mobile sheet drag bar */}
          <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0 bg-white dark:bg-black">
            <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden="true" />
          </div>

          <div className="flex items-center justify-between gap-2 px-4 sm:px-8 py-3.5 sm:py-5 border-b border-gray-200 dark:border-white shrink-0">
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-black dark:text-white flex items-center min-w-0 truncate">
              Cart
              <span className="ml-2 text-sm font-mono font-normal text-gray-500 dark:text-gray-400 tabular-nums shrink-0">
                [{items.length}]
              </span>
            </h2>
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {items.length > 0 && (
                confirmClear ? (
                  <div className="flex items-center gap-1.5 mr-1">
                    <button
                      type="button"
                      onClick={() => {
                        soundService.playTapPop();
                        clearCart();
                        setConfirmClear(false);
                      }}
                      className="min-h-[40px] px-3 text-[11px] font-mono uppercase tracking-wider bg-red-600 text-white rounded-sm"
                    >
                      Clear All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="min-h-[40px] px-2.5 text-[11px] font-mono uppercase tracking-wider border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 rounded-sm"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="min-h-[44px] px-2.5 inline-flex items-center gap-1 text-xs font-mono uppercase tracking-wider text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400 transition-colors"
                    title="Clear all items from cart"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => {
                  soundService.playSoftTick();
                  toggleCart();
                }}
                aria-label="Close cart"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-black dark:text-white hover:rotate-90 transition-transform"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-8 space-y-6">
            {items.length === 0 ? (
              <div className="py-12 sm:h-full flex flex-col items-center justify-center text-center space-y-6">
                <div className="w-20 h-20 border border-gray-300 dark:border-gray-800 rounded-full flex items-center justify-center text-gray-400 dark:text-gray-600">
                  <ShoppingBag className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-lg font-serif font-bold text-black dark:text-white">Empty Cart</h3>
                  <p className="text-sm text-gray-500 mt-2 max-w-[200px] mx-auto">Select items from the menu to get started.</p>
                </div>
                <button
                  type="button"
                  onClick={toggleCart}
                  className="min-h-[44px] px-5 text-sm font-bold text-black dark:text-white uppercase tracking-widest hover:underline underline-offset-4"
                >
                  View Menu
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-5">
                  {items.map((item) => {
                    const currentQty = quantities[item.id] || 0;
                    const maxStock = typeof item.stockCount === 'number' ? item.stockCount : null;
                    const atLimit = maxStock !== null && currentQty >= maxStock;

                    return (
                      <div key={item.id} className="flex gap-3 sm:gap-5 group">
                        <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 flex-shrink-0 bg-gray-100 dark:bg-gray-900 overflow-hidden border border-gray-200 dark:border-gray-800 rounded sm:rounded-none">
                          <DishImage src={item.imageUrl} alt={item.name} className="w-full h-full object-cover transition-all" />
                        </div>
                        <div className="flex-1 flex flex-col justify-between py-0.5 min-w-0">
                          <div className="flex justify-between items-start gap-2">
                            <h4 className="font-serif font-bold text-black dark:text-white text-base sm:text-lg leading-tight break-words">
                              {item.name}
                            </h4>
                            <p className="text-xs sm:text-sm font-mono text-gray-500 dark:text-gray-400 tabular-nums shrink-0">
                              {formatPrice(item.price)}
                            </p>
                          </div>
                          <div className="flex items-center justify-between mt-2">
                            <div className="flex items-center border border-black dark:border-white">
                              <button
                                type="button"
                                onClick={() => {
                                  soundService.playSoftTick();
                                  updateQuantity(item.id, -1);
                                }}
                                aria-label={`Decrease quantity of ${item.name}`}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black active:scale-95 transition-all text-black dark:text-white"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-sm font-mono font-semibold w-8 text-center border-l border-r border-black/10 dark:border-white/20 py-2 text-black dark:text-white tabular-nums">
                                {currentQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  soundService.playTapPop();
                                  updateQuantity(item.id, 1);
                                }}
                                disabled={atLimit}
                                aria-label={`Increase quantity of ${item.name}`}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black active:scale-95 transition-all text-black dark:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="font-mono font-bold text-sm sm:text-base text-black dark:text-white tabular-nums">
                              {formatPrice(item.price * currentQty)}
                            </p>
                          </div>
                          {atLimit && (
                            <p className="text-[11px] font-mono text-amber-700 dark:text-amber-300 mt-1">
                              Max stock available ({maxStock})
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Kitchen / Parcel Instructions with 1-Tap Quick Note Buttons */}
                <div className="pt-4 border-t border-gray-200 dark:border-zinc-800 space-y-2.5">
                  <label
                    htmlFor="cart-kitchen-note"
                    className="block text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
                  >
                    Quick Kitchen / Parcel Note
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_KITCHEN_NOTES.map((phrase) => {
                      const active = hasPhrase(phrase);
                      return (
                        <button
                          key={phrase}
                          type="button"
                          onClick={() => toggleQuickNote(phrase)}
                          className={`min-h-[36px] px-2.5 py-1 text-[11px] font-mono tracking-wide border transition-colors ${
                            active
                              ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                              : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700 hover:border-black dark:hover:border-white'
                          }`}
                        >
                          {active ? `✓ ${phrase}` : `+ ${phrase}`}
                        </button>
                      );
                    })}
                  </div>
                  <textarea
                    id="cart-kitchen-note"
                    rows={2}
                    maxLength={200}
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="Or type custom cooking instructions..."
                    className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 focus:border-black dark:focus:border-white p-3 text-base sm:text-xs text-black dark:text-white outline-none resize-none"
                  />
                  <div className="text-right text-[10px] font-mono text-zinc-400 tabular-nums">
                    {orderNote.length}/200
                  </div>
                </div>
              </>
            )}
          </div>

          {items.length > 0 && (
            <div className="shrink-0 border-t border-gray-200 dark:border-white px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-8 space-y-4 bg-gray-50 dark:bg-black">
              <div className="flex justify-between items-end">
                <p className="text-xs sm:text-sm text-gray-500 uppercase tracking-widest">Total</p>
                <p className="font-serif font-bold text-2xl sm:text-3xl text-black dark:text-white tabular-nums">
                  {formatPrice(totalPrice)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundService.playTapPop();
                  toggleCart();
                  navigate(ROUTES.CHECKOUT);
                }}
                className="w-full min-h-[48px] flex justify-center items-center px-8 py-3.5 bg-black dark:bg-white text-white dark:text-black text-sm font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 active:scale-[0.98] transition-all"
              >
                Checkout
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};