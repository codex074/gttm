import type { CSSProperties } from 'react';
import type { ClassSection, DerivedPortfolio, HoldingRow } from '../utils/derive';
import { SymbolLogo } from '../components/SymbolLogo';

interface HoldingsScreenProps {
  d: DerivedPortfolio;
}

function rowVisual(h: HoldingRow) {
  let accent = h.allocColor;
  let rankBg = '#E8F6F5';
  let rankColor = '#1E8C86';
  let rowExtra: CSSProperties = { boxShadow: '0 4px 20px rgba(43,168,162,.10)' };
  if (h.isTop) {
    accent = '#FFD23F';
    rankBg = 'linear-gradient(180deg,#FFE47A,#FFD23F)';
    rankColor = '#6B4D00';
    rowExtra = { background: 'linear-gradient(120deg,#FFFDF4,#FFF3C4)', animation: 'glowPulse 2.4s infinite' };
  } else if (h.rank === 2) {
    rankBg = 'linear-gradient(180deg,#E8ECEF,#C0C8CC)';
    rankColor = '#5A6A70';
  } else if (h.rank === 3) {
    rankBg = 'linear-gradient(180deg,#FFB39C,#FF8A6A)';
    rankColor = '#7A2E17';
  }
  if (h.isLoss) {
    accent = '#EF6C4A';
    rowExtra = { animation: 'coralPulse 2.5s infinite' };
  }
  const avatarBg = h.avatarIsText
    ? (h.isLoss ? '#D45233' : '#1E8C86')
    : (h.isGold ? 'linear-gradient(180deg,#FFE47A,#E6B800)' : '#1E8C86');
  return { accent, rankBg, rankColor, rowExtra, avatarBg };
}

function HoldingCard({ h }: { h: HoldingRow }) {
  const v = rowVisual(h);
  return (
    <div style={{
      background: '#fff', borderRadius: 14, borderLeft: `7px solid ${v.accent}`, padding: '14px 18px',
      display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', ...v.rowExtra,
    }}>
      <div style={{
        width: 36, height: 36, flex: 'none', borderRadius: '50%', display: 'grid', placeItems: 'center',
        font: '700 15px Mitr,sans-serif', background: v.rankBg, color: v.rankColor,
      }}>{h.rankLabel}</div>
      <SymbolLogo
        sym={h.sym}
        isText={h.avatarIsText}
        label={h.avatarLabel}
        size={48}
        radius={12}
        fontSize={h.avatarIsText ? 13 : 24}
        fallbackBg={v.avatarBg}
        fallbackColor="#fff"
      />
      <div style={{ minWidth: 150, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <span style={{ font: '600 15px Mitr,sans-serif' }}>{h.sym}</span>
          {h.appMeta && (
            <img src={h.appMeta.img} alt={h.appMeta.name} title={h.appMeta.name} style={{ width: 19, height: 19, borderRadius: '50%', border: '1.5px solid #17403D', display: 'block' }} />
          )}
          {h.isTop && <span style={{ animation: 'crownBounce 1.5s infinite', display: 'inline-block', fontSize: 16 }}>👑</span>}
          {h.isLoss && (
            <span style={{ background: '#EF6C4A', color: '#fff', font: '600 10px Mitr,sans-serif', padding: '2px 8px', borderRadius: 999, letterSpacing: 1 }}>ขาดทุน</span>
          )}
        </div>
        <div style={{ fontSize: 12, color: '#5A7D7A', marginTop: 1 }}>{h.name}</div>
        <div style={{ fontSize: 12, color: '#8AA8A5', marginTop: 3 }}>{h.unitsLine}</div>
      </div>
      <div style={{ textAlign: 'right', minWidth: 110 }}>
        <div style={{ fontSize: 11.5, color: '#8AA8A5' }}>{h.priceLabel}</div>
        <div style={{ font: '600 15px Mitr,sans-serif' }}>{h.priceNF}</div>
        <div style={{ fontSize: 11.5, color: '#8AA8A5', marginTop: 3 }}>{h.divLine}</div>
      </div>
      <div style={{ textAlign: 'right', minWidth: 130 }}>
        <div style={{ fontSize: 11.5, color: '#8AA8A5' }}>มูลค่าปัจจุบัน</div>
        <div style={{ font: '700 18px Mitr,sans-serif', color: '#1E8C86' }}>{h.valNF}</div>
        <div style={{ fontSize: 12, color: '#5A7D7A' }}>{h.subVal}</div>
      </div>
      <div style={{ textAlign: 'right', minWidth: 120 }}>
        <div style={{ display: 'inline-block', background: h.plBg, color: h.plColor, borderRadius: 999, padding: '5px 13px', font: '600 14px Mitr,sans-serif' }}>{h.plF}</div>
        <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 4, color: h.plColor }}>{h.plPctF}</div>
      </div>
      <div style={{ minWidth: 90 }}>
        <div style={{ fontSize: 11.5, color: '#8AA8A5', textAlign: 'right' }}>พอร์ต {h.allocF}</div>
        <div style={{ height: 8, background: '#EFF8F7', borderRadius: 999, marginTop: 5, overflow: 'hidden' }}>
          <div style={{ height: 8, borderRadius: 999, background: h.allocColor, width: h.allocPct.toFixed(1) + '%' }} />
        </div>
      </div>
    </div>
  );
}

