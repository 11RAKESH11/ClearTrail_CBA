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
  enterCode as apiEnterCode,
  onSessionChange,
  refreshSession,
  signIn as apiSignIn,
  signOut as apiSignOut,
  type CodeNeeded,
  type SessionUser,
  type UnfinishedSignIns,
} from '../api/client';

type AuthState =
  { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; user: SessionUser };

interface AuthContextValue {
  state: AuthState;
  signIn(email: string, password: string): Promise<SessionUser | CodeNeeded>;
  enterCode(ticket: string, code: string): Promise<SessionUser>;
  signOut(): Promise<void>;
  /** Set after signing in when somebody else may know the password. */
  unfinished: UnfinishedSignIns | null;
  clearUnfinished(): void;
  /** Reloads the signed-in user's details, for example after a password change. */
  reloadUser(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Kept for this browser tab, so that reloading the page does not hide the warning.
const UNFINISHED = 'cleartrail-unfinished-sign-ins';
const storedUnfinished = () =>
  JSON.parse(sessionStorage.getItem(UNFINISHED) ?? 'null') as UnfinishedSignIns | null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [unfinished, setUnfinished] = useState(storedUnfinished);

  const clearUnfinished = useCallback(() => {
    sessionStorage.removeItem(UNFINISHED);
    setUnfinished(null);
  }, []);

  useEffect(() => {
    onSessionChange((user) => {
      setState(user ? { status: 'signedIn', user } : { status: 'signedOut' });
      if (!user) clearUnfinished();
    });
    // Restore the session from the refresh cookie after a page reload.
    void refreshSession();
    return () => onSessionChange(null);
  }, [clearUnfinished]);

  const signIn = useCallback((email: string, password: string) => apiSignIn(email, password), []);
  const enterCode = useCallback(async (ticket: string, code: string) => {
    const session = await apiEnterCode(ticket, code);
    sessionStorage.setItem(UNFINISHED, JSON.stringify(session.unfinished));
    setUnfinished(session.unfinished);
    return session.user;
  }, []);
  const signOut = useCallback(() => apiSignOut(), []);
  const reloadUser = useCallback(async () => {
    const me = await api<SessionUser>('/me');
    setState({ status: 'signedIn', user: me });
  }, []);

  const value = useMemo(
    () => ({ state, signIn, enterCode, signOut, unfinished, clearUnfinished, reloadUser }),
    [state, signIn, enterCode, signOut, unfinished, clearUnfinished, reloadUser],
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
