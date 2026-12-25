import { describe, expect, it } from "vitest";
import { calcularCustoProduto, type FichaCalculoInput } from "./custosProduto";
import {
  aplicarInsumoNaFicha,
  chaveInsumo,
  nomeBaseInsumo,
  sugerirInsumosDeFichas,
  variacaoPrecoPct,
} from "./custosInsumo";

const fichaBase: FichaCalculoInput = {
  tipo: "revenda_processada",
  unidadeVenda: "unidade",
  precoCompraKg: 5,
  modoCompraMp: "kg",
  kgBrutoPorUnidade: 0.5,
  perdaLavagemPct: 0,
  perdaDescasquePct: 0,
  perdaSelecaoPct: 0,
  componentes: [],
  etapas: [],
};

describe("nomeBaseInsumo", () => {
  it("remove processamento e peso", () => {
    expect(nomeBaseInsumo("Batata Portuguesa - Descascada e higienizada")).toBe("Batata Portuguesa");
    expect(nomeBaseInsumo("Batata Portuguesa Higienizada e Descascada- 500g")).toBe("Batata Portuguesa");
    expect(nomeBaseInsumo("Alho com casca")).toBe("Alho");
    expect(nomeBaseInsumo("Repolho branco - Higienizado e fatiado")).toBe("Repolho branco");
    expect(nomeBaseInsumo("Batata bolinha Kg")).toBe("Batata bolinha");
  });
  it("agrupa pela mesma chave", () => {
    expect(chaveInsumo("Alho Inteiro Descascado e Higienizado Kg")).toBe(chaveInsumo("Alho com casca"));
  });
});

describe("aplicarInsumoNaFicha", () => {
  const alface = {
    ...fichaBase, tipo: "manual", modoCompraMp: "unidade", custoCompraUn: 3.5,
    kgBrutoPorUnidade: 0.1, kgPorUnidadeCompra: 0.2, precoVendaReferencia: 8.89,
  } satisfies FichaCalculoInput;
  const insumo = {
    modoCompra: "unidade", preco: 4, kgPorUnidadeCompra: 0.1,
    perdaLavagemPct: 5, perdaDescasquePct: 5, perdaSelecaoPct: 5,
  } as const;

  it("usa o peso do insumo apenas na ausência de peso na ficha e recalcula custo e teto de compra", () => {
    const herdado = aplicarInsumoNaFicha({ ...alface, kgPorUnidadeCompra: null }, insumo);
    const personalizado = aplicarInsumoNaFicha(alface, insumo);
    expect(herdado.kgPorUnidadeCompra).toBe(0.1);
    expect(personalizado.kgPorUnidadeCompra).toBe(0.2);
    expect(personalizado.custoCompraUn).toBe(4);
    const antes = calcularCustoProduto(herdado);
    const depois = calcularCustoProduto(personalizado);
    expect(antes.custoMaterial).toBeCloseTo(4 / 0.95 ** 3, 4);
    expect(depois.custoMaterial).toBeCloseTo(2 / 0.95 ** 3, 4);
    expect(depois.precosVendaPorMargem[0].precoCompraMaximo)
      .toBeGreaterThan(antes.precosVendaPorMargem[0].precoCompraMaximo!);
  });

  it("simula preço e perdas sem alterar o insumo nem o preço de reserva da ficha", () => {
    const simulado = aplicarInsumoNaFicha(alface, insumo, {
      compra: { modoCompra: "unidade", preco: 6 },
      perdasZeradas: ["perdaLavagemPct"],
    });
    expect(calcularCustoProduto(simulado).custoMaterial).toBeCloseTo(3 / 0.95 ** 2, 4);
    expect(alface.custoCompraUn).toBe(3.5);
    expect(insumo.kgPorUnidadeCompra).toBe(0.1);
    expect(aplicarInsumoNaFicha(alface, insumo)).toMatchObject({
      custoCompraUn: 4, kgPorUnidadeCompra: 0.2, perdaLavagemPct: 5,
    });
  });

  it("aceita preço por kg temporário sem reaproveitar o preço por unidade", () => {
    const simulado = aplicarInsumoNaFicha(alface, insumo, {
      compra: { modoCompra: "kg", preco: 12 },
    });
    expect(calcularCustoProduto(simulado).custoMaterial).toBeCloseTo(1.2 / 0.95 ** 3, 4);
    expect(aplicarInsumoNaFicha(alface, insumo).modoCompraMp).toBe("unidade");
  });

  it("usa só a seleção na sacola, sem alterar perdas do mesmo alho descascado", () => {
    const alho = aplicarInsumoNaFicha({
      ...fichaBase, unidadeVenda: "kg", kgBrutoPorUnidade: 1,
      etapas: [{ tipo: "embalagem", nome: "Embalagem (insumo)", custoPorUnidadeFinal: 0.55 }],
    }, {
      modoCompra: "kg", preco: 24, kgPorUnidadeCompra: null,
      perdaLavagemPct: 7, perdaDescasquePct: 5, perdaSelecaoPct: 8,
    });
    const sacola = calcularCustoProduto({ ...alho, perfilProcesso: "sacola_sem_selagem" });
    const descascado = calcularCustoProduto({ ...alho, perfilProcesso: "lavagem_corte_embalagem" });
    expect(sacola.custoMaterial).toBeCloseTo(24 / 0.92, 4);
    expect(descascado.custoMaterial).toBeCloseTo(24 / (0.93 * 0.95 * 0.92), 4);
  });

  it("preço do insumo substitui o da ficha", () => {
    const out = aplicarInsumoNaFicha(fichaBase, {
      modoCompra: "kg",
      preco: 8,
      kgPorUnidadeCompra: null,
      perdaLavagemPct: null,
      perdaDescasquePct: null,
      perdaSelecaoPct: null,
    });
    expect(out.precoCompraKg).toBe(8);
    expect(calcularCustoProduto(out).custoMaterial).toBeCloseTo(4);
  });

  it("perda da ficha > 0 prevalece; senão usa a do insumo", () => {
    const out = aplicarInsumoNaFicha(
      { ...fichaBase, perdaSelecaoPct: 10, perdaDescasquePct: 0 },
      {
        modoCompra: "kg",
        preco: 6,
        kgPorUnidadeCompra: null,
        perdaLavagemPct: null,
        perdaDescasquePct: 5,
        perdaSelecaoPct: 20,
      },
    );
    expect(out.perdaSelecaoPct).toBe(10);
    expect(out.perdaDescasquePct).toBe(5);
  });

  it("modo unidade usa preço por unidade e kg/un do insumo", () => {
    const out = aplicarInsumoNaFicha(fichaBase, {
      modoCompra: "unidade",
      preco: 3,
      kgPorUnidadeCompra: 0.25,
      perdaLavagemPct: null,
      perdaDescasquePct: null,
      perdaSelecaoPct: null,
    });
    expect(out.modoCompraMp).toBe("unidade");
    expect(out.custoCompraUn).toBe(3);
    expect(out.kgPorUnidadeCompra).toBe(0.25);
  });

  it("insumo sem preço mantém o preço da ficha", () => {
    const out = aplicarInsumoNaFicha(fichaBase, {
      modoCompra: "kg",
      preco: null,
      kgPorUnidadeCompra: null,
      perdaLavagemPct: null,
      perdaDescasquePct: null,
      perdaSelecaoPct: null,
    });
    expect(out.precoCompraKg).toBe(5);
  });
});

