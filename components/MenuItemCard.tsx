import React, { useState } from 'react';
import { MenuItem } from '../types';
import { formatPrice } from '../utils/formatters';
import { Plus, Minus, Clock, Flame, Heart } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { toggleFavorite } from '../services/firestoreService';
import { DishImage } from './DishImage';
import { soundService } from '../utils/sound';

interface Props {
  item: MenuItem;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  onSelectDish?: (item: MenuItem) => void;
  index?: number;
}

const VegIcon: React.FC<{ isVeg: boolean }> = ({ isVeg }) => (
  <div className={`w-4 h-4 border-2 flex items-center justify-center ${isVeg ? 'border-green-600' : 'border-red-600'}`}>
    <div className={`w-2 h-2 rounded-full ${isVeg ? 'bg-green-600' : 'bg-red-600'}`} />
  </div>
);

export const MenuItemCard: React.FC<Props> = ({
  item,
  isFavorite = false,
  onToggleFavorite,
  onSelectDish,
  index = 0,
}) => {
  const { addToCart, updateQuantity, quantities } = useCart();
  const { user } = useAuth();
  const [isAnimating, setIsAnimating] = useState(false);
  const [isHeartAnimating, setIsHeartAnimating] = useState(false);

  const qtyInCart = quantities[item.id] || 0;
  const maxStock = typeof item.stockCount === 'number' ? item.stockCount : null;
  const atStockLimit = maxStock !== null && qtyInCart >= maxStock;

  const handleAddToCart = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.isAvailable) return;
    if (atStockLimit) {
      soundService.playErrorBuzz();
      return;
    }

    soundService.playTapPop();
    addToCart(item, false);
    setIsAnimating(true);
    setTimeout(() => setIsAnimating(false), 220);
  };

  const handleDecrease = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundService.playSoftTick();
    updateQuantity(item.id, -1);
  };

  const handleFavoriteClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) return;

    soundService.playTapPop();
    setIsHeartAnimating(true);
    setTimeout(() => setIsHeartAnimating(false), 300);

    if (onToggleFavorite) {
      onToggleFavorite(item.id);
    }

    try {
      await toggleFavorite(user.uid, item.id, isFavorite);
    } catch (error) {
      console.error("Failed to toggle favorite", error);
    }
  };

  return (
    <div
      onClick={() => {
        if (onSelectDish) {
          soundService.playSwipeSnap();
          onSelectDish(item);
        }
      }}
      style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
      className={`group relative bg-white dark:bg-black border border-gray-200 dark:border-white/20 hover:border-black dark:hover:border-white transition-all duration-300 flex flex-row sm:flex-col h-full overflow-hidden rounded-lg sm:rounded-none ${!item.isAvailable ? 'opacity-55' : ''} ${onSelectDish ? 'cursor-pointer' : ''} animate-fade-in`}
    >
      <div className="w-24 min-[390px]:w-28 min-h-[116px] sm:w-full sm:min-h-0 sm:aspect-[4/3] shrink-0 overflow-hidden bg-gray-100 dark:bg-gray-900 relative border-r sm:border-r-0 sm:border-b border-gray-100 dark:border-white/20">
        <DishImage
          src={item.imageUrl}
          alt={item.name}
          className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-700"
        />
        {!item.isAvailable && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/75 dark:bg-black/75 backdrop-blur-[1px]">
            <span className="bg-black dark:bg-white text-white dark:text-black text-[10px] sm:text-xs font-bold px-2.5 py-1.5 sm:px-4 sm:py-2 uppercase tracking-widest border border-black dark:border-white">Sold Out</span>
          </div>
        )}

        {/* Quick View hint on hover (desktop) */}
        {onSelectDish && item.isAvailable && (
          <div className="pointer-events-none absolute bottom-2 left-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 hidden sm:block">
            <span className="bg-black/80 text-white text-[10px] font-mono uppercase tracking-wider px-2 py-1 backdrop-blur-sm">
              Quick View
            </span>
          </div>
        )}

        {/* Favorite Button */}
        {user && (
          <button
            type="button"
            onClick={handleFavoriteClick}
            aria-label={isFavorite ? `Remove ${item.name} from favorites` : `Save ${item.name} to favorites`}
            className="absolute top-1.5 left-1.5 sm:left-auto sm:top-2 sm:right-2 min-w-[40px] min-h-[40px] flex items-center justify-center bg-white/90 dark:bg-black/85 backdrop-blur-md rounded-full border border-black/10 dark:border-white/20 text-black dark:text-white hover:scale-105 transition-transform shadow-sm"
          >
            <Heart className={`w-4 h-4 transition-colors ${isFavorite ? 'fill-red-500 text-red-500' : 'text-gray-700 dark:text-gray-200'} ${isHeartAnimating ? 'animate-pop' : ''}`} />
          </button>
        )}
      </div>

      <div className="p-3 sm:p-6 flex flex-col flex-grow min-w-0">
        <div className="flex justify-between items-start gap-2 mb-1 sm:mb-2">
          <div className="flex flex-col min-w-0 pr-1 sm:pr-3">
            <div className="flex items-center gap-1.5 mb-1">
              {item.isVegetarian !== undefined && <VegIcon isVeg={item.isVegetarian} />}
              {item.isSpicy && <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-500 fill-orange-500" />}
            </div>
            <h3 className="text-[15px] sm:text-xl font-serif font-bold text-black dark:text-white leading-snug group-hover:underline underline-offset-4 decoration-zinc-400 line-clamp-2 sm:line-clamp-none break-words">
              {item.name}
            </h3>
          </div>
          <span className="font-mono text-sm sm:text-lg font-semibold sm:font-medium text-black dark:text-white tabular-nums shrink-0">{formatPrice(item.price)}</span>
        </div>

        <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 leading-relaxed mb-2.5 sm:mb-6 flex-grow line-clamp-2">{item.description}</p>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 sm:pt-4 border-t border-gray-100 dark:border-gray-800 mt-auto">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-gray-600 dark:text-zinc-400 font-mono uppercase tracking-wide tabular-nums min-w-0">
            <span className="inline-flex items-center whitespace-nowrap">
              <Clock className="w-3 h-3 mr-1 shrink-0" />
              {item.preparationTime}M
            </span>

            {maxStock !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className={`whitespace-nowrap ${
                  maxStock <= 0
                    ? 'text-red-700 dark:text-red-400 font-semibold'
                    : maxStock <= 5
                    ? 'text-amber-800 dark:text-amber-300 font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}>
                  {maxStock <= 0 ? 'Out' : maxStock <= 5 ? `${maxStock} left` : `${maxStock} avail`}
                </span>
              </>
            )}
          </div>

          {!item.isAvailable ? null : qtyInCart > 0 ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`inline-flex items-center border border-black dark:border-white bg-black dark:bg-white text-white dark:text-black shrink-0 transition-transform ${isAnimating ? 'animate-pop' : ''}`}
            >
              <button
                type="button"
                onClick={handleDecrease}
                aria-label={`Decrease quantity of ${item.name}`}
                className="min-w-[36px] min-h-[40px] sm:min-w-[40px] sm:min-h-[44px] flex items-center justify-center hover:opacity-75 active:scale-95 transition-all"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-[24px] sm:min-w-[26px] text-center text-xs font-mono font-bold tabular-nums px-1">
                {qtyInCart}
              </span>
              <button
                type="button"
                onClick={handleAddToCart}
                disabled={atStockLimit}
                aria-label={`Increase quantity of ${item.name}`}
                title={atStockLimit ? 'Maximum available stock in cart' : `Add another ${item.name}`}
                className="min-w-[36px] min-h-[40px] sm:min-w-[40px] sm:min-h-[44px] flex items-center justify-center hover:opacity-75 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleAddToCart}
              disabled={!item.isAvailable || atStockLimit}
              className={`min-h-[40px] sm:min-h-[44px] px-3 sm:px-4 flex items-center justify-center gap-1 border border-black dark:border-white bg-white dark:bg-black text-black dark:text-white hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black active:scale-[0.97] text-xs font-bold uppercase tracking-wider transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${isAnimating ? 'animate-pop bg-black dark:bg-white text-white dark:text-black' : ''}`}
              aria-label={`Add ${item.name} to cart`}
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          )}
        </div>
      </div>
    </div>
  );
};