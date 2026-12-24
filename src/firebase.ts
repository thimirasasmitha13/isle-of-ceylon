import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { FirebaseStorage } from 'firebase/storage';

// Firebase configuration (Authentication only — Firestore and Storage are intentionally disabled for now)
const firebaseConfig = {
  apiKey: 'AIzaSyAIyY-g4tpmz4-UWeigbiVPF8b5nyk2uSU',
  authDomain: 'isle-of-ceylon.firebaseapp.com',
  projectId: 'isle-of-ceylon',
  storageBucket: 'isle-of-ceylon.firebasestorage.app',
  messagingSenderId: '692613397341',
  appId: '1:692613397341:web:3e44ce0bcd235db61fc6b4',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Auth-only mode: do NOT initialize Firestore or Storage yet
export const FIREBASE_AUTH_ONLY = true;
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const db = null as unknown as Firestore;
export const storage = null as unknown as FirebaseStorage;

export const OWNER_ADMIN_EMAIL = 'thimirasasmitha13@gmail.com';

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
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