describe("sugerirInsumosDeFichas", () => {
  it("agrupa variações do mesmo insumo e usa o preço mais recente", () => {
    const sug = sugerirInsumosDeFichas([
      { id: 1, nome: "Batata Portuguesa", tipo: "revenda_processada", modoCompraMp: "kg", precoKg: 6.25, insumoId: null, updatedAt: "2026-11-09" },
      { id: 2, nome: "Batata Portuguesa - Descascada e higienizada", tipo: "revenda_processada", modoCompraMp: "kg", precoKg: 6.8, insumoId: null, updatedAt: "2026-12-22" },
      { id: 3, nome: "Alho com casca", tipo: "revenda_processada", modoCompraMp: "kg", precoKg: 24, insumoId: null, updatedAt: "2026-09-08" },
      { id: 4, nome: "Alface 120g", tipo: "manual", modoCompraMp: "unidade", precoKg: null, insumoId: null, updatedAt: null },
      { id: 5, nome: "Cenoura", tipo: "revenda_processada", modoCompraMp: "kg", precoKg: 4, insumoId: 9, updatedAt: null },
    ]);
    expect(sug.map((s) => s.nome)).toEqual(["Alface", "Alho", "Batata Portuguesa"]);
    const batata = sug.find((s) => s.nome === "Batata Portuguesa")!;
    expect(batata.preco).toBe(6.8);
    expect(batata.divergente).toBe(true);
    expect(batata.fichaIds).toEqual([1, 2]);
    const alface = sug.find((s) => s.nome === "Alface")!;
    expect(alface.modoCompra).toBe("unidade");
    expect(alface.preco).toBeNull();
  });

  it("separa microverdes, ignora mixes e marca insumo existente", () => {
    const sug = sugerirInsumosDeFichas(
      [
        { id: 1, nome: "Rúcula / Restaurante", tipo: "manual", modoCompraMp: "unidade", precoKg: null, custoCompraUn: 4.5, insumoId: null, updatedAt: null },
        { id: 2, nome: "Rúcula / Microverdes", tipo: "manual", modoCompraMp: "unidade", precoKg: null, custoCompraUn: 4.5, insumoId: null, updatedAt: null },
        { id: 3, nome: "Mix Folhas com Rúcula 90g", tipo: "manual", categoria: "mix", modoCompraMp: "unidade", precoKg: null, custoCompraUn: 3.25, insumoId: null, updatedAt: null },
        { id: 4, nome: "Batata Bolinha Kg", tipo: "revenda_processada", modoCompraMp: "kg", precoKg: null, insumoId: null, updatedAt: null },
        { id: 5, nome: "Alface Crespa Verde- 120G", tipo: "manual", modoCompraMp: "unidade", precoKg: null, custoCompraUn: 3.85, kgPorUnidadeCompra: 0.196, insumoId: null, updatedAt: null },
      ],
      [
        { nome: "Rúcula", modoCompra: "kg" },
        { nome: "Batata bolinha", modoCompra: "kg" },
      ],
    );
    const nomes = sug.map((s) => s.nome);
    expect(nomes).toContain("Rúcula (microverde)");
    expect(nomes).not.toContain("Mix Folhas com Rúcula");
    expect(sug.find((s) => s.nome === "Rúcula (microverde)")!.fichaIds).toEqual([1, 2]);
    expect(sug.find((s) => s.nome === "Batata Bolinha")!.existente).toBe(true);
    const crespa = sug.find((s) => s.nome === "Alface Crespa Verde")!;
    expect(crespa.preco).toBe(3.85);
    expect(crespa.kgPorUnidadeCompra).toBe(0.196);
  });
});

describe("variacaoPrecoPct", () => {
  it("calcula variação", () => {
    expect(variacaoPrecoPct(11, 10)).toBeCloseTo(10);
    expect(variacaoPrecoPct(5, null)).toBeNull();
  });
});
