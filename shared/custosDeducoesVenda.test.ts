import { describe, expect, it } from "vitest";
import { calcularCustoProduto, type FichaCalculoInput } from "./custosProduto";
import { precoVendaParaMargemLiquida, taxaPagamentoPorUnidade } from "./custosDeducoesVenda";

const fichaBase: FichaCalculoInput = {
  tipo: "manual",
  unidadeVenda: "unidade",
  precoVendaReferencia: 10,
  componentes: [{ tipo: "manual", nome: "MP", quantidadePorUnidadeFinal: 1, unidadeComponente: "un", custoUnitario: 5 }],
  etapas: [],
};

describe("taxaPagamentoPorUnidade", () => {
  it("rateia o boleto pelas unidades da venda", () => {
    expect(taxaPagamentoPorUnidade(2.19, 100, 36.5)).toBeCloseTo(0.06, 4);
  });
  it("aplica apenas a parcela de vendas em boleto", () => {
    expect(taxaPagamentoPorUnidade(2.19, 50, 10)).toBeCloseTo(0.1095, 4);
  });
  it("não divide por zero", () => {
    expect(taxaPagamentoPorUnidade(2.19, 100, 0)).toBe(0);
  });
});

describe("margem líquida", () => {
  it("sem deduções a margem líquida é igual à bruta", () => {
    const r = calcularCustoProduto(fichaBase);
    expect(r.margemLiquida).toBeCloseTo(5, 6);
    expect(r.margemLiquidaPct).toBeCloseTo(50, 6);
    expect(r.margemPct).toBeCloseTo(50, 6);
  });

  it("desconta imposto sobre o preço e taxa por unidade", () => {
    const r = calcularCustoProduto({
      ...fichaBase,
      deducoesVenda: { impostoPct: 6, taxaPagamentoPorUnidade: 0.1 },
    });
    expect(r.custoPorUnidade).toBeCloseTo(5, 6); // custo de produção não muda
    expect(r.impostoPorUnidade).toBeCloseTo(0.6, 6);
    expect(r.margemBruta).toBeCloseTo(5, 6);
    expect(r.margemLiquida).toBeCloseTo(4.3, 6);
    expect(r.margemLiquidaPct).toBeCloseTo(43, 6);
  });

  it("preço sugerido entrega a margem líquida pedida", () => {
    const deducoes = { impostoPct: 6, taxaPagamentoPorUnidade: 0.1 };
    const r = calcularCustoProduto({ ...fichaBase, deducoesVenda: deducoes });
    const p20 = r.precosVendaPorMargem.find((p) => p.margemPct === 20)!.precoVenda;
    const conferido = calcularCustoProduto({ ...fichaBase, precoVendaReferencia: p20, deducoesVenda: deducoes });
    expect(conferido.margemLiquidaPct).toBeCloseTo(20, 4);
  });

  it("sem preço de venda não calcula imposto nem margem", () => {
    const r = calcularCustoProduto({
      ...fichaBase,
      precoVendaReferencia: null,
      deducoesVenda: { impostoPct: 6, taxaPagamentoPorUnidade: 0.1 },
    });
    expect(r.impostoPorUnidade).toBeNull();
    expect(r.margemLiquidaPct).toBeNull();
  });

  it("margem + imposto de 100% ou mais não gera preço", () => {
    expect(precoVendaParaMargemLiquida(5, { impostoPct: 6, taxaPagamentoPorUnidade: 0 }, 94)).toBeNull();
  });
});
