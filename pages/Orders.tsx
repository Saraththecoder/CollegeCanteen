import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import {
  getUserOrders,
  getOrderById,
  subscribeToOrder,
  cancelUserOrder,
  getMenuItems,
  submitOrderFeedback,
} from '../services/firestoreService';
import { Timestamp } from 'firebase/firestore';
import { Order, OrderStatus, MenuItem } from '../types';
import { formatPrice, formatDate, formatTime } from '../utils/formatters';
import { soundService } from '../utils/sound';
import {
  Loader2,
  Package,
  Clock,
  CheckCircle,
  Utensils,
  Check,
  XCircle,
  Bell,
  BellRing,
  X,
  AlertCircle,
  RotateCcw,
  Star,
  Flame,
  Sun,
  Printer,
} from 'lucide-react';
import { OrderReceiptModal } from '../components/OrderReceiptModal';

const StatusBadge: React.FC<{ status: OrderStatus }> = ({ status }) => {
  const configs = {
    [OrderStatus.PENDING]: {
      style: 'border border-dashed border-gray-400 dark:border-zinc-600 bg-gray-100 dark:bg-zinc-900 text-gray-700 dark:text-zinc-300',
      label: 'Pending Approval',
      icon: <Clock className="w-3 h-3 mr-2 shrink-0" />
    },
    [OrderStatus.CONFIRMED]: {
      style: 'border border-black dark:border-white bg-black dark:bg-white text-white dark:text-black',
      label: 'Accepted',
      icon: <CheckCircle className="w-3 h-3 mr-2 shrink-0" />
    },
    [OrderStatus.PREPARING]: {
      style: 'border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200',
      label: 'Preparing',
      icon: <Loader2 className="w-3 h-3 mr-2 animate-spin shrink-0" />
    },
    [OrderStatus.READY]: {
      style: 'border border-emerald-700 dark:border-emerald-400 bg-emerald-700 dark:bg-emerald-500 text-white dark:text-black shadow-sm',
      label: 'Ready for Pickup',
      icon: <Utensils className="w-3 h-3 mr-2 shrink-0" />
    },
    [OrderStatus.COMPLETED]: {
      style: 'bg-gray-100 dark:bg-zinc-900 text-gray-700 dark:text-zinc-300 border border-gray-300 dark:border-zinc-700',
      label: 'Completed',
      icon: <Check className="w-3 h-3 mr-2 shrink-0" />
    },
    [OrderStatus.CANCELLED]: {
      style: 'text-red-700 dark:text-red-300 border border-dashed border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40',
      label: 'Cancelled',
      icon: <XCircle className="w-3 h-3 mr-2 shrink-0" />
    },
  };

  const config = configs[status];

  return (
    <span className={`inline-flex items-center px-3 py-1.5 text-xs font-bold uppercase tracking-widest transition-colors duration-300 rounded-sm whitespace-nowrap ${config.style}`}>
      {config.icon}
      {config.label}
    </span>
  );
};

const PIPELINE_STAGES = [
  { status: OrderStatus.PENDING, label: 'Placed', Icon: Clock },
  { status: OrderStatus.CONFIRMED, label: 'Accepted', Icon: CheckCircle },
  { status: OrderStatus.PREPARING, label: 'Preparing', Icon: Flame },
  { status: OrderStatus.READY, label: 'Ready', Icon: Utensils },
] as const;

