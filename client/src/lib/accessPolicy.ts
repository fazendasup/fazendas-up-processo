import {
  isOperadorComPedidosPerfil,
  isOperationalAdminRole,
  type AppUserRole,
} from "@shared/const";

export type ComercialPerfil =
  | "VENDEDOR"
  | "PROMOTER"
  | "LIDER_COLHEITA"
  | "OPERACOES"
  | "COMERCIAL"
  | "GERENTE_COMERCIAL"
  | "LOGISTICA"
  | "FINANCEIRO"
  | "ADMIN";

export function isPromoterPerfil(perfil: string | null | undefined): boolean {
  return perfil === "PROMOTER" || perfil === "VENDEDOR";
}

export function isLiderColheitaPerfil(perfil: string | null | undefined): boolean {
  return perfil === "LIDER_COLHEITA";
}

export function isFinanceiroPerfil(perfil: string | null | undefined): boolean {
  return perfil === "FINANCEIRO";
}

export function ocultarValoresComerciais(perfil: string | null | undefined): boolean {
  return isLiderColheitaPerfil(perfil);
}

/** Destino logo após login (seleção de projeto para admin; home do módulo para comercial). */
export function homeForUserRole(
  role: string | null | undefined,
  comercialPerfil?: string | null,
): string {
  if (isOperationalAdminRole(role)) return "/projetos";
  if (role === "comercial") {
    if (isFinanceiroPerfil(comercialPerfil)) return "/financeiro-cfo";
    // Operador + Pedidos entra na produção, não no hub comercial.
    if (isOperadorComPedidosPerfil(comercialPerfil)) return "/hoje";
    return "/comercial";
  }
  return "/hoje";
}

/** Painel operacional quando o projeto já está selecionado (Dashboard no menu). */
export function dashboardPathForUserRole(
  role: string | null | undefined,
  comercialPerfil?: string | null,
): string {
  if (role === "comercial") {
    if (isFinanceiroPerfil(comercialPerfil)) return "/financeiro-cfo";
    if (isOperadorComPedidosPerfil(comercialPerfil)) return "/";
    return "/comercial";
  }
  return "/";
}

export function homeForCommercialPerfil(perfil: string | null | undefined): string {
  if (isFinanceiroPerfil(perfil)) return "/financeiro-cfo";
  if (perfil === "LOGISTICA") return "/comercial/entregador";
  if (isOperadorComPedidosPerfil(perfil)) return "/comercial/pedidos";
  return isPromoterPerfil(perfil) ? "/comercial/acompanhamento-avarias" : "/comercial/dashboard";
}

export function canAccessCommercialPath(path: string, perfil: string | null | undefined): boolean {
  if (isFinanceiroPerfil(perfil)) {
    return path === "/financeiro-cfo" || path.startsWith("/financeiro-cfo/");
  }
  if (perfil === "LOGISTICA") {
    const allowed = ["/comercial/entregas", "/comercial/entregador"];
    return allowed.some((allowedPath) => path === allowedPath || path.startsWith(`${allowedPath}/`));
  }
  if (isOperadorComPedidosPerfil(perfil)) {
    // Somente Pedidos no comercial (sem painel/faturamento/financeiro).
    return path === "/comercial/pedidos" || path.startsWith("/comercial/pedidos/");
  }
  if (isPromoterPerfil(perfil)) {
    return path === "/comercial/acompanhamento-avarias" || path === "/comercial/pedidos" || path === "/comercial/varejo";
  }
  if (perfil === "COMERCIAL" || perfil === "OPERACOES") {
    const allowed = [
      "/comercial/dashboard",
      "/comercial/clientes",
      "/comercial/oportunidades",
      "/comercial/mensagens",
      "/comercial/kpis",
      "/comercial/relatorios",
      "/comercial/execucoes",
      "/estoque",
      "/comercial/estoque-vivo",
      "/comercial/mixes",
      "/comercial/pedidos",
      "/comercial/produtos",
      "/comercial/entregas",
      "/comercial/entregador",
      "/comercial/acompanhamento-avarias",
      "/comercial/varejo",
      "/custos-producao",
      "/financeiro-cfo",
      "/receitas",
      "/cadastros",
      "/ciclos",
      "/testes",
    ];
    return path === "/comercial" || allowed.some((allowedPath) => path === allowedPath || path.startsWith(`${allowedPath}/`));
  }
  return true;
}

export function roleLabel(role: AppUserRole | string | null | undefined, comercialPerfil?: string | null): string {
  if (role === "platform_admin") return "Equipe FUP";
  if (isOperationalAdminRole(role)) return "Administrador";
  if (role === "comercial") {
    if (isFinanceiroPerfil(comercialPerfil)) return "Financeiro";
    if (comercialPerfil === "LOGISTICA") return "Logística";
    if (isOperadorComPedidosPerfil(comercialPerfil)) return "Operador + Pedidos";
    if (comercialPerfil === "OPERACOES") return "Operações";
    return isPromoterPerfil(comercialPerfil) ? "Promoter" : "Comercial";
  }
  if (role === "visitante") return "Visitante";
  return "Operador";
}
