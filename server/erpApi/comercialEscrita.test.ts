import { describe, expect, it } from "vitest";
import {
  ACOES_ESCRITA_COMERCIAL,
  ConfirmacaoObrigatoria,
  acaoEscritaComercial,
  exigirConfirmacaoComercial,
  reviverDatasPedido,
} from "./comercialEscritaAcoes";
import {
  catalogoEscritaComercial,
  chaveEscritaComercial,
  idUsuarioEscritaComercial,
  validarAcoesEscritaComercial,
} from "./comercialEscritaRoutes";
import { ehRotaAcoesComercial } from "./comercialLeituraRoutes";
import { COMERCIAL_PEDIDOS_ASSISTANT_PROCEDURES } from "../comercial/assistant-pedidos-allowlist";

describe("API de edição comercial", () => {
  it("só aponta para procedimentos existentes do tipo declarado", () => {
    expect(() => validarAcoesEscritaComercial()).not.toThrow();
  });

  it("cobre lançar, editar e enviar pedido ao Conta Azul", () => {
    expect(acaoEscritaComercial("pedidos.salvar")?.procedimento).toBe("comercial.pedidos.salvarPedido");
    expect(acaoEscritaComercial("pedidos.enviarContaAzul")?.exigeConfirmacao).toBe(true);
    expect(acaoEscritaComercial("pedidos.cancelar")?.exigeConfirmacao).toBe(true);
    expect(acaoEscritaComercial("contaAzul.clienteSalvar")?.exigeConfirmacao).toBe(true);
    const procs = new Set(ACOES_ESCRITA_COMERCIAL.map((a) => a.procedimento.replace("comercial.pedidos.", "")));
    for (const nome of COMERCIAL_PEDIDOS_ASSISTANT_PROCEDURES) {
      expect(procs.has(nome)).toBe(true);
    }
  });

  it("usa a mesma ERP_API_KEY da API comercial", () => {
    const anteriorChave = process.env.ERP_API_KEY;
    const anteriorComercial = process.env.ERP_COMERCIAL_USER_ID;
    const anteriorOperacao = process.env.ERP_OPERACAO_USER_ID;
    process.env.ERP_API_KEY = "chave-comercial-existente";
    delete process.env.ERP_COMERCIAL_USER_ID;
    process.env.ERP_OPERACAO_USER_ID = "1";
    try {
      expect(chaveEscritaComercial()).toBe("chave-comercial-existente");
      expect(catalogoEscritaComercial().chave).toBe("ERP_API_KEY");
      expect(idUsuarioEscritaComercial()).toBe(1);
    } finally {
      if (anteriorChave == null) delete process.env.ERP_API_KEY;
      else process.env.ERP_API_KEY = anteriorChave;
      if (anteriorComercial == null) delete process.env.ERP_COMERCIAL_USER_ID;
      else process.env.ERP_COMERCIAL_USER_ID = anteriorComercial;
      if (anteriorOperacao == null) delete process.env.ERP_OPERACAO_USER_ID;
      else process.env.ERP_OPERACAO_USER_ID = anteriorOperacao;
    }
  });

  it("reconhece as rotas de ação sem misturar com a leitura", () => {
    expect(ehRotaAcoesComercial({ path: "/acoes", originalUrl: "/api/erp/v1/acoes", baseUrl: "/api/erp/v1", url: "/acoes" })).toBe(
      true,
    );
    expect(
      ehRotaAcoesComercial({
        path: "/acoes/pedidos.salvar",
        originalUrl: "/api/erp/v1/acoes/pedidos.salvar",
        baseUrl: "/api/erp/v1",
        url: "/acoes/pedidos.salvar",
      }),
    ).toBe(true);
    expect(
      ehRotaAcoesComercial({
        path: "/pedidos/agenda",
        originalUrl: "/api/erp/v1/pedidos/agenda",
        baseUrl: "/api/erp/v1",
        url: "/pedidos/agenda",
      }),
    ).toBe(false);
  });

  it("exige confirmação nas ações destrutivas e de lançamento", () => {
    const enviar = acaoEscritaComercial("pedidos.enviarContaAzul")!;
    expect(() => exigirConfirmacaoComercial(enviar, {})).toThrow(ConfirmacaoObrigatoria);
    expect(() => exigirConfirmacaoComercial(enviar, { confirmar: true })).not.toThrow();
    expect(() => exigirConfirmacaoComercial(acaoEscritaComercial("pedidos.salvar")!, {})).not.toThrow();
  });

  it("converte dataEntrega e dia, sem alterar dataReferencia", () => {
    const saida = reviverDatasPedido({
      dataEntrega: "2026-12-30",
      dia: "2026-12-30",
      dataReferencia: "2026-12-30",
    }) as { dataEntrega: Date; dia: Date; dataReferencia: string };
    expect(saida.dataEntrega).toBeInstanceOf(Date);
    expect(saida.dia).toBeInstanceOf(Date);
    expect(saida.dataReferencia).toBe("2026-12-30");
  });
});
