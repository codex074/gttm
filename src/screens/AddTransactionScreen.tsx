import type { ChangeEvent } from 'react';
import { clsMeta } from '../data/seed';
import { SlipUploadCard } from '../components/SlipUploadCard';
import { useSlipQueue } from '../hooks/useSlipQueue';
import type { AssetClass, PortfolioState } from '../types';
import { f0, f4, nowHHMM, signedNative, toTHB, todayISO } from '../utils/format';
import type { DimeSlipParseResult } from '../utils/parseDimeSlip';

interface AddTransactionScreenProps {
  state: PortfolioState;
  setFormField: <K extends keyof PortfolioState['form']>(key: K, value: PortfolioState['form'][K]) => void;
  setFormCls: (cls: AssetClass) => void;
  amtMinus: () => void;
  amtPlus: () => void;
  clearForm: () => void;
  save: () => boolean;
}

const CLS_ORDER: AssetClass[] = ['stock', 'fund', 'gold', 'cash'];

const inputStyle = {
  width: '100%', background: '#FFF8E7', border: '2px solid rgba(30,140,134,.18)', borderRadius: 12,
  padding: '12px 14px', fontSize: 15, color: '#1E3D3B', outline: 'none',
} as const;

export function AddTransactionScreen({ state, setFormField, setFormCls, amtMinus, amtPlus, clearForm, save }: AddTransactionScreenProps) {
  const F = state.form;
  const isCashCls = F.cls === 'cash';

  const symLabel = isCashCls ? 'ชื่อบัญชี/แหล่งเงิน' : F.cls === 'fund' ? 'ชื่อกองทุน' : F.cls === 'gold' ? 'สัญลักษณ์ทองคำ' : 'สัญลักษณ์หุ้น';
  const symPlaceholder = isCashCls ? 'เช่น เงินฝากออมทรัพย์' : F.cls === 'fund' ? 'เช่น K-CHANGE-A(A)' : F.cls === 'gold' ? 'เช่น GOLD96.5' : 'เช่น NVDA';
  const amtLabel = 'จำนวนเงิน (' + (F.ccy === 'USD' ? 'USD' : 'บาท') + ')';
  const priceLabel = F.cls === 'fund' ? 'NAV ต่อหน่วย' : F.cls === 'gold' ? 'ราคาต่อกรัม' : 'ราคาต่อหน่วย';
  const unitsLabel = F.cls === 'gold' ? 'จำนวนกรัม' : F.cls === 'fund' ? 'จำนวนหน่วย' : 'จำนวนหุ้น';

  const symOptions = isCashCls ? state.cash.map((c) => c.name) : state.holdings.filter((h) => h.cls === F.cls).map((h) => h.sym);

  const amt = parseFloat(F.amount) || 0;
  const prc = parseFloat(F.price) || 0;
  const fee = parseFloat(F.fee) || 0;
  const manualShares = parseFloat(F.shares) || 0;
  const grossForShares = F.type === 'ซื้อ'
    ? Math.max(0, amt - fee)
    : F.type === 'ขาย'
      ? amt + fee
      : amt;
  const pShares = manualShares > 0 ? manualShares : (!isCashCls && prc > 0 ? grossForShares / prc : 0);
  let pCash = 0;
  if (F.type === 'ซื้อ' || F.type === 'ภาษี' || F.type === 'ถอน') pCash = -Math.abs(amt);
  else if (F.type === 'ขาย' || F.type === 'ปันผล' || F.type === 'ฝาก') pCash = Math.abs(amt);
  else pCash = amt;
  const previewShares = pShares > 0 ? f4(pShares) : '—';
  const previewSharesIsManual = manualShares > 0;
  const previewCash = signedNative(pCash, F.ccy);
  const previewCashColor = pCash >= 0 ? '#27AE60' : '#E74C3C';
  const previewTHB = f0(toTHB(Math.abs(amt), F.ccy, state.fx));
  const feeTooHigh = !isCashCls && (F.type === 'ซื้อ' || F.type === 'ขาย') && amt > 0 && fee >= amt;

  const onText = <K extends keyof PortfolioState['form']>(key: K) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFormField(key, e.target.value as PortfolioState['form'][K]);

  const onSlipExtract = (result: DimeSlipParseResult) => {
    setFormCls('stock');
    setFormField('ccy', 'USD');
    setFormField('type', result.type);
    if (result.sym) setFormField('sym', result.sym);
    // Always set both explicitly (never leave one unset) — otherwise an unresolved
    // date/time on this slip would silently keep whatever a *previous* queued
    // slip left behind, pairing this slip's data with another slip's date or time.
    // Falling back to today/now matches what these fields would already default
    // to without this feature, rather than inventing a new guess.
    setFormField('date', result.dateISO ?? todayISO());
    setFormField('time', result.time ?? nowHHMM());
    if (result.price != null) setFormField('price', String(result.price));
    if (result.shares != null) setFormField('shares', String(result.shares));
    if (result.fee != null) setFormField('fee', String(result.fee));
    if (result.amount != null) setFormField('amount', String(result.amount));
  };

  const slipQueue = useSlipQueue(onSlipExtract);

  const onSave = () => {
    // save() always advances the queue when it succeeds, but a "success" could be an
    // unrelated transaction the user typed by hand while a slip just happened to be
    // sitting active (e.g. logging a cash deposit instead of reviewing the queued
    // trade) — advancing there would silently drop the still-unsaved slip from the
    // queue. Only treat the save as "done with this slip" when the form still looks
    // like that slip's own data (same symbol, still a stock trade); anything else
    // isn't touched, so mismatched saves just leave the item queued for later.
    const activeSym = slipQueue.activeItem?.result?.sym;
    const savedTheActiveSlip = !activeSym
      || (state.form.cls === 'stock' && state.form.sym.trim().toUpperCase() === activeSym.toUpperCase());
    if (save() && savedTheActiveSlip) slipQueue.advance();
  };

  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '26px 0 16px', paddingBottom: 10, borderBottom: '3px dashed rgba(43,168,162,.3)' }}>
        <div style={{ width: 36, height: 36, background: '#E8F6F5', borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 19 }}>➕</div>
        <h2 style={{ margin: 0, font: '600 22px Mitr,sans-serif', color: '#1E8C86' }}>เพิ่มรายการใหม่</h2>
      </div>
      <div className="transaction-card" style={{ background: '#fff', borderRadius: 20, boxShadow: '0 4px 20px rgba(43,168,162,.10)', padding: 24, maxWidth: 720 }}>
        <div className="transaction-hint" style={{
          display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, color: '#5A7D7A', background: '#E8F6F5',
          borderRadius: 12, padding: '10px 14px', marginBottom: 20,
        }}>
          <img src="/icons/dime.png" alt="Dime!" style={{ width: 28, height: 28, flex: 'none', borderRadius: '50%', border: '2px solid #17403D', display: 'block' }} />
          <span>💡 <b>จำนวนเงิน</b> = ยอดที่จ่าย/ได้รับจริงทั้งหมด (รวมค่าธรรมเนียมตอนซื้อ, หักค่าธรรมเนียมแล้วตอนขาย) — กรอก<b>ค่าธรรมเนียม</b>แยกไว้ ระบบจะคำนวณ<b>จำนวนหน่วย</b>ให้ถูกต้องอัตโนมัติ หรือจะกรอก<b>จำนวนหน่วยจริง</b>เองก็ได้</span>
        </div>

        <SlipUploadCard
          items={slipQueue.items}
          activeItem={slipQueue.activeItem}
          onFilesSelected={slipQueue.addFiles}
          onClear={slipQueue.clearAll}
        />

        <div className="asset-class-picker" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
          {CLS_ORDER.map((cls) => {
            const active = F.cls === cls;
            const m = clsMeta[cls];
            return (
              <button
                key={cls}
                className="press94"
                onClick={() => setFormCls(cls)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 7, padding: '9px 18px', borderRadius: 999,
                  cursor: 'pointer', font: '600 14px Mitr,sans-serif', transition: 'all .2s',
                  ...(active
                    ? { border: '2.5px solid #17403D', background: m.color, color: '#17403D', boxShadow: '0 3px 0 rgba(23,64,61,.3)' }
                    : { border: '2px solid rgba(30,140,134,.2)', background: '#fff', color: '#5A7D7A' }),
                }}
              >
                <span>{m.icon}</span><span>{m.label}</span>
              </button>
            );
          })}
        </div>

        <div className="transaction-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>วันที่</div>
            <input type="date" className="input-focus" value={F.date} onChange={onText('date')} style={inputStyle} />
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>เวลา (ไม่บังคับ)</div>
            <input type="time" className="input-focus" value={F.time} onChange={onText('time')} style={inputStyle} />
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>ประเภทรายการ</div>
            {isCashCls ? (
              <select className="input-focus" value={F.type} onChange={onText('type')} style={inputStyle}>
                <option value="ฝาก">ฝากเข้า</option>
                <option value="ถอน">ถอนออก</option>
              </select>
            ) : (
              <select className="input-focus" value={F.type} onChange={onText('type')} style={inputStyle}>
                <option value="ซื้อ">ซื้อ</option>
                <option value="ขาย">ขาย</option>
                <option value="ปันผล">ปันผล</option>
                <option value="ภาษี">ภาษี</option>
                <option value="อื่นๆ">อื่นๆ (ค่าธรรมเนียม)</option>
              </select>
            )}
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>สกุลเงิน</div>
            <select className="input-focus" value={F.ccy} onChange={onText('ccy')} style={inputStyle}>
              <option value="USD">USD ($)</option>
              <option value="THB">บาท (฿)</option>
            </select>
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>{symLabel}</div>
            <input list="symlist" className="input-focus" value={F.sym} onChange={onText('sym')} placeholder={symPlaceholder} style={inputStyle} />
            <datalist id="symlist">
              {symOptions.map((s) => <option key={s} value={s} />)}
            </datalist>
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>{amtLabel}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
              <button className="press92" onClick={amtMinus} style={{
                width: 46, flex: 'none', border: '2px solid rgba(212,82,51,.35)', background: '#FFECE5', color: '#D45233',
                borderRadius: 12, font: '700 20px Mitr,sans-serif', cursor: 'pointer',
              }}>−</button>
              <input type="number" step="0.01" className="input-focus" value={F.amount} onChange={onText('amount')} placeholder="0.00" style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
              <button className="press92" onClick={amtPlus} style={{
                width: 46, flex: 'none', border: '2px solid rgba(43,168,162,.35)', background: '#E8F6F5', color: '#1E8C86',
                borderRadius: 12, font: '700 20px Mitr,sans-serif', cursor: 'pointer',
              }}>+</button>
            </div>
          </div>
          {!isCashCls && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>{priceLabel}</div>
              <input type="number" step="0.001" className="input-focus" value={F.price} onChange={onText('price')} placeholder="0.000" style={inputStyle} />
            </div>
          )}
          {!isCashCls && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>{unitsLabel} (ไม่บังคับ — เว้นว่างให้คำนวณอัตโนมัติ)</div>
              <input type="number" step="0.0001" className="input-focus" value={F.shares} onChange={onText('shares')} placeholder="เว้นว่าง = คำนวณจากจำนวนเงิน÷ราคา" style={inputStyle} />
            </div>
          )}
          {!isCashCls && (F.type === 'ซื้อ' || F.type === 'ขาย') && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>ค่าธรรมเนียม (คอมมิชชั่น+VAT, ไม่บังคับ)</div>
              <input type="number" step="0.01" className="input-focus" value={F.fee} onChange={onText('fee')} placeholder="0.00" style={inputStyle} />
            </div>
          )}
          <div style={{ gridColumn: '1/-1' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>หมายเหตุ (ไม่บังคับ)</div>
            <input className="input-focus" value={F.note} onChange={onText('note')} placeholder="เช่น DCA ประจำสัปดาห์" style={inputStyle} />
          </div>
        </div>

        <div className="transaction-preview" style={{
          marginTop: 18, background: '#E8F6F5', border: '2px dashed rgba(43,168,162,.35)', borderRadius: 14,
          padding: '12px 16px', display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 14,
        }}>
          <span>🔢 จำนวนหน่วย {previewSharesIsManual ? '' : '≈ '}<b style={{ fontFamily: 'Mitr' }}>{previewShares}</b></span>
          <span>💸 กระแสเงินสด <b style={{ fontFamily: 'Mitr', color: previewCashColor }}>{previewCash}</b></span>
          <span>🇹🇭 ≈ <b style={{ fontFamily: 'Mitr' }}>฿{previewTHB}</b></span>
        </div>
        {feeTooHigh && (
          <div style={{
            marginTop: 10, background: '#FDEAE4', border: '2px dashed rgba(212,82,51,.35)', borderRadius: 14,
            padding: '10px 16px', fontSize: 13.5, color: '#D45233',
          }}>⚠️ ค่าธรรมเนียมมากกว่าหรือเท่ากับจำนวนเงิน — กรุณาตรวจสอบก่อนบันทึก</div>
        )}

        <div className="transaction-actions" style={{ display: 'flex', gap: 12, marginTop: 20, flexWrap: 'wrap' }}>
          <button className="press95 btn-save" onClick={onSave} style={{
            flex: 1, minWidth: 220, height: 54, border: 'none', borderRadius: 999,
            background: 'linear-gradient(180deg,#FFE47A,#FFD23F)', color: '#6B4D00', font: '600 18px Mitr,sans-serif',
            cursor: 'pointer', boxShadow: '0 4px 20px rgba(255,210,63,.4)', letterSpacing: 1,
            transition: 'transform .2s cubic-bezier(.34,1.56,.64,1)',
          }}>🪙 บันทึกรายการ</button>
          <button className="press95" onClick={clearForm} style={{
            height: 54, padding: '0 26px', border: '2px solid rgba(30,140,134,.25)', borderRadius: 999,
            background: '#fff', color: '#1E8C86', font: '600 15px Mitr,sans-serif', cursor: 'pointer',
          }}>ล้างฟอร์ม</button>
        </div>
      </div>
    </section>
  );
}
