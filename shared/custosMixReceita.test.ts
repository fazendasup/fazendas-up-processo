import { describe, expect, it } from "vitest";
import {
  custoKgDoInsumo,
  insumoAutoParaProduto,
  receitaEntraNoCusto,
  resolverComponentesReceita,
  type InsumoParaReceita,
  type ReceitaMix,
} from "./custosMixReceita";

const ins = (p: Partial<InsumoParaReceita> & { id: number; nome: string }): InsumoParaReceita => ({
  modoCompra: "kg",
  preco: null,
  kgPorUnidadeCompra: null,
  perdaLavagemPct: null,
  perdaDescasquePct: null,
  perdaSelecaoPct: null,
  ...p,
});

const insumos = [
  ins({ id: 1, nome: "Alface Crespa Verde", modoCompra: "unidade", preco: 3.85, kgPorUnidadeCompra: 0.196 }),
  ins({ id: 2, nome: "Alface Crespa Roxa BS 070", modoCompra: "unidade", preco: 3.5 }),
  ins({ id: 3, nome: "Rúcula", preco: 20, perdaSelecaoPct: 10 }),
  ins({ id: 4, nome: "Repolho roxo", preco: 7.8 }),
  ins({ id: 5, nome: "Cenoura 3A", preco: 7 }),
  ins({ id: 6, nome: "Cenoura", preco: 1.47 }),
];

describe("insumoAutoParaProduto", () => {
  it("casa por nome-base e por prefixo", () => {
    expect(insumoAutoParaProduto("Alface Crespa Verde 100g", insumos)?.id).toBe(1);
    expect(insumoAutoParaProduto("Alface Crespa Roxa 100g", insumos)?.id).toBe(2);
    expect(insumoAutoParaProduto("Repolho Roxo Kg (REPOL7)", insumos)?.id).toBe(4);
    expect(insumoAutoParaProduto("Cenoura 3A  Kg", insumos)?.id).toBe(5);
    expect(insumoAutoParaProduto("Rúcula", insumos)?.id).toBe(3);
    expect(insumoAutoParaProduto("Batata Portuguesa Kg", insumos)).toBeNull();
  });
});

describe("custoKgDoInsumo", () => {
  it("converte compra por unidade em R$/kg", () => {
    expect(custoKgDoInsumo(insumos[0]!)).toBeCloseTo(3.85 / 0.196, 6);
    expect(custoKgDoInsumo(insumos[1]!)).toBeNull();
    expect(custoKgDoInsumo(insumos[2]!)).toBe(20);
  });
});

describe("resolverComponentesReceita", () => {
  const receita: ReceitaMix = {
    mixId: "m1",
    nome: "Mix Alfaces com Rúcula",
    produtoReferenciaId: "p",
    perdaPct: 0,
    componentes: [
      { produtoId: "a", produtoNome: "Alface Crespa Verde 100g", gramas: 50 },
      { produtoId: "b", produtoNome: "Alface Crespa Roxa 100g", gramas: 30 },
      { produtoId: "c", produtoNome: "Rúcula", gramas: 20 },
    ],
  };

  it("resolve automático, aplica perdas do insumo e sinaliza pendências", () => {
    const r = resolverComponentesReceita(receita, insumos, new Map());
    expect(receitaEntraNoCusto(receita)).toBe(true);
    expect(r[0]!.origem).toBe("auto");
    expect(r[0]!.custo).toBeCloseTo(0.05 * (3.85 / 0.196), 6);
    expect(r[1]!.alerta).toBe("insumo por unidade sem kg/un");
    expect(r[2]!.kgBruto).toBeCloseTo(0.02 / 0.9, 6);
    expect(r[2]!.custo).toBeCloseTo((0.02 / 0.9) * 20, 6);
  });

  it("ligação manual vence a automática; null = nenhum", () => {
    const mapa = new Map<string, number | null>([
      ["a", 3],
      ["c", null],
    ]);
    const r = resolverComponentesReceita(receita, insumos, mapa);
    expect(r[0]!.insumoId).toBe(3);
    expect(r[0]!.origem).toBe("manual");
    expect(r[2]!.insumoId).toBeNull();
    expect(r[2]!.origem).toBe("nenhum");
    expect(r[2]!.alerta).toBe("sem insumo ligado");
  });

  it("perda da receita substitui as perdas do insumo", () => {
    const r = resolverComponentesReceita({ ...receita, perdaPct: 20 }, insumos, new Map());
    expect(r[2]!.kgBruto).toBeCloseTo(0.02 / 0.8, 6);
  });

  it("receita de 1 item não entra no custo", () => {
    expect(receitaEntraNoCusto({ ...receita, componentes: [receita.componentes[0]!] })).toBe(false);
  });
});
