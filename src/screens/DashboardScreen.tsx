import { useState } from 'react';
import type { DerivedPortfolio } from '../utils/derive';

interface DashboardScreenProps {
  d: DerivedPortfolio;
  yearFilter: string;
  quarterFilter: string;
}

export function DashboardScreen({ d, yearFilter, quarterFilter }: DashboardScreenProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const hasYear = yearFilter !== 'ทั้งหมด';
  const hasQuarter = hasYear && quarterFilter !== 'ทั้งปี';
  const scopeName = hasQuarter ? quarterFilter : 'ปีนี้';
  const scopeCaption = hasQuarter ? `${quarterFilter} · พ.ศ. ${yearFilter}` : `ปี พ.ศ. ${yearFilter}`;
  const realizedVal = hasYear ? d.realizedScoped : d.realizedTotal;
  const isRealizedProfit = realizedVal > 0;
  const realizedColor = isRealizedProfit ? '#27AE60' : '#D45233';

  const chartPoints = d.chart.points;
  const hoverPoint = hoverIndex !== null ? chartPoints[hoverIndex] : null;
  const chartHitBounds = chartPoints.map((p, i) => {
    const prev = chartPoints[i - 1];
    const next = chartPoints[i + 1];
    return {
      left: prev ? (prev.x + p.x) / 2 : 48,
      right: next ? (p.x + next.x) / 2 : 648,
    };
  });
  const tooltipW = 148;
  const tooltipH = 44;
  const tooltipX = hoverPoint ? Math.min(660 - tooltipW - 6, Math.max(6, hoverPoint.x - tooltipW / 2)) : 0;
  const tooltipY = hoverPoint ? Math.max(6, hoverPoint.y - tooltipH - 14) : 0;

  return (
    <section>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, margin: '26px 0 16px', paddingBottom: 10,
        borderBottom: '3px dashed rgba(43,168,162,.3)', flexWrap: 'wrap',
      }}>
        <div style={{ width: 36, height: 36, background: '#E8F6F5', borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 19 }}>📊</div>
        <h2 style={{ margin: 0, font: '600 22px Mitr,sans-serif', color: '#1E8C86' }}>ภาพรวมพอร์ต</h2>
        {d.xirrF && (
          <div style={{
            marginLeft: 'auto', background: 'linear-gradient(180deg,#FFE47A,#FFD23F)', borderRadius: 999,
            padding: '7px 18px', font: '600 14px Mitr,sans-serif', color: '#6B4D00', boxShadow: '0 4px 16px rgba(255,210,63,.4)',
            whiteSpace: 'nowrap',
          }}>⚡ XIRR {d.xirrF} ต่อปี</div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 14 }}>
        <div style={{ background: '#fff', borderRadius: 16, borderLeft: '6px solid #2BA8A2', boxShadow: '0 4px 20px rgba(43,168,162,.10)', padding: '16px 18px' }}>
          <div style={{ fontSize: 13, color: '#5A7D7A', fontWeight: 600 }}>◈ มูลค่าพอร์ตรวมทุกสินทรัพย์</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
            <div style={{ font: '700 28px Mitr,sans-serif', color: '#1E8C86' }}>฿{d.totalTHBF}</div>
            <div style={{ fontSize: 13, color: '#5A7D7A' }}>(สินทรัพย์บาท)</div>
          </div>
          {d.totalUSD > 0 && (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
              <div style={{ font: '700 22px Mitr,sans-serif', color: '#17403D' }}>${d.totalUSDF}</div>
              <div style={{ fontSize: 13, color: '#5A7D7A' }}>(หุ้น USD)</div>
            </div>
          )}
        </div>
        <div style={{ background: '#fff', borderRadius: 16, borderLeft: '6px solid #FFD23F', animation: 'glowPulse 2.4s infinite', padding: '16px 18px' }}>
          <div style={{ fontSize: 13, color: '#5A7D7A', fontWeight: 600 }}>△ กำไร/ขาดทุนยังไม่รับรู้</div>
          <div style={{ font: '700 28px Mitr,sans-serif', marginTop: 4, color: d.plColor }}>{d.plF}</div>
          <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2, color: d.plColor }}>{d.plPctF} จากต้นทุน (ไม่รวมเงินสด)</div>
        </div>
        <div style={{ background: '#fff', borderRadius: 16, borderLeft: '6px solid #5DADE2', boxShadow: '0 4px 16px rgba(93,173,226,.18)', padding: '16px 18px' }}>
          <div style={{ fontSize: 13, color: '#5A7D7A', fontWeight: 600 }}>◎ {hasYear ? `ต้นทุนคงเหลือใน${scopeName}` : 'ต้นทุนคงเหลือ (ที่ถือครองอยู่)'}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
            <div style={{ font: '700 28px Mitr,sans-serif', color: '#2E6E9E' }}>฿{hasYear ? d.costScopedF : d.costAllF}</div>
            {!hasYear && <div style={{ fontSize: 13, color: '#5A7D7A' }}>(ต้นทุนบาท)</div>}
          </div>
          {hasYear ? (
            <div style={{ fontSize: 13, color: '#5A7D7A', marginTop: 2 }}>{scopeCaption}</div>
          ) : d.costAllUSD > 0 ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
              <div style={{ font: '700 22px Mitr,sans-serif', color: '#245B80' }}>${d.costAllUSDF}</div>
              <div style={{ fontSize: 13, color: '#5A7D7A' }}>(ต้นทุน USD)</div>
            </div>
          ) : null}
        </div>
      </div>

      <div style={{
        display: 'flex', background: '#fff', borderRadius: 14, boxShadow: '0 2px 12px rgba(23,64,61,.06)',
        marginTop: 12, flexWrap: 'wrap',
      }}>
        <div style={{ flex: '1 1 200px', padding: '12px 18px', borderRight: '1px solid #EEF3F2' }}>
          <div style={{ fontSize: 12, color: '#5A7D7A', fontWeight: 600 }}>🪙 {hasYear ? `รายได้ใน${scopeName}` : 'รายได้รับรู้แล้ว (ปันผล+ขาย)'}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
            <div style={{ font: '700 19px Mitr,sans-serif', color: realizedColor }}>฿{hasYear ? d.realizedScopedF : d.realizedTotalF}</div>
          </div>
          <div style={{ fontSize: 11, color: '#8AA8A5', marginTop: 1 }}>{hasYear ? scopeCaption : `ปันผลสุทธิ ฿${d.divTotalF} · กำไรขาย ฿${d.realizedF}`}</div>
        </div>
        <div style={{ flex: '1 1 200px', padding: '12px 18px', borderRight: '1px solid #EEF3F2' }}>
          <div style={{ fontSize: 12, color: '#5A7D7A', fontWeight: 600 }}>🧾 ค่าธรรมเนียมสะสมทั้งหมด</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
            <div style={{ font: '700 19px Mitr,sans-serif', color: '#5A4E8A' }}>฿{d.feeAllTHBF}</div>
            {d.feeAllUSD > 0 && <div style={{ font: '600 13px Mitr,sans-serif', color: '#8577AD' }}>${d.feeAllUSDF}</div>}
          </div>
          <div style={{ fontSize: 11, color: '#8AA8A5', marginTop: 1 }}>คอมมิชชั่น+VAT</div>
        </div>
        <div style={{ flex: '1 1 200px', padding: '12px 18px' }}>
          <div style={{ fontSize: 12, color: '#5A7D7A', fontWeight: 600 }}>🏦 ยอดซื้อกองทุนลดหย่อนภาษี</div>
          <div style={{ font: '700 19px Mitr,sans-serif', color: '#8A6D00', marginTop: 2 }}>฿{d.taxSavingFundTotalF}</div>
          <div style={{ fontSize: 11, color: '#8AA8A5', marginTop: 1 }}>{hasYear ? `SSF/ThaiESG · ${scopeCaption}` : 'SSF/ThaiESG สะสมทั้งหมด'}</div>
        </div>
      </div>

      <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(43,168,162,.10)', padding: '18px 20px', marginTop: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ font: '600 17px Mitr,sans-serif', color: '#1E8C86' }}>📈 มูลค่าพอร์ตตามเวลา (฿)</div>
            <div style={{ marginTop: 2, fontSize: 10.5, color: '#8AA8A5' }}>
              {d.chart.historyMonthCount > 0
                ? `ใช้ราคาปิดย้อนหลัง ${d.chart.historyMonthCount} เดือน (FX ปัจจุบัน)`
                : 'ยังไม่มีราคาย้อนหลัง จึงประเมินจากราคาปัจจุบัน'}
              {' · '}{d.chart.pointCount} จุดข้อมูล
            </div>
          </div>
          <div style={{ display: 'flex', gap: 14, marginLeft: 'auto', fontSize: 12.5, color: '#5A7D7A', alignItems: 'center' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 18, height: 4, borderRadius: 2, background: '#2BA8A2', display: 'inline-block' }} />มูลค่าพอร์ต
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <span style={{
            padding: '4px 10px', borderRadius: 999, background: '#E8F6F5', color: '#1E8C86',
            font: '600 11px Mitr,sans-serif',
          }}>{d.chart.periodLabel}</span>
          <span style={{ marginLeft: 'auto', fontSize: 11.5, color: '#5A7D7A' }}>
            จุดล่าสุด <strong style={{ color: '#17403D' }}>฿{d.chart.lastValueF}</strong>
          </span>
        </div>
        <svg
          viewBox="0 0 660 250" style={{ width: '100%', height: 'auto', display: 'block', marginTop: 10, touchAction: 'pan-y' }}
          onMouseLeave={() => setHoverIndex(null)}
        >
          {d.chart.yTicks.map((g, i) => (
            <g key={i}>
              <line x1={48} x2={648} y1={g.y} y2={g.y} style={{ stroke: '#E3F0EE', strokeWidth: 1.5 }} />
              <text x={42} y={g.ty} style={{ fill: '#8AA8A5', fontSize: 11, textAnchor: 'end', fontFamily: 'Mitr' }}>{g.label}</text>
            </g>
          ))}
          <path d={d.chart.areaPath} style={{ fill: 'rgba(43,168,162,.12)' }} />
          <path d={d.chart.valuePath} style={{ fill: 'none', stroke: '#2BA8A2', strokeWidth: 3.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          <circle cx={d.chart.lastX} cy={d.chart.lastY} r={7} style={{ fill: '#FFD23F', stroke: '#17403D', strokeWidth: 2.5 }} />
          {d.chart.xTicks.map((g, i) => (
            <text key={i} x={g.x} y={244} style={{ fill: '#8AA8A5', fontSize: 11, textAnchor: 'middle', fontFamily: 'Mitr' }}>{g.label}</text>
          ))}

          {chartPoints.map((_, i) => (
            <rect
              key={i}
              x={chartHitBounds[i].left}
              y={16}
              width={Math.max(1, chartHitBounds[i].right - chartHitBounds[i].left)}
              height={218 - 16}
              style={{ fill: 'transparent', cursor: 'pointer' }}
              onMouseEnter={() => setHoverIndex(i)}
              onClick={() => setHoverIndex((current) => (current === i ? null : i))}
            />
          ))}

          {hoverPoint && (
            <g style={{ pointerEvents: 'none' }}>
              <line x1={hoverPoint.x} x2={hoverPoint.x} y1={16} y2={218} style={{ stroke: '#B9D6D3', strokeWidth: 1, strokeDasharray: '3 3' }} />
              <circle cx={hoverPoint.x} cy={hoverPoint.y} r={5.5} style={{ fill: '#fff', stroke: '#1E8C86', strokeWidth: 3 }} />
              <rect x={tooltipX} y={tooltipY} width={tooltipW} height={tooltipH} rx={10} style={{ fill: '#17403D', opacity: 0.96 }} />
              <text x={tooltipX + 12} y={tooltipY + 20} style={{ fill: '#9FD0CC', fontSize: 10.5, fontFamily: 'Noto Sans Thai,sans-serif' }}>{hoverPoint.dateLabel}</text>
              <text x={tooltipX + 12} y={tooltipY + 38} style={{ fill: '#fff', fontSize: 13, fontWeight: 700, fontFamily: 'Mitr,sans-serif' }}>฿{hoverPoint.valueF}</text>
            </g>
          )}
        </svg>
      </div>

      <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(43,168,162,.10)', padding: '18px 20px', marginTop: 14 }}>
        <div style={{ font: '600 17px Mitr,sans-serif', color: '#1E8C86' }}>📊 การเติบโตรายไตรมาส</div>
        {!hasYear ? (
          <div style={{ marginTop: 14, padding: '22px 12px', textAlign: 'center', color: '#8AA8A5', background: '#F7FBFA', borderRadius: 12 }}>
            เลือกปีเพื่อดูการเติบโตรายไตรมาส
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16 }}>
            {d.quarterly.map((quarter) => (
              <div key={quarter.label}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ font: '600 13px Mitr,sans-serif', width: 32 }}>{quarter.label}</span>
                  <div style={{ flex: 1, height: 18, background: '#EFF8F7', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ height: 18, width: `${quarter.widthPct}%`, background: quarter.netColor, borderRadius: 999, transition: 'width .5s ease' }} />
                  </div>
                  <span style={{ width: 112, textAlign: 'right', font: '700 13px Mitr,sans-serif', color: quarter.netColor }}>{quarter.netF}</span>
                </div>
                <div style={{ marginLeft: 42, marginTop: 3, fontSize: 11.5, color: '#8AA8A5' }}>
                  ซื้อ ฿{quarter.buyF} · ขาย ฿{quarter.sellF} · ปันผลสุทธิ {quarter.divF}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(310px,1fr))', gap: 14, marginTop: 14 }}>
        <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(43,168,162,.10)', padding: '18px 20px' }}>
          <div style={{ font: '600 17px Mitr,sans-serif', color: '#1E8C86' }}>🍩 สัดส่วนตามประเภทสินทรัพย์</div>
          <div style={{ display: 'flex', gap: 20, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
            <div style={{
              width: 170, height: 170, borderRadius: '50%', flex: 'none', background: d.donutGradient,
              display: 'grid', placeItems: 'center', boxShadow: '0 4px 20px rgba(43,168,162,.2)',
            }}>
              <div style={{ width: 100, height: 100, borderRadius: '50%', background: '#fff', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
                <div>
                  <div style={{ font: '700 20px Mitr,sans-serif', color: '#1E8C86' }}>{d.totalShortF}</div>
                  <div style={{ fontSize: 11.5, color: '#5A7D7A' }}>มูลค่ารวม</div>
                </div>
              </div>
            </div>
            <div style={{ flex: 1, minWidth: 190, display: 'flex', flexDirection: 'column', gap: 9 }}>
              {d.donutLegend.map((seg) => (
                <div key={seg.cls} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <span style={{ width: 12, height: 12, borderRadius: 4, flex: 'none', background: seg.color, display: 'inline-block' }} />
                  <span style={{ flex: 'none' }}>{seg.icon}</span>
                  <span style={{ fontWeight: 600 }}>{seg.label}</span>
                  <span style={{ color: '#8AA8A5', fontSize: 12 }}>฿{seg.valF}</span>
                  <span style={{ color: '#5A7D7A', marginLeft: 'auto', fontWeight: 600 }}>{seg.pctF}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(43,168,162,.10)', padding: '18px 20px' }}>
          <div style={{ font: '600 17px Mitr,sans-serif', color: '#1E8C86' }}>⚖️ กำไร/ขาดทุนรายตัว (เทียบเป็น ฿)</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 }}>
            {d.plBars.map((b) => (
              <div key={b.sym} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ font: '600 12px Mitr,sans-serif', width: 86, flex: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.sym}</span>
                <div style={{ flex: 1, height: 18, background: '#EFF8F7', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ height: 18, borderRadius: 999, width: b.widthPct + '%', background: b.color, transition: 'width .5s ease' }} />
                </div>
                <span style={{ fontSize: 13, fontWeight: 700, width: 88, textAlign: 'right', color: b.color }}>{b.plF}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
