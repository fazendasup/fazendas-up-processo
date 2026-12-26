import { lazy, Suspense, useEffect } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Redirect, Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { PwaInstallHint } from "./components/PwaInstallHint";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ProjetoProvider } from "./contexts/ProjetoContext";
import { FazendaProvider } from "./contexts/FazendaContext";
import { AgendaModalProvider } from "./contexts/AgendaModalContext";
import ProtectedRoute from "./components/ProtectedRoute";
import { ProjetoOnboardingRedirect } from "./components/ProjetoOnboardingRedirect";
import { TipoProjetoRouteGuard } from "./components/TipoProjetoRouteGuard";
import { ModuloProjetoRouteGuard } from "./components/ModuloProjetoRouteGuard";
import { SyncDocumentTitle } from "./components/SyncDocumentTitle";
import BarraProducao from "./components/BarraProducao";
import AcaoCaixaPage from "./pages/AcaoCaixaPage";
import { RoutePageFallback } from "./components/RoutePageFallback";
import { useAuth } from "./_core/hooks/useAuth";
import { isProcessAccessRole } from "@shared/const";
import { canAccessCommercialPath, homeForCommercialPerfil, homeForUserRole } from "./lib/accessPolicy";
import {
  isPwaStandalone,
  publicPwaRecoveryHref,
  syncPwaManifestForLocation,
} from "./lib/pwa";
import { trpc } from "./lib/trpc";

const LoginPage = lazy(() => import(/* @vite-ignore */"./pages/LoginPage"));
const PrivacidadePage = lazy(() => import(/* @vite-ignore */"./pages/PrivacidadePage"));
const Home = lazy(() => import(/* @vite-ignore */"./pages/Home"));
const TorreDetail = lazy(() => import(/* @vite-ignore */"./pages/TorreDetail"));
const BancadaDetail = lazy(() => import(/* @vite-ignore */"./pages/BancadaDetail"));
const CiclosPage = lazy(() => import(/* @vite-ignore */"./pages/CiclosPage"));
const ConfigPage = lazy(() => import(/* @vite-ignore */"./pages/ConfigPage"));
const GerminacaoPage = lazy(() => import(/* @vite-ignore */"./pages/GerminacaoPage"));
const ManutencaoPage = lazy(() => import(/* @vite-ignore */"./pages/ManutencaoPage"));
const TestesPage = lazy(() => import(/* @vite-ignore */"./pages/TestesPage"));
const UsersPage = lazy(() => import(/* @vite-ignore */"./pages/UsersPage"));
const AnalyticsPage = lazy(() => import(/* @vite-ignore */"./pages/AnalyticsPage"));
const ReceitasPage = lazy(() => import(/* @vite-ignore */"./pages/ReceitasPage"));
const TarefasPage = lazy(() => import(/* @vite-ignore */"./pages/TarefasPage"));
const PlanejamentoPage = lazy(() => import(/* @vite-ignore */"./pages/PlanejamentoPage"));
const HojePage = lazy(() => import(/* @vite-ignore */"./pages/HojePage"));
const CapacidadePage = lazy(() => import(/* @vite-ignore */"./pages/CapacidadePage"));
const PlanejamentoColheitaVerdeTorrePage = lazy(() =>
  import(/* @vite-ignore */"./pages/PlanejamentoColheitaVerdeTorrePage")
);
const CustosProducaoPage = lazy(() => import(/* @vite-ignore */"./pages/CustosProducaoPage"));
const FinanceiroCfoPage = lazy(() => import(/* @vite-ignore */"./pages/FinanceiroCfoPage"));
const FinanceiroComparativoPage = lazy(() => import(/* @vite-ignore */"./pages/FinanceiroComparativoPage"));
const FinanceiroDashboardPage = lazy(() => import(/* @vite-ignore */"./pages/FinanceiroDashboardPage"));
const FinanceiroKpiDetalhePage = lazy(() => import(/* @vite-ignore */"./pages/FinanceiroKpiDetalhePage"));
const FinanceiroComprasNfPage = lazy(() => import(/* @vite-ignore */"./pages/FinanceiroComprasNfPage"));
const Inteligencia = lazy(() => import(/* @vite-ignore */"./pages/Inteligencia"));
const VisaoPage = lazy(() => import(/* @vite-ignore */"./pages/VisaoPage"));
const AdministradorPage = lazy(() => import(/* @vite-ignore */"./pages/AdministradorPage"));
const EstoquePage = lazy(() => import(/* @vite-ignore */"./pages/EstoquePage"));
const ProjetosPage = lazy(() => import(/* @vite-ignore */"./pages/ProjetosPage"));
const AutomacaoPage = lazy(() => import(/* @vite-ignore */"./pages/AutomacaoPage"));
const CorrecaoEcPage = lazy(() => import(/* @vite-ignore */"./pages/CorrecaoEcPage"));
const ModulosPlataformaPage = lazy(() => import(/* @vite-ignore */"./pages/ModulosPlataformaPage"));
const ComercialRoutes = lazy(() => import(/* @vite-ignore */"./pages/ComercialRoutes"));
const RastreioEntrega = lazy(() => import(/* @vite-ignore */"./pages/RastreioEntrega"));
const TerceirosPublicPage = lazy(() => import(/* @vite-ignore */"./pages/TerceirosPublicPage"));
const TerceirosAdminPage = lazy(() => import(/* @vite-ignore */"./pages/TerceirosAdminPage"));
const BpfDocumentosPage = lazy(() => import(/* @vite-ignore */"./pages/BpfDocumentosPage"));
const ProcessamentoPerdasPage = lazy(() => import(/* @vite-ignore */"./pages/ProcessamentoPerdasPage"));
const NotFound = lazy(() => import(/* @vite-ignore */"./pages/NotFound"));

