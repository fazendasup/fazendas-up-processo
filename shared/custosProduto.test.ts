import { describe, expect, it } from "vitest";
import {
  calcularCustoProduto,
  type FichaCalculoInput,
  custoMaterialRevenda,
  custoMaterialRevendaUnidade,
  deduplicarEtapasLogistica,
  etapaEquivaleLogistica,
  fatorAproveitamento,
  kgBrutoParaLiquido,
  kgLiquidoPorUnidadeDeRendimentoKg,
  mediaOrcamentosCompraKg,
  parseOrcamentosCompraKg,
  precoCompraKgEfetivo,
  precoVendaParaMargem,
  rendimentoUnidadesPorKg,
  temEtapaLogistica,
} from "./custosProduto";
import { garantirEtapaLogistica } from "./custosProdutoProcessoPadrao";

describe("logistica etapas", () => {
  it("detecta etapa equivalente a logistica", () => {
    expect(etapaEquivaleLogistica({ tipo: "logistica", nome: "Logística", custoPercentual: 10 })).toBe(true);
    expect(
      etapaEquivaleLogistica({ tipo: "outros", nome: "Frete entrega", custoPercentual: 10 }),
    ).toBe(true);
    expect(etapaEquivaleLogistica({ tipo: "embalagem", nome: "Bandeja", custoPercentual: 10 })).toBe(
      false,
    );
  });

  it("deduplica multiplas etapas de logistica", () => {
    const etapas = [
      { tipo: "embalagem", nome: "Embalagem", custoPercentual: null },
      { tipo: "logistica", nome: "Logística", custoPercentual: 10 },
      { tipo: "logistica", nome: "Logística", custoPercentual: 10 },
    ];
    const out = deduplicarEtapasLogistica(etapas);
    expect(out).toHaveLength(2);
    expect(out.filter((e) => e.tipo === "logistica")).toHaveLength(1);
  });

  it("nao injeta logistica quando ja existe equivalente manual", () => {
    const etapas = garantirEtapaLogistica([
      {
        tipo: "embalagem",
        nome: "Embalagem",
        custoPorUnidade: 1,
        custoPorKgProcessado: null,
        custoPercentual: null,
        minutosPorUnidade: null,
        regimeMo: "qualquer",
        ativo: true,
      },
      {
        tipo: "outros",
        nome: "Logística",
        custoPorUnidade: 0,
        custoPorKgProcessado: null,
        custoPercentual: 10,
        minutosPorUnidade: null,
        regimeMo: "qualquer",
        ativo: true,
      },
    ]);
    expect(temEtapaLogistica(etapas)).toBe(true);
    expect(etapas.filter((e) => etapaEquivaleLogistica(e))).toHaveLength(1);
  });
});

describe("fatorAproveitamento", () => {
  it("combina perdas em série", () => {
    expect(fatorAproveitamento([10, 5])).toBeCloseTo(0.855);
  });
});

describe("orcamentosCompraKg", () => {
  it("parseia array ou JSON string com até 3 valores positivos", () => {
    expect(parseOrcamentosCompraKg([9, 10, 11])).toEqual([9, 10, 11]);
    expect(parseOrcamentosCompraKg(JSON.stringify([8.5, 9.5]))).toEqual([8.5, 9.5]);
    expect(parseOrcamentosCompraKg([1, -2, 0, 4, 5, 6])).toEqual([1, 4, 5]);
    expect(parseOrcamentosCompraKg(null)).toEqual([]);
  });

  it("calcula média e preço efetivo", () => {
    expect(mediaOrcamentosCompraKg([9, 10, 11])).toBeCloseTo(10);
    expect(mediaOrcamentosCompraKg([])).toBeNull();
    expect(
      precoCompraKgEfetivo({ orcamentosCompraKg: [9, 10, 11], precoCompraKg: 99 }),
    ).toBeCloseTo(10);
    expect(precoCompraKgEfetivo({ orcamentosCompraKg: [], precoCompraKg: 9.38 })).toBeCloseTo(9.38);
    expect(precoCompraKgEfetivo({ orcamentosCompraKg: [], precoCompraKg: null })).toBeNull();
  });
});

