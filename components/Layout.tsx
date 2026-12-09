import React, { useEffect, useState } from 'react';
import { Link, useLocation } from '../contexts/AuthContext';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useStore } from '../contexts/StoreContext';
import { useTheme } from '../contexts/ThemeContext';
import { ShoppingBag, User, LogOut, Menu as MenuIcon, X, Lock, Sun, Moon, UtensilsCrossed, ClipboardList, LayoutGrid, Volume2, VolumeX } from 'lucide-react';
import { CartDrawer } from './CartDrawer';
import { StoreClosed } from './StoreClosed';
import { ROUTES, APP_NAME } from '../constants';
import { PolicyModal, PolicyTab } from './PolicyModal';
import { formatPrice } from '../utils/formatters';
import { soundService } from '../utils/sound';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout, isAdmin, loading: authLoading } = useAuth();
  const { isStoreOpen, loading: storeLoading } = useStore();
  const { toggleCart, totalItems, totalPrice, isCartOpen } = useCart();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);
  const [animateCart, setAnimateCart] = useState(false);
  const [policyModalTab, setPolicyModalTab] = useState<PolicyTab | null>(null);
  const [hapticsEnabled, setHapticsEnabled] = useState(() => soundService.isEnabled());

  useEffect(() => {
    return soundService.subscribe(setHapticsEnabled);
  }, []);

  const handleToggleHaptics = () => {
    const next = !hapticsEnabled;
    soundService.setEnabled(next);
    if (next) {
      soundService.playTapPop();
    }
  };

  const isCheckoutPage = location.pathname === ROUTES.CHECKOUT;
  const isLoginPage = location.pathname === ROUTES.LOGIN;

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (totalItems > 0) {
      setAnimateCart(true);
      const timer = setTimeout(() => setAnimateCart(false), 220);
      return () => clearTimeout(timer);
    }
  }, [totalItems]);

  const isActive = (path: string) => location.pathname === path;
  const isLoading = authLoading || storeLoading;

  // Critical Fix: Allow access to login page even if store is closed
  const showClosedScreen = !isLoading && !isStoreOpen && !isAdmin && !isLoginPage;
  const showMobileBottomDock = !showClosedScreen && !isCheckoutPage && !isLoginPage;

  const mobileGridCols =
    user && isAdmin ? 'grid-cols-4' : user ? 'grid-cols-3' : 'grid-cols-3';

  return (
    <div className="min-h-[100dvh] bg-gray-50 dark:bg-black text-black dark:text-white flex flex-col font-sans transition-colors duration-300 overflow-x-clip">
      <header className="sticky top-0 z-40 bg-white/85 dark:bg-black/85 backdrop-blur-md border-b border-gray-200 dark:border-white/20 transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-14 md:h-16 gap-2 sm:gap-4">
            {/* Brand Title */}
            <div className="min-w-0 flex items-center">
              <Link to={ROUTES.HOME} className="hover:opacity-85 transition-opacity flex items-center min-w-0">
                <span className="font-serif font-black text-base sm:text-2xl tracking-[0.08em] sm:tracking-[0.16em] text-black dark:text-white uppercase select-none whitespace-nowrap truncate">
                  {APP_NAME}
                </span>
              </Link>
            </div>

            {/* Desktop Nav */}
            <nav className="hidden md:flex space-x-12">
              <Link to={ROUTES.HOME} className={`text-sm tracking-wide uppercase font-medium transition-all duration-300 whitespace-nowrap ${isActive(ROUTES.HOME) ? 'text-black dark:text-white border-b border-black dark:border-white' : 'text-gray-500 hover:text-black dark:hover:text-white'}`}>
                Menu
              </Link>
              {user && (
                <Link to={ROUTES.ORDERS} className={`text-sm tracking-wide uppercase font-medium transition-all duration-300 whitespace-nowrap ${isActive(ROUTES.ORDERS) ? 'text-black dark:text-white border-b border-black dark:border-white' : 'text-gray-500 hover:text-black dark:hover:text-white'}`}>
                  Orders
                </Link>
              )}
              {isAdmin && (
                <Link to={ROUTES.ADMIN} className={`text-sm tracking-wide uppercase font-medium transition-all duration-300 whitespace-nowrap ${isActive(ROUTES.ADMIN) ? 'text-black dark:text-white border-b border-black dark:border-white' : 'text-gray-500 hover:text-black dark:hover:text-white'}`}>
                  Dashboard
                </Link>
              )}
            </nav>

            {/* Actions */}
            <div className="flex items-center gap-0.5 sm:gap-2 md:gap-4 shrink-0">
              <button
                type="button"
                onClick={handleToggleHaptics}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-500 hover:text-black dark:text-gray-400 dark:hover:text-white transition-colors"
                aria-label={hapticsEnabled ? 'Mute haptic sounds' : 'Enable haptic sounds'}
                title={hapticsEnabled ? 'Haptic sounds on' : 'Haptic sounds muted'}
              >
                {hapticsEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5 opacity-60" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  soundService.playSoftTick();
                  toggleTheme();
                }}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-500 hover:text-black dark:text-gray-400 dark:hover:text-white transition-colors"
                aria-label="Toggle dark mode"
              >
                {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>

              {!showClosedScreen && (
                <button
                  type="button"
                  onClick={() => {
                    soundService.playSwipeSnap();
                    toggleCart();
                  }}
                  className="hidden md:inline-flex relative min-w-[44px] min-h-[44px] items-center justify-center text-black dark:text-white hover:text-gray-600 dark:hover:text-gray-300 transition-colors duration-300 group"
                  aria-label="Open cart"
                >
                  <ShoppingBag className="w-5 h-5 transition-transform duration-300 group-hover:scale-110" />
                  {totalItems > 0 && (
                    <span className={`absolute top-1 right-0.5 inline-flex items-center justify-center w-5 h-5 text-[11px] font-bold text-white dark:text-black bg-black dark:bg-white rounded-full tabular-nums ${animateCart ? 'animate-pop' : ''}`}>
                      {totalItems}
                    </span>
                  )}
                </button>
              )}

              {user ? (
                <div className="relative group hidden md:block">
                  <button
                    type="button"
                    aria-label="Account menu"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-sm font-medium text-black dark:text-white hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                  >
                    <User className="w-5 h-5" />
                  </button>
                  <div className="absolute right-0 mt-1 w-48 bg-white dark:bg-black border border-gray-200 dark:border-white shadow-lg dark:shadow-none opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 transform origin-top-right z-50">
                    <button onClick={() => logout()} className="w-full text-left px-6 py-3 text-sm text-black dark:text-white hover:bg-gray-100 dark:hover:bg-white dark:hover:text-black flex items-center transition-colors duration-200">
                      <LogOut className="w-4 h-4 mr-2" /> Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <Link to={ROUTES.LOGIN} className="hidden md:inline-flex items-center justify-center px-6 py-2 border border-black dark:border-white text-sm font-medium text-black dark:text-white hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black transition-all duration-300 uppercase tracking-wider whitespace-nowrap">
                  Sign In
                </Link>
              )}

              {/* Mobile Account / Secondary Menu Button */}
              <button
                type="button"
                aria-label={isMobileMenuOpen ? 'Close account menu' : 'Open account menu'}
                className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center text-black dark:text-white transition-transform duration-200 active:scale-90"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              >
                {isMobileMenuOpen ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Secondary Menu (Account, Admin, Sign Out) */}
        {isMobileMenuOpen && (
          <div className="md:hidden bg-white dark:bg-black border-t border-gray-200 dark:border-gray-800 px-4 pt-2 pb-4 space-y-1 animate-fade-in absolute w-full max-h-[calc(100dvh-3.5rem)] overflow-y-auto z-50 shadow-xl">
            <Link to={ROUTES.HOME} className="block px-3 py-3.5 text-base font-serif font-bold text-black dark:text-white border-b border-gray-100 dark:border-gray-800">Menu</Link>
            {user && <Link to={ROUTES.ORDERS} className="block px-3 py-3.5 text-base font-serif font-bold text-black dark:text-white border-b border-gray-100 dark:border-gray-800">My Orders &amp; Tokens</Link>}
            {isAdmin && <Link to={ROUTES.ADMIN} className="block px-3 py-3.5 text-base font-serif font-bold text-black dark:text-white border-b border-gray-100 dark:border-gray-800">Kitchen Dashboard</Link>}
            {user ? (
              <button
                type="button"
                onClick={() => logout()}
                className="flex items-center gap-2 w-full text-left px-3 py-3.5 text-base font-serif font-medium text-red-600 dark:text-red-400 min-w-0"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="truncate">Sign Out ({user.displayName || user.email})</span>
              </button>
            ) : (
              <Link to={ROUTES.LOGIN} className="block px-3 py-3.5 text-base font-serif font-bold text-black dark:text-white">Sign In / Register</Link>
            )}
          </div>
        )}
      </header>

      {!isLoading && !isStoreOpen && isAdmin && (
        <div className="bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-white text-center py-2 px-3 text-xs font-bold uppercase tracking-widest border-b border-red-200 dark:border-red-500 flex items-center justify-center gap-2">
          <Lock className="w-3 h-3 shrink-0" /> Store is Closed (Admin Mode)
        </div>
      )}

      <main className={`flex-grow max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8 md:py-12 ${showMobileBottomDock || isCheckoutPage ? 'pb-8 md:pb-12' : ''}`}>
        {showClosedScreen ? <StoreClosed /> : children}
      </main>

      {!showClosedScreen && <CartDrawer />}

      {/* Fixed Thumb-Zone Mobile Navigation & Live Cart Dock (<= 15% sticky budget with 56px header) */}
      {showMobileBottomDock && !isCartOpen && (
        <nav
          aria-label="Mobile quick navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-t border-zinc-200 dark:border-zinc-800 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] dark:shadow-[0_-8px_24px_rgba(0,0,0,0.5)]"
        >
          <div className={`grid ${mobileGridCols} items-center h-[60px] px-1.5 sm:px-2 gap-1`}>
            <Link
              to={ROUTES.HOME}
              onClick={() => soundService.playTapPop()}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${
                isActive(ROUTES.HOME)
                  ? 'text-black dark:text-white font-bold'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white'
              }`}
            >
              <UtensilsCrossed className="w-5 h-5" />
              <span className="text-[10px] font-mono uppercase tracking-wider">Menu</span>
            </Link>

            {user ? (
              <Link
                to={ROUTES.ORDERS}
                onClick={() => soundService.playTapPop()}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${
                  isActive(ROUTES.ORDERS)
                    ? 'text-black dark:text-white font-bold'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white'
                }`}
              >
                <ClipboardList className="w-5 h-5" />
                <span className="text-[10px] font-mono uppercase tracking-wider">Orders</span>
              </Link>
            ) : (
              <Link
                to={ROUTES.LOGIN}
                onClick={() => soundService.playTapPop()}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white transition-colors"
              >
                <User className="w-5 h-5" />
                <span className="text-[10px] font-mono uppercase tracking-wider">Sign In</span>
              </Link>
            )}

            {user && isAdmin && (
              <Link
                to={ROUTES.ADMIN}
                onClick={() => soundService.playTapPop()}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${
                  isActive(ROUTES.ADMIN)
                    ? 'text-black dark:text-white font-bold'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-5 h-5" />
                <span className="text-[10px] font-mono uppercase tracking-wider">Kitchen</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => {
                soundService.playSwipeSnap();
                toggleCart();
              }}
              aria-label={totalItems > 0 ? `Open cart with ${totalItems} items` : 'Open empty cart'}
              className={`min-h-[46px] min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all active:scale-[0.97] ${
                totalItems > 0
                  ? 'bg-black dark:bg-white text-white dark:text-black shadow-sm px-1.5 sm:px-2'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white px-1'
              } ${animateCart ? 'animate-pop' : ''}`}
            >
              <div className="flex items-center justify-center gap-1 max-w-full min-w-0">
                <ShoppingBag className="w-4 h-4 shrink-0" />
                {totalItems > 0 && (
                  <span className="text-[11px] sm:text-xs font-mono font-bold tabular-nums truncate">
                    {formatPrice(totalPrice)}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-mono uppercase tracking-wider tabular-nums truncate max-w-full">
                {totalItems > 0 ? `Cart (${totalItems})` : 'Cart'}
              </span>
            </button>
          </div>
        </nav>
      )}

      <footer className={`bg-white dark:bg-black border-t border-gray-200 dark:border-white pt-8 sm:pt-10 mt-auto transition-colors duration-300 ${showMobileBottomDock || isCheckoutPage ? 'pb-24 md:pb-10' : 'pb-10'}`}>
        <div className="max-w-7xl mx-auto px-4 flex flex-col items-center gap-3 text-center">
          <span className="font-serif font-bold text-lg text-black dark:text-white">{APP_NAME}</span>
          <div className="text-gray-500 dark:text-zinc-400 text-xs sm:text-sm font-mono uppercase tracking-widest">
            QUALITY COMES FIRST
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPolicyModalTab('privacy')}
              className="min-h-[44px] px-3 py-2 text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white underline-offset-4 hover:underline transition-colors"
            >
              Privacy Policy
            </button>
            <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setPolicyModalTab('refund')}
              className="min-h-[44px] px-3 py-2 text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white underline-offset-4 hover:underline transition-colors"
            >
              Refund &amp; Cancellation
            </button>
          </div>
        </div>
      </footer>

      <PolicyModal
        isOpen={policyModalTab !== null}
        activeTab={policyModalTab || 'privacy'}
        onTabChange={(tab) => setPolicyModalTab(tab)}
        onClose={() => setPolicyModalTab(null)}
      />
    </div>
  );
};