function RoleRootRoute() {
  const { user, loading } = useAuth();
  // PWA da calculadora/terceiros com start_url antigo (`/`) não deve cair no login.
  if (!loading && !user && isPwaStandalone()) {
    const recovery = publicPwaRecoveryHref();
    if (recovery) return <Redirect to={recovery} />;
  }
  if (user?.role === "comercial") {
    const comercialPerfil =
      "comercialPerfil" in user ? (user.comercialPerfil as string | null) : null;
    // Operador + Pedidos usa a home de operação (não o hub comercial).
    if (!isProcessAccessRole(user.role, comercialPerfil)) {
      return <Redirect to={homeForUserRole("comercial", comercialPerfil)} />;
    }
  }
  if (user && !isProcessAccessRole(
    user.role,
    "comercialPerfil" in user ? (user.comercialPerfil as string | null) : null,
  )) {
    return <Redirect to={homeForUserRole(user.role)} />;
  }
  return (
    <ProtectedRoute requiredRole="processo">
      <Home />
    </ProtectedRoute>
  );
}

function ComercialPerfilRouteGuard({ path, children }: { path: string; children: React.ReactNode }) {
  const { user } = useAuth();
  const me = trpc.comercial.pedidos.me.useQuery(undefined, {
    enabled: user?.role === "comercial",
    staleTime: 60_000,
  });
  if (user?.role !== "comercial") return <>{children}</>;
  const perfilFromAuth =
    user && "comercialPerfil" in user ? (user.comercialPerfil as string | null) : null;
  const perfil = me.data?.perfil ?? perfilFromAuth;
  if (!perfil) {
    if (me.isLoading || (!me.isError && !me.isFetched)) return <RoutePageFallback />;
    return <Redirect to="/login" />;
  }
  if (!canAccessCommercialPath(path, perfil)) {
    return <Redirect to={homeForCommercialPerfil(perfil)} />;
  }
  return <>{children}</>;
}

function ProjetosRoute() {
  const { user } = useAuth();
  const comercialPerfil =
    user && "comercialPerfil" in user ? (user.comercialPerfil as string | null) : null;
  if (user && homeForUserRole(user.role, comercialPerfil) !== "/projetos") {
    return <Redirect to={homeForUserRole(user.role, comercialPerfil)} />;
  }
  return <ProjetosPage />;
}

