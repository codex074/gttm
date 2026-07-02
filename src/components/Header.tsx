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

        <div className="header-meta" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'stretch', width: 328, maxWidth: '100%' }}>
          {user && signOut && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '4px 4px 4px 6px',
              color: '#fff',
            }}>
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt=""
                  referrerPolicy="no-referrer"
                  style={{ width: 34, height: 34, flex: '0 0 auto', borderRadius: '50%', border: '2px solid rgba(255,255,255,.75)' }}
                />
              ) : (
                <span style={{
                  width: 34,
                  height: 34,
                  display: 'grid',
                  placeItems: 'center',
                  flex: '0 0 auto',
                  border: '2px solid rgba(255,255,255,.75)',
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
                flex: 1,
                fontSize: 12.5,
                fontWeight: 500,
              }}>
                {user.email}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                style={{
                  flex: '0 0 auto',
                  padding: '6px 11px',
                  border: '1px solid rgba(255,255,255,.5)',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,.14)',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              >
                ออกจากระบบ
              </button>
            </div>
          )}
          <div style={{
            overflow: 'hidden',
            background: 'rgba(255,248,231,.96)',
            border: '1px solid rgba(255,255,255,.7)',
            borderRadius: 20,
            boxShadow: '0 10px 28px rgba(23,64,61,.16)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px' }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <img src="/icons/dime.png" alt="Dime!" title="Dime!" style={{
                  width: 34, height: 34, borderRadius: '50%', border: '2px solid #17403D', display: 'block',
                  position: 'relative', zIndex: 3, background: '#5DF591',
                }} />
                <img src="/icons/finnomena.png" alt="FINNOMENA" title="FINNOMENA" style={{
                  width: 34, height: 34, borderRadius: '50%', border: '2px solid #17403D', display: 'block',
                  position: 'relative', zIndex: 2, marginLeft: -8, background: '#0B0B0D',
                }} />
                <img src="/icons/streaming.png" alt="Streaming" title="Streaming" style={{
                  width: 34, height: 34, borderRadius: '50%', border: '2px solid #17403D', display: 'block',
                  position: 'relative', zIndex: 1, marginLeft: -8, background: '#144A7C',
                }} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ font: '500 10px Mitr,sans-serif', color: '#6E8B88' }}>บัญชีลงทุน</div>
                <div style={{ font: '600 13px Mitr,sans-serif', color: '#1E8C86' }}>Dime! · FINNOMENA · Streaming</div>
              </div>
            </div>
            <div style={{ height: 1, background: 'rgba(30,140,134,.12)', margin: '0 14px' }} />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: '9px 14px 10px' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ font: '500 10px Mitr,sans-serif', color: '#6E8B88' }}>อัตราแลกเปลี่ยน</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, color: '#17403D' }}>
                  <span style={{ font: '700 16px Mitr,sans-serif' }}>USD/THB {fxF}</span>
                  {(fxLoading || fxReferenceF) && (
                    <span style={{ font: "500 9.5px 'Noto Sans Thai',sans-serif", color: '#78918F', whiteSpace: 'nowrap' }}>
                      {fxLoading ? 'กำลังอัปเดต…' : `อ้างอิง ${fxReferenceF}`}
                    </span>
                  )}
                </div>
              </div>
              <div style={{
                flex: '0 0 auto',
                paddingLeft: 12,
                borderLeft: '1px solid rgba(30,140,134,.15)',
                textAlign: 'right',
              }}>
                <div style={{ font: '500 10px Mitr,sans-serif', color: '#6E8B88' }}>อัปเดตพอร์ต</div>
                <div style={{ font: '600 11.5px Mitr,sans-serif', color: '#1E8C86', whiteSpace: 'nowrap' }}>{todayF}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
