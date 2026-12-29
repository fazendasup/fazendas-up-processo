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
  chavesComerciaisDistintas,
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
    const procs = new Set(ACOES_ESCRITA_COMERCIAL.map((a) => a.procedimento.replace("comercial.pedidos.", "")));
    for (const nome of COMERCIAL_PEDIDOS_ASSISTANT_PROCEDURES) {
      expect(procs.has(nome)).toBe(true);
    }
  });

  it("não reutiliza a chave de leitura", () => {
    expect(chavesComerciaisDistintas("leitura", "escrita")).toBe(true);
    expect(chavesComerciaisDistintas("mesma", "mesma")).toBe(false);
    expect(catalogoEscritaComercial().chave).toBe("ERP_COMERCIAL_API_KEY");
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