function ClassSectionBlock({ cs }: { cs: ClassSection }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '2.5px solid #17403D',
          borderRadius: 999, padding: '5px 16px', font: '600 15px Mitr,sans-serif', color: '#1E8C86',
          boxShadow: '0 3px 0 rgba(23,64,61,.25)',
        }}>
          <span>{cs.icon}</span><span>{cs.label}</span>
          <span style={{ background: cs.color, color: '#17403D', borderRadius: 999, padding: '1px 9px', font: '600 12px Mitr,sans-serif' }}>{cs.count}</span>
        </div>
        <div style={{ fontSize: 13, color: '#5A7D7A' }}>มูลค่า <b style={{ fontFamily: 'Mitr', color: '#1E8C86' }}>฿{cs.valF}</b> · พอร์ต {cs.pctF}</div>
        <div style={{ marginLeft: 'auto', font: '600 13.5px Mitr,sans-serif', color: cs.plColor }}>{cs.plF} ({cs.plPctF})</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {cs.rows.map((h) => <HoldingCard key={h.sym} h={h} />)}
      </div>
    </div>
  );
}

export function HoldingsScreen({ d }: HoldingsScreenProps) {
  return (
    <section>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, margin: '26px 0 16px', paddingBottom: 10,
        borderBottom: '3px dashed rgba(43,168,162,.3)', flexWrap: 'wrap',
      }}>
        <div style={{ width: 36, height: 36, background: '#E8F6F5', borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 19 }}>🏆</div>
        <h2 style={{ margin: 0, font: '600 22px Mitr,sans-serif', color: '#1E8C86' }}>สรุปพอร์ตรายสินทรัพย์</h2>
        <div style={{ marginLeft: 'auto', fontSize: 13, color: '#5A7D7A' }}>แยกตามประเภท · จัดอันดับตามสัดส่วนพอร์ต (มากไปน้อย)</div>
      </div>

      {d.classSections.map((cs) => <ClassSectionBlock key={cs.cls} cs={cs} />)}

      <div style={{ marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '2.5px solid #17403D',
            borderRadius: 999, padding: '5px 16px', font: '600 15px Mitr,sans-serif', color: '#1E8C86',
            boxShadow: '0 3px 0 rgba(23,64,61,.25)',
          }}>
            <span>💵</span><span>เงินสด</span>
            <span style={{ background: '#B0C5C2', color: '#17403D', borderRadius: 999, padding: '1px 9px', font: '600 12px Mitr,sans-serif' }}>{d.cashCount}</span>
          </div>
          <div style={{ fontSize: 13, color: '#5A7D7A' }}>รวม <b style={{ fontFamily: 'Mitr', color: '#1E8C86' }}>฿{d.cashTotalF}</b> · พอร์ต {d.cashPctF}</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 12 }}>
          {d.cashRows.map((c, i) => (
            <div key={i} style={{
              background: '#fff', borderRadius: 14, borderLeft: '6px solid #B0C5C2', boxShadow: '0 4px 16px rgba(43,168,162,.08)',
              padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12,
            }}>
              {c.appMeta ? (
                <img src={c.appMeta.img} alt={c.appMeta.name} style={{ width: 36, height: 36, flex: 'none', borderRadius: '50%', border: '2px solid #17403D', display: 'block' }} />
              ) : (
                <div style={{ width: 36, height: 36, flex: 'none', borderRadius: '50%', border: '2px solid #17403D', background: '#E8F6F5', display: 'grid', placeItems: 'center', fontSize: 17 }}>🏦</div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</div>
                <div style={{ fontSize: 11.5, color: '#8AA8A5' }}>{c.appMeta?.name ?? ''} · {c.ccy}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ font: '700 16px Mitr,sans-serif', color: '#1E8C86' }}>{c.amountNF}</div>
                <div style={{ fontSize: 11.5, color: '#8AA8A5' }}>{c.subVal}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{
        background: '#1E8C86', borderRadius: 16, padding: '16px 20px', marginTop: 14, display: 'flex',
        gap: 24, flexWrap: 'wrap', color: '#fff', boxShadow: '0 4px 20px rgba(43,168,162,.3)',
      }}>
        <div><div style={{ fontSize: 12, opacity: .75 }}>มูลค่ารวมทุกสินทรัพย์</div><div style={{ font: '700 20px Mitr,sans-serif' }}>฿{d.holdingsTotalTHBF}</div></div>
        <div><div style={{ fontSize: 12, opacity: .75 }}>ต้นทุนส่วนลงทุน</div><div style={{ font: '700 20px Mitr,sans-serif' }}>฿{d.holdingsTotalCostF}</div></div>
        <div><div style={{ fontSize: 12, opacity: .75 }}>กำไร/ขาดทุน</div><div style={{ font: '700 20px Mitr,sans-serif', color: '#FFD23F' }}>{d.holdingsPlF} ({d.holdingsPlPctF})</div></div>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}><div style={{ fontSize: 12, opacity: .75 }}>เงินสดรวม</div><div style={{ font: '700 20px Mitr,sans-serif' }}>฿{d.cashTotalF}</div></div>
      </div>
    </section>
  );
}
