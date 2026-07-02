import type { ConfettiPiece } from '../types';

interface ConfettiProps {
  pieces: ConfettiPiece[] | null;
}

export function Confetti({ pieces }: ConfettiProps) {
  if (!pieces) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 999, overflow: 'hidden' }}>
      {pieces.map((p, i) => (
        <div
          key={i}
          style={{
            position: 'absolute', left: p.left + '%', top: -30, width: p.w, height: p.h,
            background: p.color, borderRadius: p.round ? '50%' : 3,
            animation: `cfall ${p.dur}s linear ${p.delay}s forwards`,
          }}
        />
      ))}
    </div>
  );
}
