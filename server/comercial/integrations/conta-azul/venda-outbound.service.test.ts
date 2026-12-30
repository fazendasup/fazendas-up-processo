import { describe, expect, it, vi } from "vitest";
import type { AxiosInstance } from "axios";
import {
  aplicarDescontoNaParcela,
  composicaoParcelaComDesconto,
  escolherContaCobrancaBoleto,
  extrairIdEventoFinanceiro,
  extrairIdParcelaVenda,
  parseProximoNumeroDisponivelCa,
} from "./venda-outbound.service";

describe("extrairIdParcelaVenda", () => {
  it("lê id em condicao_pagamento.parcelas", () => {
    expect(
      extrairIdParcelaVenda({
        condicao_pagamento: {
          parcelas: [{ id: "parc-1", valor: 10 }],
        },
      }),
    ).toBe("parc-1");
  });

  it("aceita id_parcela e installments", () => {
    expect(
      extrairIdParcelaVenda({
        installments: [{ id_parcela: "inst-9" }],
      }),
    ).toBe("inst-9");
  });

  it("retorna null sem parcela", () => {
    expect(extrairIdParcelaVenda({ condicao_pagamento: {} })).toBeNull();
    expect(extrairIdParcelaVenda(null)).toBeNull();
  });

  it("lê a parcela aninhada em venda.condicao_pagamento", () => {
    expect(
      extrairIdParcelaVenda({
        venda: {
          condicao_pagamento: {
            parcelas: [{ id: "parc-venda", numero: 1 }],
          },
        },
        evento_financeiro: { id: "evt-1" },
      }),
    ).toBe("parc-venda");
    expect(
      extrairIdEventoFinanceiro({
        evento_financeiro: { id: "evt-1" },
      }),
    ).toBe("evt-1");
  });
});

describe("escolherContaCobrancaBoleto", () => {
  it("prefere Cobranças Conta Azul quando a conta selecionada não emite boleto", () => {
    expect(
      escolherContaCobrancaBoleto(
        [
          { id: "caixa", tipo: "CAIXINHA" },
          { id: "cob", tipo: "COBRANCAS_CONTA_AZUL" },
          { id: "cc", tipo: "CONTA_CORRENTE" },
        ],
        "caixa",
      ),
    ).toBe("cob");
  });

  it("ignora conta corrente comum e usa a Conta PJ Conta Azul", () => {
    expect(
      escolherContaCobrancaBoleto(
        [
          { id: "bb", tipo: "CONTA_CORRENTE", nome: "Banco do Brasil", banco: "BANCO_BRASIL" },
          {
            id: "pj",
            tipo: "CONTA_CORRENTE",
            nome: "Conta PJ Conta Azul IP",
            banco: "CONTAAZUL_IP",
          },
        ],
        "bb",
      ),
    ).toBe("pj");
  });

  it("mantém a conta selecionada quando ela já emite boleto", () => {
    expect(
      escolherContaCobrancaBoleto(
        [
          { id: "cob", tipo: "COBRANCAS_CONTA_AZUL" },
          { id: "pj", tipo: "CONTA_CORRENTE", banco: "CONTAAZUL_IP" },
        ],
        "cob",
      ),
    ).toBe("cob");
  });

  it("não escolhe conta corrente sem configuração de boleto", () => {
    expect(
      escolherContaCobrancaBoleto(
        [
          { id: "bb", tipo: "CONTA_CORRENTE", banco: "BANCO_BRASIL" },
          { id: "bradesco", tipo: "CONTA_CORRENTE", banco: "BRADESCO" },
        ],
        "bb",
      ),
    ).toBeNull();
  });
});

describe("parseProximoNumeroDisponivelCa", () => {
  it("extrai o nº da mensagem oficial da Conta Azul", () => {
    expect(
      parseProximoNumeroDisponivelCa(
        "Conta Azul (400): O número da venda informado já foi utilizado em outra venda. O nº 5566 é o próximo disponível",
      ),
    ).toBe(5566);
  });

  it("retorna null sem indicação clara", () => {
    expect(parseProximoNumeroDisponivelCa("erro genérico")).toBeNull();
  });
});

describe("composicaoParcelaComDesconto", () => {
  it("sem percentual ou sem valor não altera a parcela", () => {
    expect(composicaoParcelaComDesconto(100, null)).toBeNull();
    expect(composicaoParcelaComDesconto(100, 0)).toBeNull();
    expect(composicaoParcelaComDesconto(0, 5)).toBeNull();
  });

  it("reduz o valor do boleto em 5% e preserva o bruto da NF", () => {
    expect(composicaoParcelaComDesconto(282.85, 5)).toMatchObject({
      valor_bruto: 282.85,
      desconto: 14.14,
      valor_liquido: 268.71,
    });
    expect(composicaoParcelaComDesconto(167.6, "5")).toMatchObject({
      desconto: 8.38,
      valor_liquido: 159.22,
    });
  });
});

describe("aplicarDescontoNaParcela", () => {
  function httpFalso(opts: { gravar: boolean; desconto?: number }) {
    const parcela = {
      versao: 2,
      valor_composicao: {
        valor_bruto: 282.85,
        desconto: opts.desconto ?? 0,
        valor_liquido: 282.85 - (opts.desconto ?? 0),
      },
    };
    const patch = vi.fn(async (_path: string, body: any) => {
      if (opts.gravar) {
        parcela.versao += 1;
        parcela.valor_composicao = body.composicao_valor;
      }
      return { data: {} };
    });
    const get = vi.fn(async () => ({ data: structuredClone(parcela) }));
    return { http: { get, patch } as unknown as AxiosInstance, patch };
  }

  it("grava o desconto com a versão atual e devolve o valor do boleto", async () => {
    const { http, patch } = httpFalso({ gravar: true });
    await expect(aplicarDescontoNaParcela(http, "p1", 5)).resolves.toBe(268.71);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch.mock.calls[0]![1]).toMatchObject({
      versao: 2,
      composicao_valor: { valor_bruto: 282.85, desconto: 14.14, valor_liquido: 268.71 },
    });
  });

  it("não desconta duas vezes quando a parcela já está reduzida", async () => {
    const { http, patch } = httpFalso({ gravar: true, desconto: 14.14 });
    await expect(aplicarDescontoNaParcela(http, "p1", 5)).resolves.toBe(268.71);
    expect(patch).not.toHaveBeenCalled();
  });

  it("falha em vez de liberar boleto com valor cheio", async () => {
    const { http } = httpFalso({ gravar: false });
    await expect(aplicarDescontoNaParcela(http, "p1", 5)).rejects.toThrow(/Boleto não emitido/);
  }, 30_000);
});
