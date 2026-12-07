// Temporary stub for T1 until T3/T4 replace Firebase with backend API calls.

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  providerData: { providerId: string; email: string | null }[];
}

export const db: unknown = {};
export const auth: { currentUser: User | null } = { currentUser: null };
export const googleProvider: unknown = {};

export function onAuthStateChanged(_auth: unknown, cb: (user: User | null) => void): () => void {
  cb(null);
  return () => {};
}

export async function signInWithPopup(_auth: unknown, _provider: unknown): Promise<{ user: User | null }> {
  throw new Error('Firebase đã bị gỡ bỏ. Đang chuyển sang đăng nhập local (T3).');
}

export async function signOut(_auth: unknown): Promise<void> {}

export const collection = (..._args: unknown[]): unknown => ({});
export const deleteDoc = async (..._args: unknown[]): Promise<void> => {};
export const doc = (..._args: unknown[]): unknown => ({});
export const getDoc = async (..._args: unknown[]): Promise<{ exists: () => boolean; id: string; data: () => Record<string, any> }> => ({
  exists: () => false,
  id: '',
  data: () => ({}),
});
export const getDocs = async (..._args: unknown[]): Promise<{ docs: { id: string; data: () => Record<string, any> }[] }> => ({
  docs: [],
});
export const limit = (..._args: unknown[]): unknown => ({});
export const orderBy = (..._args: unknown[]): unknown => ({});
export const query = (..._args: unknown[]): unknown => ({});
export const serverTimestamp = (): string => new Date().toISOString();
export const setDoc = async (..._args: unknown[]): Promise<void> => {};
export const updateDoc = async (..._args: unknown[]): Promise<void> => {};
export const where = (..._args: unknown[]): unknown => ({});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  _operationType: OperationType,
  _path: string | null,
): never {
  throw error instanceof Error ? error : new Error(String(error));
}
