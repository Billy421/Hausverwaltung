import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/ui/ToastProvider';
import { DashboardPage } from './pages/DashboardPage';
import { ContactsPage } from './pages/ContactsPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { HelpPage } from './pages/HelpPage';
import { LeaseDetailPage } from './pages/LeaseDetailPage';
import { LeasesPage } from './pages/LeasesPage';
import { LettersProtocolsPage } from './pages/LettersProtocolsPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { MetersPage } from './pages/MetersPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { PropertyPage } from './pages/PropertyPage';
import { SettingsBackupPage } from './pages/SettingsBackupPage';
import { TaxReportingPage } from './pages/TaxReportingPage';
import { TenantDetailPage } from './pages/TenantDetailPage';
import { TenantsPage } from './pages/TenantsPage';
import { UnitDetailPage } from './pages/UnitDetailPage';
import { UnitsPage } from './pages/UnitsPage';
import { UtilitySettlementDetailPage } from './pages/UtilitySettlementDetailPage';
import { UtilitySettlementsPage } from './pages/UtilitySettlementsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthGate>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/einheiten" element={<UnitsPage />} />
                <Route path="/einheiten/:id" element={<UnitDetailPage />} />
                <Route path="/mieter" element={<TenantsPage />} />
                <Route path="/mieter/:id" element={<TenantDetailPage />} />
                <Route path="/kontakte" element={<ContactsPage />} />
                <Route path="/vertraege" element={<LeasesPage />} />
                <Route path="/vertraege/:id" element={<LeaseDetailPage />} />
                <Route path="/zahlungen" element={<PaymentsPage />} />
                <Route path="/ausgaben" element={<ExpensesPage />} />
                <Route path="/zaehler" element={<MetersPage />} />
                <Route path="/nebenkosten" element={<UtilitySettlementsPage />} />
                <Route path="/nebenkosten/:id" element={<UtilitySettlementDetailPage />} />
                <Route path="/instandhaltung" element={<MaintenancePage />} />
                <Route path="/schreiben" element={<LettersProtocolsPage />} />
                <Route path="/steuer" element={<TaxReportingPage />} />
                <Route path="/einstellungen" element={<SettingsBackupPage />} />
                <Route path="/objekt" element={<PropertyPage />} />
                <Route path="/hilfe" element={<HelpPage />} />
                <Route path="/hilfe/:topicId" element={<HelpPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthGate>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
