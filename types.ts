import { Timestamp } from 'firebase/firestore';

export enum UserRole {
  USER = 'USER',
  ADMIN = 'ADMIN'
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: Timestamp;
  favorites?: string[]; // Array of MenuItem IDs
  verified?: boolean;
  phone?: string;
}

export enum ProductCategory {
  Breakfast = 'breakfast',
  Lunch = 'lunch',
  Snacks = 'snacks',
  Beverages = 'beverages'
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  category: ProductCategory;
  imageUrl: string;
  isAvailable: boolean;
  preparationTime: number; // minutes
  isVegetarian?: boolean;
  isSpicy?: boolean;
  stockCount?: number | null; // null or undefined means unlimited stock; 0 = out of stock
}

export interface CartItem extends MenuItem {
  quantity: number;
}

export interface TimeSlot {
  id: string; // ISO string of slot start time
  startTime: Timestamp;
  maxOrders: number;
  currentOrders: number;
  status: 'available' | 'full' | 'closed';
}

export enum OrderStatus {
  PENDING = 'PENDING', // Waiting for admin verification
  CONFIRMED = 'CONFIRMED', // Admin verified payment
  PREPARING = 'PREPARING',
  READY = 'READY',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED'
}

export interface Order {
  id: string;
  userId: string;
  userEmail: string;
  customerName: string;
  customerMobile: string;
  items: {
    menuItemId: string;
    name: string;
    price: number;
    quantity: number;
  }[];
  totalAmount: number;
  status: OrderStatus;
  scheduledTime: Timestamp; // The start time of the slot
  slotId: string;
  transactionId: string; // UPI UTR or Transaction ID
  pickupCode?: string; // 4-digit counter pickup verification code (e.g. "8204")
  orderToken?: number; // Kitchen token number (e.g. 104)
  paymentMethod?: 'RAZORPAY' | 'UPI_QR' | 'COUNTER_CASH';
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paymentVerified?: boolean;
  cookingNote?: string;
  rating?: number;
  feedbackNote?: string;
  cancellationReason?: string;
  refundStatus?: 'NONE' | 'PENDING' | 'REFUNDED';
  createdAt: Timestamp;
  expireAt?: Timestamp;
}