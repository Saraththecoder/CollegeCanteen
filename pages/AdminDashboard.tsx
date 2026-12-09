import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useStore } from '../contexts/StoreContext';
import { 
  subscribeToActiveOrders, 
  getPaginatedOrders,
  updateOrderStatus, 
  getAllMenuItemsAdmin,
  updateMenuItem,
  updateMenuItemStock,
  addMenuItem,
  deleteMenuItem,
  getUnverifiedUsers,
  verifyUserAccount,
  cleanupDuplicateMenuItems
} from '../services/firestoreService';
import { Order, OrderStatus, MenuItem, ProductCategory, UserProfile } from '../types';
import { formatTime, formatDate, formatPrice } from '../utils/formatters';
import { soundService } from '../utils/sound';
import { KitchenKOTModal } from '../components/KitchenKOTModal';
import { HandoverVerificationModal } from '../components/HandoverVerificationModal';
import { OrderCancellationModal } from '../components/OrderCancellationModal';
import { Coffee, Copy, Check, Phone, Power, Loader2, Package, Plus, Trash2, Save, X, Edit2, TrendingUp, DollarSign, CreditCard, AlertCircle, UserCheck, Volume2, VolumeX, Printer, ShieldCheck, Sparkles } from 'lucide-react';
import { SuccessScreen } from '../components/SuccessScreen';
import { DishImage } from '../components/DishImage';

