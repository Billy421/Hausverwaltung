import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MobileLayout } from './components/MobileLayout';
import { SetupGate } from './components/SetupGate';
import { AppProvider } from './context/AppContext';
import { ExpensesPage } from './pages/ExpensesPage';
import { HomePage } from './pages/HomePage';
import { MasterDataPage } from './pages/MasterDataPage';
import { MetersPage } from './pages/MetersPage';
import { SettingsPage } from './pages/SettingsPage';
import { TicketsPage } from './pages/TicketsPage';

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
      <AppProvider>
        <SetupGate>
          <BrowserRouter>
            <Routes>
              <Route element={<MobileLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/zaehler" element={<MetersPage />} />
                <Route path="/belege" element={<ExpensesPage />} />
                <Route path="/tickets" element={<TicketsPage />} />
                <Route path="/objekt" element={<MasterDataPage />} />
                <Route path="/einstellungen" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </SetupGate>
      </AppProvider>
    </QueryClientProvider>
  );
}

export default App;
