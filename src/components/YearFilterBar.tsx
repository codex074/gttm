interface YearFilterBarProps {
  years: string[];
  yearFilter: string;
  quarterFilter: string;
  setYearFilter: (year: string) => void;
  setQuarterFilter: (quarter: string) => void;
}

const QUARTERS = ['ทั้งปี', 'Q1', 'Q2', 'Q3', 'Q4'];

function FilterPill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      className="press94"
      onClick={onClick}
      style={{
        padding: '7px 16px',
        borderRadius: 999,
        border: 'none',
        cursor: 'pointer',
        font: '600 13px Mitr,sans-serif',
        transition: 'all .2s',
        ...(active
          ? { background: '#2BA8A2', color: '#fff', boxShadow: '0 4px 16px rgba(43,168,162,.35)' }
          : { background: '#fff', color: '#5A7D7A', boxShadow: '0 2px 8px rgba(0,0,0,.06)' }),
      }}
    >
      {label}
    </button>
  );
}

export function YearFilterBar({
  years,
  yearFilter,
  quarterFilter,
  setYearFilter,
  setQuarterFilter,
}: YearFilterBarProps) {
  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', padding: '14px 20px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12.5, color: '#5A7D7A', marginRight: 2 }}>ช่วงเวลา</span>
        {['ทั้งหมด', ...years].map((year) => (
          <FilterPill
            key={year}
            label={year === 'ทั้งหมด' ? year : `ปี ${year}`}
            active={yearFilter === year}
            onClick={() => setYearFilter(year)}
          />
        ))}
      </div>
      {yearFilter !== 'ทั้งหมด' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 9 }}>
          <span style={{ fontSize: 12.5, color: '#5A7D7A', marginRight: 2 }}>ไตรมาส</span>
          {QUARTERS.map((quarter) => (
            <FilterPill
              key={quarter}
              label={quarter}
              active={quarterFilter === quarter}
              onClick={() => setQuarterFilter(quarter)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
