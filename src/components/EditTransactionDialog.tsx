import { useState, type ChangeEvent } from 'react';
import { clsMeta } from '../data/seed';
import type { AssetClass, Transaction, TxForm } from '../types';

const CLASS_ORDER: AssetClass[] = ['stock', 'fund', 'gold', 'cash'];

const fieldStyle = {
  width: '100%',
  background: '#FFF8E7',
  border: '2px solid rgba(30,140,134,.18)',
  borderRadius: 12,
  padding: '11px 13px',
  fontSize: 14,
  color: '#1E3D3B',
  outline: 'none',
} as const;

interface EditTransactionDialogProps {
  transaction: Transaction;
  onClose: () => void;
  onSave: (transactionId: string, form: TxForm) => boolean;
  onDelete: (transactionId: string) => void;
}

export function EditTransactionDialog({
  transaction,
  onClose,
  onSave,
  onDelete,
}: EditTransactionDialogProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [form, setForm] = useState<TxForm>({
    date: transaction.dtISO,
    time: transaction.time,
    cls: transaction.cls,
    ccy: transaction.ccy,
    type: transaction.type,
    sym: transaction.sym,
    amount: String(transaction.amount),
    price: transaction.price > 0 ? String(transaction.price) : '',
    shares: transaction.shares > 0 ? String(transaction.shares) : '',
    fee: transaction.fee > 0 ? String(transaction.fee) : '',
    note: transaction.note,
  });

  const onText = (key: keyof TxForm) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  const setClass = (cls: AssetClass) => {
    setForm((current) => ({
      ...current,
      cls,
      ccy: cls === 'stock' ? current.ccy : 'THB',
      type: cls === 'cash'
        ? (current.type === 'ถอน' ? 'ถอน' : 'ฝาก')
        : (current.type === 'ฝาก' || current.type === 'ถอน' ? 'ซื้อ' : current.type),
    }));
  };

  const saveAndClose = () => {
    if (onSave(transaction.id, form)) onClose();
  };

  const deleteAndClose = () => {
    onDelete(transaction.id);
    onClose();
  };

  return (
    <div className="transaction-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div
        className="transaction-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-transaction-title"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <div style={{ width: 38, height: 38, borderRadius: 10, background: '#E8F6F5', display: 'grid', placeItems: 'center' }}>✏️</div>
          <div>
            <h3 id="edit-transaction-title" style={{ margin: 0, color: '#1E8C86', font: '600 19px Mitr,sans-serif' }}>แก้ไขรายการ</h3>
            <div style={{ color: '#8AA8A5', fontSize: 12 }}>ลำดับ #{transaction.no}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="ปิดหน้าต่าง" style={{
            marginLeft: 'auto', width: 36, height: 36, borderRadius: '50%', border: 'none',
            background: '#EEF5F4', color: '#5A7D7A', cursor: 'pointer', fontSize: 18,
          }}>×</button>
        </div>

        <div className="edit-class-picker">
          {CLASS_ORDER.map((cls) => {
            const meta = clsMeta[cls];
            const active = form.cls === cls;
            return (
              <button type="button" key={cls} onClick={() => setClass(cls)} style={{
                borderRadius: 999, padding: '8px 12px', cursor: 'pointer', font: '600 12px Mitr,sans-serif',
                border: active ? '2px solid #17403D' : '2px solid rgba(30,140,134,.18)',
                background: active ? meta.color : '#fff', color: active ? '#17403D' : '#5A7D7A',
              }}>{meta.icon} {meta.label}</button>
            );
          })}
        </div>

        <div className="edit-transaction-grid">
          <label>วันที่
            <input type="date" className="input-focus" value={form.date} onChange={onText('date')} style={fieldStyle} />
          </label>
          <label>เวลา
            <input type="time" className="input-focus" value={form.time} onChange={onText('time')} style={fieldStyle} />
          </label>
          <label>ประเภทรายการ
            <select className="input-focus" value={form.type} onChange={onText('type')} style={fieldStyle}>
              {form.cls === 'cash' ? (
                <>
                  <option value="ฝาก">ฝากเข้า</option>
                  <option value="ถอน">ถอนออก</option>
                </>
              ) : (
                <>
                  <option value="ซื้อ">ซื้อ</option>
                  <option value="ขาย">ขาย</option>
                  <option value="ปันผล">ปันผล</option>
                  <option value="ภาษี">ภาษี</option>
                  <option value="อื่นๆ">อื่นๆ</option>
                </>
              )}
            </select>
          </label>
          <label>สกุลเงิน
            <select className="input-focus" value={form.ccy} onChange={onText('ccy')} style={fieldStyle}>
              <option value="USD">USD ($)</option>
              <option value="THB">บาท (฿)</option>
            </select>
          </label>
          <label>สินทรัพย์/บัญชี
            <input className="input-focus" value={form.sym} onChange={onText('sym')} style={fieldStyle} />
          </label>
          <label>จำนวนเงิน
            <input type="number" step="0.01" className="input-focus" value={form.amount} onChange={onText('amount')} style={fieldStyle} />
          </label>
          {form.cls !== 'cash' && (
            <label>ราคาต่อหน่วย
              <input type="number" step="0.001" className="input-focus" value={form.price} onChange={onText('price')} style={fieldStyle} />
            </label>
          )}
          {form.cls !== 'cash' && (
            <label>จำนวนหน่วย (เว้นว่าง = คำนวณจากจำนวนเงิน÷ราคา)
              <input type="number" step="0.0001" className="input-focus" value={form.shares} onChange={onText('shares')} style={fieldStyle} />
            </label>
          )}
          {form.cls !== 'cash' && (form.type === 'ซื้อ' || form.type === 'ขาย') && (
            <label>ค่าธรรมเนียม (คอมมิชชั่น+VAT)
              <input type="number" step="0.01" className="input-focus" value={form.fee} onChange={onText('fee')} style={fieldStyle} />
              {(() => {
                const amount = parseFloat(form.amount) || 0;
                const fee = parseFloat(form.fee) || 0;
                return amount > 0 && fee >= amount
                  ? <div style={{ marginTop: 6, fontSize: 12, color: '#D45233' }}>⚠️ ค่าธรรมเนียมมากกว่าหรือเท่ากับจำนวนเงิน</div>
                  : null;
              })()}
            </label>
          )}
          <label className="edit-note-field">หมายเหตุ
            <input className="input-focus" value={form.note} onChange={onText('note')} style={fieldStyle} />
          </label>
        </div>

        {confirmDelete ? (
          <div className="delete-confirmation">
            <span>ยืนยันลบรายการนี้หรือไม่?</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => setConfirmDelete(false)}>ยกเลิก</button>
              <button type="button" className="danger" onClick={deleteAndClose}>ยืนยันลบ</button>
            </div>
          </div>
        ) : (
          <div className="edit-transaction-actions">
            <button type="button" className="delete-transaction-button" onClick={() => setConfirmDelete(true)}>🗑️ ลบรายการ</button>
            <button type="button" className="save-transaction-button" onClick={saveAndClose}>💾 บันทึกการแก้ไข</button>
          </div>
        )}
      </div>
    </div>
  );
}