const KitchenPipelineTracker: React.FC<{ status: OrderStatus }> = ({ status }) => {
  const stageIndex = PIPELINE_STAGES.findIndex((s) => s.status === status);
  if (stageIndex === -1) return null;

  const progressPct = (stageIndex / (PIPELINE_STAGES.length - 1)) * 100;
  const isReady = status === OrderStatus.READY;

  return (
    <div className="mt-6 pt-5 border-t border-gray-200 dark:border-zinc-800" aria-label="Live kitchen progress">
      <div className="relative">
        {/* Background track */}
        <div
          className="absolute top-4 left-[12.5%] right-[12.5%] h-0.5 bg-zinc-200 dark:bg-zinc-800"
          aria-hidden="true"
        />
        {/* Active fill */}
        <div
          className="absolute top-4 left-[12.5%] h-0.5 transition-all duration-700 ease-out"
          style={{
            width: `${progressPct * 0.75}%`,
            backgroundColor: isReady ? '#059669' : 'currentColor',
          }}
          aria-hidden="true"
        />

        <div className="relative grid grid-cols-4 gap-1">
          {PIPELINE_STAGES.map(({ status: stageStatus, label, Icon }, idx) => {
            const isCompleted = idx < stageIndex;
            const isCurrent = idx === stageIndex;
            const isPreparingActive = isCurrent && stageStatus === OrderStatus.PREPARING;
            const isReadyActive = isCurrent && stageStatus === OrderStatus.READY;

            return (
              <div key={stageStatus} className="flex flex-col items-center text-center gap-1.5">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center border transition-all duration-300 ${
                    isReadyActive
                      ? 'bg-emerald-600 dark:bg-emerald-400 border-emerald-600 dark:border-emerald-400 text-white dark:text-black ring-4 ring-emerald-500/20'
                      : isCurrent
                      ? 'bg-black dark:bg-white border-black dark:border-white text-white dark:text-black ring-4 ring-black/10 dark:ring-white/15'
                      : isCompleted
                      ? 'bg-zinc-900 dark:bg-zinc-100 border-zinc-900 dark:border-zinc-100 text-white dark:text-black'
                      : 'bg-white dark:bg-zinc-950 border-zinc-300 dark:border-zinc-700 text-zinc-400 dark:text-zinc-600'
                  }`}
                >
                  {isCompleted ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Icon className={`w-3.5 h-3.5 ${isPreparingActive ? 'animate-pulse text-amber-300 dark:text-amber-700' : ''}`} />
                  )}
                </div>
                <span
                  className={`text-[10px] sm:text-[11px] font-mono uppercase tracking-wider leading-tight ${
                    isReadyActive
                      ? 'font-bold text-emerald-700 dark:text-emerald-300'
                      : isCurrent
                      ? 'font-bold text-black dark:text-white'
                      : isCompleted
                      ? 'font-medium text-zinc-700 dark:text-zinc-300'
                      : 'text-zinc-400 dark:text-zinc-600'
                  }`}
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

const getPickupCountdownLabel = (
  scheduledTime: Timestamp | Date | number | { seconds?: number; toDate?: () => Date },
  nowMs: number,
  isReady: boolean
): string => {
  let targetMs = NaN;
  if (scheduledTime instanceof Timestamp) {
    targetMs = scheduledTime.toDate().getTime();
  } else if (scheduledTime instanceof Date) {
    targetMs = scheduledTime.getTime();
  } else if (typeof scheduledTime === 'number') {
    targetMs = scheduledTime;
  } else if (scheduledTime && typeof scheduledTime.toDate === 'function') {
    targetMs = scheduledTime.toDate().getTime();
  } else if (scheduledTime && typeof scheduledTime.seconds === 'number') {
    targetMs = scheduledTime.seconds * 1000;
  }

  if (Number.isNaN(targetMs)) return 'Scheduled slot';
  const diffMin = Math.round((targetMs - nowMs) / 60000);

  if (isReady && diffMin <= 5) {
    return 'Ready at pickup counter';
  }
  if (diffMin > 60) {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    return mins > 0 ? `Pickup window in ${hrs}h ${mins}m` : `Pickup window in ${hrs}h`;
  }
  if (diffMin >= 1) {
    return `Pickup window in ${diffMin}m`;
  }
  if (diffMin >= -15) {
    return 'Pickup window active';
  }
  return isReady ? 'Ready at pickup counter' : 'In kitchen queue';
};

interface StatusAlertBanner {
  id: string;
  token: string | number;
  status: OrderStatus;
  message: string;
  pickupCode?: string;
}

export const Orders: React.FC = () => {
  const { user } = useAuth();
  const { reorderItems, setOrderNote } = useCart();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedReceiptOrder, setSelectedReceiptOrder] = useState<Order | null>(null);

  // Live Pickup Alert & Notification State
  const prevStatusesRef = useRef<Record<string, OrderStatus>>({});
  const [statusAlert, setStatusAlert] = useState<StatusAlertBanner | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'unsupported';
  });

  // Customer Self-Cancellation & Reorder State
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [reorderingOrderId, setReorderingOrderId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // Post-Pickup Rating State
  const [ratingOrderId, setRatingOrderId] = useState<string | null>(null);
  const [draftRating, setDraftRating] = useState<number>(5);
  const [draftFeedback, setDraftFeedback] = useState<string>('');
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);

  // Counter Pickup Pass High-Contrast Boost + Live Countdown Tick
  const [highContrastPassId, setHighContrastPassId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const fetchOrders = async () => {
    if (!user) return;
    setLoading(true);
    let fetchedOrders = await getUserOrders(user.uid);

    try {
      const autoOpenOrderId = sessionStorage.getItem('auto_open_receipt_order_id');
      if (autoOpenOrderId) {
        sessionStorage.removeItem('auto_open_receipt_order_id');
        let targetOrder = fetchedOrders.find((o) => o.id === autoOpenOrderId) || null;
        if (!targetOrder) {
          targetOrder = await getOrderById(autoOpenOrderId);
          if (targetOrder) {
            fetchedOrders = [targetOrder, ...fetchedOrders];
          }
        }
        if (targetOrder) {
          setSelectedReceiptOrder(targetOrder);
        }
      }
    } catch {
      // Ignore sessionStorage errors
    }

    const statusMap: Record<string, OrderStatus> = {};
    for (const o of fetchedOrders) {
      statusMap[o.id] = o.status;
    }
    prevStatusesRef.current = statusMap;
    setOrders(fetchedOrders);
    setLoading(false);
  };

  useEffect(() => {
    fetchOrders();
  }, [user]);

  useEffect(() => {
    if (orders.length === 0) return;

    const active = orders.filter(o =>
      [OrderStatus.PENDING, OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY].includes(o.status)
    );

    const unsubscribes = active.map(o => {
      return subscribeToOrder(o.id, (updatedOrder) => {
        if (!updatedOrder) return;

        const prevStatus = prevStatusesRef.current[updatedOrder.id];
        prevStatusesRef.current[updatedOrder.id] = updatedOrder.status;

        if (prevStatus && prevStatus !== updatedOrder.status) {
          const token = updatedOrder.orderToken || updatedOrder.id.slice(0, 4);

          if (updatedOrder.status === OrderStatus.READY) {
            soundService.playSuccessTone();
            setStatusAlert({
              id: updatedOrder.id,
              token,
              status: OrderStatus.READY,
              pickupCode: updatedOrder.pickupCode,
              message: `Order Token #${token} is Ready for Pickup! Show OTP ${updatedOrder.pickupCode || ''} at the counter.`,
            });

            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              try {
                new Notification('AITS Canteen — Order Ready!', {
                  body: `Token #${token} is ready at the counter. Pickup OTP: ${updatedOrder.pickupCode || 'Check Orders'}`,
                });
              } catch {
                // Ignore Notification errors on restricted webviews
              }
            }
          } else if (updatedOrder.status === OrderStatus.CONFIRMED) {
            setStatusAlert({
              id: updatedOrder.id,
              token,
              status: OrderStatus.CONFIRMED,
              message: `Order Token #${token} has been accepted by the kitchen.`,
            });
          } else if (updatedOrder.status === OrderStatus.PREPARING) {
            setStatusAlert({
              id: updatedOrder.id,
              token,
              status: OrderStatus.PREPARING,
              message: `Your meal (Token #${token}) is now being prepared.`,
            });
          } else if (updatedOrder.status === OrderStatus.CANCELLED) {
            setStatusAlert({
              id: updatedOrder.id,
              token,
              status: OrderStatus.CANCELLED,
              message: `Order Token #${token} was cancelled${updatedOrder.cancellationReason ? `: ${updatedOrder.cancellationReason}` : '.'}`,
            });
          }
        }

        setOrders(prev => prev.map(p => (p.id === updatedOrder.id ? updatedOrder : p)));
      });
    });

    return () => {
      unsubscribes.forEach(unsub => unsub());
    };
  }, [orders.length]);

  const handleEnablePickupAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      if (permission === 'granted') {
        soundService.playSuccessTone();
      }
    } catch {
      // Ignore permission prompt errors
    }
  };

  const handleCustomerCancel = async (order: Order) => {
    setCancellingOrderId(order.id);
    setActionFeedback(null);
    try {
      const result = await cancelUserOrder(order.id);
      setOrders(prev =>
        prev.map(o =>
          o.id === order.id
            ? {
                ...o,
                status: OrderStatus.CANCELLED,
                cancellationReason: 'Cancelled by customer before preparation',
                refundStatus: result.refundStatus,
              }
            : o
        )
      );
      setConfirmCancelOrderId(null);
      setActionFeedback({
        type: 'success',
        message:
          result.refundStatus === 'PENDING'
            ? `Order #${order.orderToken || order.id.slice(0, 4)} cancelled. Refund initiated to your original payment method.`
            : `Order #${order.orderToken || order.id.slice(0, 4)} cancelled.`,
      });
    } catch (err: any) {
      setActionFeedback({
        type: 'error',
        message: err.message || 'Unable to cancel this order.',
      });
    } finally {
      setCancellingOrderId(null);
    }
  };

  const handleReorder = async (order: Order) => {
    setReorderingOrderId(order.id);
    setActionFeedback(null);
    try {
      const liveMenu = await getMenuItems(true);
      const itemsToLoad: MenuItem[] = [];
      const nextQuantities: Record<string, number> = {};
      const skippedNames: string[] = [];

      for (const orderItem of order.items) {
        const live = liveMenu.find(
          (m) =>
            m.id === orderItem.menuItemId ||
            m.name.trim().toLowerCase() === orderItem.name.trim().toLowerCase()
        );
        if (!live || !live.isAvailable) {
          skippedNames.push(orderItem.name);
          continue;
        }
        const maxAvailable =
          typeof live.stockCount === 'number' ? Math.min(live.stockCount, 50) : 50;
        const desiredQty = Math.min(orderItem.quantity, maxAvailable);
        if (desiredQty <= 0) {
          skippedNames.push(orderItem.name);
          continue;
        }
        itemsToLoad.push(live);
        nextQuantities[live.id] = desiredQty;
      }

      if (itemsToLoad.length === 0) {
        setActionFeedback({
          type: 'error',
          message: 'None of the dishes from this order are currently available.',
        });
        return;
      }

      if (order.cookingNote) {
        setOrderNote(order.cookingNote);
      }

      reorderItems(itemsToLoad, nextQuantities);

      if (skippedNames.length > 0) {
        setActionFeedback({
          type: 'success',
          message: `Added available items to cart. Sold out right now: ${skippedNames.join(', ')}.`,
        });
      }
    } catch {
      setActionFeedback({
        type: 'error',
        message: 'Could not reload menu availability for reorder. Please try again.',
      });
    } finally {
      setReorderingOrderId(null);
    }
  };

  const handleSubmitFeedback = async (orderId: string) => {
    setIsSubmittingRating(true);
    setActionFeedback(null);
    try {
      await submitOrderFeedback(orderId, draftRating, draftFeedback);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                rating: draftRating,
                ...(draftFeedback.trim() ? { feedbackNote: draftFeedback.trim() } : {}),
              }
            : o
        )
      );
      setRatingOrderId(null);
      setDraftFeedback('');
      setActionFeedback({
        type: 'success',
        message: 'Thank you for rating your meal!',
      });
    } catch {
      setActionFeedback({
        type: 'error',
        message: 'Unable to save rating right now. Please try again.',
      });
    } finally {
      setIsSubmittingRating(false);
    }
  };

  if (loading) return <div className="flex justify-center py-32"><Loader2 className="animate-spin w-6 h-6 text-black dark:text-white" /></div>;

  const activeOrders = orders.filter(o => [OrderStatus.PENDING, OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY].includes(o.status));
  const pastOrders = orders.filter(o => [OrderStatus.COMPLETED, OrderStatus.CANCELLED].includes(o.status));

  return (
    <div className="max-w-4xl mx-auto space-y-8 sm:space-y-14">
      <div className={selectedReceiptOrder ? 'space-y-8 sm:space-y-14 print:hidden' : 'space-y-8 sm:space-y-14'}>
        {/* LIVE STATUS CHANGE TOAST BANNER */}
        {statusAlert && (
          <div
            role="status"
            aria-live="polite"
            className={`p-3.5 sm:p-4 border flex items-center justify-between gap-3 sm:gap-4 animate-fade-in shadow-md ${
              statusAlert.status === OrderStatus.READY
                ? 'bg-emerald-700 dark:bg-emerald-500 text-white dark:text-black border-emerald-800 dark:border-emerald-400'
                : statusAlert.status === OrderStatus.CANCELLED
                ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-200 border-red-300 dark:border-red-800'
                : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-black border-zinc-800 dark:border-zinc-200'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <BellRing className="w-5 h-5 shrink-0 mt-0.5 sm:mt-0" />
              <p className="text-xs sm:text-sm font-bold tracking-wide min-w-0 break-words">{statusAlert.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setStatusAlert(null)}
              aria-label="Dismiss notification"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 hover:opacity-75"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ACTION FEEDBACK BANNER */}
        {actionFeedback && (
          <div
            className={`p-3.5 sm:p-4 border flex items-center justify-between gap-3 sm:gap-4 text-xs sm:text-sm ${
              actionFeedback.type === 'error'
                ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-300 dark:border-red-800'
                : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border-zinc-300 dark:border-zinc-700'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
              <span className="min-w-0 break-words">{actionFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              aria-label="Dismiss alert"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ACTIVE ORDERS SECTION */}
        {activeOrders.length > 0 && (
          <div className="space-y-6 sm:space-y-8 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 border-b border-black dark:border-white pb-4">
              <h2 className="text-2xl sm:text-3xl font-serif font-bold text-black dark:text-white flex items-center">
                Live Kitchen Status
              </h2>
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                {notificationPermission === 'default' && (
                  <button
                    type="button"
                    onClick={handleEnablePickupAlerts}
                    className="min-h-[44px] inline-flex items-center gap-2 px-3 sm:px-3.5 py-2 text-xs font-mono uppercase tracking-wider border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-black text-black dark:text-white hover:border-black dark:hover:border-white transition-colors rounded-sm whitespace-nowrap shrink-0"
                  >
                    <Bell className="w-3.5 h-3.5 shrink-0" /> Enable Pickup Alerts
                  </button>
                )}
                <span className="text-xs sm:text-sm font-mono text-gray-600 dark:text-zinc-400 whitespace-nowrap shrink-0 tabular-nums">
                  {activeOrders.length} ACTIVE
                </span>
              </div>
            </div>

            <div className="grid gap-6 sm:gap-8">
              {activeOrders.map(order => {
                const isReady = order.status === OrderStatus.READY;
                const isPending = order.status === OrderStatus.PENDING;
                const isConfirmingCancel = confirmCancelOrderId === order.id;
                const isCancellingThis = cancellingOrderId === order.id;
                const isPassBoosted = highContrastPassId === order.id;
                const countdownLabel = getPickupCountdownLabel(order.scheduledTime, nowMs, isReady);

                return (
                <div
                  key={order.id}
                  className={`relative p-4 sm:p-6 md:p-8 transition-colors duration-300 animate-fade-in ${
                    isReady
                      ? 'bg-white dark:bg-zinc-950 text-black dark:text-white shadow-xl border-2 border-emerald-700 dark:border-emerald-400'
                      : 'bg-white dark:bg-black text-black dark:text-white border border-gray-200 dark:border-zinc-700'
                  }`}
                >
                  {/* Header */}
                  <div className="flex flex-col md:flex-row justify-between md:items-start gap-4 mb-6">
                    <div>
                      <div className="flex flex-wrap items-center gap-3 mb-2">
                         <StatusBadge status={order.status} />
                         <span className="font-mono text-xs text-gray-500 dark:text-zinc-400 tabular-nums">#{order.id.slice(0, 6)}</span>
                      </div>
                      <div className="text-3xl sm:text-4xl font-serif font-bold mt-2 tabular-nums text-black dark:text-white">
                        {formatTime(order.scheduledTime)}
                      </div>
                      <p className={`text-xs sm:text-sm font-mono uppercase tracking-widest mt-1 tabular-nums ${
                        isReady
                          ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                          : 'text-gray-600 dark:text-zinc-400'
                      }`}>
                        {countdownLabel}
                      </p>
                    </div>

                    <div className="text-left md:text-right">
                      <p className="text-2xl font-mono font-medium tabular-nums text-black dark:text-white">
                        {formatPrice(order.totalAmount)}
                      </p>
                      <p className="text-xs uppercase tracking-widest tabular-nums text-gray-500 dark:text-zinc-400">
                        {order.items.length} Items
                      </p>
                    </div>
                  </div>

                  {/* Items */}
                  <div className="border-t pt-5 sm:pt-6 border-gray-200 dark:border-zinc-800">
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
                      {order.items.map((item, idx) => (
                        <li key={idx} className="flex justify-between text-sm items-center py-1 text-black dark:text-zinc-200">
                          <span className="font-medium break-words">
                            <span className="font-mono mr-3 text-gray-500 dark:text-zinc-400 tabular-nums">
                              {item.quantity}x
                            </span>
                            {item.name}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {order.cookingNote && (
                      <p className="mt-3 text-xs font-mono text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 border border-zinc-200 dark:border-zinc-800">
                        Note: {order.cookingNote}
                      </p>
                    )}
                  </div>

                  {/* Counter Pickup Verification Code & Token Badge (Upgraded to Interactive Pickup Pass when READY) */}
                  {isReady ? (
                    <div
                      className={`mt-6 p-4 sm:p-5 rounded-lg border-2 transition-all duration-300 ${
                        isPassBoosted
                          ? 'bg-white text-black border-black shadow-[0_0_40px_rgba(255,255,255,0.55)]'
                          : 'bg-emerald-50/80 dark:bg-emerald-950/40 text-black dark:text-white border-emerald-600 dark:border-emerald-400'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-current/15">
                        <div className="flex items-center gap-2">
                          <Utensils className={`w-4 h-4 shrink-0 ${isPassBoosted ? 'text-black' : 'text-emerald-700 dark:text-emerald-300'}`} />
                          <span className="text-[11px] font-mono font-bold uppercase tracking-[0.18em]">
                            {isPassBoosted ? 'MAX CONTRAST COUNTER PASS' : 'COUNTER PICKUP PASS'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundService.playTapPop();
                            setHighContrastPassId(isPassBoosted ? null : order.id);
                          }}
                          className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono font-bold uppercase tracking-wider rounded border transition-colors ${
                            isPassBoosted
                              ? 'bg-black text-white border-black'
                              : 'bg-white dark:bg-zinc-900 text-black dark:text-white border-emerald-700/40 dark:border-emerald-400/50 hover:border-black dark:hover:border-white'
                          }`}
                        >
                          <Sun className="w-3.5 h-3.5" />
                          {isPassBoosted ? 'Normal Mode' : 'Boost Brightness'}
                        </button>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center justify-around sm:justify-start gap-4 sm:gap-8">
                          <div className="min-w-0">
                            <span className={`text-[10px] uppercase font-mono tracking-widest block ${isPassBoosted ? 'text-zinc-600' : 'text-zinc-600 dark:text-zinc-400'}`}>
                              Kitchen Token
                            </span>
                            <span className="text-2xl sm:text-4xl font-serif font-black tabular-nums">
                              #{order.orderToken || order.id.slice(0, 4)}
                            </span>
                          </div>
                          <div className={`border-l pl-4 sm:pl-8 min-w-0 ${isPassBoosted ? 'border-zinc-300' : 'border-emerald-700/25 dark:border-emerald-400/30'}`}>
                            <span className={`text-[10px] uppercase font-mono tracking-widest block ${isPassBoosted ? 'text-zinc-600' : 'text-zinc-600 dark:text-zinc-400'}`}>
                              Show Pickup OTP
                            </span>
                            <span className="text-2xl sm:text-4xl font-mono font-black tracking-[0.14em] sm:tracking-[0.22em] tabular-nums">
                              {order.pickupCode || '----'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            soundService.playSwipeSnap();
                            setSelectedReceiptOrder(order);
                          }}
                          className={`w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 text-xs font-mono font-bold uppercase tracking-wider px-4 py-2.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
                            isPassBoosted
                              ? 'bg-black text-white border-black hover:bg-zinc-800'
                              : 'bg-emerald-700 dark:bg-emerald-500 text-white dark:text-black border-emerald-700 dark:border-emerald-400 hover:opacity-90'
                          }`}
                        >
                          <Printer className="w-4 h-4" /> Open Slip
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-6 pt-4 border-t border-gray-200 dark:border-zinc-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-zinc-50 dark:bg-zinc-900 p-4 rounded-lg border border-zinc-200 dark:border-zinc-800">
                      <div className="flex items-center justify-around sm:justify-start gap-4 sm:gap-6">
                        <div>
                          <span className="text-[10px] uppercase font-mono tracking-widest text-zinc-500 dark:text-zinc-400 block">
                            Kitchen Token
                          </span>
                          <span className="text-xl font-serif font-black text-black dark:text-white tabular-nums">
                            #{order.orderToken || order.id.slice(0, 4)}
                          </span>
                        </div>
                        <div className="border-l border-zinc-300 dark:border-zinc-700 pl-4 sm:pl-6">
                          <span className="text-[10px] uppercase font-mono tracking-widest text-zinc-500 dark:text-zinc-400 block">
                            Pickup OTP
                          </span>
                          <span className="text-2xl font-mono font-black tracking-widest text-black dark:text-white tabular-nums">
                            {order.pickupCode || '----'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                        {isPending && !isConfirmingCancel && (
                          <button
                            type="button"
                            onClick={() => setConfirmCancelOrderId(order.id)}
                            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center text-xs font-mono uppercase tracking-wider px-4 py-2.5 bg-white dark:bg-black text-red-700 dark:text-red-400 border border-red-300 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors rounded whitespace-nowrap shrink-0"
                          >
                            Cancel Order
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            soundService.playSwipeSnap();
                            setSelectedReceiptOrder(order);
                          }}
                          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-mono uppercase tracking-wider px-4 py-2.5 bg-white dark:bg-black text-black dark:text-white border border-zinc-300 dark:border-zinc-700 hover:border-black dark:hover:border-white transition-colors rounded whitespace-nowrap shrink-0"
                        >
                          <Printer className="w-3.5 h-3.5" /> View Receipt Slip
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Customer Cancel Confirmation */}
                  {isPending && isConfirmingCancel && (
                    <div className="mt-4 p-3.5 sm:p-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs font-mono text-red-800 dark:text-red-200 break-words">
                        Cancel this order before kitchen acceptance? Paid online amounts will have a refund initiated.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isCancellingThis}
                          onClick={() => handleCustomerCancel(order)}
                          className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider rounded-sm whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          {isCancellingThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                          Confirm Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isCancellingThis}
                          onClick={() => setConfirmCancelOrderId(null)}
                          className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-black text-black dark:text-white text-xs font-bold uppercase tracking-wider rounded-sm whitespace-nowrap"
                        >
                          Keep Order
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 4-Stage Live Kitchen Pipeline */}
                  <KitchenPipelineTracker status={order.status} />
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PAST ORDERS SECTION */}
        <div className="space-y-6 sm:space-y-8 animate-fade-in" style={{ animationDelay: '0.1s' }}>
          <div className="border-b border-gray-200 dark:border-gray-800 pb-4">
            <h2 className="text-2xl font-serif font-bold text-gray-500">History</h2>
          </div>

          {pastOrders.length === 0 && activeOrders.length === 0 ? (
            <div className="text-center py-14 sm:py-24 px-4 border border-dashed border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/20">
              <Package className="w-10 h-10 text-gray-400 mx-auto mb-4" />
              <h3 className="text-lg font-serif font-bold text-black dark:text-white">No orders yet</h3>
              <p className="text-gray-500 mt-2 text-sm">Your order history will appear here.</p>
            </div>
          ) : (
            <div className="grid gap-4 opacity-95 hover:opacity-100 transition-opacity duration-300">
               {pastOrders.map(order => {
                const isCompleted = order.status === OrderStatus.COMPLETED;
                const isRatingOpen = ratingOrderId === order.id;

                return (
                <div key={order.id} className="bg-white dark:bg-black border border-gray-200 dark:border-gray-800 p-4 sm:p-6 space-y-4 group hover:border-black dark:hover:border-gray-600 transition-all duration-300 hover:shadow-lg overflow-hidden">
                  <div className="flex flex-col md:flex-row justify-between md:items-center gap-4">
                    <div className="flex flex-wrap items-center gap-3 sm:gap-5 w-full md:w-auto min-w-0">
                      <StatusBadge status={order.status} />
                      <div className="min-w-0 flex-1">
                        <div className="text-black dark:text-white font-serif font-bold text-base sm:text-lg tabular-nums">
                          {formatDate(order.scheduledTime)}
                        </div>
                        <div className="text-gray-500 dark:text-zinc-400 text-xs font-mono tabular-nums">
                          Token #{order.orderToken || order.id.slice(0, 4)} • {formatTime(order.scheduledTime)}
                        </div>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 line-clamp-2 break-words">
                          {order.items.map(i => `${i.quantity}x ${i.name}`).join(', ')}
                        </p>
                        {order.cancellationReason && (
                          <p className="text-xs text-red-600 dark:text-red-400 font-mono mt-1 break-words">
                            Reason: {order.cancellationReason} {order.refundStatus === 'REFUNDED' ? '• Refund Processed' : order.refundStatus === 'PENDING' ? '• Refund Initiated' : ''}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-between md:justify-end pt-3 md:pt-0 border-t md:border-t-0 border-gray-100 dark:border-zinc-900">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleReorder(order)}
                          disabled={reorderingOrderId === order.id}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3.5 py-2 bg-black dark:bg-white text-white dark:text-black hover:opacity-90 transition-opacity rounded whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {reorderingOrderId === order.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          Order Again
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            soundService.playSwipeSnap();
                            setSelectedReceiptOrder(order);
                          }}
                          className="min-h-[44px] inline-flex items-center justify-center text-xs font-mono uppercase tracking-wider px-3.5 py-2 border border-zinc-200 dark:border-zinc-800 hover:border-black dark:hover:border-white transition-colors rounded whitespace-nowrap shrink-0"
                        >
                          View Slip
                        </button>
                      </div>
                      <div className="text-right shrink-0 ml-auto md:ml-2">
                         <span className="block text-black dark:text-white font-mono tabular-nums">{formatPrice(order.totalAmount)}</span>
                         <span className="block text-gray-500 text-xs tabular-nums">{order.items.length} items</span>
                      </div>
                    </div>
                  </div>

                  {/* Completed Order Rating / Feedback */}
                  {isCompleted && (
                    <div className="pt-3 border-t border-gray-100 dark:border-zinc-900 flex flex-col gap-3">
                      {order.rating ? (
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-600 dark:text-zinc-400">
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                            <Star className="w-3.5 h-3.5 fill-current" /> Rated {order.rating}/5
                          </span>
                          {order.feedbackNote && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="italic">"{order.feedbackNote}"</span>
                            </>
                          )}
                        </div>
                      ) : !isRatingOpen ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                            How was your meal?
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              soundService.playTapPop();
                              setRatingOrderId(order.id);
                              setDraftRating(5);
                              setDraftFeedback('');
                            }}
                            className="min-h-[44px] px-3.5 py-2 text-xs font-mono uppercase tracking-wider border border-zinc-300 dark:border-zinc-700 hover:border-black dark:hover:border-white text-black dark:text-white rounded-sm inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Star className="w-3.5 h-3.5" /> Rate Meal
                          </button>
                        </div>
                      ) : (
                        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 rounded space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                              Tap a star
                            </span>
                            <div className="flex items-center gap-0.5">
                              {[1, 2, 3, 4, 5].map((starVal) => (
                                <button
                                  key={starVal}
                                  type="button"
                                  onClick={() => {
                                    soundService.playTapPop();
                                    setDraftRating(starVal);
                                  }}
                                  aria-label={`Rate ${starVal} out of 5 stars`}
                                  className="min-w-[44px] min-h-[44px] flex items-center justify-center"
                                >
                                  <Star
                                    className={`w-5 h-5 transition-colors ${
                                      starVal <= draftRating
                                        ? 'text-amber-500 fill-amber-500'
                                        : 'text-zinc-300 dark:text-zinc-600'
                                    }`}
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="text"
                            maxLength={200}
                            value={draftFeedback}
                            onChange={(e) => setDraftFeedback(e.target.value)}
                            placeholder="Optional short comment about taste or speed..."
                            className="w-full bg-white dark:bg-black border border-zinc-300 dark:border-zinc-700 p-3 text-base sm:text-xs text-black dark:text-white outline-none focus:border-black dark:focus:border-white"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              disabled={isSubmittingRating}
                              onClick={() => setRatingOrderId(null)}
                              className="min-h-[44px] px-4 py-2 text-xs font-mono uppercase tracking-wider border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 rounded-sm"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isSubmittingRating}
                              onClick={() => handleSubmitFeedback(order.id)}
                              className="min-h-[44px] px-4 py-2 text-xs font-mono uppercase tracking-wider bg-black dark:bg-white text-white dark:text-black rounded-sm inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {isSubmittingRating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                              Submit Rating
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Printable Receipt Modal */}
      <OrderReceiptModal
        order={selectedReceiptOrder}
        onClose={() => setSelectedReceiptOrder(null)}
      />
    </div>
  );
};