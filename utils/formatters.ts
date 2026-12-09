import { Timestamp } from 'firebase/firestore';
import { CURRENCY_SYMBOL } from '../constants';
import { IST_TIMEZONE, generateIstTimeSlots } from './istTime';

export const formatPrice = (price: number): string => {
  return `${CURRENCY_SYMBOL}${price.toFixed(2)}`;
};

export const formatTime = (timestamp: Timestamp | Date): string => {
  const date = timestamp instanceof Timestamp ? timestamp.toDate() : timestamp;
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: IST_TIMEZONE,
  });
};

export const formatDate = (timestamp: Timestamp | Date): string => {
  const date = timestamp instanceof Timestamp ? timestamp.toDate() : timestamp;
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: IST_TIMEZONE,
  });
};

export const generateTimeSlots = (): Date[] => {
  return generateIstTimeSlots();
};
