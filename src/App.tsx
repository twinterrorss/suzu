
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { DemoModeProvider } from "@/contexts/DemoModeContext";
import ProtectedRoute from "@/components/auth/ProtectedRoute";

// Import pages
import { lazy, Suspense } from "react";
import ResetPassword from "./pages/ResetPassword";
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Sales = lazy(() => import("./pages/Sales"));
const Expenses = lazy(() => import("./pages/Expenses"));
const Transactions = lazy(() => import("./pages/Transactions"));
const Invoices = lazy(() => import("./pages/Invoices"));
const Clients = lazy(() => import("./pages/Clients"));
const Reports = lazy(() => import("./pages/Reports"));
const Employees = lazy(() => import("./pages/Employees"));
const Payroll = lazy(() => import("./pages/Payroll"));
const Settings = lazy(() => import("./pages/Settings"));
const Import1C = lazy(() => import("./pages/Import1C"));
const Categories = lazy(() => import("./pages/Categories"));
const Inventory = lazy(() => import("./pages/Inventory"));
const PowerOfAttorney = lazy(() => import("./pages/PowerOfAttorney"));
const SignIn = lazy(() => import("./pages/SignIn"));
const SignUp = lazy(() => import("./pages/SignUp"));
const NotFound = lazy(() => import("./pages/NotFound"));
import LandingPage from "./pages/LandingPage";
const LogoGenPage = lazy(() => import("./pages/LogoGenPage"));
const KazakhstanTax = lazy(() => import("./pages/KazakhstanTax"));
const Declarations = lazy(() => import("./pages/Declarations"));
const Contracts = lazy(() => import("./pages/Contracts"));
const EsfPage = lazy(() => import("./pages/Esf"));
const Goszakup = lazy(() => import("./pages/Goszakup"));
const ChartOfAccounts = lazy(() => import("./pages/ChartOfAccounts"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Help = lazy(() => import("./pages/Help"));
const Alternative1C = lazy(() => import("./pages/Alternative1C"));
const Support = lazy(() => import("./pages/Support"));
const EmailVerification = lazy(() => import("./pages/EmailVerification"));
import { GoogleAnalytics } from "./components/analytics/GoogleAnalytics";
import AnalyticsConsent from "./components/analytics/AnalyticsConsent";
import PageViews from "./components/analytics/PageViews";
import AssistantMount from "./components/assistant/AssistantMount";
import SupportMount from "./components/support/SupportMount";

const queryClient = new QueryClient();

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <BrowserRouter>
          <AuthProvider>
            <DemoModeProvider>
              {import.meta.env.VITE_GA_ID && <GoogleAnalytics trackingId={import.meta.env.VITE_GA_ID} />}
              <Toaster />
              <Sonner />
              <Suspense fallback={<div className="p-8 text-center">Загрузка…</div>}><Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/landing" element={<LandingPage />} />
                <Route path="/logo-generator" element={<LogoGenPage />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/signin" element={<SignIn />} />
                <Route path="/signup" element={<SignUp />} />
                <Route path="/verify-email" element={<EmailVerification />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/alternativa-1c" element={<Alternative1C />} />
                <Route path="/help" element={<Help />} />
                <Route path="/help/:articleId" element={<Help />} />
                
                <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                <Route path="/sales" element={<ProtectedRoute><Sales /></ProtectedRoute>} />
                <Route path="/expenses" element={<ProtectedRoute><Expenses /></ProtectedRoute>} />
                <Route path="/transactions" element={<ProtectedRoute><Transactions /></ProtectedRoute>} />
                <Route path="/invoices" element={<ProtectedRoute><Invoices /></ProtectedRoute>} />
                <Route path="/clients" element={<ProtectedRoute><Clients /></ProtectedRoute>} />
                <Route path="/reports" element={<ProtectedRoute><Reports /></ProtectedRoute>} />
                <Route path="/employees" element={<ProtectedRoute><Employees /></ProtectedRoute>} />
                <Route path="/payroll" element={<ProtectedRoute><Payroll /></ProtectedRoute>} />
                <Route path="/taxes" element={<Navigate to="/kazakhstan-tax" replace />} />
                <Route path="/kazakhstan-tax" element={<ProtectedRoute><KazakhstanTax /></ProtectedRoute>} />
                <Route path="/declarations" element={<ProtectedRoute><Declarations /></ProtectedRoute>} />
                <Route path="/declarations/:id" element={<ProtectedRoute><Declarations /></ProtectedRoute>} />
                <Route path="/contracts" element={<ProtectedRoute><Contracts /></ProtectedRoute>} />
                <Route path="/contracts/:id" element={<ProtectedRoute><Contracts /></ProtectedRoute>} />
                <Route path="/esf" element={<ProtectedRoute><EsfPage /></ProtectedRoute>} />
                <Route path="/esf/:id" element={<ProtectedRoute><EsfPage /></ProtectedRoute>} />
                <Route path="/goszakup" element={<ProtectedRoute><Goszakup /></ProtectedRoute>} />
                <Route path="/chart-of-accounts" element={<ProtectedRoute><ChartOfAccounts /></ProtectedRoute>} />
                <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
                <Route path="/import" element={<ProtectedRoute><Import1C /></ProtectedRoute>} />
                <Route path="/categories" element={<ProtectedRoute><Categories /></ProtectedRoute>} />
                <Route path="/tmz" element={<Navigate to="/inventory" replace />} />
                <Route path="/inventory" element={<ProtectedRoute><Inventory /></ProtectedRoute>} />
                <Route path="/power-of-attorney" element={<ProtectedRoute><PowerOfAttorney /></ProtectedRoute>} />
                <Route path="/support" element={<ProtectedRoute><Support /></ProtectedRoute>} />
                
                <Route path="*" element={<NotFound />} />
              </Routes></Suspense>
              <AssistantMount />
              <SupportMount />
              <AnalyticsConsent />
              <PageViews />
            </DemoModeProvider>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
