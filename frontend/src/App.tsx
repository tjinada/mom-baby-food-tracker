import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { Layout } from '@/components/Layout';
import { TodayPage } from '@/pages/TodayPage';
import { LogHubPage } from '@/pages/LogHubPage';
import { LogMealPage } from '@/pages/LogMealPage';
import { NursingPage } from '@/pages/NursingPage';
import { ReactionPage } from '@/pages/ReactionPage';
import { FoodsPage } from '@/pages/FoodsPage';
import { SettingsPage } from '@/pages/SettingsPage';

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<TodayPage />} />
            <Route path="log" element={<LogHubPage />} />
            <Route path="log/meal" element={<LogMealPage />} />
            <Route path="log/nursing" element={<NursingPage />} />
            <Route path="log/reaction" element={<ReactionPage />} />
            <Route path="foods" element={<FoodsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
