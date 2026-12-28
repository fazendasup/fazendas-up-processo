import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustoProdutoComponenteRow, CustoProdutoEtapaRow, CustoProdutoFichaRow } from "../drizzle/schema";
import { calcularCustoProduto, MIX_SEM_RECEITA } from "@shared/custosProduto";
import { ehMixReceita } from "@shared/custosInsumo";
import { resolverComponentesReceita } from "@shared/custosMixReceita";
import { receitaResolvidaDoProduto } from "./custosMixReceitaDb";
import {
  fichaParaCalculoInput,
  limparPrecosBaseCatalogoCache,
  precoVendaParaCalculo,
} from "./custosProdutoResolver";

vi.mock("./custosMixReceitaDb", () => ({ receitaResolvidaDoProduto: vi.fn() }));
const findMany = vi.fn();
vi.mock("./comercial/db", () => ({
  getComercialPrisma: () => ({ produtoComercial: { findMany } }),
}));

const ficha = {
  tipo: "manual", categoria: "mix", nome: "Salada Leve", produtoComercialId: "salada",
  precoCompraKg: "99", kgBrutoPorUnidade: "0.12", unidadeVenda: "unidade",
} as CustoProdutoFichaRow;
const legados = [1, 2].map(id => ({
  id, tipo: "manual", quantidadePorUnidade: "1", custoUnitarioManual: "50",
} as CustoProdutoComponenteRow));
const etapas = [
  { tipo: "lavagem", custoPorKgProcessado: "2" },
  { tipo: "embalagem", custoPorUnidade: "0.6" },
  { tipo: "logistica", custoPercentual: "15" },
] as CustoProdutoEtapaRow[];

describe("ficha de mix vinculada a Produtos", () => {
  beforeEach(() => {
    limparPrecosBaseCatalogoCache();
    findMany.mockReset();
    findMany.mockResolvedValue([]);
  });

  it("usa somente a receita e a gramatura de Produtos, mesmo em ficha antiga", async () => {
    const receita = {
      mixId: "1", produtoReferenciaId: "salada", nome: "Salada Leve", perdaPct: 0,
      componentes: [
        { produtoId: "a", produtoNome: "Alface", gramas: 50 },
        { produtoId: "r", produtoNome: "Rúcula", gramas: 50 },
      ],
    };
    const componentes = resolverComponentesReceita(receita, ["Alface", "Rúcula"].map((nome, id) => ({
      nome, id, modoCompra: "kg", preco: id ? 20 : 10, kgPorUnidadeCompra: null,
      perdaLavagemPct: null, perdaDescasquePct: null, perdaSelecaoPct: null,
    })), new Map());
    vi.mocked(receitaResolvidaDoProduto).mockResolvedValueOnce({ receita, componentes });
    const r = calcularCustoProduto(await fichaParaCalculoInput(2, ficha, legados, etapas));
    expect(r.alertas).toEqual([]);
    expect(r.kgLiquidoPorUnidade).toBe(0.1);
    expect(r.custoPorUnidade).toBeCloseTo((1.5 + 0.2 + 0.6) * 1.15);
    expect(r.detalhes).toEqual([]);
  });

  it("não aceita preço avulso nem componentes manuais em substituição à receita", async () => {
    vi.mocked(receitaResolvidaDoProduto).mockResolvedValueOnce(null);
    const r = calcularCustoProduto(await fichaParaCalculoInput(2, ficha, legados, etapas));
    expect(r.alertas).toEqual([MIX_SEM_RECEITA]);
    expect(r.custoPorUnidade).toBeNull();
  });

  it("usa o preço-base do cadastro comercial na margem da ficha vinculada", async () => {
    findMany.mockResolvedValueOnce([{ id: "batata", precoBase: "11.99" }]);
    await expect(precoVendaParaCalculo({
      produtoComercialId: "batata",
      precoVendaReferencia: "31.63",
    })).resolves.toBe(11.99);
    limparPrecosBaseCatalogoCache();
    findMany.mockResolvedValueOnce([{ id: "batata", precoBase: null }]);
    await expect(precoVendaParaCalculo({
      produtoComercialId: "batata",
      precoVendaReferencia: "12.50",
    })).resolves.toBe(12.5);
  });

  it("identifica mixes pelo tipo, categoria ou nome sem confundir o produto de flores", () => {
    expect(ehMixReceita({ tipo: "mix", nome: "Salada" })).toBe(true);
    expect(ehMixReceita({ nome: "Mix Chefe" })).toBe(true);
    expect(ehMixReceita({ nome: "Mix de flores / Restaurante", categoria: "flores" })).toBe(false);
  });
});
