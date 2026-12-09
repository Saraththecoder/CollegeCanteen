import React, { useState, useEffect } from 'react';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from '../contexts/AuthContext';
import { createOrder, getTimeSlotStatuses } from '../services/firestoreService';
import { generateTimeSlots, formatTime, formatPrice } from '../utils/formatters';
import { getIstSlotId } from '../utils/istTime';
import { ROUTES, MAX_ORDERS_PER_SLOT } from '../constants';
import { TimeSlot } from '../types';
import { ArrowLeft, QrCode, AlertCircle, CreditCard, RefreshCw, Check, ChevronDown, ChevronUp, Zap } from 'lucide-react';
import { UPIPayment } from '../components/UPIPayment';
import { RazorpayPayment } from '../components/RazorpayPayment';
import { sanitizeInput } from '../utils/security';
import { soundService } from '../utils/sound';
import { SuccessScreen } from '../components/SuccessScreen';

export const Checkout: React.FC = () => {
  const { items, quantities, orderNote, setOrderNote, totalPrice, totalItems, clearCart } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  
  // Checkout State
  const [selectedSlot, setSelectedSlot] = useState<Date | null>(null);
  const [step, setStep] = useState<'slot' | 'payment'>('slot');
  const [paymentTab, setPaymentTab] = useState<'razorpay' | 'upi'>('razorpay');
  const [slotStatuses, setSlotStatuses] = useState<Record<string, TimeSlot>>({});
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [showMobileSummary, setShowMobileSummary] = useState(false);

  // Contact Details
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [customerMobile, setCustomerMobile] = useState(user?.phone || '');
  
  // Loading & Error State
  const [globalError, setGlobalError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{name?: string; mobile?: string; slot?: string}>({});
  
  // Animation State
  const [showSuccess, setShowSuccess] = useState(false);

  useEffect(() => {
    if (user?.phone && !customerMobile) {
      setCustomerMobile(user.phone);
    }
    if (user?.displayName && !customerName) {
      setCustomerName(user.displayName);
    }
  }, [user]);

  const loadSlotCapacities = async () => {
    setIsLoadingSlots(true);
    const map = await getTimeSlotStatuses();
    setSlotStatuses(map);
    setIsLoadingSlots(false);
  };

  useEffect(() => {
    loadSlotCapacities();
  }, []);

  // Note: user check is now handled by ProtectedRoute in App.tsx
  
  // Don't redirect home if we are showing the success animation, even if cart is empty (because clearCart runs before animation completes)
  if (items.length === 0 && !showSuccess) {
    // We can use a direct redirect here for empty cart as it's a logic check, not auth check
    navigate(ROUTES.HOME);
    return null;
  }

  const slots = generateTimeSlots();

  const handleProceedToPayment = async () => {
    const errors: {name?: string; mobile?: string; slot?: string} = {};
    let hasError = false;

    if (!customerName.trim()) {
      errors.name = "Name is required.";
      hasError = true;
    }

    if (!customerMobile.trim()) {
      errors.mobile = "Mobile number is required.";
      hasError = true;
    } else if (customerMobile.replace(/\D/g, '').length < 10) {
      errors.mobile = "Please enter a valid mobile number (min 10 digits).";
      hasError = true;
    }

    if (!selectedSlot) {
      errors.slot = "Please select a pickup time.";
      hasError = true;
    }

    setFieldErrors(errors);

    if (hasError) {
      soundService.playErrorBuzz();
      setGlobalError("Please correct the highlighted errors before proceeding.");
      return;
    }

    // Client-side Price Verification (Defense against stale cached prices)
    try {
      // Fetch live menu items to compare
      const { getMenuItems } = await import('../services/firestoreService');
      const liveMenu = await getMenuItems(true);
      
      const realTotal = items.reduce((sum, cartItem) => {
        const liveItem = liveMenu.find(m => m.id === cartItem.id);
        const price = liveItem ? liveItem.price : cartItem.price;
        return sum + (price * quantities[cartItem.id]);
      }, 0);

      if (Math.abs(realTotal - totalPrice) > 0.01) {
        setGlobalError("Prices have changed since you added items to your cart. Please refresh the page to see updated prices.");
        return;
      }
    } catch (e) {
      console.warn("Could not verify prices against live DB", e);
    }

    setGlobalError('');
    setStep('payment');
  };

  const handlePaymentSuccess = async (
    transactionId: string,
    paymentMethod: 'RAZORPAY' | 'UPI_QR' = 'UPI_QR',
    razorpayMeta?: { razorpayOrderId: string; razorpayPaymentId: string }
  ) => {
    if (!selectedSlot || !user) return;

    // Sanitize inputs before sending to DB
    const safeName = sanitizeInput(customerName);
    const safeMobile = sanitizeInput(customerMobile);
    const safeTxId = sanitizeInput(transactionId);
    const safeNote = orderNote.trim() ? sanitizeInput(orderNote.trim().slice(0, 200)) : '';

    try {
      const slotId = getIstSlotId(selectedSlot);
      const createdOrderId = await createOrder(
        user.uid,
        user.email,
        items,
        quantities,
        slotId,
        selectedSlot,
        safeTxId,
        safeName,
        safeMobile,
        paymentMethod,
        razorpayMeta,
        safeNote
      );

      try {
        sessionStorage.setItem('auto_open_receipt_order_id', createdOrderId);
      } catch {
        // Ignore storage errors in restricted environments
      }
      
      // Order created successfully - Trigger Animation
      setShowSuccess(true);
      
      // We clear the cart now, but we don't navigate yet. 
      // The component will stay mounted because of the `showSuccess` check above.
      clearCart();
    } catch (err: any) {
      console.error(err);
      if (err.message && err.message.includes("OUT_OF_STOCK")) {
        setGlobalError(err.message.replace("OUT_OF_STOCK: ", ""));
        setStep('slot');
      } else if (err.message && err.message.includes("SLOT_FULL")) {
        setGlobalError("The selected time slot just filled up. Please select another.");
        setStep('slot');
      } else {
        setGlobalError(err.message || "Failed to create order. Please try again.");
      }
      throw err; // Re-throw so child components can reset loading state
    }
  };

  const onAnimationComplete = () => {
    navigate(ROUTES.ORDERS);
  };

  const activeStepNumber = showSuccess ? 3 : step === 'payment' ? 2 : 1;
  const checkoutSteps = [
    { num: 1, label: 'Details & Slot' },
    { num: 2, label: 'Payment' },
    { num: 3, label: 'Print Slip' },
  ];

  const handlePickNextAvailableSlot = () => {
    const firstOpen = slots.find((slot) => {
      const slotId = getIstSlotId(slot);
      const slotInfo = slotStatuses[slotId] || slotStatuses[slot.toISOString()];
      const maxOrders = slotInfo?.maxOrders || MAX_ORDERS_PER_SLOT;
      const currentOrders = slotInfo?.currentOrders || 0;
      const remaining = Math.max(0, maxOrders - currentOrders);
      return !(slotInfo?.status === 'full' || slotInfo?.status === 'closed' || remaining <= 0);
    });
    if (firstOpen) {
      soundService.playTapPop();
      setSelectedSlot(firstOpen);
      if (fieldErrors.slot) setFieldErrors((prev) => ({ ...prev, slot: undefined }));
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-0 sm:px-4">
      <SuccessScreen 
        isVisible={showSuccess} 
        message="Order Placed" 
        subMessage="We are preparing your meal"
        onComplete={onAnimationComplete} 
      />

      {/* Collapsible Mobile Order Summary Strip (Hidden on Desktop) */}
      <div className="lg:hidden mb-4 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => {
            soundService.playSoftTick();
            setShowMobileSummary(!showMobileSummary);
          }}
          className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left"
        >
          <div className="min-w-0">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block">
              Order Summary · {totalItems} {totalItems === 1 ? 'item' : 'items'}
            </span>
            <span className="font-mono font-bold text-base text-black dark:text-white tabular-nums">
              {formatPrice(totalPrice)}
              {selectedSlot ? ` · ${formatTime(selectedSlot)}` : ''}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-300 shrink-0">
            {showMobileSummary ? 'Hide' : 'Details'}
            {showMobileSummary ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {showMobileSummary && (
          <div className="px-4 pb-4 pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5 bg-zinc-50 dark:bg-black">
            {items.map((item) => (
              <div key={item.id} className="flex justify-between items-baseline text-xs gap-2">
                <span className="text-black dark:text-zinc-200 truncate">
                  <span className="font-mono text-zinc-500 mr-1.5 tabular-nums">{quantities[item.id]}x</span>
                  {item.name}
                </span>
                <span className="font-mono text-zinc-700 dark:text-zinc-300 tabular-nums shrink-0">
                  {formatPrice(item.price * quantities[item.id])}
                </span>
              </div>
            ))}
            {orderNote.trim() && (
              <p className="text-[11px] font-mono text-zinc-500 pt-1 border-t border-dashed border-zinc-200 dark:border-zinc-800">
                Note: {orderNote}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-6 sm:mb-8 pb-4 sm:pb-5 border-b border-gray-200 dark:border-zinc-800">
        {step === 'slot' ? (
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="min-h-[44px] inline-flex items-center text-xs font-bold uppercase tracking-widest text-gray-500 hover:text-black dark:hover:text-white transition-colors self-start"
          >
            <ArrowLeft className="w-4 h-4 mr-2" /> Return to Menu
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              soundService.playTapPop();
              setStep('slot');
            }}
            className="min-h-[44px] inline-flex items-center text-xs font-bold uppercase tracking-widest text-gray-500 hover:text-black dark:hover:text-white transition-colors self-start"
          >
            <ArrowLeft className="w-4 h-4 mr-2" /> Edit Pickup Slot
          </button>
        )}

        {/* 3-Step Checkout Stepper */}
        <nav aria-label="Checkout progress" className="flex items-center flex-wrap gap-1.5 sm:gap-3">
          {checkoutSteps.map((item, idx) => {
            const isCompleted = activeStepNumber > item.num;
            const isActive = activeStepNumber === item.num;
            return (
              <React.Fragment key={item.num}>
                <div
                  aria-current={isActive ? 'step' : undefined}
                  className="flex items-center gap-1.5 sm:gap-2 shrink-0"
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono font-bold transition-colors ${
                      isCompleted
                        ? 'bg-emerald-600 dark:bg-emerald-400 text-white dark:text-black'
                        : isActive
                        ? 'bg-black dark:bg-white text-white dark:text-black ring-2 ring-offset-2 ring-black dark:ring-white dark:ring-offset-black'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-400 dark:text-zinc-500 border border-zinc-300 dark:border-zinc-700'
                    }`}
                  >
                    {isCompleted ? <Check className="w-3.5 h-3.5" /> : item.num}
                  </span>
                  <span
                    className={`text-[11px] sm:text-xs font-mono uppercase tracking-wider whitespace-nowrap ${
                      isActive
                        ? 'font-bold text-black dark:text-white'
                        : isCompleted
                        ? 'font-medium text-emerald-700 dark:text-emerald-300'
                        : 'text-zinc-400 dark:text-zinc-500 hidden sm:inline'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
                {idx < checkoutSteps.length - 1 && (
                  <div
                    className={`h-[1.5px] w-3 sm:w-8 transition-colors ${
                      activeStepNumber > item.num
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : 'bg-zinc-200 dark:bg-zinc-800'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-10 lg:gap-20 animate-fade-in relative">
        
        {/* LEFT COLUMN: Main Interaction Area */}
        <div className="lg:col-span-7 space-y-8 sm:space-y-12">
          {step === 'slot' ? (
            <>
              <div>
                <h2 className="text-2xl sm:text-3xl font-serif font-bold text-black dark:text-white mb-1.5 sm:mb-2">Checkout Details</h2>
                <p className="text-gray-500 text-sm">Review your details and schedule a pickup.</p>
              </div>
              
              <div className="space-y-8 sm:space-y-10">
                
                {/* Contact Section */}
                <div className="space-y-5 sm:space-y-6">
                  <h3 className="text-sm font-bold uppercase tracking-widest text-gray-500 border-b border-gray-200 dark:border-gray-800 pb-2">Contact Info</h3>
                  <div className="space-y-5">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-widest text-gray-400 mb-2">
                        NAME <span className="text-red-500">*</span>
                      </label>
                      <input 
                        type="text" 
                        value={customerName}
                        onChange={(e) => {
                          setCustomerName(e.target.value);
                          if (fieldErrors.name) setFieldErrors(prev => ({ ...prev, name: undefined }));
                        }}
                        className={`w-full bg-gray-50 dark:bg-black border p-3.5 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none transition-colors ${
                          fieldErrors.name 
                            ? 'border-red-500 focus:border-red-500' 
                            : 'border-gray-300 dark:border-gray-700 focus:border-black dark:focus:border-white'
                        }`}
                        placeholder="Enter your name"
                      />
                      {fieldErrors.name && (
                        <p className="text-red-500 text-xs mt-2 flex items-center font-medium">
                          <AlertCircle className="w-3 h-3 mr-1" /> {fieldErrors.name}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-widest text-gray-400 mb-2">
                        MOBILE NUMBER <span className="text-red-500">*</span>
                      </label>
                      <input 
                        type="tel" 
                        inputMode="numeric"
                        value={customerMobile}
                        onChange={(e) => {
                          setCustomerMobile(e.target.value);
                          if (fieldErrors.mobile) setFieldErrors(prev => ({ ...prev, mobile: undefined }));
                        }}
                        className={`w-full bg-gray-50 dark:bg-black border p-3.5 sm:p-4 text-base sm:text-sm text-black dark:text-white outline-none transition-colors ${
                          fieldErrors.mobile 
                            ? 'border-red-500 focus:border-red-500' 
                            : 'border-gray-300 dark:border-gray-700 focus:border-black dark:focus:border-white'
                        }`}
                        placeholder="e.g. 9876543210"
                      />
                      <p className="text-[11px] text-gray-500 mt-1">Used for pickup coordination and saved for faster future checkouts.</p>
                      {fieldErrors.mobile && (
                        <p className="text-red-500 text-xs mt-2 flex items-center font-medium">
                          <AlertCircle className="w-3 h-3 mr-1" /> {fieldErrors.mobile}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="checkout-kitchen-note" className="block text-xs font-bold uppercase tracking-widest text-gray-400 mb-2">
                        Kitchen / Parcel Note (Optional)
                      </label>
                      <textarea
                        id="checkout-kitchen-note"
                        rows={2}
                        maxLength={200}
                        value={orderNote}
                        onChange={(e) => setOrderNote(e.target.value)}
                        placeholder="e.g., Make it parcel, less spicy, extra chutney..."
                        className="w-full bg-gray-50 dark:bg-black border border-gray-300 dark:border-gray-700 focus:border-black dark:focus:border-white p-3 text-base sm:text-sm text-black dark:text-white outline-none transition-colors resize-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Slot Section */}
                 <div className="space-y-4 sm:space-y-6">
                   <div className="flex flex-wrap justify-between items-center gap-2 border-b border-gray-200 dark:border-gray-800 pb-2">
                     <h3 className="text-sm font-bold uppercase tracking-widest text-gray-500">
                       Pickup Time <span className="text-red-500">*</span>
                     </h3>
                     <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                       {fieldErrors.slot && (
                         <span className="text-red-500 text-xs flex items-center font-medium">
                           <AlertCircle className="w-3 h-3 mr-1" /> {fieldErrors.slot}
                         </span>
                       )}
                       <button
                         type="button"
                         onClick={handlePickNextAvailableSlot}
                         className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider bg-zinc-100 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-black dark:text-white hover:border-black dark:hover:border-white transition-colors rounded-sm"
                       >
                         <Zap className="w-3 h-3 text-amber-500" /> Next Open
                       </button>
                       <button
                         type="button"
                         onClick={loadSlotCapacities}
                         disabled={isLoadingSlots}
                         className="min-h-[36px] inline-flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-zinc-500 hover:text-black dark:text-zinc-400 dark:hover:text-white transition-colors px-1.5"
                       >
                         <RefreshCw className={`w-3 h-3 ${isLoadingSlots ? 'animate-spin' : ''}`} /> Refresh
                       </button>
                     </div>
                   </div>
                   <div className={`grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 gap-2 sm:gap-3 p-1 transition-colors rounded-sm ${fieldErrors.slot ? 'bg-red-50 dark:bg-red-900/10 border border-dashed border-red-500/50' : ''}`}>
                     {slots.map((slot) => {
                       const slotIso = slot.toISOString();
                       const slotId = getIstSlotId(slot);
                       const slotInfo = slotStatuses[slotId] || slotStatuses[slotIso];
                       const maxOrders = slotInfo?.maxOrders || MAX_ORDERS_PER_SLOT;
                       const currentOrders = slotInfo?.currentOrders || 0;
                       const remaining = Math.max(0, maxOrders - currentOrders);
                       const isFull = slotInfo?.status === 'full' || slotInfo?.status === 'closed' || remaining <= 0;
                       const isSelected = selectedSlot ? getIstSlotId(selectedSlot) === slotId : false;

                       return (
                         <button
                           key={slotId}
                           type="button"
                           disabled={isFull}
                           onClick={() => {
                             soundService.playTapPop();
                             setSelectedSlot(slot);
                             if (fieldErrors.slot) setFieldErrors(prev => ({ ...prev, slot: undefined }));
                           }}
                           className={`min-h-[58px] px-2 py-3 text-sm font-mono transition-all active:scale-[0.98] border flex flex-col items-center justify-center gap-1 ${
                             isFull
                               ? 'bg-zinc-100 dark:bg-zinc-900/60 border-zinc-200 dark:border-zinc-800 text-zinc-400 dark:text-zinc-600 cursor-not-allowed line-through'
                               : isSelected
                               ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white shadow-md'
                               : 'bg-white dark:bg-black border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300 hover:border-black dark:hover:border-white hover:text-black dark:hover:text-white'
                           }`}
                         >
                           <span className="tabular-nums font-semibold">{formatTime(slot)}</span>
                           {isFull ? (
                             <span className="text-[10px] uppercase tracking-wider text-red-500 no-underline">Full</span>
                           ) : remaining <= 5 ? (
                             <span className={`text-[10px] uppercase tracking-wider tabular-nums ${isSelected ? 'text-amber-300 dark:text-amber-700' : 'text-amber-700 dark:text-amber-400'}`}>
                               {remaining} left
                             </span>
                           ) : (
                             <span className={`text-[10px] uppercase tracking-wider ${isSelected ? 'text-emerald-300 dark:text-emerald-700' : 'text-emerald-700 dark:text-emerald-400'}`}>
                               Open
                             </span>
                           )}
                         </button>
                       );
                     })}
                   </div>
                 </div>
                 
                 {globalError && (
                   <div className="text-red-600 dark:text-red-400 text-sm border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-900/20 p-4 flex items-start">
                     <AlertCircle className="w-5 h-5 mr-2 flex-shrink-0" />
                     {globalError}
                   </div>
                 )}
              </div>
            </>
          ) : (
            <>
              <div className="mb-4 sm:mb-6">
                 <h2 className="text-2xl sm:text-3xl font-serif font-bold text-black dark:text-white">Payment</h2>
                 <p className="text-gray-500 mt-1.5 text-sm">Pay securely via Razorpay or scan the canteen UPI QR code.</p>
              </div>

              {/* Payment Method Selector */}
              <div className="grid grid-cols-2 border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950 p-1 mb-5 sm:mb-6">
                <button
                  type="button"
                  onClick={() => {
                    soundService.playTapPop();
                    setPaymentTab('razorpay');
                  }}
                  className={`min-h-[44px] py-2.5 px-2 sm:px-4 text-[11px] sm:text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 sm:gap-2 transition-all whitespace-nowrap ${
                    paymentTab === 'razorpay'
                      ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                      : 'text-gray-500 hover:text-black dark:hover:text-white'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5 shrink-0" /> Razorpay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundService.playTapPop();
                    setPaymentTab('upi');
                  }}
                  className={`min-h-[44px] py-2.5 px-2 sm:px-4 text-[11px] sm:text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 sm:gap-2 transition-all whitespace-nowrap ${
                    paymentTab === 'upi'
                      ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                      : 'text-gray-500 hover:text-black dark:hover:text-white'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" /> Direct UPI QR
                </button>
              </div>

              {paymentTab === 'razorpay' ? (
                <RazorpayPayment
                  amount={totalPrice}
                  items={items}
                  quantities={quantities}
                  customerName={customerName}
                  customerEmail={user?.email || ''}
                  customerMobile={customerMobile}
                  onSuccess={handlePaymentSuccess}
                  onCancel={() => setStep('slot')}
                  onSwitchToManualUpi={() => setPaymentTab('upi')}
                />
              ) : (
                <UPIPayment 
                  amount={totalPrice} 
                  onSuccess={(txId) => handlePaymentSuccess(txId, 'UPI_QR')}
                  onCancel={() => setStep('slot')}
                />
              )}
            </>
          )}
        </div>

        {/* RIGHT COLUMN: Order Summary (Desktop Only; mobile uses collapsible top summary) */}
        <div className="hidden lg:block lg:col-span-5 relative">
          <div className="lg:sticky lg:top-24 bg-white dark:bg-black p-8 border border-gray-200 dark:border-white shadow-xl dark:shadow-none transition-colors duration-300">
            <h3 className="text-xl font-serif font-bold text-black dark:text-white mb-6 border-b border-gray-200 dark:border-white pb-4">Order Summary</h3>
            <ul className="space-y-4 mb-8">
              {items.map(item => (
                <li key={item.id} className="flex justify-between text-sm items-start">
                  <span className="text-black dark:text-white font-medium">
                    <span className="text-gray-500 mr-2 font-mono text-xs border border-gray-200 dark:border-gray-800 px-1.5 py-0.5 rounded">{quantities[item.id]}x</span> 
                    {item.name}
                  </span>
                  <span className="font-mono text-gray-500 dark:text-gray-400">{formatPrice(item.price * quantities[item.id])}</span>
                </li>
              ))}
            </ul>
            
            {orderNote.trim() && (
              <div className="mb-6 p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300">
                <span className="font-mono uppercase text-[10px] text-zinc-500 block mb-0.5">Kitchen Note</span>
                <p className="break-words">{orderNote}</p>
              </div>
            )}

            <div className="flex justify-between items-center border-t border-dashed border-gray-300 dark:border-gray-700 pt-6 mb-8">
              <span className="font-bold text-black dark:text-white uppercase tracking-widest text-sm">Total Amount</span>
              <span className="font-bold font-mono text-2xl text-black dark:text-white tabular-nums">{formatPrice(totalPrice)}</span>
            </div>

            {step === 'slot' && (
              <>
                <button
                  type="button"
                  onClick={handleProceedToPayment}
                  className="hidden lg:flex w-full justify-center items-center px-6 py-5 bg-black dark:bg-white text-white dark:text-black text-sm font-bold uppercase tracking-widest hover:bg-gray-800 dark:hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed transition-all group"
                >
                    <>
                      Proceed to Payment <QrCode className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
                    </>
                </button>
              </>
            )}
            
            {step === 'slot' && !selectedSlot && (
              <p className="hidden lg:block text-xs text-center text-gray-500 mt-4 uppercase tracking-wide">Please select a pickup time</p>
            )}
            
            {selectedSlot && (
              <div className="mt-6 flex items-center justify-center text-xs text-gray-500 uppercase tracking-widest bg-gray-100 dark:bg-zinc-900 py-3 rounded-sm">
                 Pickup at <span className="text-black dark:text-white font-bold ml-2">{formatTime(selectedSlot)}</span>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Sticky Mobile Bottom Checkout Action Bar */}
      {step === 'slot' && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-t border-zinc-200 dark:border-zinc-800 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.12)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block truncate">
              {selectedSlot ? `Slot: ${formatTime(selectedSlot)}` : 'Select pickup slot'}
            </span>
            <span className="font-serif font-bold text-lg text-black dark:text-white tabular-nums">
              {formatPrice(totalPrice)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              soundService.playTapPop();
              handleProceedToPayment();
            }}
            className="min-h-[48px] px-5 py-3 bg-black dark:bg-white text-white dark:text-black text-xs font-bold uppercase tracking-widest inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 active:scale-[0.98] transition-transform"
          >
            Pay &amp; Confirm <QrCode className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};