export function getTodayDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatDisplayDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDisplayMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, 1);
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

export function formatCurrency(amount: number, currency: 'PEN' | 'USD'): string {
  const symbol = currency === 'PEN' ? 'S/' : '$';
  return `${symbol}${amount.toFixed(2)}`;
}

export function getRecentDateKeys(count: number, endDateKey?: string): string[] {
  let anchor: Date;
  if (endDateKey) {
    const [y, m, d] = endDateKey.split('-').map(Number);
    anchor = new Date(y, (m || 1) - 1, d || 1);
  } else {
    anchor = new Date();
  }

  const keys: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const cursor = new Date(
      anchor.getFullYear(),
      anchor.getMonth(),
      anchor.getDate() - offset
    );
    keys.push(getTodayDateKey(cursor));
  }
  return keys;
}

export function formatShortWeekday(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString('en-US', { weekday: 'short' });
}

export function formatShortMonthDay(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getDaysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m || 1, 0).getDate();
}

export function getDayOfMonth(dateKey: string): number {
  const day = Number(dateKey.split('-')[2]);
  return Number.isFinite(day) && day >= 1 ? day : 1;
}
