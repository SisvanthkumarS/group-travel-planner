import { Navigate, Route, Routes } from 'react-router-dom';
import { RedirectIfSignedIn, RequireAuth } from './auth/RouteGuards';
import { AppLayout } from './components/AppLayout';
import { NotFoundPage } from './pages/NotFoundPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { RegisterPage } from './pages/RegisterPage';
import { SignInPage } from './pages/SignInPage';
import { TripsPage } from './pages/TripsPage';
import { ChatTab } from './pages/trip/ChatTab';
import { ItineraryTab } from './pages/trip/ItineraryTab';
import { MapTab } from './pages/trip/MapTab';
import { ProposalsTab } from './pages/trip/ProposalsTab';
import { TripLayout } from './pages/trip/TripLayout';

export function App() {
  return (
    <Routes>
      <Route element={<RedirectIfSignedIn />}>
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/trips" element={<TripsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/trips/:tripId" element={<TripLayout />}>
            <Route index element={<ProposalsTab />} />
            <Route path="itinerary" element={<ItineraryTab />} />
            <Route path="map" element={<MapTab />} />
            <Route path="chat" element={<ChatTab />} />
          </Route>
        </Route>
      </Route>

      <Route path="/" element={<Navigate to="/trips" replace />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
