import type { ExchangeRateResult } from '../services/exchangeRate';
import { thDate, thDateTime } from '../utils/format';
import type { DerivedPortfolio } from '../utils/derive';
import { SymbolLogo } from '../components/SymbolLogo';

interface PricesScreenProps {
  d: DerivedPortfolio;
  todayF: string;
  fxMeta: ExchangeRateResult | null;
  fxLoading: boolean;
  fxError: string;
  refreshFx: () => Promise<void>;
  setPrice: (sym: string, v: number) => void;
  setCashAmount: (index: number, v: number) => void;
}

const priceInputStyle = {
  width: 110, background: '#FFF8E7', border: '2px solid rgba(30,140,134,.18)', borderRadius: 11,
  padding: '10px 12px', font: '600 15px Mitr,sans-serif', color: '#1E3D3B', outline: 'none', textAlign: 'right',
} as const;

const cashInputStyle = { ...priceInputStyle, width: 130 };

export function PricesScreen({
  d,
  todayF,
  fxMeta,
  fxLoading,
  fxError,
  refreshFx,
  setPrice,
  setCashAmount,
}: PricesScreenProps) {
  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '26px 0 16px', paddingBottom: 10, borderBottom: '3px dashed rgba(43,168,162,.3)' }}>
        <div style={{ width: 36, height: 36, background: '#E8F6F5', borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 19 }}>💱</div>
        <h2 style={{ margin: 0, font: '600 22px Mitr,sans-serif', color: '#1E8C86' }}>อัปเดตราคา & อัตราแลกเปลี่ยน</h2>
      </div>

      <div style={{
        background: 'linear-gradient(120deg,#FFF8E7,#FFE47A55)', border: '2px solid rgba(230,184,0,.35)', borderRadius: 20,
        padding: '20px 24px', display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap', boxShadow: '0 4px 20px rgba(255,210,63,.25)',
      }}>
        <div style={{ fontSize: 34 }}>💱</div>
        <div>
          <div style={{ font: '600 16px Mitr,sans-serif', color: '#6B4D00' }}>อัตราแลกเปลี่ยน USD → THB</div>
          <div style={{ fontSize: 12.5, color: '#8A7430' }}>
            อัตราอ้างอิงรายวันจาก Frankfurter · ไม่ใช่ราคาเรียลไทม์
          </div>
          {fxMeta && (
            <div style={{ marginTop: 5, fontSize: 12, color: '#8A7430' }}>
              อัตราอ้างอิงวันที่ {thDate(fxMeta.referenceDate)}
              {' · '}ดึงล่าสุดเมื่อ {thDateTime(fxMeta.fetchedAt)}
            </div>
          )}
          {fxError && (
            <div role="alert" style={{ marginTop: 5, fontSize: 12, color: '#A33D25' }}>
              {fxError}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <span style={{ font: '700 20px Mitr,sans-serif', color: '#6B4D00' }}>$1 =</span>
          <span style={{
            minWidth: 100,
            padding: '10px 14px',
            border: '2px solid rgba(230,184,0,.5)',
            borderRadius: 12,
            background: '#fff',
            color: '#6B4D00',
            font: '700 18px Mitr,sans-serif',
            textAlign: 'right',
          }}>
            {d.fx.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
          </span>
          <span style={{ font: '700 20px Mitr,sans-serif', color: '#6B4D00' }}>บาท</span>
          <button
            type="button"
            className="press95"
            disabled={fxLoading}
            onClick={() => void refreshFx()}
            style={{
              padding: '10px 14px',
              border: '2px solid #6B4D00',
              borderRadius: 12,
              background: fxLoading ? '#F0E6CC' : '#FFD23F',
              color: '#6B4D00',
              cursor: fxLoading ? 'wait' : 'pointer',
              font: '600 13px Mitr,sans-serif',
              opacity: fxLoading ? .75 : 1,
            }}
          >
            {fxLoading ? 'กำลังดึงข้อมูล…' : '↻ ดึงค่าล่าสุด'}
          </button>
        </div>
      </div>

      {d.priceGroups.map((pg) => (
        <div key={pg.title}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '24px 0 12px', font: '600 16px Mitr,sans-serif', color: '#1E8C86' }}>
            {pg.appMeta && <img src={pg.appMeta.img} alt={pg.appMeta.name} style={{ width: 24, height: 24, borderRadius: '50%', border: '2px solid #17403D', display: 'block' }} />}
            <span>{pg.title}</span>
            <span style={{ font: "500 12.5px 'Noto Sans Thai',sans-serif", color: '#8AA8A5' }}>{pg.subtitle}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pg.rows.map((r) => (
              <div key={r.sym} style={{
                background: '#fff', borderRadius: 14, borderLeft: `6px solid ${pg.accent}`, boxShadow: '0 4px 20px rgba(43,168,162,.08)',
                padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
              }}>
                <SymbolLogo
                  sym={r.sym}
                  isText={r.cls === 'stock'}
                  label={r.avatarLabel}
                  size={44}
                  radius={11}
                  fontSize={11}
                  fallbackBg="#1E8C86"
                  fallbackColor="#fff"
                />
                <div style={{ flex: 1, minWidth: 150 }}>
                  <div style={{ font: '600 14.5px Mitr,sans-serif' }}>{r.sym}</div>
                  <div style={{ fontSize: 12, color: '#8AA8A5' }}>{r.name}</div>
                </div>
                <div style={{ fontSize: 12, color: '#8AA8A5' }}>{pg.source} · {todayF}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ font: '600 14px Mitr,sans-serif', color: '#8AA8A5' }}>{r.cur}</span>
                  <input
                    type="number" step="0.01" className="input-focus" value={r.price}
                    onChange={(e) => setPrice(r.sym, parseFloat(e.target.value) || 0)}
                    style={priceInputStyle}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '24px 0 12px', font: '600 16px Mitr,sans-serif', color: '#1E8C86' }}>
        💵 เงินสด <span style={{ font: "500 12.5px 'Noto Sans Thai',sans-serif", color: '#8AA8A5' }}>— อัปเดตยอดคงเหลือแต่ละแหล่ง</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {d.cashEditRows.map((r) => (
          <div key={r.index} style={{
            background: '#fff', borderRadius: 14, borderLeft: '6px solid #B0C5C2', boxShadow: '0 4px 20px rgba(43,168,162,.08)',
            padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
          }}>
            {r.appMeta ? (
              <img src={r.appMeta.img} alt={r.appMeta.name} style={{ width: 36, height: 36, flex: 'none', borderRadius: '50%', border: '2px solid #17403D', display: 'block' }} />
            ) : (
              <div style={{ width: 36, height: 36, flex: 'none', borderRadius: '50%', border: '2px solid #17403D', background: '#E8F6F5', display: 'grid', placeItems: 'center', fontSize: 17 }}>🏦</div>
            )}
            <div style={{ flex: 1, minWidth: 150 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>{r.name}</div>
              <div style={{ fontSize: 11.5, color: '#8AA8A5' }}>{r.appMeta?.name ?? ''} · {r.ccy}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ font: '600 14px Mitr,sans-serif', color: '#8AA8A5' }}>{r.cur}</span>
              <input
                type="number" step="0.01" className="input-focus" value={r.amount}
                onChange={(e) => setCashAmount(r.index, parseFloat(e.target.value) || 0)}
                style={cashInputStyle}
              />
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '24px 0 12px', font: '600 16px Mitr,sans-serif', color: '#8AA8A5' }}>
        ○ หุ้นที่ปิดสถานะแล้ว <span style={{ font: "500 12.5px 'Noto Sans Thai',sans-serif", color: '#B0C5C2' }}>— ไม่ต้องอัปเดตบ่อย</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, opacity: .75 }}>
        {d.closedRows.map((r) => (
          <div key={r.sym} style={{ background: '#fff', borderRadius: 12, borderLeft: '6px solid #D9E6E4', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <div style={{ width: 38, height: 38, flex: 'none', borderRadius: 10, background: '#B0C5C2', color: '#fff', display: 'grid', placeItems: 'center', font: '700 11px Mitr,sans-serif' }}>{r.sym}</div>
            <div style={{ flex: 1, minWidth: 150 }}>
              <div style={{ font: '600 13.5px Mitr,sans-serif', color: '#5A7D7A' }}>{r.sym}</div>
              <div style={{ fontSize: 11.5, color: '#8AA8A5' }}>{r.name}</div>
            </div>
            <div style={{ font: '600 14px Mitr,sans-serif', color: '#8AA8A5' }}>${r.priceF}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
