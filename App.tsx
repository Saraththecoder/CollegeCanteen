import React, { Suspense, lazy } from 'react';
import { HashRouter as Router, Routes, Route, ProtectedRoute } from './contexts/AuthContext';
import { AuthProvider } from './contexts/AuthContext';
import { CartProvider } from './contexts/CartContext';
import { StoreProvider } from './contexts/StoreContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { Layout } from './components/Layout';
import { Home } from './pages/Home';
import { FirebaseSetup } from './components/FirebaseSetup';
import { isFirebaseConfigured } from './firebase';
import { ROUTES } from './constants';
import { Loader2 } from 'lucide-react';

const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Orders = lazy(() => import('./pages/Orders').then((m) => ({ default: m.Orders })));
const AdminDashboard = lazy(() =>
  import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const Checkout = lazy(() => import('./pages/Checkout').then((m) => ({ default: m.Checkout })));

const RouteFallback: React.FC = () => (
  <div className="min-h-[45vh] flex items-center justify-center">
    <Loader2 className="w-7 h-7 animate-spin text-black dark:text-white" />
  </div>
);

const App: React.FC = () => {
  if (!isFirebaseConfigured) {
    return <FirebaseSetup />;
  }

  return (
    <AuthProvider>
      <ThemeProvider>
        <StoreProvider>
          <CartProvider>
            <Router>
              <Layout>
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path={ROUTES.HOME} element={<Home />} />
                    <Route path={ROUTES.LOGIN} element={<Login />} />
                    <Route
                      path={ROUTES.ORDERS}
                      element={
                        <ProtectedRoute>
                          <Orders />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path={ROUTES.ADMIN}
                      element={
                        <ProtectedRoute requireAdmin={true}>
                          <AdminDashboard />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path={ROUTES.CHECKOUT}
                      element={
                        <ProtectedRoute>
                          <Checkout />
                        </ProtectedRoute>
                      }
                    />
                  </Routes>
                </Suspense>
              </Layout>
            </Router>
          </CartProvider>
        </StoreProvider>
      </ThemeProvider>
    </AuthProvider>
  );
};

export default App;