import { useRef } from 'react';
import type { ChangeEvent } from 'react';
import type { SlipQueueItem, SlipQueueItemStatus } from '../hooks/useSlipQueue';

interface SlipUploadCardProps {
  items: SlipQueueItem[];
  activeItem: SlipQueueItem | undefined;
  onFilesSelected: (files: FileList) => void;
  onClear: () => void;
}

const STATUS_BADGE: Record<SlipQueueItemStatus, { label: string; color: string; bg: string }> = {
  pending: { label: 'รอคิว', color: '#5A7D7A', bg: '#EDEFF0' },
  reading: { label: 'กำลังอ่าน', color: '#1E8C86', bg: '#E8F6F5' },
  done: { label: 'พร้อมตรวจสอบ', color: '#27AE60', bg: '#E9F9EF' },
  error: { label: 'อ่านไม่สำเร็จ', color: '#E74C3C', bg: '#FDEAE4' },
};

export function SlipUploadCard({ items, activeItem, onFilesSelected, onClear }: SlipUploadCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) onFilesSelected(e.target.files);
    e.target.value = '';
  };

  const readingItem = items.find((item) => item.status === 'reading');
  const queuedItems = items.filter((item) => item.id !== activeItem?.id);
  const warnings = activeItem?.result?.warnings ?? [];

  return (
    <div style={{
      background: '#FFF8E7', border: '2px dashed rgba(255,210,63,.55)', borderRadius: 16,
      padding: '14px 16px', marginBottom: 18,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <label className="press95" style={{
          display: 'inline-flex', alignItems: 'center', gap: 8, height: 42, padding: '0 18px',
          border: '2px solid rgba(30,140,134,.3)', borderRadius: 999, background: '#fff',
          color: '#1E8C86', font: '600 14px Mitr,sans-serif', cursor: 'pointer', flex: 'none',
        }}>
          📎 อัพโหลดสลิป Dime! (ซื้อ-ขายหุ้นสหรัฐฯ) — เลือกได้หลายไฟล์
          <input ref={inputRef} type="file" accept="image/*" multiple onChange={onFileChange} style={{ display: 'none' }} />
        </label>
        {readingItem && (
          <span style={{ fontSize: 13.5, color: '#5A7D7A' }}>🔍 กำลังอ่านสลิป… {readingItem.progress}%</span>
        )}
        {activeItem && warnings.length === 0 && (
          <span style={{ fontSize: 13.5, color: '#27AE60', fontWeight: 600 }}>✅ อ่านสลิปสำเร็จ — ตรวจสอบข้อมูลด้านล่างก่อนบันทึก</span>
        )}
        {items.length > 0 && (
          <button className="press92" onClick={onClear} style={{
            marginLeft: 'auto', border: 'none', background: 'none', color: '#5A7D7A',
            font: '600 13px Mitr,sans-serif', cursor: 'pointer', textDecoration: 'underline',
          }}>ล้างคิวอัพโหลด</button>
        )}
      </div>
      {activeItem && warnings.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 13, color: '#D45233' }}>
          ⚠️ อ่านข้อมูลได้ไม่ครบ กรุณาตรวจสอบ/กรอกเพิ่มเติม: {warnings.join(', ')}
        </div>
      )}
      {activeItem && (
        <div style={{ marginTop: 6, fontSize: 12.5, color: '#5A7D7A' }}>
          หมายเหตุ: ระบบพยายามอ่าน<b>วันที่-เวลา</b>จากสลิปให้อัตโนมัติ แต่การอ่านเดือนอาจไม่แม่นยำเสมอไป — กรุณาตรวจสอบให้ตรงกับสลิปอีกครั้งก่อนบันทึก
        </div>
      )}
      {queuedItems.length > 0 && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {queuedItems.map((item) => {
            const badge = STATUS_BADGE[item.status];
            return (
              <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#5A7D7A' }}>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.file.name}</span>
                <span style={{
                  padding: '2px 10px', borderRadius: 999, fontWeight: 600, fontSize: 11.5,
                  color: badge.color, background: badge.bg, flex: 'none',
                }}>
                  {badge.label}{item.status === 'reading' ? ` ${item.progress}%` : ''}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
