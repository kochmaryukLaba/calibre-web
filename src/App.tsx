import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { DataProvider } from './data/DataContext.tsx';
import { AppLayout } from './components/layout/AppLayout.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { BookPage } from './pages/BookPage.tsx';
import { BookingConfirmedPage } from './pages/BookingConfirmedPage.tsx';
import { WorkshopOrdersPage } from './pages/WorkshopOrdersPage.tsx';
import { WorkshopOverviewPage } from './pages/WorkshopOverviewPage.tsx';
import { WorkshopClientsPage } from './pages/WorkshopClientsPage.tsx';

export function App() {
  return (
    <DataProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/book" element={<BookPage />} />
            <Route
              path="/book/confirmed/:id"
              element={<BookingConfirmedPage />}
            />
            <Route path="/workshop" element={<WorkshopOrdersPage />} />
            <Route
              path="/workshop/overview"
              element={<WorkshopOverviewPage />}
            />
            <Route
              path="/workshop/clients"
              element={<WorkshopClientsPage />}
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </DataProvider>
  );
}

export default App;
