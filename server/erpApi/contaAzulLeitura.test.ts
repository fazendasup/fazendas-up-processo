import { describe, expect, it } from "vitest";
import { ROTAS_LEITURA_CONTA_AZUL } from "./contaAzulLeitura";
import {
  aplicarCobrancaNoTitulo,
  diasAtraso,
  divergenciasItens,
  idCobrancaDaParcela,
  mapearClienteCa,
  mapearCobrancaCa,
  mapearItemDocumentoCa,
  mapearStatusBusca,
  mapearTituloCa,
  mensagemErroContaAzulLeitura,
  tituloVencidoEmAberto,
  totalItensErp,
} from "./contaAzulLeituraMap";

describe("catálogo Conta Azul somente leitura", () => {
  it("expõe as cinco rotas GET pedidas", () => {
    expect(ROTAS_LEITURA_CONTA_AZUL.map((r) => r.caminho)).toEqual([
      "/conta-azul/clientes",
      "/conta-azul/clientes/:contaAzulCustomerId/titulos",
      "/conta-azul/titulos/vencidos",
      "/conta-azul/vendas/:id",
      "/conta-azul/pedidos/:pedidoId/conferencia",
    ]);
    expect(ROTAS_LEITURA_CONTA_AZUL.every((r) => r.metodo === "GET")).toBe(true);
  });
});

describe("mapeamento Conta Azul", () => {
  it("cliente devolve id, nome, documento, email e telefone", () => {
    expect(
      mapearClienteCa({
        id: "cli-1",
        nome: "Horta",
        documento: "123",
        email: "a@b.c",
        telefone: "929999",
      }),
    ).toEqual({
      id: "cli-1",
      nome: "Horta",
      documento: "123",
      email: "a@b.c",
      telefone: "929999",
    });
  });

  it("título mapeia valores, venda, NF e deixa cobrança nula até enriquecer", () => {
    const titulo = mapearTituloCa({
      id: "parc-1",
      descricao: "Parcela 1",
      data_vencimento: "2026-12-01",
      status: "ATRASADO",
      total: 100,
      pago: 20,
      nao_pago: 80,
      cliente: { id: "cli-1", nome: "Horta" },
      evento: { codigo_referencia: "1043", referencia: { id: "venda-1", origem: "VENDA" } },
      fatura: { numero: 55, tipo_fatura: "NFE" },
    });
    expect(titulo).toMatchObject({
      id: "parc-1",
      vendaId: "venda-1",
      origemVenda: "VENDA",
      numeroVenda: "1043",
      numeroNf: "55",
      valorOriginal: 100,
      valorPago: 20,
      saldo: 80,
      vencimento: "2026-12-01",
      linkCobranca: null,
      boletoPdf: null,
      linhaDigitavel: null,
    });
  });

  it("cobrança usa url e linha digitável só quando a API envia", () => {
    expect(mapearCobrancaCa({ id: "cob-1", url: "https://exemplo/cobranca", status: "REGISTRADO" }, "BOLETO")).toEqual({
      id: "cob-1",
      status: "REGISTRADO",
      linkCobranca: "https://exemplo/cobranca",
      linkBoleto: "https://exemplo/cobranca",
      boletoPdf: null,
      linhaDigitavel: null,
    });
    expect(mapearCobrancaCa({ id: "cob-2", status: "AGUARDANDO_CONFIRMACAO" }, "BOLETO").linkCobranca).toBeNull();
    const titulo = mapearTituloCa({ id: "parc-1", total: 10, nao_pago: 10, pago: 0 })!;
    expect(
      aplicarCobrancaNoTitulo(
        titulo,
        mapearCobrancaCa({ url: "https://exemplo/b", linha_digitavel: "2379" }, "BOLETO"),
      ).linhaDigitavel,
    ).toBe("2379");
  });

  it("escolhe cobrança de boleto útil e ignora cancelada", () => {
    expect(
      idCobrancaDaParcela({
        solicitacoes_cobrancas: [
          { id: "velha", tipo_solicitacao_cobranca: "BOLETO", status_solicitacao_cobranca: "CANCELADO" },
          { id: "nova", tipo_solicitacao_cobranca: "BOLETO", status_solicitacao_cobranca: "REGISTRADO" },
        ],
      }),
    ).toEqual({ id: "nova", tipo: "BOLETO" });
  });

  it("vencido em aberto exige saldo e vencimento anterior à referência", () => {
    const titulo = mapearTituloCa({
      id: "p",
      data_vencimento: "2026-12-20",
      status: "ATRASADO",
      total: 10,
      nao_pago: 10,
      pago: 0,
    })!;
    expect(tituloVencidoEmAberto(titulo, "2026-12-31")).toBe(true);
    expect(diasAtraso("2026-12-20", "2026-12-31")).toBe(11);
    expect(tituloVencidoEmAberto({ ...titulo, saldo: 0 }, "2026-12-31")).toBe(false);
  });

  it("status da busca aceita equivalente e recusa valor desconhecido", () => {
    expect(mapearStatusBusca("QUITADO")).toBe("RECEBIDO");
    expect(mapearStatusBusca("PENDENTE")).toBe("EM_ABERTO");
    expect(() => mapearStatusBusca("FOO")).toThrow(/inválido/);
  });
});

describe("conferência de itens", () => {
  it("lista item só no ERP, só no Conta Azul e diferença de quantidade", () => {
    const { divergencias, itensDivergentes } = divergenciasItens(
      [
        { nome: "Alface", quantidade: 2, precoUnit: 5 },
        { nome: "Couve", quantidade: 1, precoUnit: 4 },
      ],
      [
        mapearItemDocumentoCa({ nome: "Alface", quantidade: 3, valor: 5 })!,
        mapearItemDocumentoCa({ nome: "Rúcula", quantidade: 1, valor: 6 })!,
      ],
    );
    expect(itensDivergentes).toHaveLength(3);
    expect(divergencias.some((d) => d.includes("Alface"))).toBe(true);
    expect(divergencias.some((d) => d.includes("Couve"))).toBe(true);
    expect(divergencias.some((d) => d.includes("Rúcula"))).toBe(true);
  });

  it("casa nome do ERP com sufixo de gramatura no Conta Azul", () => {
    const { divergencias } = divergenciasItens(
      [{ nome: "Alface Americana 100g", quantidade: 2, precoUnit: 5 }],
      [mapearItemDocumentoCa({ nome: "Alface Americana", quantidade: 2, valor: 5 })!],
    );
    expect(divergencias).toEqual([]);
  });

  it("total ERP fica nulo se faltar preço", () => {
    expect(totalItensErp([{ nome: "Alface", quantidade: 2, precoUnit: null }])).toEqual({
      total: null,
      incompleto: true,
    });
  });
});

describe("erro sanitizado", () => {
  it("não devolve token e classifica 404/429", () => {
    const sanitizado = mensagemErroContaAzulLeitura(new Error("falha Bearer abc.def access_token=secreto"));
    expect(sanitizado.mensagem).not.toMatch(/abc\.def|secreto/);
    expect(mensagemErroContaAzulLeitura(new Error("Conta Azul (404): sumiu")).status).toBe(404);
    expect(mensagemErroContaAzulLeitura(new Error("Conta Azul (429): limite")).status).toBe(429);
    expect(mensagemErroContaAzulLeitura(new Error("Conta Azul não conectado. Configure em Comercial → Configurações.")).status).toBe(
      503,
    );
  });
});
