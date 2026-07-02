interface SignInScreenProps {
  error: string;
  signIn: () => Promise<void>;
}

export function SignInScreen({ error, signIn }: SignInScreenProps) {
  return (
    <main style={{
      minHeight: '100dvh',
      padding: 24,
      display: 'grid',
      placeItems: 'center',
      background: 'linear-gradient(145deg,#1E8C86 0%,#2BA8A2 58%,#3CC4BD 100%)',
      fontFamily: "'Noto Sans Thai',sans-serif",
    }}>
      <section style={{
        width: 'min(100%, 440px)',
        padding: '42px 32px 36px',
        border: '3px solid #17403D',
        borderRadius: 24,
        background: '#FFF8E7',
        boxShadow: '0 12px 0 rgba(23,64,61,.32)',
        textAlign: 'center',
      }}>
        <div style={{
          width: 88,
          height: 88,
          margin: '0 auto 22px',
          display: 'grid',
          placeItems: 'center',
          border: '3px solid #17403D',
          borderRadius: 24,
          background: '#FFD23F',
          boxShadow: '0 6px 0 rgba(23,64,61,.25)',
          font: '700 25px Mitr,sans-serif',
          color: '#1E8C86',
          transform: 'rotate(-3deg)',
        }}>
          MY<br />PORT
        </div>
        <h1 style={{
          margin: 0,
          color: '#17403D',
          font: '700 28px Mitr,sans-serif',
        }}>
          Investment Tracker
        </h1>
        <p style={{ margin: '8px 0 26px', color: '#5A7D7A', fontSize: 15 }}>
          เข้าสู่ระบบเพื่อดูและจัดการพอร์ตของคุณ
        </p>
        <button
          type="button"
          className="press95"
          onClick={() => void signIn()}
          style={{
            width: '100%',
            padding: '13px 18px',
            border: '2px solid #17403D',
            borderRadius: 14,
            background: '#fff',
            color: '#17403D',
            boxShadow: '0 4px 0 rgba(23,64,61,.25)',
            cursor: 'pointer',
            font: '600 16px Mitr,sans-serif',
          }}
        >
          เข้าสู่ระบบด้วย Google
        </button>
        {error && (
          <p role="alert" style={{
            margin: '18px 0 0',
            padding: '9px 12px',
            borderRadius: 10,
            background: '#FDEAE4',
            color: '#A33D25',
            fontSize: 13,
          }}>
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
