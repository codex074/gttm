import { useState } from 'react';
import { EditTransactionDialog } from '../components/EditTransactionDialog';
import type { Transaction, TxForm } from '../types';
import type { DerivedPortfolio } from '../utils/derive';

const FILTER_KEYS = ['ทั้งหมด', 'ซื้อ', 'ขาย', 'ปันผล', 'ภาษี', 'ฝาก/ถอน', 'อื่นๆ'];

const PAGE_SIZE = 20;

interface HistoryScreenProps {
  d: DerivedPortfolio;
  transactions: Transaction[];
  filter: string;
  setFilter: (f: string) => void;
  updateTransaction: (transactionId: string, form: TxForm) => boolean;
  deleteTransaction: (transactionId: string) => void;
}

export function HistoryScreen({
  d,
  transactions,
  filter,
  setFilter,
  updateTransaction,
  deleteTransaction,
}: HistoryScreenProps) {
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const typeRows = filter === 'ทั้งหมด'
    ? d.txRows
    : filter === 'ฝาก/ถอน'
      ? d.txRows.filter((t) => t.type === 'ฝาก' || t.type === 'ถอน')
      : d.txRows.filter((t) => t.type === filter);
  const normalizedSearch = search.trim().toLocaleLowerCase('th');
  const rows = typeRows.filter((transaction) => {
    const matchesSearch = !normalizedSearch
      || transaction.sym.toLocaleLowerCase('th').includes(normalizedSearch)
      || transaction.assetName.toLocaleLowerCase('th').includes(normalizedSearch);
    const matchesFrom = !fromDate || transaction.dtISO >= fromDate;
    const matchesTo = !toDate || transaction.dtISO <= toDate;
    return matchesSearch && matchesFrom && matchesTo;
  });
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const editingTransaction = editingId
    ? transactions.find((transaction) => transaction.id === editingId) ?? null
    : null;
  const firstVisible = rows.length === 0 ? 0 : ((currentPage - 1) * PAGE_SIZE) + 1;
  const lastVisible = Math.min(currentPage * PAGE_SIZE, rows.length);

  const chooseFilter = (nextFilter: string) => {
    setFilter(nextFilter);
    setPage(1);
  };

  const clearAdvancedFilters = () => {
    setSearch('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const hasAdvancedFilters = Boolean(search || fromDate || toDate);

  return (
    <section className="history-screen">
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, margin: '26px 0 16px', paddingBottom: 10,
        borderBottom: '3px dashed rgba(43,168,162,.3)', flexWrap: 'wrap',
      }}>
        <div style={{ width: 36, height: 36, background: '#E8F6F5', borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 19 }}>📜</div>
        <h2 style={{ margin: 0, font: '600 22px Mitr,sans-serif', color: '#1E8C86' }}>ประวัติรายการซื้อขาย</h2>
        <div style={{ marginLeft: 'auto', fontSize: 13, color: '#5A7D7A' }}>
          แสดง {firstVisible}–{lastVisible} จาก {rows.length} รายการ
        </div>
      </div>

      <div className="history-advanced-filters">
        <label className="history-search-field">
          <span>ค้นหาสินทรัพย์</span>
          <div className="history-search-input">
            <span aria-hidden="true">🔎</span>
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="ชื่อหรือสัญลักษณ์ เช่น NVIDIA, NVDA"
            />
          </div>
        </label>
        <label>
          <span>จากวันที่</span>
          <input
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(event) => {
              setFromDate(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          <span>ถึงวันที่</span>
          <input
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(event) => {
              setToDate(event.target.value);
              setPage(1);
            }}
          />
        </label>
        {hasAdvancedFilters && (
          <button type="button" onClick={clearAdvancedFilters}>ล้างตัวกรอง</button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {FILTER_KEYS.map((fk) => {
          const active = filter === fk;
          return (
            <button
              key={fk}
              type="button"
              className="press94"
              onClick={() => chooseFilter(fk)}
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

      <div className="history-table-scroll" style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(43,168,162,.10)', overflowX: 'auto' }}>
        <div className="history-table-content">
          <div className="history-table-grid" style={{
            display: 'grid', gap: 8, padding: '14px 18px', background: '#E8F6F5',
            fontSize: 12, fontWeight: 700, color: '#1E8C86',
          }}>
            <span>ลำดับ</span><span>วันที่-เวลา</span><span>ประเภท</span><span>สินทรัพย์</span>
            <span style={{ textAlign: 'right' }}>จำนวนเงิน</span><span style={{ textAlign: 'right' }}>ราคา/หน่วย</span>
            <span style={{ textAlign: 'right' }}>จำนวนหน่วย</span><span style={{ textAlign: 'right' }}>กระแสเงินสด</span>
            <span>หมายเหตุ</span><span style={{ textAlign: 'center' }}>จัดการ</span>
          </div>
          {pageRows.map((t) => (
            <div key={t.id} className="history-table-grid" style={{
              display: 'grid', gap: 8, padding: '13px 18px',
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
              <span title={t.assetName} style={{ font: '600 12.5px Mitr,sans-serif', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.sym}</span>
              <span style={{ textAlign: 'right', fontFamily: 'Mitr' }}>{t.amountF}</span>
              <span style={{ textAlign: 'right', fontFamily: 'Mitr', color: '#5A7D7A' }}>{t.priceF}</span>
              <span style={{ textAlign: 'right', fontFamily: 'Mitr', color: '#5A7D7A' }}>{t.sharesF}</span>
              <span style={{ textAlign: 'right', font: '600 13.5px Mitr,sans-serif', color: t.cashColor }}>{t.cashF}</span>
              <span style={{ color: '#8AA8A5', fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.note}</span>
              <button type="button" onClick={() => setEditingId(t.id)} style={{
                border: '1.5px solid rgba(30,140,134,.25)', borderRadius: 999, background: '#fff',
                color: '#1E8C86', padding: '6px 10px', cursor: 'pointer', font: '600 12px Mitr,sans-serif',
              }}>✏️ แก้ไข</button>
            </div>
          ))}
          {pageRows.length === 0 && (
            <div style={{ padding: 36, textAlign: 'center', color: '#8AA8A5' }}>ไม่พบรายการในช่วงเวลานี้</div>
          )}
        </div>
      </div>

      {rows.length > PAGE_SIZE && (
        <nav className="history-pagination" aria-label="หน้าประวัติรายการ">
          <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>← ก่อนหน้า</button>
          <span>หน้า <b>{currentPage}</b> จาก {pageCount}</span>
          <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>ถัดไป →</button>
        </nav>
      )}

      {editingTransaction && (
        <EditTransactionDialog
          key={editingTransaction.id}
          transaction={editingTransaction}
          onClose={() => setEditingId(null)}
          onSave={updateTransaction}
          onDelete={deleteTransaction}
        />
      )}
    </section>
  );
}
