import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';
import type { AuthUser } from '../types';

function toAuthUser(user: User | null | undefined): AuthUser | null {
  if (!user) return null;
  const metadata = user.user_metadata ?? {};
  return {
    email: user.email ?? null,
    displayName: typeof metadata.full_name === 'string'
      ? metadata.full_name
      : (typeof metadata.name === 'string' ? metadata.name : null),
    photoURL: typeof metadata.avatar_url === 'string'
      ? metadata.avatar_url
      : (typeof metadata.picture === 'string' ? metadata.picture : null),
  };
}

function authErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/invalid login credentials/i.test(message)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  if (/user already registered/i.test(message)) return 'อีเมลนี้ถูกใช้สมัครสมาชิกแล้ว';
  if (/password should be at least/i.test(message)) return 'รหัสผ่านสั้นเกินไป กรุณาตั้งอย่างน้อย 6 ตัวอักษร';
  if (/network/i.test(message)) return 'เชื่อมต่อเครือข่ายไม่สำเร็จ กรุณาลองใหม่';
  return 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
}

export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [authError, setAuthError] = useState('');
  const [awaitingEmailConfirmation, setAwaitingEmailConfirmation] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    supabase.auth.getSession()
      .then(({ data }) => {
        setUser(toAuthUser(data.session?.user));
        setAuthLoading(false);
      })
      .catch(() => {
        setAuthError('ตรวจสอบสถานะการเข้าสู่ระบบไม่สำเร็จ กรุณาโหลดหน้าใหม่');
        setAuthLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(toAuthUser(session?.user));
      setAuthLoading(false);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) return;
    setAuthError('');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) setAuthError(authErrorMessage(error));
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    if (!supabase) return;
    setAuthError('');
    setAwaitingEmailConfirmation(false);
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      setAuthError(authErrorMessage(error));
      return;
    }
    // Some Supabase Auth / GoTrue versions don't error on signUp for an
    // already-registered email (avoids leaking which emails have accounts)
    // — instead they return success with no session and an empty
    // `identities` array. Without this check that reads as "go check your
    // email" for an account that already exists and got no new mail.
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      setAuthError('อีเมลนี้ถูกใช้สมัครสมาชิกแล้ว กรุณาเข้าสู่ระบบแทน');
      return;
    }
    // GOTRUE_MAILER_AUTOCONFIRM=false means no session comes back until the
    // confirmation link is clicked — surface that instead of looking stuck.
    if (!data.session) setAwaitingEmailConfirmation(true);
  }, []);

  const dismissEmailConfirmation = useCallback(() => {
    setAwaitingEmailConfirmation(false);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (!supabase) return;
    setAuthError('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthError(authErrorMessage(error));
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    setAuthError('');
    const { error } = await supabase.auth.signOut();
    if (error) setAuthError('ออกจากระบบไม่สำเร็จ กรุณาลองใหม่');
  }, []);

  return {
    user, authLoading, authError, awaitingEmailConfirmation,
    signInWithGoogle, signUpWithEmail, signInWithEmail, signOut,
    dismissEmailConfirmation,
  };
}
