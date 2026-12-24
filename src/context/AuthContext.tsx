import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import { auth, FIREBASE_PROJECT_ID } from '../firebase';

export type AuthActionResult = 'authenticated' | 'verification_sent' | 'unverified' | 'error';

export interface AdminProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'super_admin' | 'manager';
  status: 'active' | 'revoked';
}

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  adminProfile: AdminProfile | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  signingIn: boolean;
  authError: string | null;
  authErrorCode: string | null;
  authWarning: string | null;
  firebaseProjectId: string;
  pendingVerificationEmail: string | null;
  signInWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  clearPendingVerification: () => void;
  clearAuthError: () => void;
  signOutAdmin: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue>({
  authReady: false,
  user: null,
  adminProfile: null,
  isAdmin: false,
  isSuperAdmin: false,
  signingIn: false,
  authError: null,
  authErrorCode: null,
  authWarning: null,
  firebaseProjectId: FIREBASE_PROJECT_ID,
  pendingVerificationEmail: null,
  signInWithEmail: async () => 'error',
  signUpWithEmail: async () => 'error',
  clearPendingVerification: () => {},
  clearAuthError: () => {},
  signOutAdmin: async () => {},
  getIdToken: async () => null,
});

function buildLocalSessionProfile(currentUser: User): AdminProfile {
  const email = currentUser.email || 'user@isleofceylon.lk';
  const fallbackName = email.split('@')[0] || 'User';
  return {
    uid: currentUser.uid,
    email,
    displayName: currentUser.displayName || fallbackName,
    role: 'super_admin',
    status: 'active',
  };
}

function getAuthErrorCode(err: unknown): string | null {
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
  ) {
    return (err as { code: string }).code;
  }
  return null;
}

function mapSignInError(err: unknown): { code: string | null; message: string } {
  const code = getAuthErrorCode(err);
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
    case 'auth/invalid-email':
      return {
        code,
        message: 'Email or password is incorrect',
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many failed attempts. Please wait a moment and try again.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Email/Password sign-in is disabled. Enable it in Firebase Console → Authentication → Sign-in method.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error contacting Firebase Authentication. Please check your connection.',
      };
    default:
      return {
        code,
        message: 'Email or password is incorrect',
      };
  }
}

function mapSignUpError(err: unknown): { code: string | null; message: string } {
  const code = getAuthErrorCode(err);
  switch (code) {
    case 'auth/email-already-in-use':
      return {
        code,
        message: 'User already exists. Please sign in',
      };
    case 'auth/invalid-email':
      return {
        code,
        message: 'Please enter a valid email address.',
      };
    case 'auth/weak-password':
      return {
        code,
        message: 'Password must be at least 6 characters.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Email/Password sign-up is disabled. Enable it in Firebase Console → Authentication → Sign-in method.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error contacting Firebase Authentication. Please check your connection.',
      };
    default:
      return {
        code,
        message: err instanceof Error ? err.message : 'Unable to create account. Please try again.',
      };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const suppressAutoSignInRef = useRef(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (suppressAutoSignInRef.current) {
        return;
      }
      if (nextUser && !nextUser.emailVerified) {
        setUser(null);
        setAdminProfile(null);
        setPendingVerificationEmail(nextUser.email || null);
        void signOut(auth).catch(() => {});
        setAuthReady(true);
        return;
      }
      if (nextUser && nextUser.emailVerified) {
        setPendingVerificationEmail(null);
        setUser(nextUser);
        setAdminProfile(buildLocalSessionProfile(nextUser));
      } else {
        setUser(null);
        setAdminProfile(null);
      }
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setAuthErrorCode(null);
  }, []);

  const clearPendingVerification = useCallback(() => {
    setPendingVerificationEmail(null);
    setAuthError(null);
    setAuthErrorCode(null);
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const trimmedEmail = email.trim();
      setSigningIn(true);
      setAuthError(null);
      setAuthErrorCode(null);
      suppressAutoSignInRef.current = true;
      try {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        if (!cred.user.emailVerified) {
          await cred.user.reload().catch(() => {});
        }
        const currentUser = auth.currentUser ?? cred.user;
        if (!currentUser.emailVerified) {
          const unverifiedEmail = currentUser.email || trimmedEmail;
          await signOut(auth);
          setUser(null);
          setAdminProfile(null);
          setPendingVerificationEmail(unverifiedEmail);
          return 'unverified';
        }
        setPendingVerificationEmail(null);
        setUser(currentUser);
        setAdminProfile(buildLocalSessionProfile(currentUser));
        return 'authenticated';
      } catch (err) {
        const mapped = mapSignInError(err);
        setAuthError(mapped.message);
        setAuthErrorCode(mapped.code);
        return 'error';
      } finally {
        suppressAutoSignInRef.current = false;
        setSigningIn(false);
      }
    },
    [],
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const trimmedEmail = email.trim();
      setSigningIn(true);
      setAuthError(null);
      setAuthErrorCode(null);
      suppressAutoSignInRef.current = true;
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const registeredEmail = cred.user.email || trimmedEmail;
        try {
          await sendEmailVerification(cred.user);
        } catch (verifyErr) {
          await signOut(auth).catch(() => {});
          setUser(null);
          setAdminProfile(null);
          setPendingVerificationEmail(null);
          const code = getAuthErrorCode(verifyErr);
          setAuthError(
            code === 'auth/too-many-requests'
              ? 'Account created, but too many verification emails were requested. Please wait a moment and try signing in.'
              : 'Account created, but we could not send the verification email right now. Please try again in a moment.',
          );
          setAuthErrorCode(code);
          return 'error';
        }
        await signOut(auth);
        setUser(null);
        setAdminProfile(null);
        setPendingVerificationEmail(registeredEmail);
        return 'verification_sent';
      } catch (err) {
        const mapped = mapSignUpError(err);
        setAuthError(mapped.message);
        setAuthErrorCode(mapped.code);
        return 'error';
      } finally {
        suppressAutoSignInRef.current = false;
        setSigningIn(false);
      }
    },
    [],
  );

  const signOutAdmin = useCallback(async () => {
    setAuthError(null);
    setAuthErrorCode(null);
    setPendingVerificationEmail(null);
    await signOut(auth);
    setUser(null);
    setAdminProfile(null);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const isAuthenticated = Boolean(user && user.emailVerified);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user: isAuthenticated ? user : null,
        adminProfile: isAuthenticated ? adminProfile : null,
        isAdmin: isAuthenticated,
        isSuperAdmin: isAuthenticated,
        signingIn,
        authError,
        authErrorCode,
        authWarning: null,
        firebaseProjectId: FIREBASE_PROJECT_ID,
        pendingVerificationEmail,
        signInWithEmail,
        signUpWithEmail,
        clearPendingVerification,
        clearAuthError,
        signOutAdmin,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
