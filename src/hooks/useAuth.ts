import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../services/firebase';

function authErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : '';

  if (code === 'auth/popup-closed-by-user') return 'ยกเลิกการเข้าสู่ระบบแล้ว';
  if (code === 'auth/popup-blocked') return 'เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ กรุณาอนุญาตป๊อปอัปแล้วลองใหม่';
  if (code === 'auth/network-request-failed') return 'เชื่อมต่อเครือข่ายไม่สำเร็จ กรุณาลองใหม่';
  return 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(Boolean(auth));
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    if (!auth) {
      setAuthLoading(false);
      return;
    }

    return onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        setAuthLoading(false);
      },
      () => {
        setAuthError('ตรวจสอบสถานะการเข้าสู่ระบบไม่สำเร็จ กรุณาโหลดหน้าใหม่');
        setAuthLoading(false);
      },
    );
  }, []);

  const signIn = useCallback(async () => {
    if (!auth) return;
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setAuthError(authErrorMessage(error));
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!auth) return;
    setAuthError('');
    try {
      await firebaseSignOut(auth);
    } catch {
      setAuthError('ออกจากระบบไม่สำเร็จ กรุณาลองใหม่');
    }
  }, []);

  return { user, authLoading, authError, signIn, signOut };
}
