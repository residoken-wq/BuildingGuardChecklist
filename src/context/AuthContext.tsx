import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AssignedShift, ReportRecipient, UserProfile, UserRole } from '../types';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
}

interface AuthSessionResponse {
  user: AuthUser;
  role: UserRole;
  profile: UserProfile;
  recipientAccess: ReportRecipient | null;
  assignedShift: AssignedShift;
}

interface AuthContextValue {
  user: AuthUser | null;
  authReady: boolean;
  role: UserRole;
  profile: UserProfile | null;
  recipientAccess: ReportRecipient | null;
  assignedShift: AssignedShift;
  authError: string | null;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<string>;
  setPasswordWithToken: (token: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [role, setRole] = useState<UserRole>('guard');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [recipientAccess, setRecipientAccess] = useState<ReportRecipient | null>(null);
  const [assignedShift, setAssignedShift] = useState<AssignedShift>('both');
  const [authError, setAuthError] = useState<string | null>(null);

  const applySession = useCallback((data: AuthSessionResponse | null) => {
    if (!data) {
      setUser(null);
      setProfile(null);
      setRole('guard');
      setRecipientAccess(null);
      setAssignedShift('both');
      return;
    }
    setUser(data.user);
    setRole(data.role);
    setProfile(data.profile);
    setRecipientAccess(data.recipientAccess);
    setAssignedShift(data.assignedShift);
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (!res.ok) {
        applySession(null);
        return;
      }
      const data = (await res.json()) as AuthSessionResponse;
      applySession(data);
    } catch {
      applySession(null);
    } finally {
      setAuthReady(true);
    }
  }, [applySession]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const login = async (email: string, password: string): Promise<boolean> => {
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Đăng nhập thất bại.');
        return false;
      }
      applySession(data as AuthSessionResponse);
      return true;
    } catch {
      setAuthError('Không thể kết nối máy chủ. Vui lòng thử lại.');
      return false;
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } finally {
      applySession(null);
      setAuthError(null);
    }
  };

  const requestPasswordReset = async (email: string): Promise<string> => {
    const res = await fetch('/api/auth/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Không thể gửi yêu cầu đặt lại mật khẩu.');
    }
    return data.message || 'Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi.';
  };

  const setPasswordWithToken = async (
    token: string,
    password: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch('/api/auth/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Không thể đặt mật khẩu.' };
      }
      if (data.session) {
        applySession(data.session as AuthSessionResponse);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Lỗi kết nối máy chủ.' };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        role,
        profile,
        recipientAccess,
        assignedShift,
        authError,
        login,
        logout,
        requestPasswordReset,
        setPasswordWithToken,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
