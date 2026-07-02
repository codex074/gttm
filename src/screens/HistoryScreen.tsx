import type { DerivedPortfolio } from '../utils/derive';

const FILTER_KEYS = ['ทั้งหมด', 'ซื้อ', 'ขาย', 'ปันผล', 'ภาษี', 'ฝาก/ถอน', 'อื่นๆ'];

const COLS = '52px 130px 84px 130px 100px 100px 100px 110px 1fr';

interface HistoryScreenProps {
  d: DerivedPortfolio;
  filter: string;
  setFilter: (f: string) => void;
}

export function HistoryScreen({ d, filter, setFilter }: HistoryScreenProps) {
  const rows = filter === 'ทั้งหมด'
    ? d.txRows
    : filter === 'ฝาก/ถอน'
      ? d.txRows.filter((t) => t.type === 'ฝาก' || t.type === 'ถอน')
      : d.txRows.filter((t) => t.type === filter);

  return (
    <section>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, margin: '26px 0 16px', paddingBottom: 10,
        borderBottom: '3px dashed rgba(43,168,162,.3)', flexWrap: 'wrap',
      }}>
        <div style={{ width: 36, height: 36, background: '#E8F6F5', borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 19 }}>📜</div>
        <h2 style={{ margin: 0, font: '600 22px Mitr,sans-serif', color: '#1E8C86' }}>ประวัติรายการซื้อขาย</h2>
        <div style={{ marginLeft: 'auto', fontSize: 13, color: '#5A7D7A' }}>{rows.length} รายการ</div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {FILTER_KEYS.map((fk) => {
          const active = filter === fk;
          return (
            <button
              key={fk}
              className="press94"
              onClick={() => setFilter(fk)}
              style={{
                padding: '8px 18px', borderRadius: 999, border: 'none', cursor: 'pointer',
                font: '600 13.5px Mitr,sans-serif', transition: 'all .2s',
                ...(active
                  ? { background: '#2BA8A2', color: '#fff', boxShadow: '0 4px 16px rgba(43,168,162,.35)' }
                  : { background: '#fff', color: '#5A7D7A', boxShadow: '0 2px 8px rgba(0,0,0,.06)' }),
              }}
            >{fk}</button>
          );
        })}
      </div>

      <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(43,168,162,.10)', overflowX: 'auto' }}>
        <div style={{ minWidth: 880 }}>
          <div style={{
            display: 'grid', gridTemplateColumns: COLS, gap: 8, padding: '14px 18px', background: '#E8F6F5',
            fontSize: 12, fontWeight: 700, color: '#1E8C86',
          }}>
            <span>ลำดับ</span><span>วันที่-เวลา</span><span>ประเภท</span><span>สินทรัพย์</span>
            <span style={{ textAlign: 'right' }}>จำนวนเงิน</span><span style={{ textAlign: 'right' }}>ราคา/หน่วย</span>
            <span style={{ textAlign: 'right' }}>จำนวนหน่วย</span><span style={{ textAlign: 'right' }}>กระแสเงินสด</span><span>หมายเหตุ</span>
          </div>
          {rows.map((t) => (
            <div key={t.no} style={{
              display: 'grid', gridTemplateColumns: COLS, gap: 8, padding: '13px 18px',
              borderTop: '1.5px dashed rgba(43,168,162,.15)', fontSize: 13.5, alignItems: 'center',
            }}>
              <span style={{ color: '#8AA8A5', fontFamily: 'Mitr' }}>{t.no}</span>
              <span style={{ color: '#5A7D7A', fontSize: 12.5 }}>{t.dt}</span>
              <span>
                <span style={{
                  display: 'inline-block', background: t.badgeColors[0], color: t.badgeColors[1],
                  borderRadius: 999, padding: '3px 12px', font: '600 12px Mitr,sans-serif',
                }}>{t.type}</span>
              </span>
              <span style={{ font: '600 12.5px Mitr,sans-serif', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.sym}</span>
              <span style={{ textAlign: 'right', fontFamily: 'Mitr' }}>{t.amountF}</span>
              <span style={{ textAlign: 'right', fontFamily: 'Mitr', color: '#5A7D7A' }}>{t.priceF}</span>
              <span style={{ textAlign: 'right', fontFamily: 'Mitr', color: '#5A7D7A' }}>{t.sharesF}</span>
              <span style={{ textAlign: 'right', font: '600 13.5px Mitr,sans-serif', color: t.cashColor }}>{t.cashF}</span>
              <span style={{ color: '#8AA8A5', fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.note}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
