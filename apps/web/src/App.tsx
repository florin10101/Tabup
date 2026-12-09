import { lazy, Suspense } from 'react';
import { StoreProvider } from 'easy-peasy';
import { Navigate, Routes, Route, useLocation } from 'react-router-dom';
import RootEntry from './app/root-entry';
import WelcomePage from './app/welcome/page';
import SettingsPage from './app/settings/page';
import SettingsSectionPage from './app/settings/[section]/page';
import HelpPage from './app/help/page';
import HelpArticlePage from './app/help/[slug]/page';
import HelpTicketsPage from './app/help/tickets/page';
import HelpTicketDetailPage from './app/help/tickets/[id]/page';
import { Spinner } from './components/ui/spinner';
import LoginPage from './app/auth/login/page';
import SignUpPage from './app/auth/sign-up/page';
import ForgotPasswordPage from './app/auth/forgot-password/page';
import AuthActionPage from './app/auth/action/page';
import AuthErrorPage from './app/auth/error/page';
import OnboardingPage from './app/onboarding/page';
import TermsPage from './app/terms/page';
import PrivacyPage from './app/privacy/page';
import RecycleBinPage from './app/recycle-bin/page';
import { AssistantProvider } from './lib/assistant/assistant-provider';
import { AssistantShell } from './components/assistant/assistant-shell';
import { OnboardingGate } from './components/onboarding/onboarding-gate';
import store from './store';
import { ProfileAuthSync } from './store/profile-auth-sync';
import { ProfileDataLoader } from './store/profile-data-loader';

const AdminPage = lazy(() => import('./app/admin/page'));
const ReceiptPage = lazy(() => import('./app/receipt/[id]/page'));
const SignalDetailPage = lazy(() => import('./app/signals/[id]/page'));

function RouteFallback() {
  return (
    <div
      className="flex h-dvh w-full items-center justify-center bg-background"
      role="status"
      aria-label="Loading"
    >
      <Spinner className="size-8" />
    </div>
  );
}

function ApplicationRoutes() {
  const location = useLocation();

  if (location.pathname.startsWith('/admin')) {
    return (
      <Routes>
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/admin/users" element={<AdminPage />} />
        <Route path="/admin/users/:uid" element={<AdminPage />} />
        <Route path="/admin/tickets" element={<AdminPage />} />
        <Route path="/admin/tickets/:ticketId" element={<AdminPage />} />
        <Route path="/admin/packages" element={<AdminPage />} />
        <Route path="/admin/coupons" element={<AdminPage />} />
        <Route path="/admin/promo-codes" element={<AdminPage />} />
        <Route path="/admin/settings" element={<AdminPage />} />
      </Routes>
    );
  }

  return (
    <AssistantShell>
      <Routes>
        <Route path="/" element={<RootEntry />} />
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/recently-deleted" element={<RecycleBinPage />} />
        <Route path="/settings/:section" element={<SettingsSectionPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/help/tickets" element={<HelpTicketsPage />} />
        <Route path="/help/tickets/:id" element={<HelpTicketDetailPage />} />
        <Route path="/help/:slug" element={<HelpArticlePage />} />

        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/receipt/:id" element={<ReceiptPage />} />
        <Route path="/recycle-bin" element={<Navigate to="/settings/recently-deleted" replace />} />
        <Route path="/signals/:id" element={<SignalDetailPage />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="/auth/login" element={<LoginPage />} />
        <Route path="/auth/sign-up" element={<SignUpPage />} />
        <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/auth/action" element={<AuthActionPage />} />
        <Route path="/auth/error" element={<AuthErrorPage />} />
      </Routes>
    </AssistantShell>
  );
}

export default function App() {
  return (
    <StoreProvider store={store}>
      <ProfileAuthSync />
      <AssistantProvider>
        <OnboardingGate>
          <ProfileDataLoader />
          <Suspense fallback={<RouteFallback />}>
            <ApplicationRoutes />
          </Suspense>
        </OnboardingGate>
      </AssistantProvider>
    </StoreProvider>
  );
}