describe("custoMaterialRevenda", () => {
  it("calcula custo com perdas", () => {
    const r = custoMaterialRevenda({
      precoCompraKg: 10,
      kgBrutoPorUnidade: 1.2,
      perdasPct: [10, 5],
    });
    expect(r.custo).toBeCloseTo((1.2 / 0.855) * 10);
    expect(r.kgLiquido).toBeCloseTo(1.2);
  });
});

describe("custoMaterialRevendaUnidade", () => {
  it("usa preço por unidade de compra", () => {
    const r = custoMaterialRevendaUnidade({ custoCompraUn: 12, kgPorUnidadeVendida: 0.4 });
    expect(r.custo).toBeCloseTo(12);
    expect(r.kgLiquido).toBeCloseTo(0.4);
    expect(r.unidadesMpConsumidas).toBeCloseTo(1);
  });

  it("calcula unidades por peso da unidade de compra e perdas", () => {
    const r = custoMaterialRevendaUnidade({
      custoCompraUn: 3,
      kgPorUnidadeVendida: 0.12,
      kgPorUnidadeCompra: 0.35,
      perdasPct: [5, 0, 10],
    });
    const kgBruto = 0.12 / (0.95 * 0.9);
    expect(r.unidadesMpConsumidas).toBeCloseTo(kgBruto / 0.35);
    expect(r.custo).toBeCloseTo(3 * (kgBruto / 0.35));
  });

  it("aplica perdas sobre unidades base manual", () => {
    const r = custoMaterialRevendaUnidade({
      custoCompraUn: 3,
      unidadesMpPorUnidade: 1,
      perdasPct: [10, 0, 0],
    });
    expect(r.unidadesMpConsumidas).toBeCloseTo(1 / 0.9);
    expect(r.custo).toBeCloseTo(3 / 0.9);
  });
});

