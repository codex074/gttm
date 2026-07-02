import type { Currency } from '../types';

export function f2(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function f0(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function f4(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
}

export function toTHB(v: number, ccy: Currency, fx: number): number {
  return ccy === 'USD' ? v * (fx || 36.5) : v;
}

export function money(v: number, ccy: Currency): string {
  return ccy === 'USD' ? '$' + f2(v) : '฿' + f0(v);
}

export function moneyP(v: number, ccy: Currency): string {
  return (ccy === 'USD' ? '$' : '฿') + f2(v);
}

export function signedTHB(n: number): string {
  return (n >= 0 ? '+฿' : '−฿') + f0(Math.abs(n));
}

export function signedNative(n: number, ccy: Currency): string {
  const s = ccy === 'USD' ? '$' + f2(Math.abs(n)) : '฿' + f0(Math.abs(n));
  return (n >= 0 ? '+' : '−') + s;
}

const THAI_MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

export function thDate(iso: string, time?: string): string {
  const p = (iso || todayISO()).split('-');
  const be = ((+p[0]) + 543) % 100;
  return `${+p[2]} ${THAI_MONTHS[(+p[1]) - 1]} ${be}${time ? ' · ' + time : ''}`;
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function thDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '—';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => (
    parts.find((part) => part.type === type)?.value ?? ''
  );

  return thDate(
    `${value('year')}-${value('month')}-${value('day')}`,
    `${value('hour')}:${value('minute')}`,
  );
}
