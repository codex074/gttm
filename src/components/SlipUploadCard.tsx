import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ocrDimeSlipImage, parseDimeSlipText, type DimeSlipParseResult } from '../utils/parseDimeSlip';

interface SlipUploadCardProps {
  onExtract: (result: DimeSlipParseResult) => void;
}

type Status = 'idle' | 'reading' | 'done' | 'error';

export function SlipUploadCard({ onExtract }: SlipUploadCardProps) {
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setStatus('idle');
    setProgress(0);
    setWarnings([]);
    if (inputRef.current) inputRef.current.value = '';
  };

  const onFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus('reading');
    setProgress(0);
    setWarnings([]);
    try {
      const text = await ocrDimeSlipImage(file, setProgress);
      const result = parseDimeSlipText(text);
      onExtract(result);
      setWarnings(result.warnings);
      setStatus('done');
    } catch {
      setStatus('error');
    }
  };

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
          📎 อัพโหลดสลิป Dime! (ซื้อ-ขายหุ้นสหรัฐฯ)
          <input ref={inputRef} type="file" accept="image/*" onChange={onFileChange} style={{ display: 'none' }} />
        </label>
        {status === 'reading' && (
          <span style={{ fontSize: 13.5, color: '#5A7D7A' }}>🔍 กำลังอ่านสลิป… {progress}%</span>
        )}
        {status === 'done' && warnings.length === 0 && (
          <span style={{ fontSize: 13.5, color: '#27AE60', fontWeight: 600 }}>✅ อ่านสลิปสำเร็จ — ตรวจสอบข้อมูลด้านล่างก่อนบันทึก</span>
        )}
        {status === 'error' && (
          <span style={{ fontSize: 13.5, color: '#E74C3C' }}>⚠️ อ่านสลิปไม่สำเร็จ กรุณากรอกข้อมูลด้วยตนเอง</span>
        )}
        {status !== 'idle' && status !== 'reading' && (
          <button className="press92" onClick={reset} style={{
            marginLeft: 'auto', border: 'none', background: 'none', color: '#5A7D7A',
            font: '600 13px Mitr,sans-serif', cursor: 'pointer', textDecoration: 'underline',
          }}>อัพโหลดใหม่</button>
        )}
      </div>
      {status === 'done' && warnings.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 13, color: '#D45233' }}>
          ⚠️ อ่านข้อมูลได้ไม่ครบ กรุณาตรวจสอบ/กรอกเพิ่มเติม: {warnings.join(', ')}
        </div>
      )}
      {status === 'done' && (
        <div style={{ marginTop: 6, fontSize: 12.5, color: '#5A7D7A' }}>
          หมายเหตุ: ระบบไม่ได้ดึง<b>วันที่</b>จากรูปอัตโนมัติ — กรุณาตรวจสอบวันที่ให้ตรงกับสลิป
        </div>
      )}
    </div>
  );
}
