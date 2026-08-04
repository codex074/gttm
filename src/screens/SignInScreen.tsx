import { useState } from 'react';

interface SignInScreenProps {
  error: string;
  awaitingEmailConfirmation: boolean;
  signInWithGoogle: () => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  dismissEmailConfirmation: () => void;
}

const cardInputStyle = {
  width: '100%',
  padding: '11px 14px',
  border: '2px solid #C9DEDC',
  borderRadius: 12,
  background: '#fff',
  color: '#17403D',
  font: "500 14px 'Noto Sans Thai',sans-serif",
  boxSizing: 'border-box' as const,
};

export function SignInScreen({
  error, awaitingEmailConfirmation, signInWithGoogle, signUpWithEmail, signInWithEmail,
  dismissEmailConfirmation,
}: SignInScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submitEmailForm = async () => {
    if (!email.trim() || !password) return;
    setSubmitting(true);
    try {
      if (mode === 'signup') await signUpWithEmail(email.trim(), password);
      else await signInWithEmail(email.trim(), password);
    } finally {
      setSubmitting(false);
    }
  };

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

        {awaitingEmailConfirmation ? (
          <>
            <p style={{
              margin: 0,
              padding: '14px 16px',
              borderRadius: 12,
              background: '#EAF6F5',
              color: '#1E8C86',
              fontSize: 14,
            }}>
              📧 กรุณาตรวจสอบอีเมล <strong>{email}</strong> และกดลิงก์ยืนยันก่อนเข้าสู่ระบบ
            </p>
            <button
              type="button"
              onClick={dismissEmailConfirmation}
              style={{
                marginTop: 14,
                background: 'none',
                border: 'none',
                color: '#1E8C86',
                fontSize: 13,
                textDecoration: 'underline',
                cursor: 'pointer',
              }}
            >
              ย้อนกลับ
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="press95"
              onClick={() => void signInWithGoogle()}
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

            <div style={{
              display: 'flex', alignItems: 'center', gap: 10, margin: '20px 0', color: '#9DB5B3', fontSize: 12,
            }}>
              <span style={{ flex: 1, height: 1, background: '#DCE9E8' }} />
              หรือ
              <span style={{ flex: 1, height: 1, background: '#DCE9E8' }} />
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void submitEmailForm();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'left' }}
            >
              <input
                type="email"
                required
                placeholder="อีเมล"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                style={cardInputStyle}
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="รหัสผ่าน"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                style={cardInputStyle}
              />
              <button
                type="submit"
                className="press95"
                disabled={submitting}
                style={{
                  width: '100%',
                  padding: '13px 18px',
                  border: '2px solid #17403D',
                  borderRadius: 14,
                  background: '#2BA8A2',
                  color: '#fff',
                  boxShadow: '0 4px 0 rgba(23,64,61,.25)',
                  cursor: submitting ? 'default' : 'pointer',
                  opacity: submitting ? 0.7 : 1,
                  font: '600 16px Mitr,sans-serif',
                }}
              >
                {mode === 'signup' ? 'สมัครสมาชิกด้วยอีเมล' : 'เข้าสู่ระบบด้วยอีเมล'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => setMode((current) => (current === 'signup' ? 'signin' : 'signup'))}
              style={{
                marginTop: 14,
                background: 'none',
                border: 'none',
                color: '#1E8C86',
                fontSize: 13,
                textDecoration: 'underline',
                cursor: 'pointer',
              }}
            >
              {mode === 'signup' ? 'มีบัญชีอยู่แล้ว? เข้าสู่ระบบ' : 'ยังไม่มีบัญชี? สมัครสมาชิกด้วยอีเมล'}
            </button>
          </>
        )}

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
