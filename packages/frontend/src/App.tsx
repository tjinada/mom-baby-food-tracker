import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { setQuickLogOpen } from '@/lib/appState';
import { Layout } from '@/components/Layout';
import { TodayPage } from '@/pages/TodayPage';
import { LogMealPage } from '@/pages/LogMealPage';
import { LogMilkPage } from '@/pages/LogMilkPage';
import { ReactionPage } from '@/pages/ReactionPage';
import { InsightsPage } from '@/pages/InsightsPage';
import { ReportPage } from '@/pages/ReportPage';
import { FoodsPage } from '@/pages/FoodsPage';
import { BatchesPage } from '@/pages/BatchesPage';
import { SettingsPage } from '@/pages/SettingsPage';

/** Old /log links and home-screen shortcuts: show Today with the quick-log sheet open. */
function OpenQuickLog() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate('/', { replace: true });
    setQuickLogOpen(true);
  }, [navigate]);
  return null;
}

/** Old nursing links keep their date and land on the nursing tab of the milk screen. */
function NursingRedirect() {
  const { search } = useLocation();
  const p = new URLSearchParams(search);
  p.set('type', 'nursing');
  return <Navigate to={`/log/milk?${p.toString()}`} replace />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<TodayPage />} />
            <Route path="log" element={<OpenQuickLog />} />
            <Route path="log/meal" element={<LogMealPage />} />
            <Route path="log/milk" element={<LogMilkPage />} />
            <Route path="log/nursing" element={<NursingRedirect />} />
            <Route path="log/reaction" element={<ReactionPage />} />
            <Route path="insights" element={<InsightsPage />} />
            <Route path="insights/report" element={<ReportPage />} />
            <Route path="foods" element={<FoodsPage />} />
            <Route path="batches" element={<BatchesPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
