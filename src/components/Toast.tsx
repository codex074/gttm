import type { ToastKind } from '../types';

interface ToastProps {
  show: boolean;
  message: string;
  kind: ToastKind;
}

export function Toast({ show, message, kind }: ToastProps) {
  if (!show) return null;
  const toastBg = kind === 'error' ? '#EF6C4A' : '#FFF8E7';
  const toastColor = kind === 'error' ? '#fff' : '#1E8C86';
  return (
    <div style={{
      position: 'fixed', left: '50%', bottom: 30, zIndex: 1000,
      animation: 'popIn .35s cubic-bezier(.34,1.56,.64,1) both',
      background: toastBg, color: toastColor, border: '3px solid #17403D', borderRadius: 999,
      padding: '13px 26px', font: '600 16px Mitr,sans-serif', boxShadow: '0 8px 32px rgba(0,0,0,.18)',
      whiteSpace: 'nowrap',
    }}>{message}</div>
  );
}
