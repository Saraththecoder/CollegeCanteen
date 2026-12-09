import React, { useEffect, useState, useRef } from 'react';
import { MenuItem, ProductCategory } from '../types';
import { getMenuItems, AITS_CANTEEN_DEFAULT_ITEMS, getUserFavorites, getCachedMenuItemsSync } from '../services/firestoreService';
import { MenuItemCard } from '../components/MenuItemCard';
import { DishQuickViewModal } from '../components/DishQuickViewModal';
import { Search, Heart, Leaf, Clock, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { soundService } from '../utils/sound';

export const Home: React.FC = () => {
  const { user } = useAuth();
  const initialCached = getCachedMenuItemsSync();
  const [items, setItems] = useState<MenuItem[]>(initialCached || []);
  const [loading, setLoading] = useState(!initialCached);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  
  // New Filter & Sort States
  const [showVegOnly, setShowVegOnly] = useState(false);
  const [showQuickPrepOnly, setShowQuickPrepOnly] = useState(false);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'default' | 'price-asc' | 'price-desc' | 'prep-asc'>('default');
  const [userFavorites, setUserFavorites] = useState<Set<string>>(new Set());
  const [selectedDish, setSelectedDish] = useState<MenuItem | null>(null);
  
  const isInitialized = useRef(false);

  const fetchMenu = async (forceRefresh = false) => {
    if (forceRefresh || items.length === 0) {
      setLoading(true);
    }
    try {
      const data = await getMenuItems(forceRefresh);
      setItems(data && data.length > 0 ? data : AITS_CANTEEN_DEFAULT_ITEMS);
    } catch (err) {
      console.error("Unexpected error in Home", err);
      setItems(AITS_CANTEEN_DEFAULT_ITEMS);
    } finally {
      setLoading(false);
    }
  };

  // Fetch Menu
  useEffect(() => {
    if (isInitialized.current) return;
    isInitialized.current = true;
    fetchMenu();
  }, [user]);

  // Fetch Favorites
  useEffect(() => {
    if (user) {
      getUserFavorites(user.uid).then(favs => {
        setUserFavorites(new Set(favs));
      });
    } else {
      setUserFavorites(new Set());
    }
  }, [user]);

  const toggleFavoriteLocal = (itemId: string) => {
    setUserFavorites(prev => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const filteredItems = items
    .filter(item => {
      const matchesCategory = activeCategory === 'all' || item.category === activeCategory;
      const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                            item.description.toLowerCase().includes(searchQuery.toLowerCase());

      if (showVegOnly && !item.isVegetarian) return false;
      if (showQuickPrepOnly && (item.preparationTime || 0) > 10) return false;
      if (showFavoritesOnly && !userFavorites.has(item.id)) return false;

      return matchesCategory && matchesSearch;
    })
    .sort((a, b) => {
      if (sortBy === 'price-asc') return a.price - b.price;
      if (sortBy === 'price-desc') return b.price - a.price;
      if (sortBy === 'prep-asc') return (a.preparationTime || 0) - (b.preparationTime || 0);
      return 0;
    });

  const categories = ['all', ...Object.values(ProductCategory)];

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-8 animate-pulse">
        {[1, 2, 3, 4, 5, 6].map(i => (
          <div key={i} className="h-32 sm:h-80 bg-gray-200 dark:bg-gray-900 border border-gray-300 dark:border-gray-800 rounded-lg sm:rounded-none"></div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-10">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-5 sm:gap-8 border-b border-black dark:border-white pb-5 sm:pb-8 transition-colors duration-300">
        <div className="max-w-xl">
          <h1 className="text-3xl sm:text-5xl font-serif font-bold text-black dark:text-white mb-2 sm:mb-4 leading-tight transition-colors duration-300">Menu</h1>
          <p className="text-gray-600 dark:text-gray-400 font-light text-sm sm:text-lg">Order fresh campus meals ahead and skip the pickup queue.</p>
        </div>
        
        <div className="w-full xl:w-auto flex flex-col lg:flex-row lg:items-center gap-3.5 sm:gap-4">
          {/* Search Bar (16px on mobile to prevent iOS zoom) */}
          <div className="flex items-center gap-2 border-b border-gray-300 dark:border-gray-700 pb-1 focus-within:border-black dark:focus-within:border-white transition-colors w-full lg:w-64 order-first lg:order-last">
            <Search className="w-4 h-4 text-black dark:text-white shrink-0" />
            <input 
              type="text" 
              placeholder="Search dishes..." 
              className="outline-none text-base sm:text-sm bg-transparent flex-grow py-2 placeholder:text-gray-500 font-medium tracking-wide text-black dark:text-white min-w-0"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-400 hover:text-black dark:hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Smart Filters (Responsive wrapping bar — all filters visible without clipping) */}
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">

             <button
               type="button"
               onClick={() => {
                 soundService.playTapPop();
                 setShowVegOnly(!showVegOnly);
               }}
               className={`flex-1 min-[380px]:flex-initial min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest border transition-all whitespace-nowrap ${
                 showVegOnly 
                   ? 'bg-green-700 text-white border-green-700' 
                   : 'bg-transparent text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-green-600 hover:text-green-700 dark:hover:text-green-400'
               }`}
             >
               <Leaf className="w-3.5 h-3.5 shrink-0" /> Veg Only
             </button>

             <button
               type="button"
               onClick={() => {
                 soundService.playTapPop();
                 setShowQuickPrepOnly(!showQuickPrepOnly);
               }}
               className={`flex-1 min-[380px]:flex-initial min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest border transition-all whitespace-nowrap ${
                 showQuickPrepOnly 
                   ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white' 
                   : 'bg-transparent text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-black dark:hover:border-white hover:text-black dark:hover:text-white'
               }`}
             >
               <Clock className="w-3.5 h-3.5 shrink-0" />
               <span className="sm:hidden">Quick (&le;10m)</span>
               <span className="hidden sm:inline">Quick (&lt; 10 mins)</span>
             </button>

             {user && (
               <button
                 type="button"
                 onClick={() => {
                   soundService.playTapPop();
                   setShowFavoritesOnly(!showFavoritesOnly);
                 }}
                 className={`flex-1 min-[380px]:flex-initial min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest border transition-all whitespace-nowrap ${
                   showFavoritesOnly 
                     ? 'bg-red-600 text-white border-red-600' 
                     : 'bg-transparent text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-red-600 hover:text-red-600'
                 }`}
               >
                 <Heart className={`w-3.5 h-3.5 shrink-0 ${showFavoritesOnly ? 'fill-white' : ''}`} /> Favorites
               </button>
             )}
          </div>
        </div>
      </div>

      {/* Categories & Sort */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-gray-200 dark:border-zinc-800 pb-2 sm:pb-1">
        <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar">
          {categories.map(cat => {
            const isSelected = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  soundService.playTapPop();
                  setActiveCategory(cat);
                }}
                className={`relative min-h-[44px] px-3.5 sm:px-5 py-2.5 text-xs sm:text-sm font-bold uppercase tracking-widest transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'text-black dark:text-white'
                    : 'text-gray-500 dark:text-gray-400 hover:text-black dark:hover:text-white'
                }`}
              >
                {cat}
                <span
                  className={`absolute inset-x-2 bottom-0 h-[2.5px] bg-black dark:bg-white transition-transform duration-300 origin-center ${
                    isSelected ? 'scale-x-100' : 'scale-x-0'
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0 min-w-0">
          <span className="sm:hidden text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 tabular-nums">
            {filteredItems.length} {filteredItems.length === 1 ? 'dish' : 'dishes'}
          </span>
          <div className="flex items-center gap-2 min-w-0 max-w-full">
            <label htmlFor="menu-sort" className="text-xs font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              Sort:
            </label>
            <select
              id="menu-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'default' | 'price-asc' | 'price-desc' | 'prep-asc')}
              className="min-h-[44px] sm:min-h-[40px] max-w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 px-3 py-1.5 text-base sm:text-xs font-mono uppercase tracking-wider text-black dark:text-white outline-none focus:border-black dark:focus:border-white"
            >
              <option value="default">Featured</option>
              <option value="prep-asc">Fastest Prep</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
            </select>
          </div>
        </div>
      </div>

      {/* Grid */}
      {filteredItems.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-x-8 sm:gap-y-10">
          {filteredItems.map((item, idx) => (
            <MenuItemCard 
              key={item.id} 
              item={item} 
              index={idx}
              isFavorite={userFavorites.has(item.id)}
              onToggleFavorite={toggleFavoriteLocal}
              onSelectDish={setSelectedDish}
            />
          ))}
        </div>
      ) : (
        <div className="text-center py-16 sm:py-32 px-4 border border-dashed border-gray-300 dark:border-gray-800">
            <>
              <p className="text-black dark:text-white font-serif text-2xl italic">No dishes found.</p>
              <p className="text-gray-500 mt-2 text-sm">Try adjusting your filters.</p>
              <button 
                type="button"
                onClick={() => { setActiveCategory('all'); setSearchQuery(''); setShowVegOnly(false); setShowQuickPrepOnly(false); setShowFavoritesOnly(false); setSortBy('default'); }}
                className="mt-6 min-h-[44px] px-4 inline-flex items-center justify-center text-xs font-bold uppercase tracking-widest border-b border-black dark:border-white hover:text-gray-500 hover:border-gray-500 transition-colors"
              >
                Clear all filters
              </button>
            </>
        </div>
      )}

      {/* Dish Quick-View Sheet */}
      <DishQuickViewModal
        item={selectedDish}
        isFavorite={selectedDish ? userFavorites.has(selectedDish.id) : false}
        onToggleFavorite={toggleFavoriteLocal}
        onClose={() => setSelectedDish(null)}
      />
    </div>
  );
};