function Router() {
  return (
    <>
      <SyncDocumentTitle />
      <Suspense fallback={<RoutePageFallback />}>
        <Switch>
          <Route path="/login" component={LoginPage} />
          <Route path="/login/" component={LoginPage} />
          <Route path="/privacidade" component={PrivacidadePage} />
          <Route path="/privacidade/" component={PrivacidadePage} />
          <Route path="/calculadora">
            {() => <CorrecaoEcPage publicMode />}
          </Route>
          <Route path="/calculadora/">
            {() => <CorrecaoEcPage publicMode />}
          </Route>
          <Route path="/rastreio/:token" component={RastreioEntrega} />
          <Route path="/terceiros" component={TerceirosPublicPage} />
          <Route path="/terceiros/" component={TerceirosPublicPage} />

          <Route path="/">
            {() => <RoleRootRoute />}
          </Route>

          <Route path="/hoje">
            <ProtectedRoute requiredRole="processo">
              <HojePage />
            </ProtectedRoute>
          </Route>

          <Route path="/medir">
            <ProtectedRoute requiredRole="processo">
              <AcaoCaixaPage acao="medir" />
            </ProtectedRoute>
          </Route>

          <Route path="/aplicar">
            <ProtectedRoute requiredRole="processo">
              <AcaoCaixaPage acao="aplicar" />
            </ProtectedRoute>
          </Route>

          <Route path="/analytics">
            <ProtectedRoute requiredRole="processo">
              <AnalyticsPage />
            </ProtectedRoute>
          </Route>

          <Route path="/torre/:id">
            {() => (
              <ProtectedRoute requiredRole="processo">
                <TipoProjetoRouteGuard tiposTorre>
                  <TorreDetail />
                </TipoProjetoRouteGuard>
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/bancada/:id">
            {() => (
              <ProtectedRoute requiredRole="processo">
                <TipoProjetoRouteGuard tipo="hidroponia">
                  <BancadaDetail />
                </TipoProjetoRouteGuard>
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/germinacao">
            <ProtectedRoute requiredRole="processo">
              <GerminacaoPage />
            </ProtectedRoute>
          </Route>
          <Route path="/bpf">
            <ProtectedRoute requiredRole="processo">
              <BpfDocumentosPage />
            </ProtectedRoute>
          </Route>
          <Route path="/bpf/">
            <ProtectedRoute requiredRole="processo">
              <BpfDocumentosPage />
            </ProtectedRoute>
          </Route>
          <Route path="/manutencao">
            <ProtectedRoute requiredRole="processo">
              <ManutencaoPage />
            </ProtectedRoute>
          </Route>
          <Route path="/processamento-perdas">
            <ProtectedRoute requiredRole="processo">
              <ProcessamentoPerdasPage />
            </ProtectedRoute>
          </Route>
          <Route path="/processamento-perdas/">
            <ProtectedRoute requiredRole="processo">
              <ProcessamentoPerdasPage />
            </ProtectedRoute>
          </Route>
          <Route path="/testes/:slug">
            <ProtectedRoute requiredRole="operacao">
              <TestesPage />
            </ProtectedRoute>
          </Route>
          <Route path="/testes">
            <ProtectedRoute requiredRole="operacao">
              <TestesPage />
            </ProtectedRoute>
          </Route>
          <Route path="/estoque">
            <ProtectedRoute requiredRole="operacao">
              <ModuloProjetoRouteGuard modulo="estoque">
                <ComercialPerfilRouteGuard path="/estoque">
                  <EstoquePage />
                </ComercialPerfilRouteGuard>
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>

          <Route path="/ciclos">
            <ProtectedRoute requiredRole="operacao">
              <ComercialPerfilRouteGuard path="/ciclos">
                <CiclosPage />
              </ComercialPerfilRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/config">
            <ProtectedRoute requiredRole="admin">
              <ConfigPage />
            </ProtectedRoute>
          </Route>
          <Route path="/administracao">
            <ProtectedRoute requiredRole="admin">
              <AdministradorPage />
            </ProtectedRoute>
          </Route>
          <Route path="/terceiros-admin">
            <ProtectedRoute requiredRole="admin">
              <TerceirosAdminPage />
            </ProtectedRoute>
          </Route>
          <Route path="/terceiros-admin/">
            <ProtectedRoute requiredRole="admin">
              <TerceirosAdminPage />
            </ProtectedRoute>
          </Route>
          <Route path="/plataforma/modulos">
            <ProtectedRoute requiredRole="platform_admin">
              <ModulosPlataformaPage />
            </ProtectedRoute>
          </Route>
          <Route path="/planejamento">
            <ProtectedRoute requiredRole="processo">
              <PlanejamentoPage />
            </ProtectedRoute>
          </Route>
          <Route path="/capacidade">
            <ProtectedRoute requiredRole="admin">
              <CapacidadePage />
            </ProtectedRoute>
          </Route>
          <Route path="/planejamento-colheita">
            <ProtectedRoute requiredRole="processo">
              <PlanejamentoColheitaVerdeTorrePage />
            </ProtectedRoute>
          </Route>
          <Route path="/custos-producao">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="custos_producao">
                <ComercialPerfilRouteGuard path="/custos-producao">
                  <CustosProducaoPage />
                </ComercialPerfilRouteGuard>
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/financeiro-cfo/compras-nf">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="custos_producao">
                <ComercialPerfilRouteGuard path="/financeiro-cfo">
                  <FinanceiroComprasNfPage />
                </ComercialPerfilRouteGuard>
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/financeiro-cfo/comparativo">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="custos_producao">
                <ComercialPerfilRouteGuard path="/financeiro-cfo">
                  <FinanceiroComparativoPage />
                </ComercialPerfilRouteGuard>
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/financeiro-cfo/kpi/:kpi">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="custos_producao">
                <ComercialPerfilRouteGuard path="/financeiro-cfo">
                  <FinanceiroKpiDetalhePage />
                </ComercialPerfilRouteGuard>
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/financeiro-cfo/analise">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="custos_producao">
                <ComercialPerfilRouteGuard path="/financeiro-cfo">
                  <FinanceiroCfoPage />
                </ComercialPerfilRouteGuard>
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/financeiro-cfo">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="custos_producao">
                <ComercialPerfilRouteGuard path="/financeiro-cfo">
                  <FinanceiroDashboardPage />
                </ComercialPerfilRouteGuard>
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/comercial">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="comercial">
                <ComercialRoutes />
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/comercial/">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="comercial">
                <ComercialRoutes />
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          {/**
           * regexparam: `:rest+` só captura 1 segmento (o `+` vira nome do param).
           * `/comercial/estoque-vivo/mixes` precisa de `*` — senão cai no 404.
           */}
          <Route path="/comercial/*">
            <ProtectedRoute requiredRole="comercial">
              <ModuloProjetoRouteGuard modulo="comercial">
                <ComercialRoutes />
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/receitas">
            <ProtectedRoute requiredRole="operacao">
              <ComercialPerfilRouteGuard path="/receitas">
                <ReceitasPage />
              </ComercialPerfilRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/cadastros">
            <ProtectedRoute requiredRole="operacao">
              <ComercialPerfilRouteGuard path="/cadastros">
                <ReceitasPage />
              </ComercialPerfilRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/tarefas">
            <ProtectedRoute requiredRole="processo">
              <TarefasPage />
            </ProtectedRoute>
          </Route>
          <Route path="/inteligencia">
            <ProtectedRoute requiredRole="processo">
              <ModuloProjetoRouteGuard modulo="inteligencia">
                <Inteligencia />
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/visao">
            <ProtectedRoute requiredRole="processo">
              <ModuloProjetoRouteGuard modulo="visao_cultivo">
                <VisaoPage />
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/automacao">
            <ProtectedRoute requiredRole="processo">
              <ModuloProjetoRouteGuard modulo="automacao">
                <AutomacaoPage />
              </ModuloProjetoRouteGuard>
            </ProtectedRoute>
          </Route>
          <Route path="/correcao-ec">
            <ProtectedRoute requiredRole="user">
              <CorrecaoEcPage />
            </ProtectedRoute>
          </Route>
          <Route path="/usuarios">
            <ProtectedRoute requiredRole="admin">
              <UsersPage />
            </ProtectedRoute>
          </Route>

          <Route path="/projetos">
            <ProtectedRoute>
              <ProjetosRoute />
            </ProtectedRoute>
          </Route>
          <Route path="/404" component={NotFound} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light" switchable>
        <ProjetoProvider>
          <FazendaProvider>
            <AgendaModalProvider>
              <TooltipProvider>
                <Toaster />
                <AppChrome />
                <ProjetoOnboardingRedirect>
                  <Router />
                  <BarraProducao />
                </ProjetoOnboardingRedirect>
              </TooltipProvider>
            </AgendaModalProvider>
          </FazendaProvider>
        </ProjetoProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

/** Manifest + hint de instalação conforme página pública ou app autenticado. */
function AppChrome() {
  const [loc] = useLocation();
  const path = loc.split("?")[0] ?? "";
  const search = loc.includes("?")
    ? loc.slice(loc.indexOf("?"))
    : typeof window !== "undefined"
      ? window.location.search
      : "";
  const pathNorm =
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;

  useEffect(() => {
    syncPwaManifestForLocation(pathNorm, search);
  }, [pathNorm, search]);

  if (pathNorm === "/calculadora") {
    return (
      <PwaInstallHint
        title="Instale a Calculadora EC/pH"
        descriptionApp="Abre direto em /calculadora, sem pedir login. Se um ícone antigo abrir a tela de entrar, apague e instale de novo por esta página."
      />
    );
  }
  if (pathNorm === "/terceiros") {
    return (
      <PwaInstallHint
        title="Instale Prestação de serviços"
        descriptionApp="Abre direto nesta página, sem pedir login do sistema. Ideal para registrar horas no celular."
      />
    );
  }
  return <PwaInstallHint />;
}

export default App;
