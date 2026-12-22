import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  api,
  onSessionChange,
  refreshSession,
  signIn as apiSignIn,
  signOut as apiSignOut,
  type SessionUser,
} from '../api/client';

type AuthState =
  { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; user: SessionUser };

interface AuthContextValue {
  state: AuthState;
  signIn(email: string, password: string): Promise<SessionUser>;
  signOut(): Promise<void>;
  /** Reloads the signed-in user's details, for example after a password change. */
  reloadUser(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    onSessionChange((user) =>
      setState(user ? { status: 'signedIn', user } : { status: 'signedOut' }),
    );
    // Restore the session from the refresh cookie after a page reload.
    void refreshSession();
    return () => onSessionChange(null);
  }, []);

  const signIn = useCallback((email: string, password: string) => apiSignIn(email, password), []);
  const signOut = useCallback(() => apiSignOut(), []);
  const reloadUser = useCallback(async () => {
    const me = await api<SessionUser>('/me');
    setState({ status: 'signedIn', user: me });
  }, []);

  const value = useMemo(
    () => ({ state, signIn, signOut, reloadUser }),
    [state, signIn, signOut, reloadUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

/** The signed-in user; use only on pages behind RequireAuth. */
export function useUser(): SessionUser {
  const { state } = useAuth();
  if (state.status !== 'signedIn') throw new Error('No signed-in user');
  return state.user;
}
