'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from './supabase';
import { isAllowedEmailDomain } from './constants';
import type { User, Session } from '@supabase/supabase-js';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * 인증 상태를 관리하는 Context Provider.
 * 앱 전체에 user, session, signOut을 제공한다.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // 도메인 제한은 RLS 가 권위 있게 강제하지만, 클라이언트에서도 허용 도메인이
    // 아닌 세션이면 즉시 로그아웃해 UI 노출을 막는다(defense-in-depth + UX).
    const applySession = (nextSession: Session | null) => {
      if (nextSession && !isAllowedEmailDomain(nextSession.user.email)) {
        void supabase.auth.signOut();
        setSession(null);
        setUser(null);
        setLoading(false);
        return;
      }
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      applySession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

/**
 * AuthContext를 사용하는 커스텀 훅.
 * @throws AuthProvider 외부에서 호출 시 에러
 * @returns 인증 상태 및 메서드
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

/**
 * 로그인한 사람의 id — 공급자 밖이면 null(던지지 않는다). 계정이 바뀌었는지만 보는 곳이 쓴다(문제지 빼기 줄).
 * @returns 사용자 id, 로그인 전이면 '', 공급자 밖이면 null
 */
export function useAuthUserId(): string | null {
  const context = useContext(AuthContext);
  if (context === undefined) return null;
  return context.user?.id ?? '';
}