describe("calcularCustoProduto", () => {
  it("revenda processada com etapas", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "pacote",
      precoVendaReferencia: 15,
      precoCompraKg: 8,
      kgBrutoPorUnidade: 1,
      perdaLavagemPct: 10,
      perdaDescasquePct: 0,
      perdaSelecaoPct: 5,
      componentes: [],
      etapas: [
        { tipo: "lavagem", nome: "Lavagem", custoPorUnidadeFinal: 0.5 },
        { tipo: "embalagem", nome: "Embalagem", custoPorUnidadeFinal: 1.2 },
      ],
    });
    expect(r.custoMaterial).toBeCloseTo(8 / 0.855);
    expect(r.custoProcesso).toBeCloseTo(1.7);
    expect(r.custoPorUnidade).toBeCloseTo(8 / 0.855 + 1.7);
    expect(r.margemBruta).toBeCloseTo(15 - (8 / 0.855 + 1.7));
  });

  it("produção própria converte R$/planta em R$/unidade", () => {
    const r = calcularCustoProduto({
      tipo: "producao_propria",
      unidadeVenda: "unidade",
      precoVendaReferencia: 4,
      custoVariedadePorPlanta: 2,
      kgColhidoPorPlanta: 0.25,
      kgProducaoPorUnidade: 0.15,
      componentes: [],
      etapas: [],
    });
    expect(r.custoMaterial).toBeCloseTo(1.2);
    expect(r.custoPorUnidade).toBeCloseTo(1.2);
    expect(r.margemBruta).toBeCloseTo(2.8);
    expect(r.referenciaCompra?.base).toBe("material");
    expect(r.precosVendaPorMargem[2].precoCompraMaximo).toBe(3.2);
  });

  it("mix inclui embalagem e logística uma vez, sem exibir custo por ingrediente", () => {
    const r = calcularCustoProduto({
      tipo: "mix",
      unidadeVenda: "bandeja",
      precoVendaReferencia: 12,
      componentes: [
        {
          tipo: "variedade",
          nome: "Alface",
          quantidadePorUnidadeFinal: 0.1,
          unidadeComponente: "kg",
          custoUnitario: 20,
        },
        {
          tipo: "estoque",
          nome: "Rúcula revenda",
          quantidadePorUnidadeFinal: 0.05,
          unidadeComponente: "kg",
          custoUnitario: 15,
        },
      ],
      etapas: [
        { tipo: "embalagem", nome: "Bandeja", custoPorUnidadeFinal: 0.8 },
        { tipo: "logistica", nome: "Logística", custoPorUnidadeFinal: 0, custoPercentual: 15 },
      ],
    });
    expect(r.custoMaterial).toBeCloseTo(2.75);
    expect(r.custoProcesso).toBeCloseTo(0.8 + 3.55 * 0.15);
    expect(r.custoPorUnidade).toBeCloseTo(3.55 * 1.15);
    expect(r.detalhes).toEqual([]);
    expect(r.referenciaCompra).toEqual({ base: "material", precoAtual: 2.75 });
    expect(r.precosVendaPorMargem[2].precoCompraMaximo).toBe(7.54);
  });

  it("não calcula custo parcial nem margem sem receita ou com ingrediente sem preço", () => {
    const item = { tipo: "produto_comercial" as const, nome: "Rúcula", quantidadePorUnidadeFinal: 0.05,
      unidadeComponente: "kg", custoUnitario: 20 };
    for (const componentes of [[], [item], [item, { ...item, nome: "Alface", custoUnitario: null }]]) {
      const r = calcularCustoProduto({
        tipo: "mix", unidadeVenda: "pacote", precoVendaReferencia: 10,
        precoCompraKg: 12, kgBrutoPorUnidade: 0.1, componentes,
        etapas: [{ tipo: "embalagem", nome: "Pote", custoPorUnidadeFinal: 1 }],
      });
      expect(r.custoPorUnidade).toBeNull();
      expect(r.margemLiquida).toBeNull();
      expect(r.precosVendaPorMargem).toEqual([]);
      expect(r.alertas[0]).toContain(componentes.length < 2 ? "Produtos" : "Insumos");
    }
  });

  it("aplica logística percentual sobre subtotal acumulado", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "pacote",
      precoCompraKg: 10,
      kgBrutoPorUnidade: 1,
      componentes: [],
      etapas: [
        { tipo: "embalagem", nome: "Embalagem", custoPorUnidadeFinal: 2 },
        { tipo: "logistica", nome: "Logística", custoPorUnidadeFinal: 0, custoPercentual: 10 },
      ],
    });
    expect(r.custoMaterial).toBeCloseTo(10);
    expect(r.custoProcesso).toBeCloseTo(3.2);
    expect(r.custoPorUnidade).toBeCloseTo(13.2);
  });

  it("projeta preços finais por margem desejada", () => {
    const r = calcularCustoProduto({
      tipo: "manual",
      unidadeVenda: "unidade",
      precoCompraKg: 10,
      kgBrutoPorUnidade: 1,
      componentes: [],
      etapas: [],
    });
    expect(precoVendaParaMargem(10, 20)).toBeCloseTo(12.5);
    expect(r.precosVendaPorMargem.find((p) => p.margemPct === 20)?.precoVenda).toBeCloseTo(12.5);
  });

  it("usa custo por kg vendido como base quando a unidade de venda é kg", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "kg",
      precoCompraKg: 8,
      kgBrutoPorUnidade: 1,
      perdaLavagemPct: 10,
      perdaDescasquePct: 10,
      componentes: [],
      etapas: [],
    });
    expect(r.custoMaterial).toBeCloseTo(8);
    expect(r.custoPorKg).toBeCloseTo(8);
    expect(r.custoPorUnidade).toBeCloseTo(8);
    expect(r.precosVendaPorMargem.find((p) => p.margemPct === 20)?.precoVenda).toBeCloseTo(10);
  });

  it("revenda por kg: MP + adesivo + logística percentual", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "kg",
      precoCompraKg: 30,
      kgBrutoPorUnidade: 1,
      componentes: [],
      etapas: [
        { tipo: "adesivo", nome: "Adesivo", custoPorUnidadeFinal: 0.5 },
        { tipo: "logistica", nome: "Logística", custoPorUnidadeFinal: 0, custoPercentual: 10 },
      ],
    });
    expect(r.custoMaterial).toBeCloseTo(30);
    expect(r.custoProcesso).toBeCloseTo(3.55);
    expect(r.custoPorKg).toBeCloseTo(33.55);
  });

  it("alface a granel revenda: sem gross-up de perdas na MP", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "kg",
      precoCompraKg: 30,
      kgBrutoPorUnidade: 1,
      perdaLavagemPct: 10,
      perdaDescasquePct: 10,
      componentes: [],
      etapas: [
        { tipo: "adesivo", nome: "Adesivo", custoPorUnidadeFinal: 0.5 },
        { tipo: "logistica", nome: "Logística", custoPorUnidadeFinal: 0, custoPercentual: 10 },
      ],
    });
    expect(r.custoMaterial).toBeCloseTo(30);
    expect(r.custoPorKg).toBeCloseTo(33.55);
  });

  it("legumes por kg: perdas na MP + lavagem + adesivo + logística", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "kg",
      precoCompraKg: 30,
      kgBrutoPorUnidade: 1,
      perdaLavagemPct: 10,
      perdaDescasquePct: 10,
      componentes: [],
      etapas: [
        { tipo: "lavagem", nome: "Lavagem", custoPorUnidadeFinal: 0, custoPorKgProcessado: 0.7 },
        { tipo: "descasque_corte", nome: "Corte", custoPorUnidadeFinal: 0, minutosPorUnidade: 2 },
        { tipo: "embalagem", nome: "Embalagem", custoPorUnidadeFinal: 0.6 },
        { tipo: "adesivo", nome: "Adesivo", custoPorUnidadeFinal: 0.05 },
        { tipo: "logistica", nome: "Logística", custoPorUnidadeFinal: 0, custoPercentual: 10 },
      ],
      custoHoraMo: { clt: 30, pj: 30, misto: 30, qualquer: 30 },
    });
    expect(r.custoMaterial).toBeCloseTo(30 / 0.81);
    expect(r.custoProcesso).toBeGreaterThan(1.5);
    expect(r.custoTotal).toBeGreaterThan(r.custoMaterial);
  });

  it("revenda com compra por unidade usa peso e perdas", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "unidade",
      modoCompraMp: "unidade",
      custoCompraUn: 15,
      kgPorUnidadeCompra: 0.5,
      kgBrutoPorUnidade: 0.12,
      perdaLavagemPct: 0,
      componentes: [],
      etapas: [{ tipo: "lavagem", nome: "Lavagem", custoPorKgProcessado: 2 }],
    });
    expect(r.custoMaterial).toBeCloseTo(15 * (0.12 / 0.5));
    expect(r.custoProcesso).toBeCloseTo(0.24);
  });

  it("revenda compra/un + venda kg: peso 0,1 faz custo/kg parecer ~10× o preço da un", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "kg",
      modoCompraMp: "unidade",
      custoCompraUn: 4.2,
      kgBrutoPorUnidade: 0.1,
      componentes: [],
      etapas: [],
    });
    expect(r.custoMaterial).toBeCloseTo(4.2);
    expect(r.custoPorKg).toBeCloseTo(42);
    expect(r.custoPorUnidade).toBeCloseTo(42);
  });

  it("revenda compra/un + venda kg com base 1 kg mantém o preço da un", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "kg",
      modoCompraMp: "unidade",
      custoCompraUn: 4.2,
      kgBrutoPorUnidade: 1,
      componentes: [],
      etapas: [],
    });
    expect(r.custoMaterial).toBeCloseTo(4.2);
    expect(r.custoPorKg).toBeCloseTo(4.2);
  });

  it("alerta quando lavagem R$/kg sem kg vendido", () => {
    const r = calcularCustoProduto({
      tipo: "revenda_processada",
      unidadeVenda: "unidade",
      modoCompraMp: "unidade",
      custoCompraUn: 10,
      componentes: [],
      etapas: [{ tipo: "lavagem", nome: "Lavagem", custoPorKgProcessado: 2 }],
    });
    expect(r.custoMaterial).toBeCloseTo(10);
    expect(r.custoProcesso).toBeCloseTo(0);
    expect(r.alertas.some((a) => a.includes("Lavagem"))).toBe(true);
  });
});

