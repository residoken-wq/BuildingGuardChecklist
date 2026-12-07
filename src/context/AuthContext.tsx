import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../constants/checklist';
import { auth, googleProvider } from '../firebase';
import {
  checkIsRegisteredAdmin,
  ensureUserProfile,
  fetchOwnRecipientRecord,
  fetchOwnRosterRecord,
} from '../services/firestoreService';
import type { AssignedShift, ReportRecipient, UserProfile, UserRole } from '../types';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  role: UserRole;
  profile: UserProfile | null;
  recipientAccess: ReportRecipient | null;
  assignedShift: AssignedShift;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [role, setRole] = useState<UserRole>('guard');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [recipientAccess, setRecipientAccess] = useState<ReportRecipient | null>(null);
  const [assignedShift, setAssignedShift] = useState<AssignedShift>('both');
  const [authError, setAuthError] = useState<string | null>(null);

  const hydrateUserRole = async (firebaseUser: User) => {
    const email = (firebaseUser.email || '').toLowerCase();
    const isVerified = Boolean(firebaseUser.emailVerified);
    let resolvedRole: UserRole = 'guard';
    let foundRecipient: ReportRecipient | null = null;
    let resolvedShift: AssignedShift = 'both';

    if (isVerified && email === BOOTSTRAPPED_ADMIN_EMAIL) {
      resolvedRole = 'admin';
    } else if (isVerified) {
      const isRegAdmin = await checkIsRegisteredAdmin(firebaseUser.uid);
      if (isRegAdmin) {
        resolvedRole = 'admin';
      } else {
        foundRecipient = await fetchOwnRecipientRecord(email);
        if (foundRecipient) {
          resolvedRole = 'recipient';
        }
      }
    }

    if (isVerified && email) {
      const roster = await fetchOwnRosterRecord(email);
      if (roster) {
        resolvedShift = roster.assignedShift;
      }
      const userProfile = await ensureUserProfile(
        firebaseUser.uid,
        email,
        roster?.fullName || firebaseUser.displayName || email.split('@')[0],
        resolvedShift,
      );
      setProfile(userProfile);
      setAssignedShift(roster?.assignedShift || userProfile.assignedShift || 'both');
    }

    setRole(resolvedRole);
    setRecipientAccess(foundRecipient);
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setAuthError(null);
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          await hydrateUserRole(firebaseUser);
        } catch (err) {
          console.error('Failed to hydrate user role:', err);
          setAuthError('Không thể tải phân quyền tài khoản. Vui lòng thử lại.');
        }
      } else {
        setRole('guard');
        setProfile(null);
        setRecipientAccess(null);
        setAssignedShift('both');
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Đăng nhập không thành công.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError('Không thể đăng nhập bằng Google. Vui lòng cho phép cửa sổ bật lên và thử lại.');
      }
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  const refreshProfile = async () => {
    if (auth.currentUser) {
      await hydrateUserRole(auth.currentUser);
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
        signInWithGoogle,
        logout,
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
