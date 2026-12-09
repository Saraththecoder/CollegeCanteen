export const IST_TIMEZONE = 'Asia/Kolkata';
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30 (India has no DST)

function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, '0');
}

/**
 * Returns the calendar date in IST (Asia/Kolkata) as YYYY-MM-DD,
 * regardless of whether the caller runs in UTC (serverless) or any browser timezone.
 */
export function getIstDateKey(date: Date = new Date()): string {
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = pad2(istShifted.getUTCMonth() + 1);
  const day = pad2(istShifted.getUTCDate());
  return `${year}-${month}-${day}`;
}

/**
 * Returns { hour, minute } in IST (0-23, 0-59).
 */
export function getIstHoursAndMinutes(date: Date = new Date()): { hour: number; minute: number } {
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    hour: istShifted.getUTCHours(),
    minute: istShifted.getUTCMinutes(),
  };
}

/**
 * Returns the exact Date representing 00:00:00.000 IST for the IST day of `date`.
 */
export function getIstStartOfDay(date: Date = new Date()): Date {
  const dateKey = getIstDateKey(date);
  return new Date(`${dateKey}T00:00:00.000+05:30`);
}

/**
 * Returns a deterministic, Firestore-rule-safe slot ID scoped to IST date & slot time,
 * e.g. "ist_2026-12-09_13-15".
 */
export function getIstSlotId(slotDate: Date): string {
  const dateKey = getIstDateKey(slotDate);
  const { hour, minute } = getIstHoursAndMinutes(slotDate);
  return `ist_${dateKey}_${pad2(hour)}-${pad2(minute)}`;
}

/**
 * Generates 15-minute pickup slots for the next 24 hours strictly within 08:00-20:00 IST.
 * Because +05:30 is an exact multiple of 15 minutes, 15-min epoch rounding aligns identically in IST and UTC.
 */
export function generateIstTimeSlots(now: Date = new Date()): Date[] {
  const slots: Date[] = [];
  const stepMs = 15 * 60 * 1000;
  const startMs = Math.ceil(now.getTime() / stepMs) * stepMs;

  for (let i = 0; i < 24 * 4; i++) {
    const slotTime = new Date(startMs + i * stepMs);
    const { hour } = getIstHoursAndMinutes(slotTime);
    if (hour >= 8 && hour < 20) {
      slots.push(slotTime);
    }
  }
  return slots;
}

/**
 * Computes a collision-free daily token (#101..#9999) from a sharded counter (10 shards: 0..9).
 * Shard k assigns 101 + (count - 1) * 10 + k, giving sequential spread without hot-doc contention.
 * Wraps safely within 101..9999 if a single IST day ever exceeds 9,899 orders.
 */
export function computeShardedDailyToken(shard: number, nextCount: number): number {
  const safeShard = Math.max(0, Math.min(9, Math.trunc(shard)));
  const safeCount = Math.max(1, Math.trunc(nextCount));
  const rawOffset = (safeCount - 1) * 10 + safeShard;
  return 101 + (rawOffset % 9899);
}

export function getIstDailyCounterId(date: Date, shard: number): string {
  const safeShard = Math.max(0, Math.min(9, Math.trunc(shard)));
  return `ist_${getIstDateKey(date)}_s${safeShard}`;
}