export const AdminDashboard: React.FC = () => {
  const { isAdmin } = useAuth();
  const { isStoreOpen, setStoreOpen } = useStore();
  
  // View State
  const [currentView, setCurrentView] = useState<'orders' | 'inventory' | 'verification'>('orders');
  
  // Orders State
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [historicalOrders, setHistoricalOrders] = useState<Order[]>([]);
  const [activeOrderTab, setActiveOrderTab] = useState<'active' | 'completed'>('active');
  const [dateRange, setDateRange] = useState<'today' | 'week' | 'all'>('today');
  const [lastVisibleOrder, setLastVisibleOrder] = useState<any>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreOrders, setHasMoreOrders] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Kitchen Modals & Audio Alert State
  const [selectedKotOrder, setSelectedKotOrder] = useState<Order | null>(null);
  const [verifyingOrder, setVerifyingOrder] = useState<Order | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState<Order | null>(null);
  const [isSoundOn, setIsSoundOn] = useState<boolean>(soundService.isEnabled());
  const prevOrdersCountRef = useRef<number>(0);
  const isInitialLoadRef = useRef<boolean>(true);

  useEffect(() => {
    return soundService.subscribe(setIsSoundOn);
  }, []);
  
  // Store Toggle State
  const [isTogglingStore, setIsTogglingStore] = useState(false);

  // Inventory State
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [isInventoryLoading, setIsInventoryLoading] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState<string>('');
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [updatingStockId, setUpdatingStockId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmMismatchOrderId, setConfirmMismatchOrderId] = useState<string | null>(null);
  
  // Verification State
  const [unverifiedUsers, setUnverifiedUsers] = useState<UserProfile[]>([]);

  // Add Item Form State
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [newItem, setNewItem] = useState<{
    name: string;
    description: string;
    price: string;
    category: ProductCategory;
    imageUrl: string;
    preparationTime: string;
    isAvailable: boolean;
    isVegetarian: boolean;
    isSpicy: boolean;
    stockCount: string;
  }>({
    name: '',
    description: '',
    price: '',
    category: ProductCategory.Snacks,
    imageUrl: '',
    preparationTime: '10',
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    stockCount: ''
  });

  const toggleSound = () => {
    const next = !isSoundOn;
    soundService.setEnabled(next);
    setIsSoundOn(next);
    if (next) {
      soundService.playNewOrderChime();
    }
  };

  const handleUpdateStock = async (itemId: string, newStock: number | null) => {
    if (updatingStockId === itemId) return;
    setUpdatingStockId(itemId);
    setAdminError(null);
    const normalizedStock =
      newStock === null
        ? null
        : Math.max(0, Math.min(10000, Math.round(Number(newStock) || 0)));
    try {
      await updateMenuItemStock(itemId, normalizedStock);
      setMenuItems(prev => prev.map(item => {
        if (item.id === itemId) {
          return {
            ...item,
            stockCount: normalizedStock,
            isAvailable: normalizedStock === null ? true : normalizedStock > 0
          };
        }
        return item;
      }));
    } catch (err: any) {
      console.error("Stock update error:", err);
      const code = err?.code ? ` (${err.code})` : '';
      if (err?.code === 'permission-denied') {
        setAdminError("Permission denied updating stock. Ensure your account has Admin role and the latest Firestore rules are deployed.");
      } else {
        setAdminError(`Failed to update stock${code}: ${err?.message || 'Please try again.'}`);
      }
    } finally {
      setUpdatingStockId(null);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    const unsubscribeOrders = subscribeToActiveOrders((data) => {
      if (!isInitialLoadRef.current && data.length > prevOrdersCountRef.current) {
        soundService.playNewOrderChime();
      }
      isInitialLoadRef.current = false;
      prevOrdersCountRef.current = data.length;
      setActiveOrders(data);
    });
    
    // Load unverified users once
    getUnverifiedUsers().then(setUnverifiedUsers).catch(console.error);
    
    // Load inventory to enable price mismatch checks
    loadInventory();
    return () => {
      unsubscribeOrders();
    };
  }, [isAdmin]);

  const loadHistoricalOrders = async (reset = false) => {
    setIsLoadingMore(true);
    const { orders: fetchedOrders, lastVisible } = await getPaginatedOrders(
      dateRange,
      reset ? null : lastVisibleOrder
    );
    
    const filtered = fetchedOrders.filter(o => [OrderStatus.COMPLETED, OrderStatus.CANCELLED].includes(o.status));

    setHistoricalOrders(prev => reset ? filtered : [...prev, ...filtered]);
    setLastVisibleOrder(lastVisible);
    setHasMoreOrders(fetchedOrders.length === 50);
    setIsLoadingMore(false);
  };

  useEffect(() => {
    if (!isAdmin) return;
    if (currentView !== 'orders' || activeOrderTab !== 'completed') return;
    loadHistoricalOrders(true);
  }, [isAdmin, dateRange, currentView, activeOrderTab]);

  const loadInventory = async () => {
    setIsInventoryLoading(true);
    try {
      const items = await getAllMenuItemsAdmin();
      // In-memory deduplication by normalized name
      const seen = new Set<string>();
      const deduped: MenuItem[] = [];
      for (const item of items) {
        const norm = (item.name || '').trim().toLowerCase();
        if (!seen.has(norm)) {
          seen.add(norm);
          deduped.push(item);
        }
      }
      setMenuItems(deduped);
    } catch (e) {
      console.error("Failed to load inventory", e);
    } finally {
      setIsInventoryLoading(false);
    }
  };

  const handleCleanDuplicates = async () => {
    setIsCleaningDuplicates(true);
    setCleanupMessage(null);
    try {
      const res = await cleanupDuplicateMenuItems();
      setCleanupMessage(`Cleaned ${res.deletedCount} duplicate items. ${res.remainingCount} items active.`);
      await loadInventory();
      setTimeout(() => setCleanupMessage(null), 5000);
    } catch (err: any) {
      setAdminError("Deduplication error: " + (err.message || 'Failed'));
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  // --- ORDER HANDLERS ---
  const handleStatusUpdate = async (orderId: string, newStatus: OrderStatus) => {
    try {
      await updateOrderStatus(orderId, newStatus);
    } catch (e) {
      console.error("Failed to update status", e);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(text);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleToggleStore = async () => {
    setIsTogglingStore(true);
    try {
      await setStoreOpen(!isStoreOpen);
    } catch (error: any) {
      console.error("Failed to toggle store", error);
      setAdminError(`Error updating store status: ${error.message || 'Unknown error'}. Check your internet or permissions.`);
    } finally {
      setIsTogglingStore(false);
    }
  };

  // --- INVENTORY HANDLERS ---
  const handleToggleAvailability = async (item: MenuItem) => {
    try {
      // Optimistic update
      setMenuItems(prev => prev.map(i => i.id === item.id ? { ...i, isAvailable: !i.isAvailable } : i));
      await updateMenuItem(item.id, { isAvailable: !item.isAvailable });
    } catch (e) {
      console.error("Failed to update item availability", e);
      // Revert on failure
      loadInventory();
      setAdminError("Failed to update item availability.");
    }
  };

  const startEditing = (item: MenuItem) => {
    setEditingItemId(item.id);
    setEditPrice(item.price.toString());
  };

  const savePriceEdit = async (id: string) => {
    const newPrice = parseFloat(editPrice);
    if (isNaN(newPrice) || newPrice <= 0) {
      setAdminError("Please enter a valid positive price.");
      return;
    }
    try {
      await updateMenuItem(id, { price: newPrice });
      setMenuItems(prev => prev.map(i => i.id === id ? { ...i, price: newPrice } : i));
      setEditingItemId(null);
      setAdminError(null);
    } catch (e) {
      setAdminError("Failed to update price.");
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await deleteMenuItem(id);
      setMenuItems(prev => prev.filter(i => i.id !== id));
      setConfirmDeleteId(null);
    } catch (e) {
      setAdminError("Failed to delete menu item.");
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);

    const trimmedUrl = newItem.imageUrl.trim();
    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      setAdminError("Image URL must start with http:// or https:// (or leave blank for automatic fallback).");
      return;
    }

    try {
      const parsedStock = newItem.stockCount ? parseInt(newItem.stockCount, 10) : null;
      await addMenuItem({
        name: newItem.name.trim(),
        description: newItem.description.trim(),
        price: parseFloat(newItem.price),
        category: newItem.category,
        imageUrl: trimmedUrl,
        preparationTime: parseInt(newItem.preparationTime, 10) || 10,
        isAvailable: parsedStock === null ? newItem.isAvailable : parsedStock > 0,
        isVegetarian: newItem.isVegetarian,
        isSpicy: newItem.isSpicy,
        stockCount: parsedStock
      });
      setShowSuccess(true);
      // Don't close immediately, wait for animation
    } catch (error: any) {
      setAdminError("Failed to add item: " + (error.message || 'Unknown error'));
    }
  };

  const handleSuccessComplete = () => {
    setShowSuccess(false);
    setIsAddingItem(false);
    setNewItem({
      name: '', description: '', price: '', category: ProductCategory.Snacks, 
      imageUrl: '', preparationTime: '10', isAvailable: true,
      isVegetarian: true, isSpicy: false, stockCount: ''
    });
    loadInventory();
  };

  const displayOrders = activeOrderTab === 'active' ? activeOrders : historicalOrders;

  // --- STATISTICS CALCULATION ---
  const combinedOrders = [...activeOrders, ...historicalOrders];
  const verifiedRevenue = combinedOrders
    .filter(o => [OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY, OrderStatus.COMPLETED].includes(o.status))
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const pendingRevenue = combinedOrders
    .filter(o => o.status === OrderStatus.PENDING)
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const totalOrdersCount = combinedOrders.filter(o => o.status !== OrderStatus.CANCELLED).length;

  return (
    <div className="space-y-6 sm:space-y-8 pb-20">
      <SuccessScreen 
        isVisible={showSuccess} 
        message="Item Added" 
        subMessage="Menu updated successfully"
        onComplete={handleSuccessComplete}
      />

      {/* HEADER AREA */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 sm:gap-6 border-b border-black dark:border-white pb-5 sm:pb-8 transition-colors duration-300">
        <div className="min-w-0">
           <h1 className="text-2xl sm:text-4xl font-serif font-bold text-black dark:text-white animate-fade-in">Kitchen Dashboard</h1>
           <p className="text-gray-600 dark:text-gray-400 mt-1.5 sm:mt-2 text-xs sm:text-sm">Manage orders, inventory, and store status.</p>
        </div>
        
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5 sm:gap-3 w-full xl:w-auto">
          <div className="grid grid-cols-3 sm:flex gap-2 sm:gap-3">
            <button
              onClick={() => setCurrentView('orders')}
              className={`min-h-[44px] px-2 sm:px-6 py-2.5 text-[11px] sm:text-sm font-bold uppercase tracking-wider sm:tracking-widest transition-all flex items-center justify-center ${currentView === 'orders' ? 'bg-black dark:bg-white text-white dark:text-black' : 'bg-gray-100 dark:bg-gray-900 text-gray-500 hover:text-black dark:hover:text-white'}`}
            >
              Orders
            </button>
            
            <button
              onClick={() => setCurrentView('inventory')}
              className={`min-h-[44px] flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-6 py-2.5 text-[11px] sm:text-sm font-bold uppercase tracking-wider sm:tracking-widest transition-all ${currentView === 'inventory' ? 'bg-black dark:bg-white text-white dark:text-black' : 'bg-gray-100 dark:bg-gray-900 text-gray-500 hover:text-black dark:hover:text-white'}`}
            >
              <Package className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">Inventory</span>
            </button>

            <button
              onClick={() => setCurrentView('verification')}
              className={`min-h-[44px] flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-6 py-2.5 text-[11px] sm:text-sm font-bold uppercase tracking-wider sm:tracking-widest transition-all ${currentView === 'verification' ? 'bg-black dark:bg-white text-white dark:text-black' : 'bg-gray-100 dark:bg-gray-900 text-gray-500 hover:text-black dark:hover:text-white'}`}
            >
              <UserCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">Verify</span>
              {unverifiedUsers.length > 0 && (
                <span className="bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-full shrink-0">{unverifiedUsers.length}</span>
              )}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:flex gap-2 sm:gap-3">
            {/* Kitchen Sound Alert Toggle */}
            <button
              onClick={toggleSound}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-3 sm:px-5 py-2.5 text-xs sm:text-sm font-mono uppercase tracking-wider border transition-all ${
                isSoundOn 
                  ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30' 
                  : 'border-zinc-300 dark:border-zinc-700 text-zinc-400 hover:text-black dark:hover:text-white'
              }`}
              title="Toggle Kitchen Order Chime"
            >
              {isSoundOn ? <Volume2 className="w-4 h-4 shrink-0" /> : <VolumeX className="w-4 h-4 shrink-0" />}
              <span className="truncate">{isSoundOn ? 'Chimes ON' : 'Muted'}</span>
            </button>

            {/* Store Controls */}
            <button 
              onClick={handleToggleStore}
              disabled={isTogglingStore}
              className={`min-h-[44px] flex items-center justify-center gap-2 sm:gap-3 px-4 sm:px-6 py-2.5 text-xs sm:text-sm font-bold uppercase tracking-widest border transition-all duration-300 ${
                isStoreOpen 
                  ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800 dark:bg-emerald-500 dark:text-black dark:border-emerald-500 dark:hover:bg-emerald-400' 
                  : 'bg-red-700 text-white border-red-700 hover:bg-red-800 dark:bg-red-600 dark:border-red-600 dark:hover:bg-red-500'
              }`}
            >
              {isTogglingStore ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Power className="w-4 h-4 shrink-0" />}
              {isStoreOpen ? 'Online' : 'Offline'}
            </button>
          </div>
        </div>
      </div>

      {adminError && (
        <div className="p-3.5 sm:p-4 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-mono rounded flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="break-words">{adminError}</span>
          </div>
          <button type="button" onClick={() => setAdminError(null)} aria-label="Dismiss error" className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:opacity-70 shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* --- STATISTICS SECTION --- */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6 animate-fade-in">
        <div className="bg-white dark:bg-black border border-gray-200 dark:border-gray-800 p-4 sm:p-6 flex items-start justify-between group hover:border-black dark:hover:border-white transition-colors">
           <div className="min-w-0">
              <h3 className="text-[11px] sm:text-xs font-bold uppercase tracking-widest text-gray-500 group-hover:text-black dark:group-hover:text-white transition-colors">Verified Revenue</h3>
              <p className="text-2xl sm:text-3xl font-serif font-bold text-black dark:text-white mt-1.5 sm:mt-2 tabular-nums">{formatPrice(verifiedRevenue)}</p>
           </div>
           <div className="p-2.5 sm:p-3 bg-gray-50 dark:bg-gray-900 text-gray-400 dark:text-gray-500 rounded-full shrink-0">
              <DollarSign className="w-4 h-4 sm:w-5 sm:h-5" />
           </div>
        </div>

        <div className="bg-white dark:bg-black border border-gray-200 dark:border-gray-800 p-4 sm:p-6 flex items-start justify-between group hover:border-black dark:hover:border-white transition-colors">
           <div className="min-w-0">
              <h3 className="text-[11px] sm:text-xs font-bold uppercase tracking-widest text-gray-500 group-hover:text-black dark:group-hover:text-white transition-colors">Pending Verification</h3>
              <p className="text-2xl sm:text-3xl font-serif font-bold text-gray-700 dark:text-zinc-300 mt-1.5 sm:mt-2 tabular-nums">{formatPrice(pendingRevenue)}</p>
           </div>
           <div className="p-2.5 sm:p-3 bg-gray-50 dark:bg-gray-900 text-gray-500 dark:text-gray-400 rounded-full shrink-0">
              <CreditCard className="w-4 h-4 sm:w-5 sm:h-5" />
           </div>
        </div>

        <div className="bg-white dark:bg-black border border-gray-200 dark:border-gray-800 p-4 sm:p-6 flex items-start justify-between group hover:border-black dark:hover:border-white transition-colors">
           <div className="min-w-0">
              <h3 className="text-[11px] sm:text-xs font-bold uppercase tracking-widest text-gray-500 group-hover:text-black dark:group-hover:text-white transition-colors">Total Orders</h3>
              <p className="text-2xl sm:text-3xl font-serif font-bold text-black dark:text-white mt-1.5 sm:mt-2 tabular-nums">{totalOrdersCount}</p>
           </div>
           <div className="p-2.5 sm:p-3 bg-gray-50 dark:bg-gray-900 text-gray-400 dark:text-gray-500 rounded-full shrink-0">
              <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5" />
           </div>
        </div>
      </div>

      {/* --- INVENTORY VIEW --- */}
      {currentView === 'inventory' && (
        <div className="animate-fade-in space-y-6 sm:space-y-8">
          
          {cleanupMessage && (
            <div className="p-3.5 sm:p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-mono rounded flex items-center justify-between gap-2">
              <span className="break-words">{cleanupMessage}</span>
              <button type="button" onClick={() => setCleanupMessage(null)} className="min-w-[36px] min-h-[36px] flex items-center justify-center shrink-0"><X className="w-4 h-4" /></button>
            </div>
          )}

          {/* Action Bar */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {!isAddingItem ? (
              <button 
                onClick={() => setIsAddingItem(true)}
                className="min-h-[52px] border border-dashed border-gray-300 dark:border-gray-700 p-4 sm:p-6 text-gray-500 hover:text-black dark:hover:text-white hover:border-black dark:hover:border-white transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="w-5 h-5" />
                <span className="text-xs font-bold uppercase tracking-widest">Add New Menu Item</span>
              </button>
            ) : null}

            <button
              onClick={handleCleanDuplicates}
              disabled={isCleaningDuplicates}
              className="min-h-[52px] border border-gray-300 dark:border-gray-800 p-4 sm:p-6 text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:border-black dark:hover:border-white transition-colors flex items-center justify-center gap-2 bg-gray-50 dark:bg-zinc-950/50"
              title="Scans menu inventory to remove duplicate entries"
            >
              {isCleaningDuplicates ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5 text-amber-500" />}
              <span className="text-xs font-bold uppercase tracking-widest">
                {isCleaningDuplicates ? 'Cleaning Duplicates...' : 'Clean Duplicate Items'}
              </span>
            </button>
          </div>

          {isAddingItem && (
             <form onSubmit={handleAddItem} className="bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 sm:p-8 space-y-5 sm:space-y-6 shadow-sm">
                <div className="flex justify-between items-center mb-1 sm:mb-2">
                  <h3 className="text-black dark:text-white font-bold uppercase tracking-widest text-base sm:text-lg">Add New Item</h3>
                  <button type="button" onClick={() => setIsAddingItem(false)} aria-label="Close add item form" className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-black dark:hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                   <div className="md:col-span-2 relative group">
                     <label className="text-[10px] text-gray-500 uppercase tracking-widest mb-2 block font-bold">Item Name</label>
                     <input 
                        required 
                        placeholder="e.g. Masala Dosa" 
                        value={newItem.name} 
                        onChange={e => setNewItem({...newItem, name: e.target.value})}
                        className="w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 p-3 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none focus:border-black dark:focus:border-white transition-colors" 
                     />
                   </div>
                   
                   <div>
                     <label className="text-[10px] text-gray-500 uppercase tracking-widest mb-2 block font-bold">Price</label>
                     <input required type="number" step="0.01" placeholder="0.00" value={newItem.price} onChange={e => setNewItem({...newItem, price: e.target.value})} className="w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 p-3 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none focus:border-black dark:focus:border-white transition-colors" />
                   </div>
                   
                   <div>
                      <label className="text-[10px] text-gray-500 uppercase tracking-widest mb-2 block font-bold">Category</label>
                      <select value={newItem.category} onChange={e => setNewItem({...newItem, category: e.target.value as ProductCategory})} className="w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 p-3 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none focus:border-black dark:focus:border-white transition-colors appearance-none">
                          {Object.values(ProductCategory).map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                   </div>
                   
                   <div>
                      <label className="text-[10px] text-gray-500 uppercase tracking-widest mb-2 block font-bold">Prep Time (min)</label>
                      <input type="number" placeholder="10" value={newItem.preparationTime} onChange={e => setNewItem({...newItem, preparationTime: e.target.value})} className="w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 p-3 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none focus:border-black dark:focus:border-white transition-colors" />
                   </div>
                   
                   <div>
                      <label className="text-[10px] text-gray-500 uppercase tracking-widest mb-2 block font-bold">Stock Count (Blank for Unlimited)</label>
                      <input type="number" min="0" placeholder="e.g. 25" value={newItem.stockCount} onChange={e => setNewItem({...newItem, stockCount: e.target.value})} className="w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 p-3 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none focus:border-black dark:focus:border-white transition-colors font-mono" />
                   </div>
                   
                   {/* New Dietary Flags */}
                   <div className="grid grid-cols-2 gap-4 md:col-span-2">
                      <div className="flex items-center h-full pt-2 sm:pt-4">
                        <label className="flex items-center cursor-pointer gap-2.5 min-h-[44px]">
                           <input 
                              type="checkbox" 
                              checked={newItem.isVegetarian}
                              onChange={e => setNewItem({...newItem, isVegetarian: e.target.checked})}
                              className="w-5 h-5 accent-green-600"
                           />
                           <span className="text-sm font-bold uppercase tracking-wide text-gray-600 dark:text-gray-400">Vegetarian</span>
                        </label>
                      </div>
                      <div className="flex items-center h-full pt-2 sm:pt-4">
                        <label className="flex items-center cursor-pointer gap-2.5 min-h-[44px]">
                           <input 
                              type="checkbox" 
                              checked={newItem.isSpicy}
                              onChange={e => setNewItem({...newItem, isSpicy: e.target.checked})}
                              className="w-5 h-5 accent-orange-600"
                           />
                           <span className="text-sm font-bold uppercase tracking-wide text-gray-600 dark:text-gray-400">Spicy</span>
                        </label>
                      </div>
                   </div>
                   
                   <div className="md:col-span-2">
                      <label className="text-[10px] text-gray-500 uppercase tracking-widest mb-2 block font-bold">Image URL</label>
                      <input placeholder="https://..." value={newItem.imageUrl} onChange={e => setNewItem({...newItem, imageUrl: e.target.value})} className="w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 p-3 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none focus:border-black dark:focus:border-white transition-colors" />
                   </div>
                   
                   <div className="md:col-span-2">
                      <label className="text-[10px] text-gray-500 uppercase tracking-widest mb-2 block font-bold flex items-center gap-1">
                         Description
                      </label>
                      <textarea 
                        placeholder="Enter description..." 
                        value={newItem.description} 
                        onChange={e => setNewItem({...newItem, description: e.target.value})} 
                        className="w-full bg-white dark:bg-black border border-gray-300 dark:border-gray-700 p-3 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none focus:border-black dark:focus:border-white h-24 transition-colors" 
                      />
                   </div>
                </div>
                <button type="submit" className="w-full min-h-[48px] bg-black dark:bg-white text-white dark:text-black py-3.5 sm:py-4 text-xs sm:text-sm font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors">Save Item</button>
             </form>
          )}

          {/* Inventory List */}
          {isInventoryLoading ? (
            <div className="text-center py-12"><Loader2 className="animate-spin w-8 h-8 text-black dark:text-white mx-auto" /></div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:gap-4">
              {menuItems.map(item => (
                <div key={item.id} className={`flex flex-col md:flex-row md:items-center gap-4 md:gap-6 p-4 sm:p-6 border transition-colors duration-300 ${item.isAvailable ? 'bg-white dark:bg-black border-gray-200 dark:border-gray-800' : 'border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/20'}`}>
                  <div className="flex items-center gap-3.5 sm:gap-4 flex-grow min-w-0">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 bg-gray-100 dark:bg-gray-900 flex-shrink-0 relative group border border-gray-200 dark:border-gray-800 overflow-hidden">
                      <DishImage src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                    </div>
                    
                    <div className="flex-grow min-w-0 text-left">
                      <h3 className="text-lg sm:text-xl font-serif font-bold text-black dark:text-white break-words">{item.name}</h3>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5 sm:mt-2">
                         <span className="text-[11px] sm:text-xs text-gray-600 dark:text-gray-300 uppercase tracking-wider px-2 py-0.5 sm:py-1 bg-gray-100 dark:bg-gray-900">{item.category}</span>
                         
                         {/* Tags */}
                         {item.isVegetarian !== undefined && (
                           <span className={`flex items-center text-[11px] sm:text-xs font-bold uppercase px-2 py-0.5 border ${item.isVegetarian ? 'text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60' : 'text-red-700 dark:text-red-300 border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60'}`}>
                             {item.isVegetarian ? 'Veg' : 'Non-Veg'}
                           </span>
                         )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 sm:gap-5 pt-3 md:pt-0 border-t md:border-t-0 border-gray-100 dark:border-gray-800">
                    {/* Price Editor */}
                    <div className="flex items-center gap-2">
                      {editingItemId === item.id ? (
                        <div className="flex items-center gap-1">
                          <input 
                            type="number" 
                            value={editPrice} 
                            onChange={(e) => setEditPrice(e.target.value)}
                            className="w-24 bg-gray-50 dark:bg-gray-900 border border-black dark:border-white px-2.5 py-2 text-black dark:text-white text-base sm:text-sm outline-none"
                            autoFocus
                          />
                          <button onClick={() => savePriceEdit(item.id)} aria-label="Save price" className="min-w-[40px] min-h-[40px] flex items-center justify-center text-emerald-600 dark:text-emerald-400 hover:opacity-80"><Save className="w-4 h-4" /></button>
                          <button onClick={() => setEditingItemId(null)} aria-label="Cancel price edit" className="min-w-[40px] min-h-[40px] flex items-center justify-center text-red-600 dark:text-red-400 hover:opacity-80"><X className="w-4 h-4" /></button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 group">
                          <span className="font-mono text-black dark:text-white font-medium tabular-nums">{formatPrice(item.price)}</span>
                          <button onClick={() => startEditing(item)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-gray-500 hover:text-black dark:hover:text-white transition-opacity min-w-[36px] min-h-[36px] flex items-center justify-center" aria-label={`Edit price for ${item.name}`}><Edit2 className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </div>

                    {/* Stock Quantity Controls */}
                    <div className="flex flex-col items-end sm:items-start text-xs font-mono">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="text-[10px] text-zinc-500 dark:text-zinc-400 uppercase">Stock:</span>
                        <span className="font-bold text-black dark:text-white tabular-nums">
                          {item.stockCount !== undefined && item.stockCount !== null ? item.stockCount : '∞ Unlimited'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleUpdateStock(item.id, (Number(item.stockCount) || 0) + 5)}
                          disabled={updatingStockId === item.id}
                          className="min-h-[36px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] text-xs sm:text-[10px] px-2.5 sm:px-2 py-1 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50 text-black dark:text-white rounded border border-zinc-200 dark:border-zinc-700"
                          title="Add 5 portions"
                        >
                          +5
                        </button>
                        <button
                          onClick={() => handleUpdateStock(item.id, (Number(item.stockCount) || 0) + 10)}
                          disabled={updatingStockId === item.id}
                          className="min-h-[36px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] text-xs sm:text-[10px] px-2.5 sm:px-2 py-1 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50 text-black dark:text-white rounded border border-zinc-200 dark:border-zinc-700"
                          title="Add 10 portions"
                        >
                          +10
                        </button>
                        <button
                          onClick={() => handleUpdateStock(item.id, 0)}
                          disabled={updatingStockId === item.id}
                          className="min-h-[36px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] text-xs sm:text-[10px] px-2.5 sm:px-2 py-1 bg-zinc-100 dark:bg-zinc-800 hover:bg-red-100 dark:hover:bg-red-950/60 disabled:opacity-50 text-black dark:text-white hover:text-red-700 dark:hover:text-red-300 rounded border border-zinc-200 dark:border-zinc-700"
                          title="Set 0 (Sold out)"
                        >
                          0
                        </button>
                        <button
                          onClick={() => handleUpdateStock(item.id, null)}
                          disabled={updatingStockId === item.id}
                          className="min-h-[36px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] text-xs sm:text-[10px] px-2.5 sm:px-2 py-1 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50 text-black dark:text-white rounded border border-zinc-200 dark:border-zinc-700"
                          title="Set to Unlimited"
                        >
                          ∞
                        </button>
                      </div>
                    </div>

                    {/* Controls */}
                    <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto justify-end">
                      <button 
                        onClick={() => handleToggleAvailability(item)}
                        className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-bold uppercase tracking-widest min-w-[100px] transition-colors ${item.isAvailable ? 'bg-black dark:bg-white text-white dark:text-black hover:bg-gray-800 dark:hover:bg-gray-200' : 'bg-red-600 text-white hover:bg-red-500'}`}
                      >
                        {item.isAvailable ? 'In Stock' : 'Sold Out'}
                      </button>
                      
                      {confirmDeleteId === item.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="min-h-[40px] px-3 py-2 text-[10px] font-bold uppercase tracking-wider bg-red-600 text-white hover:bg-red-700 rounded-sm"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-3 py-2 text-[10px] font-bold uppercase tracking-wider border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 rounded-sm"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button 
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-red-600 transition-colors"
                          title="Delete Item"
                          aria-label={`Delete ${item.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- ORDERS VIEW --- */}
      {currentView === 'orders' && (
        <div className="space-y-6 sm:space-y-8 animate-fade-in">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 dark:border-gray-800 pb-4">
            <div className="flex gap-5 sm:gap-8 overflow-x-auto no-scrollbar w-full sm:w-auto">
              <button 
                onClick={() => setActiveOrderTab('active')}
                className={`pb-3 sm:pb-4 min-h-[44px] whitespace-nowrap text-xs sm:text-sm font-bold uppercase tracking-widest transition-all duration-300 ${activeOrderTab === 'active' ? 'border-b-2 border-black dark:border-white text-black dark:text-white' : 'border-transparent text-gray-500 hover:text-black dark:hover:text-white'}`}
              >
                Live Orders ({activeOrders.length})
              </button>
              <button 
                onClick={() => setActiveOrderTab('completed')}
                className={`pb-3 sm:pb-4 min-h-[44px] whitespace-nowrap text-xs sm:text-sm font-bold uppercase tracking-widest transition-all duration-300 ${activeOrderTab === 'completed' ? 'border-b-2 border-black dark:border-white text-black dark:text-white' : 'border-transparent text-gray-500 hover:text-black dark:hover:text-white'}`}
              >
                Archive
              </button>
            </div>
            
            {activeOrderTab === 'completed' && (
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                {(['today', 'week', 'all'] as const).map(range => (
                  <button
                    key={range}
                    onClick={() => setDateRange(range)}
                    className={`min-h-[38px] px-3 py-1.5 text-xs font-bold uppercase tracking-widest border transition-colors ${dateRange === range ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white' : 'border-gray-300 dark:border-gray-700 text-gray-500 hover:border-black dark:hover:border-white'}`}
                  >
                    {range === 'today' ? "Today" : range === 'week' ? "This Week" : "All Time"}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-6">
            {displayOrders.length === 0 && !isLoadingMore && (
              <div className="col-span-full text-center py-16 sm:py-24 border border-dashed border-gray-300 dark:border-gray-800 animate-fade-in px-4">
                <Coffee className="w-8 h-8 text-gray-400 dark:text-gray-600 mx-auto mb-4" />
                <p className="text-gray-500 font-mono text-sm">No orders found.</p>
              </div>
            )}
            
            {displayOrders.map(order => {
              // --- Price Mismatch Detection ---
              let recomputedTotal = 0;
              let isMismatch = false;
              if (order.status === OrderStatus.PENDING) {
                recomputedTotal = order.items.reduce((sum, item) => {
                  const liveItem = menuItems.find(m => m.id === item.menuItemId);
                  const price = liveItem ? liveItem.price : item.price;
                  return sum + (price * item.quantity);
                }, 0);
                
                if (Math.abs(recomputedTotal - order.totalAmount) > 0.01) {
                  isMismatch = true;
                }
              }

              return (
              <div key={order.id} className={`bg-white dark:bg-black border overflow-hidden flex flex-col transition-all duration-300 animate-fade-in ${order.status === OrderStatus.READY ? 'border-emerald-700 dark:border-emerald-400 ring-1 ring-emerald-700 dark:ring-emerald-400 shadow-xl' : 'border-gray-200 dark:border-gray-800'}`}>
                {order.status === OrderStatus.READY && (
                  <div className="bg-emerald-700 dark:bg-emerald-500 text-white dark:text-black text-xs font-bold text-center py-1.5 uppercase tracking-widest">
                    Ready for Pickup
                  </div>
                )}
                <div className="p-4 sm:p-6 flex-1 flex flex-col">
                <div className="flex justify-between items-start gap-3 mb-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <span className="bg-black text-white dark:bg-white dark:text-black font-serif font-black px-2.5 py-0.5 text-xs rounded">
                        TOKEN #{order.orderToken || order.id.slice(0, 4)}
                      </span>
                      {order.pickupCode && (
                        <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                          OTP: {order.pickupCode}
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-lg sm:text-xl text-black dark:text-white break-words">{order.customerName || order.userEmail.split('@')[0]}</h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className="font-mono text-xs text-gray-500 dark:text-zinc-400">#{order.id.slice(0, 6)}</span>
                      {order.customerMobile && (
                        <a href={`tel:${order.customerMobile}`} className="flex items-center text-xs text-gray-600 dark:text-zinc-400 hover:text-black dark:hover:text-white">
                          <Phone className="w-3 h-3 mr-1" /> {order.customerMobile}
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xl sm:text-2xl font-mono font-medium text-black dark:text-white tabular-nums">{formatTime(order.scheduledTime)}</p>
                    <p className={`text-xs font-mono mt-1 tabular-nums ${isMismatch ? 'text-red-600 dark:text-red-400 font-bold' : 'text-gray-600 dark:text-zinc-400'}`}>{formatPrice(order.totalAmount)}</p>
                    
                    {/* Print KOT Button */}
                    <button
                      onClick={() => setSelectedKotOrder(order)}
                      className="mt-2 inline-flex items-center gap-1 min-h-[36px] text-[10px] font-mono uppercase bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black px-2.5 py-1.5 rounded transition-colors"
                      title="Print Kitchen Order Ticket"
                    >
                      <Printer className="w-3 h-3" /> Print KOT
                    </button>
                  </div>
                </div>

                {isMismatch && (
                  <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900 p-3 mb-4 flex flex-col">
                    <span className="text-red-600 dark:text-red-400 text-xs font-bold uppercase tracking-wider flex items-center">
                      <AlertCircle className="w-4 h-4 mr-1" /> Price Mismatch
                    </span>
                    <span className="text-red-600 dark:text-red-400 text-xs mt-1">
                      Customer total: {formatPrice(order.totalAmount)} <br/>
                      Actual total: {formatPrice(recomputedTotal)}
                    </span>
                  </div>
                )}

                {/* Transaction ID Display */}
                <div className="bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-2.5 mb-4 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="block text-[10px] text-gray-500 uppercase tracking-wider">
                        {order.paymentMethod === 'RAZORPAY' ? 'Razorpay Payment ID' : 'Transaction ID'}
                      </span>
                      {order.paymentVerified && (
                        <span className="text-[9px] font-mono uppercase bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 border border-emerald-300 dark:border-emerald-800">
                          Signature Verified
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-mono text-black dark:text-white break-all block mt-0.5">{order.transactionId || 'N/A'}</span>
                  </div>
                  {order.transactionId && (
                    <button 
                      onClick={() => copyToClipboard(order.transactionId)}
                      className="text-gray-400 hover:text-black dark:hover:text-white min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
                      title="Copy ID"
                      aria-label="Copy transaction ID"
                    >
                      {copiedId === order.transactionId ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>

                <div className="border-t border-b border-gray-100 dark:border-gray-800 py-3.5 sm:py-4 mb-5 sm:mb-6 space-y-2">
                  {order.items.map((item, i) => (
                    <div key={i} className="flex justify-between text-sm">
                      <span className="font-medium text-gray-600 dark:text-gray-300 break-words"><span className="font-mono text-gray-400 dark:text-gray-500 mr-2">{item.quantity}x</span> {item.name}</span>
                    </div>
                  ))}
                  {order.cookingNote && (
                    <div className="mt-3 p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-mono text-amber-900 dark:text-amber-200 break-words">
                      NOTE: {order.cookingNote}
                    </div>
                  )}
                  {order.rating && (
                    <div className="mt-2 text-xs font-mono text-zinc-600 dark:text-zinc-300">
                      Customer Rating: {order.rating}/5 {order.feedbackNote ? `— "${order.feedbackNote}"` : ''}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 mt-auto">
                  {order.status === OrderStatus.PENDING && (
                    isMismatch && confirmMismatchOrderId === order.id ? (
                      <div className="col-span-2 p-3 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 space-y-2">
                        <p className="text-[11px] font-mono text-red-700 dark:text-red-300">
                          Confirm accepting mismatched amount ({formatPrice(order.totalAmount)} vs {formatPrice(recomputedTotal)})?
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmMismatchOrderId(null);
                              handleStatusUpdate(order.id, OrderStatus.CONFIRMED);
                            }}
                            className="flex-1 min-h-[40px] py-2 bg-red-600 text-white text-xs font-bold uppercase tracking-wider hover:bg-red-700"
                          >
                            Accept Anyway
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmMismatchOrderId(null)}
                            className="flex-1 min-h-[40px] py-2 border border-zinc-300 dark:border-zinc-700 text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300"
                          >
                            Back
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button 
                        onClick={() => {
                          if (isMismatch) {
                            setConfirmMismatchOrderId(order.id);
                            return;
                          }
                          handleStatusUpdate(order.id, OrderStatus.CONFIRMED);
                        }}
                        className={`col-span-2 min-h-[44px] flex items-center justify-center gap-2 py-3 text-xs font-bold uppercase tracking-widest transition-colors duration-200 ${
                          isMismatch 
                            ? 'bg-red-600 text-white hover:bg-red-700' 
                            : 'bg-black dark:bg-white text-white dark:text-black hover:bg-gray-800 dark:hover:bg-gray-200'
                        }`}
                      >
                        Verify & Accept
                      </button>
                    )
                  )}
                  {order.status === OrderStatus.CONFIRMED && (
                    <button 
                      onClick={() => handleStatusUpdate(order.id, OrderStatus.PREPARING)}
                      className="col-span-2 min-h-[44px] flex items-center justify-center gap-2 border border-black dark:border-white bg-white dark:bg-black text-black dark:text-white py-3 text-xs font-bold uppercase tracking-widest hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black transition-colors duration-200"
                    >
                      Start Preparation
                    </button>
                  )}
                  {order.status === OrderStatus.PREPARING && (
                    <button 
                      onClick={() => handleStatusUpdate(order.id, OrderStatus.READY)}
                      className="col-span-2 min-h-[44px] flex items-center justify-center gap-2 bg-black dark:bg-white text-white dark:text-black py-3 text-xs font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors duration-200"
                    >
                      Mark Ready
                    </button>
                  )}
                  {order.status === OrderStatus.READY && (
                    <button 
                      onClick={() => setVerifyingOrder(order)}
                      className="col-span-2 min-h-[44px] flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-3 text-xs font-bold uppercase tracking-widest transition-colors duration-200 shadow-md"
                    >
                      <ShieldCheck className="w-4 h-4" /> Handover (Verify OTP)
                    </button>
                  )}
                  
                  {(order.status === OrderStatus.PENDING || order.status === OrderStatus.CONFIRMED || order.status === OrderStatus.PREPARING) && (
                    <button 
                      onClick={() => setCancellingOrder(order)}
                      className="col-span-2 min-h-[40px] flex items-center justify-center text-center text-xs text-gray-600 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:underline mt-1 transition-colors duration-200"
                    >
                      Reject / Cancel
                    </button>
                  )}
                </div>
                </div>
              </div>
              );
            })}
          </div>

          {activeOrderTab === 'completed' && hasMoreOrders && (
            <div className="flex justify-center pt-4 sm:pt-8">
              <button
                onClick={() => loadHistoricalOrders()}
                disabled={isLoadingMore}
                className="min-h-[44px] px-8 py-3 text-sm font-bold uppercase tracking-widest border border-black dark:border-white text-black dark:text-white hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {isLoadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Load More
              </button>
            </div>
          )}
        </div>
      )}

      {/* --- VERIFICATION VIEW --- */}
      {currentView === 'verification' && (
        <div className="space-y-6 sm:space-y-8 animate-fade-in">
          <div className="border-b border-gray-200 dark:border-gray-800 pb-4">
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-black dark:text-white">Pending Verification</h2>
            <p className="text-gray-500 text-xs sm:text-sm mt-1">Review and approve accounts from non-college email domains.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {unverifiedUsers.length === 0 && (
              <div className="col-span-full text-center py-16 sm:py-24 border border-dashed border-gray-300 dark:border-gray-800 animate-fade-in px-4">
                <UserCheck className="w-8 h-8 text-gray-400 dark:text-gray-600 mx-auto mb-4" />
                <p className="text-gray-500 font-mono text-sm">No users pending verification.</p>
              </div>
            )}

            {unverifiedUsers.map(u => (
              <div key={u.uid} className="bg-white dark:bg-black border border-gray-200 dark:border-gray-800 p-4 sm:p-6 flex flex-col justify-between min-w-0">
                <div className="min-w-0">
                  <h3 className="font-bold text-base sm:text-lg text-black dark:text-white break-words">{u.displayName}</h3>
                  <p className="text-gray-500 text-xs sm:text-sm font-mono mt-1 break-all">{u.email}</p>
                  <p className="text-gray-400 text-xs mt-2">Joined: {u.createdAt ? formatDate(u.createdAt) : 'N/A'}</p>
                </div>
                <button
                  onClick={async () => {
                    try {
                      await verifyUserAccount(u.uid);
                      setUnverifiedUsers(prev => prev.filter(userRow => userRow.uid !== u.uid));
                    } catch (e) {
                      console.error("Failed to verify user", e);
                      setAdminError("Verification failed. Please check permissions.");
                    }
                  }}
                  className="mt-5 sm:mt-6 w-full min-h-[44px] flex items-center justify-center gap-2 bg-black dark:bg-white text-white dark:text-black py-3 text-xs font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors duration-200"
                >
                  <Check className="w-4 h-4" /> Verify Account
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* --- PRODUCTION KITCHEN MODALS --- */}
      <KitchenKOTModal 
        order={selectedKotOrder} 
        onClose={() => setSelectedKotOrder(null)} 
      />

      <HandoverVerificationModal 
        order={verifyingOrder} 
        onClose={() => setVerifyingOrder(null)} 
        onCompleted={() => {
          // Refresh active orders list
          if (verifyingOrder) {
            setActiveOrders(prev => prev.filter(o => o.id !== verifyingOrder.id));
          }
        }} 
      />

      <OrderCancellationModal 
        order={cancellingOrder} 
        onClose={() => setCancellingOrder(null)} 
        onCancelled={() => {
          if (cancellingOrder) {
            setActiveOrders(prev => prev.filter(o => o.id !== cancellingOrder.id));
          }
        }} 
      />
    </div>
  );
};