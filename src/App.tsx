import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { DataProvider } from './data/DataContext.tsx';
import { WorkshopGate } from './components/workshop/WorkshopGate.tsx';
import { AppLayout } from './components/layout/AppLayout.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';

const BookPage = lazy(() =>
  import('./pages/BookPage.tsx').then((m) => ({ default: m.BookPage })),
);
const BookingConfirmedPage = lazy(() =>
  import('./pages/BookingConfirmedPage.tsx').then((m) => ({
    default: m.BookingConfirmedPage,
  })),
);
const WorkshopOrdersPage = lazy(() =>
  import('./pages/WorkshopOrdersPage.tsx').then((m) => ({
    default: m.WorkshopOrdersPage,
  })),
);
const WorkshopOverviewPage = lazy(() =>
  import('./pages/WorkshopOverviewPage.tsx').then((m) => ({
    default: m.WorkshopOverviewPage,
  })),
);
const WorkshopSchedulePage = lazy(() =>
  import('./pages/WorkshopSchedulePage.tsx').then((m) => ({
    default: m.WorkshopSchedulePage,
  })),
);
const WorkshopClientsPage = lazy(() =>
  import('./pages/WorkshopClientsPage.tsx').then((m) => ({
    default: m.WorkshopClientsPage,
  })),
);
const ServicesCatalogPage = lazy(() =>
  import('./pages/ServicesCatalogPage.tsx').then((m) => ({
    default: m.ServicesCatalogPage,
  })),
);
const TrackOrderPage = lazy(() =>
  import('./pages/TrackOrderPage.tsx').then((m) => ({
    default: m.TrackOrderPage,
  })),
);
const WatchHistoryPage = lazy(() =>
  import('./pages/WatchHistoryPage.tsx').then((m) => ({
    default: m.WatchHistoryPage,
  })),
);
const ChronometerPassportPage = lazy(() =>
  import('./pages/ChronometerPassportPage.tsx').then((m) => ({
    default: m.ChronometerPassportPage,
  })),
);

function RouteFallback() {
  return (
    <div className="py-16 text-center font-mono text-xs text-muted">
      Loading studio view…
    </div>
  );
}

export function App() {
  return (
    <DataProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/services" element={<ServicesCatalogPage />} />
              <Route path="/track" element={<TrackOrderPage />} />
              <Route path="/history" element={<WatchHistoryPage />} />
              <Route
                path="/passport/:id"
                element={<ChronometerPassportPage />}
              />
              <Route path="/book" element={<BookPage />} />
              <Route
                path="/book/confirmed/:id"
                element={<BookingConfirmedPage />}
              />
              <Route element={<WorkshopGate />}>
                <Route path="/workshop" element={<WorkshopOrdersPage />} />
                <Route
                  path="/workshop/overview"
                  element={<WorkshopOverviewPage />}
                />
                <Route
                  path="/workshop/schedule"
                  element={<WorkshopSchedulePage />}
                />
                <Route
                  path="/workshop/clients"
                  element={<WorkshopClientsPage />}
                />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </DataProvider>
  );
}

export default App;
