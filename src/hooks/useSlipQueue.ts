import { useCallback, useEffect, useRef, useState } from 'react';
import { ocrDimeSlipImage, parseDimeSlipText, type DimeSlipParseResult } from '../utils/parseDimeSlip';

export type SlipQueueItemStatus = 'pending' | 'reading' | 'done' | 'error';

export interface SlipQueueItem {
  id: string;
  file: File;
  status: SlipQueueItemStatus;
  progress: number;
  result?: DimeSlipParseResult;
}

const newId = () => `slip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Queues multiple slip images, OCRs them one at a time (each ocrDimeSlipImage
 * call spins up its own Tesseract worker, so true parallelism would mean N
 * concurrent WASM workers), and auto-applies the earliest parsed-but-not-yet-
 * reviewed item to the caller's form via onExtract. Only one item is ever
 * "active" at a time; advance() hands off to the next one after a save.
 */
export function useSlipQueue(onExtract: (result: DimeSlipParseResult) => void) {
  const [items, setItems] = useState<SlipQueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const processingRef = useRef(false);
  const appliedIdRef = useRef<string | null>(null);
  const onExtractRef = useRef(onExtract);
  onExtractRef.current = onExtract;

  useEffect(() => {
    if (processingRef.current) return;
    const next = items.find((item) => item.status === 'pending');
    if (!next) return;
    processingRef.current = true;
    setItems((prev) => prev.map((item) => (item.id === next.id ? { ...item, status: 'reading' } : item)));
    (async () => {
      try {
        const ocr = await ocrDimeSlipImage(next.file, (progress) => {
          setItems((prev) => prev.map((item) => (item.id === next.id ? { ...item, progress } : item)));
        });
        const result: DimeSlipParseResult = { ...parseDimeSlipText(ocr.text), dateISO: ocr.dateISO, time: ocr.time };
        if (!result.dateISO) {
          result.warnings = [
            ...result.warnings,
            result.time ? 'อ่านเดือนจากสลิปไม่ได้ กรุณาตรวจสอบวันที่' : 'ไม่พบวันที่/เวลาส่งคำสั่งจากสลิป กรุณากรอกด้วยตนเอง',
          ];
        }
        setItems((prev) => prev.map((item) => (item.id === next.id ? { ...item, status: 'done', progress: 100, result } : item)));
      } catch {
        setItems((prev) => prev.map((item) => (item.id === next.id ? { ...item, status: 'error' } : item)));
      } finally {
        processingRef.current = false;
      }
    })();
  }, [items]);

  useEffect(() => {
    if (activeId !== null) return;
    const first = items.find((item) => item.status === 'done');
    if (first) setActiveId(first.id);
  }, [items, activeId]);

  useEffect(() => {
    if (activeId === null || appliedIdRef.current === activeId) return;
    const active = items.find((item) => item.id === activeId);
    if (active?.result) {
      appliedIdRef.current = activeId;
      onExtractRef.current(active.result);
    }
  }, [activeId, items]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const newItems: SlipQueueItem[] = Array.from(files).map((file) => ({
      id: newId(),
      file,
      status: 'pending',
      progress: 0,
    }));
    if (newItems.length === 0) return;
    setItems((prev) => [...prev, ...newItems]);
  }, []);

  const advance = useCallback(() => {
    setItems((prev) => prev.filter((item) => item.id !== activeId));
    setActiveId(null);
  }, [activeId]);

  const clearAll = useCallback(() => {
    setItems([]);
    setActiveId(null);
    appliedIdRef.current = null;
  }, []);

  const activeItem = items.find((item) => item.id === activeId);

  return { items, activeItem, addFiles, advance, clearAll };
}
