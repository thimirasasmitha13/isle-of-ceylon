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
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  OWNER_ADMIN_EMAIL,
} from '../firebase';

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
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  retryVerification: () => Promise<void>;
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
  firebaseProjectId: firebaseConfig.projectId || '',
  signInWithGoogle: async () => {},
  signInWithGoogleRedirect: async () => {},
  retryVerification: async () => {},
  signOutAdmin: async () => {},
  getIdToken: async () => null,
});

function formatAuthError(err: unknown): { code: string | null; message: string } {
  const rawCode =
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : null;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (rawCode) {
    case 'auth/unauthorized-domain':
      return {
        code: rawCode,
        message: `This deployed domain (${host}) is not authorized in Firebase Authentication yet. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains, then sign in again.`,
      };
    case 'auth/popup-blocked':
      return {
        code: rawCode,
        message:
          'Your browser blocked the Google sign-in popup. Allow popups for this site or use "Sign In via Redirect" below.',
      };
    case 'auth/popup-closed-by-user':
      return {
        code: rawCode,
        message:
          'The Google sign-in window was closed before completing. Try again or use "Sign In via Redirect" below.',
      };
    case 'auth/cancelled-popup-request':
      return {
        code: rawCode,
        message: 'A previous sign-in window was cancelled. Click Sign In with Google to try again.',
      };
    case 'auth/network-request-failed':
      return {
        code: rawCode,
        message:
          'Network error contacting Google sign-in servers. Check your connection, VPN, or browser extensions blocking googleapis.com.',
      };
    case 'auth/operation-not-allowed':
      return {
        code: rawCode,
        message:
          'Google Sign-In is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.',
      };
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
      return {
        code: rawCode,
        message: `The Firebase API key rejected this request on ${host}. If you added HTTP referrer restrictions to your API key, add https://${host}/* to the allowed referrers.`,
      };
    case 'auth/web-storage-unsupported':
      return {
        code: rawCode,
        message:
          'Browser storage or third-party cookies are blocked. Enable cookies/storage for this site and try again.',
      };
    default:
      return {
        code: rawCode,
        message: rawMessage || 'Google authentication failed. Please try again.',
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
  const [authWarning, setAuthWarning] = useState<string | null>(null);

  const inFlightVerifyRef = useRef<Map<string, Promise<void>>>(new Map());

  const verifyAdminRecord = useCallback(async (currentUser: User | null) => {
    setAuthWarning(null);
    if (!currentUser) {
      setAdminProfile(null);
      return;
    }

    if (!currentUser.emailVerified || !currentUser.email) {
      setAdminProfile(null);
      if (currentUser.email && !currentUser.emailVerified) {
        setAuthError(
          'Your Google account email is not marked as verified. Please use a verified Google account to access the Admin Portal.',
        );
        setAuthErrorCode('auth/email-not-verified');
      }
      return;
    }

    const activeMap = inFlightVerifyRef.current;
    const existingPromise = activeMap.get(currentUser.uid);
    if (existingPromise) {
      return existingPromise;
    }

    const isOwnerEmail =
      currentUser.email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase();

    const buildOwnerProfile = (
      displayName?: string | null,
      email?: string | null,
    ): AdminProfile => {
      const rawName = (displayName || '').trim().slice(0, 100);
      return {
        uid: currentUser.uid,
        email: (email || currentUser.email!).slice(0, 160),
        displayName: rawName.length >= 2 ? rawName : 'Ceylon Horizon Owner',
        role: 'super_admin',
        status: 'active',
      };
    };

    const task = (async () => {
      await currentUser.getIdToken();
      const adminRef = doc(db, 'admins', currentUser.uid);
      let snap;
      let readError: unknown = null;

      try {
        snap = await getDoc(adminRef);
      } catch (err) {
        readError = err;
        // Retry once with a force-refreshed ID token (handles fresh post-login claim propagation)
        try {
          await currentUser.getIdToken(true);
          snap = await getDoc(adminRef);
          readError = null;
        } catch (retryErr) {
          readError = retryErr;
        }
      }

      if (snap && snap.exists()) {
        const data = snap.data() as Partial<AdminProfile>;
        if (data.status === 'active') {
          setAdminProfile({
            uid: currentUser.uid,
            email: data.email || currentUser.email!,
            displayName:
              data.displayName || currentUser.displayName || 'Administrator',
            role:
              isOwnerEmail || data.role === 'super_admin'
                ? 'super_admin'
                : 'manager',
            status: 'active',
          });
          setAuthError(null);
          setAuthErrorCode(null);
          return;
        }

        // Matches firestore.rules isBootstrappedOwner() and server.ts BOOTSTRAPPED_OWNER_EMAIL
        if (isOwnerEmail) {
          setAdminProfile(buildOwnerProfile(data.displayName || currentUser.displayName, data.email));
          setAuthWarning(
            'Signed in via verified owner authorization. Your /admins record is currently marked inactive; update it in Settings & Team.',
          );
          setAuthError(null);
          setAuthErrorCode(null);
          return;
        }

        setAdminProfile(null);
        setAuthError(
          'Your administrator account has been revoked. Contact the Super Admin to reactivate access.',
        );
        setAuthErrorCode('admin/revoked');
        return;
      }

      // Bootstrap the designated owner as super_admin on first verified sign-in
      if (isOwnerEmail) {
        const ownerProfile = buildOwnerProfile(currentUser.displayName, currentUser.email);
        if (!readError) {
          const bootstrapPayload = {
            uid: ownerProfile.uid,
            email: ownerProfile.email,
            displayName: ownerProfile.displayName,
            role: 'super_admin' as const,
            status: 'active' as const,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          try {
            await setDoc(adminRef, bootstrapPayload);
          } catch (err) {
            const retrySnap = await getDoc(adminRef).catch(() => null);
            if (!retrySnap?.exists()) {
              console.warn('Owner admin bootstrap write deferred:', err);
              setAuthWarning(
                'Signed in with verified owner access. Firestore could not persist the owner profile record right now — verify Firestore rules are deployed.',
              );
            }
          }
        } else {
          console.warn('Owner admin profile read failed, continuing with verified owner access:', readError);
          setAuthWarning(
            'Signed in with verified owner access, but reading the /admins profile encountered an error. Check your network or Firestore rules.',
          );
        }

        setAdminProfile(ownerProfile);
        setAuthError(null);
        setAuthErrorCode(null);
        return;
      }

      if (readError) {
        const errMsg =
          readError instanceof Error ? readError.message : String(readError);
        setAdminProfile(null);
        setAuthError(`Unable to verify administrator access in Firestore: ${errMsg}`);
        setAuthErrorCode('admin/firestore-error');
        return;
      }

      setAdminProfile(null);
    })();

    activeMap.set(currentUser.uid, task);
    try {
      await task;
    } finally {
      activeMap.delete(currentUser.uid);
    }
  }, []);

  useEffect(() => {
    let active = true;

    // Handle return from optional redirect sign-in fallback
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        setUser(result.user);
        try {
          await verifyAdminRecord(result.user);
        } catch (err) {
          const formatted = formatAuthError(err);
          setAuthError(formatted.message);
          setAuthErrorCode(formatted.code);
        }
      })
      .catch((err) => {
        if (!active) return;
        const formatted = formatAuthError(err);
        // Ignore benign missing-redirect errors
        if (formatted.code !== 'auth/argument-error') {
          setAuthError(formatted.message);
          setAuthErrorCode(formatted.code);
        }
      });

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      try {
        await verifyAdminRecord(nextUser);
      } catch (err) {
        const formatted = formatAuthError(err);
        setAuthError(formatted.message);
        setAuthErrorCode(formatted.code);
        setAdminProfile(null);
      } finally {
        if (active) setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [verifyAdminRecord]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      setUser(cred.user);
      await verifyAdminRecord(cred.user);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
    } finally {
      setSigningIn(false);
    }
  }, [verifyAdminRecord]);

  const signInWithGoogleRedirect = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithRedirect(auth, provider);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
      setSigningIn(false);
    }
  }, []);

  const retryVerification = useCallback(async () => {
    setAuthError(null);
    setAuthErrorCode(null);
    if (!auth.currentUser) return;
    setSigningIn(true);
    try {
      await auth.currentUser.reload();
      setUser(auth.currentUser);
      await verifyAdminRecord(auth.currentUser);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
    } finally {
      setSigningIn(false);
    }
  }, [verifyAdminRecord]);

  const signOutAdmin = useCallback(async () => {
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthWarning(null);
    await signOut(auth);
    setAdminProfile(null);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const isAdmin = Boolean(
    user &&
      user.emailVerified &&
      adminProfile &&
      adminProfile.status === 'active',
  );
  const isSuperAdmin = Boolean(isAdmin && adminProfile?.role === 'super_admin');

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        adminProfile,
        isAdmin,
        isSuperAdmin,
        signingIn,
        authError,
        authErrorCode,
        authWarning,
        firebaseProjectId: firebaseConfig.projectId || '',
        signInWithGoogle,
        signInWithGoogleRedirect,
        retryVerification,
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
