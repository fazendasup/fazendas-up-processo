import { describe, expect, it } from "vitest";
import {
  canAccessCommercialPath,
  dashboardPathForUserRole,
  homeForCommercialPerfil,
  homeForUserRole,
  roleLabel,
} from "./accessPolicy";

describe("accessPolicy", () => {
  it("direciona cada papel global para a home correta", () => {
    expect(homeForUserRole("admin")).toBe("/projetos");
    expect(homeForUserRole("platform_admin")).toBe("/projetos");
    expect(homeForUserRole("comercial")).toBe("/comercial");
    expect(homeForUserRole("comercial", "FINANCEIRO")).toBe("/financeiro-cfo");
    expect(homeForUserRole("user")).toBe("/hoje");
    expect(homeForUserRole("comercial", "LIDER_COLHEITA")).toBe("/hoje");
  });

  it("mantem dashboard operacional em / para admin com projeto selecionado", () => {
    expect(dashboardPathForUserRole("admin")).toBe("/");
    expect(dashboardPathForUserRole("platform_admin")).toBe("/");
    expect(dashboardPathForUserRole("user")).toBe("/");
    expect(dashboardPathForUserRole("comercial")).toBe("/comercial");
    expect(dashboardPathForUserRole("comercial", "FINANCEIRO")).toBe("/financeiro-cfo");
  });

  it("mantem promoter restrito a pedidos e acompanhamento de avarias", () => {
    expect(homeForCommercialPerfil("PROMOTER")).toBe("/comercial/acompanhamento-avarias");
    expect(roleLabel("comercial", "PROMOTER")).toBe("Promoter");

    expect(canAccessCommercialPath("/comercial/pedidos", "PROMOTER")).toBe(true);
    expect(canAccessCommercialPath("/comercial/acompanhamento-avarias", "PROMOTER")).toBe(true);
    expect(canAccessCommercialPath("/comercial/varejo", "PROMOTER")).toBe(true);

    expect(canAccessCommercialPath("/comercial/dashboard", "PROMOTER")).toBe(false);
    expect(canAccessCommercialPath("/comercial/estoque-vivo", "PROMOTER")).toBe(false);
    expect(canAccessCommercialPath("/custos-producao", "PROMOTER")).toBe(false);
    expect(canAccessCommercialPath("/projetos", "PROMOTER")).toBe(false);
  });

  it("Operador + Pedidos (LIDER_COLHEITA) só acessa pedidos no comercial", () => {
    expect(homeForCommercialPerfil("LIDER_COLHEITA")).toBe("/comercial/pedidos");
    expect(roleLabel("comercial", "LIDER_COLHEITA")).toBe("Operador + Pedidos");

    expect(canAccessCommercialPath("/comercial/pedidos", "LIDER_COLHEITA")).toBe(true);
    expect(canAccessCommercialPath("/comercial/acompanhamento-avarias", "LIDER_COLHEITA")).toBe(false);

    expect(canAccessCommercialPath("/comercial/varejo", "LIDER_COLHEITA")).toBe(false);
    expect(canAccessCommercialPath("/comercial/dashboard", "LIDER_COLHEITA")).toBe(false);
    expect(canAccessCommercialPath("/comercial/relatorios", "LIDER_COLHEITA")).toBe(false);
    expect(canAccessCommercialPath("/custos-producao", "LIDER_COLHEITA")).toBe(false);
    expect(canAccessCommercialPath("/financeiro-cfo", "LIDER_COLHEITA")).toBe(false);
  });

  it("limita logistica a entregas e modo entregador", () => {
    expect(homeForCommercialPerfil("LOGISTICA")).toBe("/comercial/entregador");
    expect(roleLabel("comercial", "LOGISTICA")).toBe("Logística");

    expect(canAccessCommercialPath("/comercial/entregas", "LOGISTICA")).toBe(true);
    expect(canAccessCommercialPath("/comercial/entregador", "LOGISTICA")).toBe(true);

    expect(canAccessCommercialPath("/comercial/pedidos", "LOGISTICA")).toBe(false);
    expect(canAccessCommercialPath("/comercial/dashboard", "LOGISTICA")).toBe(false);
    expect(canAccessCommercialPath("/comercial/clientes", "LOGISTICA")).toBe(false);
  });

  it("limita financeiro somente a analise financeiro-cfo", () => {
    expect(homeForCommercialPerfil("FINANCEIRO")).toBe("/financeiro-cfo");
    expect(roleLabel("comercial", "FINANCEIRO")).toBe("Financeiro");

    expect(canAccessCommercialPath("/financeiro-cfo", "FINANCEIRO")).toBe(true);
    expect(canAccessCommercialPath("/financeiro-cfo/comparativo", "FINANCEIRO")).toBe(true);
    expect(canAccessCommercialPath("/financeiro-cfo/analise", "FINANCEIRO")).toBe(true);
    expect(canAccessCommercialPath("/financeiro-cfo/kpi/recebido", "FINANCEIRO")).toBe(true);

    expect(canAccessCommercialPath("/comercial/dashboard", "FINANCEIRO")).toBe(false);
    expect(canAccessCommercialPath("/comercial/pedidos", "FINANCEIRO")).toBe(false);
    expect(canAccessCommercialPath("/custos-producao", "FINANCEIRO")).toBe(false);
    expect(canAccessCommercialPath("/estoque", "FINANCEIRO")).toBe(false);
  });

  it("limita comercial/operacoes as paginas comerciais liberadas", () => {
    for (const perfil of ["COMERCIAL", "OPERACOES"] as const) {
      expect(homeForCommercialPerfil(perfil)).toBe("/comercial/dashboard");
      expect(canAccessCommercialPath("/comercial/dashboard", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/clientes", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/clientes/cliente-1", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/oportunidades", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/mensagens", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/kpis", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/relatorios", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/execucoes", perfil)).toBe(true);
      expect(canAccessCommercialPath("/estoque", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/estoque-vivo", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/estoque-vivo/mixes", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/mixes", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/pedidos", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/produtos", perfil)).toBe(true);
      expect(canAccessCommercialPath("/comercial/acompanhamento-avarias", perfil)).toBe(true);
      expect(canAccessCommercialPath("/custos-producao", perfil)).toBe(true);
      expect(canAccessCommercialPath("/financeiro-cfo", perfil)).toBe(true);

      expect(canAccessCommercialPath("/comercial/configuracoes", perfil)).toBe(false);
      expect(canAccessCommercialPath("/projetos", perfil)).toBe(false);
    }
  });
});
