import type { TabId } from '../types';

const TAB_DEFS: { id: TabId; icon: string; label: string }[] = [
  { id: 'dashboard', icon: '📊', label: 'แดชบอร์ด' },
  { id: 'holdings', icon: '🏆', label: 'พอร์ตของฉัน' },
  { id: 'add', icon: '➕', label: 'เพิ่มรายการ' },
  { id: 'log', icon: '📜', label: 'ประวัติ' },
  { id: 'prices', icon: '💱', label: 'ราคา & FX' },
];

interface TabNavProps {
  tab: TabId;
  setTab: (tab: TabId) => void;
}

export function TabNav({ tab, setTab }: TabNavProps) {
  return (
    <nav className="tab-nav" aria-label="เมนูหลัก" style={{
      maxWidth: 1120, margin: '-58px auto 0', padding: '0 20px', display: 'flex', gap: 10,
      flexWrap: 'wrap', position: 'relative', zIndex: 5,
    }}>
      {TAB_DEFS.map((t) => {
        const active = tab === t.id;
        return (
          <button
            key={t.id}
            className="press94 tab-nav-button"
            onClick={() => setTab(t.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '12px 20px', borderRadius: 999,
              border: 'none', cursor: 'pointer', font: '600 15px Mitr,sans-serif',
              transition: 'all .25s cubic-bezier(.34,1.56,.64,1)',
              ...(active
                ? { background: 'linear-gradient(180deg,#FFE47A,#FFD23F)', color: '#6B4D00', boxShadow: '0 4px 20px rgba(255,210,63,.45)', transform: 'translateY(-2px)' }
                : { background: '#fff', color: '#1E8C86', boxShadow: '0 2px 8px rgba(0,0,0,.08)', transform: 'translateY(0)' }),
            }}
          >
            <span style={{ fontSize: 17 }}>{t.icon}</span><span>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
