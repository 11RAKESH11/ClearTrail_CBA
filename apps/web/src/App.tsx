import { lazy, Suspense, type ReactNode } from 'react';
import CircularProgress from '@mui/material/CircularProgress';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuth, useUser } from './auth/AuthProvider';
import { AppShell } from './layout/AppShell';
import type { SessionUser } from './api/client';
import { navItemFor, type PageKey } from './navigation';
import { AccountsPage } from './pages/AccountsPage';
import { BeneficiariesPage } from './pages/BeneficiariesPage';
import { CashPage } from './pages/CashPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { CustomerProfilePage } from './pages/CustomerProfilePage';
import { CustomersPage } from './pages/CustomersPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { RegisterPage } from './pages/RegisterPage';
import { SignInPage } from './pages/SignInPage';
import { FullPageSpinner, NotFoundPage } from './pages/SimplePages';
import { StaffUsersPage } from './pages/StaffUsersPage';
import { SystemPage } from './pages/SystemPage';
import { TransferPage } from './pages/TransferPage';

const AlertsPage = lazy(async () => ({ default: (await import('./pages/AlertsPage')).AlertsPage }));
const ApprovalsPage = lazy(async () => ({
  default: (await import('./pages/ApprovalsPage')).ApprovalsPage,
}));
const AuditPage = lazy(async () => ({ default: (await import('./pages/AuditPage')).AuditPage }));
const CasesPage = lazy(async () => ({ default: (await import('./pages/CasesPage')).CasesPage }));
const DashboardPage = lazy(async () => ({
  default: (await import('./pages/DashboardPage')).DashboardPage,
}));
const LandingPage = lazy(async () => ({
  default: (await import('./pages/LandingPage')).LandingPage,
}));
const ModelResultsPage = lazy(async () => ({
  default: (await import('./pages/ModelResultsPage')).ModelResultsPage,
}));
const NetworkPage = lazy(async () => ({
  default: (await import('./pages/NetworkPage')).NetworkPage,
}));
const RingsPage = lazy(async () => ({ default: (await import('./pages/RingsPage')).RingsPage }));
const RuleLabPage = lazy(async () => ({
  default: (await import('./pages/RuleLabPage')).RuleLabPage,
}));
const RulesPage = lazy(async () => ({ default: (await import('./pages/RulesPage')).RulesPage }));
const TwoStepPage = lazy(async () => ({
  default: (await import('./pages/TwoStepPage')).TwoStepPage,
}));

const PAGES: Record<PageKey, () => ReactNode> = {
  home: () => <HomePage />,
  accounts: () => <AccountsPage />,
  alerts: () => <AlertsPage />,
  approvals: () => <ApprovalsPage />,
  myWork: () => <AlertsPage ownWork />,
  audit: () => <AuditPage />,
  history: () => <HistoryPage />,
  beneficiaries: () => <BeneficiariesPage />,
  transfer: () => <TransferPage />,
  profile: () => <CustomerProfilePage />,
  customers: () => <CustomersPage />,
  cash: () => <CashPage />,
  dashboard: () => <DashboardPage />,
  cases: () => <CasesPage />,
  network: () => <NetworkPage />,
  rings: () => <RingsPage />,
  staffUsers: () => <StaffUsersPage />,
  system: () => <SystemPage />,
  rules: () => <RulesPage />,
  ruleLab: () => <RuleLabPage />,
  modelResults: () => <ModelResultsPage />,
};

/** The page that a user has to finish before anything else, if there is one. */
function firstPageFor(user: SessionUser) {
  if (user.mustChangePassword) return '/change-password';
  return user.mustSetUpTwoStep ? '/two-step' : null;
}

/** Shows pages only to signed-in users, and holds them on a page they have to finish first. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <FullPageSpinner />;
  if (state.status === 'signedOut') {
    return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  }
  const first = firstPageFor(state.user);
  if (first && first !== location.pathname) return <Navigate to={first} replace />;
  return children;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  if (state.status === 'loading') return <FullPageSpinner />;
  if (state.status === 'signedIn') return <Navigate to="/" replace />;
  return children;
}

/** The home address is the landing page for visitors and the overview for signed-in users. */
function HomeOrAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'signedOut' && location.pathname === '/') {
    return (
      <Suspense fallback={<FullPageSpinner />}>
        <LandingPage />
      </Suspense>
    );
  }
  return <RequireAuth>{children}</RequireAuth>;
}

/** Resolves a path against the signed-in role's navigation. Other roles' pages are not found. */
function RolePage() {
  const user = useUser();
  const location = useLocation();
  const item = navItemFor(user.role, location.pathname);
  if (!item) return <NotFoundPage />;
  return (
    <Suspense fallback={<CircularProgress aria-label="Loading page" size={24} />}>
      {PAGES[item.page]()}
    </Suspense>
  );
}

export function App() {
  return (
    <Routes>
      <Route
        path="/sign-in"
        element={
          <PublicOnly>
            <SignInPage />
          </PublicOnly>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnly>
            <RegisterPage />
          </PublicOnly>
        }
      />
      <Route
        path="/change-password"
        element={
          <RequireAuth>
            <ChangePasswordPage />
          </RequireAuth>
        }
      />
      <Route
        path="/two-step"
        element={
          <RequireAuth>
            <Suspense fallback={<FullPageSpinner />}>
              <TwoStepPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        element={
          <HomeOrAuth>
            <AppShell />
          </HomeOrAuth>
        }
      >
        <Route path="*" element={<RolePage />} />
      </Route>
    </Routes>
  );
}
