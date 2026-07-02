import type { CSSProperties } from 'react';
import type { User } from 'firebase/auth';

const fanCardBase: CSSProperties = {
  position: 'absolute',
  left: '50%',
  width: 30,
  height: 44,
  border: '3px solid #17403D',
  borderRadius: 6,
  transformOrigin: 'bottom center',
};

interface HeaderProps {
  fxF: string;
  fxReferenceF: string;
  fxLoading: boolean;
  todayF: string;
  user?: User | null;
  signOut?: () => Promise<void>;
}

export function Header({ fxF, fxReferenceF, fxLoading, todayF, user, signOut }: HeaderProps) {
  const initial = (user?.displayName || user?.email || '?').trim().charAt(0).toUpperCase();

  return (
    <header style={{
      background: 'linear-gradient(165deg,#1E8C86 0%,#2BA8A2 70%,#3CC4BD 100%)',
      padding: '30px 20px 96px', position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ position: 'absolute', right: -40, top: -50, width: 220, height: 220, borderRadius: '50%', background: 'rgba(255,255,255,.07)' }} />
      <div style={{ position: 'absolute', right: 90, bottom: -70, width: 160, height: 160, borderRadius: '50%', background: 'rgba(255,255,255,.06)' }} />
      <div style={{
        maxWidth: 1120, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 16, flexWrap: 'wrap', position: 'relative',
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <div style={{ position: 'relative', padding: '14px 10px 4px' }}>
            <div style={{ ...fanCardBase, top: -4, background: '#FFD23F', transform: 'translateX(-50%) rotate(-24deg) translateY(3px)' }} />
            <div style={{ ...fanCardBase, top: -8, background: '#EF6C4A', transform: 'translateX(-50%) rotate(-12deg)' }} />
            <div style={{ ...fanCardBase, top: -10, background: '#FFF8E7', transform: 'translateX(-50%)' }} />
            <div style={{ ...fanCardBase, top: -8, background: '#5DADE2', transform: 'translateX(-50%) rotate(12deg)' }} />
            <div style={{ ...fanCardBase, top: -4, background: '#3CC4BD', transform: 'translateX(-50%) rotate(24deg) translateY(3px)' }} />
            <div style={{
              position: 'relative', background: '#FFF8E7', border: '3px solid #17403D',
              transform: 'rotate(-3deg) skewX(-6deg)', padding: '4px 18px 6px', borderRadius: 8,
              boxShadow: '0 6px 0 rgba(23,64,61,.35)', display: 'flex', alignItems: 'baseline', gap: 8,
            }}>
              <span style={{ font: '700 26px Mitr,sans-serif', color: '#1E8C86', letterSpacing: 2, textShadow: '1px 1px 0 rgba(255,255,255,.8)' }}>MY</span>
              <span style={{
                font: '700 42px Mitr,sans-serif', color: '#FFD23F', display: 'inline-block', transform: 'rotate(3deg)',
                letterSpacing: 1, textShadow: '2px 2px 0 #17403D,-1px 1px 0 #17403D,1px -1px 0 #17403D,-1px -1px 0 #17403D',
              }}>PORT</span>
            </div>
          </div>
          <div style={{ position: 'relative', margin: '12px 0 0 6px', transform: 'rotate(-2deg)' }}>
            <div style={{ position: 'absolute', left: -12, top: 5, width: 18, height: 24, background: '#F0E6CC', border: '2px solid #17403D' }} />
            <div style={{ position: 'absolute', right: -12, top: 5, width: 18, height: 24, background: '#F0E6CC', border: '2px solid #17403D' }} />
            <div style={{
              position: 'relative', background: '#FFF8E7', border: '2px solid #17403D', padding: '3px 16px',
              font: '600 11px Mitr,sans-serif', letterSpacing: 4, color: '#1E8C86',
            }}>INVESTMENT TRACKER</div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
          {user && signOut && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              maxWidth: 'min(100%, 360px)',
              padding: '5px 7px 5px 6px',
              border: '2px solid rgba(255,255,255,.38)',
              borderRadius: 999,
              background: 'rgba(23,64,61,.24)',
              color: '#fff',
            }}>
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt=""
                  referrerPolicy="no-referrer"
                  style={{ width: 32, height: 32, borderRadius: '50%', border: '2px solid #FFF8E7' }}
                />
              ) : (
                <span style={{
                  width: 32,
                  height: 32,
                  display: 'grid',
                  placeItems: 'center',
                  flex: '0 0 auto',
                  border: '2px solid #FFF8E7',
                  borderRadius: '50%',
                  background: '#FFD23F',
                  color: '#17403D',
                  font: '700 14px Mitr,sans-serif',
                }}>
                  {initial}
                </span>
              )}
              <span title={user.email ?? ''} style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 12,
              }}>
                {user.email}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                style={{
                  flex: '0 0 auto',
                  padding: '5px 10px',
                  border: 0,
                  borderRadius: 999,
                  background: '#FFF8E7',
                  color: '#1E8C86',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                ออกจากระบบ
              </button>
            </div>
          )}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, background: '#FFF8E7', border: '3px solid #17403D',
            borderRadius: 999, padding: '5px 16px 5px 7px', boxShadow: '0 4px 0 rgba(23,64,61,.35)', transform: 'rotate(1.5deg)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <img src="/icons/dime.png" alt="Dime!" title="Dime!" style={{
                width: 38, height: 38, borderRadius: '50%', border: '2.5px solid #17403D', display: 'block',
                position: 'relative', zIndex: 3, background: '#5DF591', transform: 'rotate(-6deg)',
              }} />
              <img src="/icons/finnomena.png" alt="FINNOMENA" title="FINNOMENA" style={{
                width: 38, height: 38, borderRadius: '50%', border: '2.5px solid #17403D', display: 'block',
                position: 'relative', zIndex: 2, marginLeft: -11, background: '#0B0B0D', transform: 'rotate(4deg)',
              }} />
              <img src="/icons/streaming.png" alt="Streaming" title="Streaming" style={{
                width: 38, height: 38, borderRadius: '50%', border: '2.5px solid #17403D', display: 'block',
                position: 'relative', zIndex: 1, marginLeft: -11, background: '#144A7C', transform: 'rotate(-4deg)',
              }} />
            </div>
            <span style={{ font: '600 13px Mitr,sans-serif', color: '#1E8C86', letterSpacing: .5 }}>แอปที่ใช้ลงทุน</span>
          </div>
          <div style={{
            background: 'rgba(255,255,255,.16)', border: '2px solid rgba(255,255,255,.35)', borderRadius: 999,
            padding: '6px 16px', color: '#fff', font: '600 14px Mitr,sans-serif', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
          }}>
            <span>💱</span><span>USD/THB {fxF}</span>
            {(fxLoading || fxReferenceF) && (
              <span style={{ font: "500 10.5px 'Noto Sans Thai',sans-serif", color: '#DFF5F3' }}>
                {fxLoading ? 'กำลังอัปเดต…' : `อ้างอิง ${fxReferenceF}`}
              </span>
            )}
          </div>
          <div style={{
            background: 'rgba(23,64,61,.25)', borderRadius: 999, padding: '5px 14px', color: '#DFF5F3',
            fontSize: 12.5, fontWeight: 500,
          }}>ข้อมูลพอร์ต ณ {todayF}</div>
        </div>
      </div>
    </header>
  );
}
