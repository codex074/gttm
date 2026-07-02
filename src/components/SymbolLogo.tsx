import { useEffect, useState } from 'react';

interface SymbolLogoProps {
  sym: string;
  isText: boolean;
  label: string;
  size: number;
  radius: number;
  fontSize: number;
  fallbackBg: string;
  fallbackColor: string;
}

export function SymbolLogo({ sym, isText, label, size, radius, fontSize, fallbackBg, fallbackColor }: SymbolLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [sym]);

  const showLogo = isText && !failed;

  if (!showLogo) {
    return (
      <div style={{
        width: size, height: size, flex: 'none', borderRadius: radius, background: fallbackBg, color: fallbackColor,
        display: 'grid', placeItems: 'center', font: `700 ${fontSize}px Mitr,sans-serif`, textAlign: 'center', padding: 2, overflow: 'hidden',
      }}>{label}</div>
    );
  }

  return (
    <div style={{
      width: size, height: size, flex: 'none', borderRadius: radius,
      background: 'linear-gradient(145deg,#1F4B48,#102F2D)',
      border: '1px solid rgba(23,64,61,.22)', display: 'grid', placeItems: 'center', overflow: 'hidden',
      boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.08)',
    }}>
      <img
        src={`https://cdn.jsdelivr.net/gh/davidepalazzo/ticker-logos@main/ticker_icons/${sym}.png`}
        alt={sym}
        onError={() => setFailed(true)}
        style={{ width: '100%', height: '100%', objectFit: 'contain', padding: Math.round(size * 0.08) }}
      />
    </div>
  );
}