describe("limite de compra mantendo a venda de referência", () => {
  const ficha: FichaCalculoInput = {
    tipo: "manual",
    unidadeVenda: "pacote",
    modoCompraMp: "unidade",
    precoVendaReferencia: 8.89,
    custoCompraUn: 4,
    kgPorUnidadeCompra: 0.1,
    kgBrutoPorUnidade: 0.1,
    perdaLavagemPct: 5,
    perdaDescasquePct: 5,
    perdaSelecaoPct: 5,
    componentes: [],
    etapas: [
      { tipo: "lavagem", nome: "Lavagem", custoPorKgProcessado: 1.8 },
      { tipo: "mao_de_obra", nome: "Embalagem", minutosPorUnidade: 3 },
      { tipo: "adesivo", nome: "Etiqueta", custoPorUnidadeFinal: 0.11 },
      { tipo: "logistica", nome: "Entrega", custoPercentual: 10 },
      { tipo: "outros", nome: "Adicional", custoPercentual: 2, custoPorUnidadeFinal: 0.15 },
    ],
    custoHoraMo: { clt: 24, pj: 24, misto: 24, qualquer: 24 },
    deducoesVenda: { impostoPct: 6, taxaPagamentoPorUnidade: 2.19 / 30 },
  };

  it("o teto mantém cada margem líquida, mas um centavo a mais já não mantém", () => {
    const r = calcularCustoProduto(ficha);
    expect(r.referenciaCompra).toEqual({ base: "unidade", precoAtual: 4 });
    expect(r.precosVendaPorMargem.map((p) => p.margemPct)).toEqual([5, 10, 20, 30]);
    for (const p of r.precosVendaPorMargem) {
      const teto = p.precoCompraMaximo!;
      const margem = (custoCompraUn: number) => calcularCustoProduto({ ...ficha, custoCompraUn }).margemLiquidaPct!;
      expect(teto).toBeGreaterThan(0);
      expect(margem(teto)).toBeGreaterThanOrEqual(p.margemPct);
      expect(margem(teto + 0.01)).toBeLessThan(p.margemPct);
    }
  });

  it("converte pacote de 200 g em preço máximo do kg comprado, sem depender da cotação atual", () => {
    const porKg: FichaCalculoInput = {
      ...ficha, modoCompraMp: "kg", precoCompraKg: 10, precoVendaReferencia: 5,
      kgBrutoPorUnidade: 0.2, perfilProcesso: "sacola_sem_selagem", perdaSelecaoPct: 10,
      etapas: [{ tipo: "embalagem", nome: "Sacola", custoPorUnidadeFinal: 0.5 }],
      deducoesVenda: null,
    };
    for (const precoCompraKg of [10, 23.89]) {
      const r = calcularCustoProduto({ ...porKg, precoCompraKg });
      expect(r.referenciaCompra).toEqual({ base: "kg", precoAtual: precoCompraKg });
      // (R$ 5 × 80% − R$ 0,50) × 90% / 0,2 kg
      expect(r.precosVendaPorMargem[2].precoCompraMaximo).toBe(15.75);
    }
  });

  it("normaliza a venda por kg quando a base da ficha não é 1 kg", () => {
    const r = calcularCustoProduto({
      ...ficha, unidadeVenda: "kg", precoVendaReferencia: 50, kgBrutoPorUnidade: 0.3,
      perdaLavagemPct: 0, perdaDescasquePct: 0, perdaSelecaoPct: 0, etapas: [], deducoesVenda: null,
    });
    expect(r.precosVendaPorMargem[2].precoCompraMaximo).toBe(4);
  });

  it("distingue dados ausentes de margem inviável mesmo com matéria-prima gratuita", () => {
    for (const patch of [{ precoVendaReferencia: null }, { custoCompraUn: null }, { kgBrutoPorUnidade: null }]) {
      const r = calcularCustoProduto({ ...ficha, ...patch });
      expect(r.precosVendaPorMargem[0].precoCompraMaximo).toBeNull();
    }
    const r = calcularCustoProduto({ ...ficha, precoVendaReferencia: 1 });
    expect(r.precosVendaPorMargem[0].precoCompraMaximo).toBe(0);
  });
});

describe("kgBrutoParaLiquido", () => {
  it("inverte perdas", () => {
    expect(kgBrutoParaLiquido(0.9, [10])!).toBeCloseTo(1);
  });
});

describe("rendimento kg → unidade", () => {
  it("17 potes/kg → ~0,0588 kg por pote", () => {
    expect(kgLiquidoPorUnidadeDeRendimentoKg(17)!).toBeCloseTo(1 / 17, 6);
    expect(rendimentoUnidadesPorKg(1 / 17)!).toBeCloseTo(17, 4);
  });

  it("custo MP flores — compra R$/kg, vende pote", () => {
    const kgPorPote = kgLiquidoPorUnidadeDeRendimentoKg(17)!;
    const r = custoMaterialRevenda({
      precoCompraKg: 200,
      kgBrutoPorUnidade: kgPorPote,
      perdasPct: [0, 0, 5],
    });
    expect(r.custo).toBeCloseTo((200 * kgPorPote) / 0.95, 2);
  });
});
