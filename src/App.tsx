import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import Index from "./pages/Index.tsx";
import Login from "./pages/Login.tsx";
import Admin from "./pages/Admin.tsx";
import Report from "./pages/Report.tsx";
import Carteira from "./pages/Carteira.tsx";
import Parcelas from "./pages/Parcelas.tsx";
import Financeiro from "./pages/Financeiro.tsx";
import Conversas from "./pages/Conversas.tsx";
import RedefinirSenha from "./pages/RedefinirSenha.tsx";
import NotFound from "./pages/NotFound.tsx";

// O mapa carrega só quando alguém abre a página (o desenho dos estados pesa ~120 KB).
const Mapa = lazy(() => import("./pages/Mapa.tsx"));
const Assinar = lazy(() => import("./pages/Assinar.tsx"));
const Programacao = lazy(() => import("./pages/Programacao.tsx"));

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/redefinir-senha" element={<RedefinirSenha />} />
            {/* Pública: o cliente assina pelo link único, sem login. */}
            <Route
              path="/assinar/:token"
              element={
                <Suspense fallback={null}>
                  <Assinar />
                </Suspense>
              }
            />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Index />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute requireHead>
                  <Admin />
                </ProtectedRoute>
              }
            />
            <Route
              path="/relatorio"
              element={
                <ProtectedRoute requireHead>
                  <Report />
                </ProtectedRoute>
              }
            />
            <Route
              path="/carteira"
              element={
                <ProtectedRoute>
                  <Carteira />
                </ProtectedRoute>
              }
            />
            <Route
              path="/parcelas"
              element={
                <ProtectedRoute>
                  <Parcelas />
                </ProtectedRoute>
              }
            />
            <Route
              path="/financeiro"
              element={
                <ProtectedRoute>
                  <Financeiro />
                </ProtectedRoute>
              }
            />
            <Route
              path="/conversas"
              element={
                <ProtectedRoute>
                  <Conversas />
                </ProtectedRoute>
              }
            />
            <Route
              path="/programacao"
              element={
                <ProtectedRoute>
                  <Suspense fallback={null}>
                    <Programacao />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route
              path="/mapa"
              element={
                <ProtectedRoute>
                  <Suspense fallback={null}>
                    <Mapa />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
