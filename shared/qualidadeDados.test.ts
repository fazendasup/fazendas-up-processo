import { describe, expect, it } from "vitest";
import { caixaEmUsoParaPendencia, checarQualidadeDados } from "./qualidadeDados";

describe("qualidade de dados", () => {
  it("lista pendências sem corrigir cadastro", () => {
    const pendencias = checarQualidadeDados({
      receitas: [
        { id: 1, nome: "Alface" },
        { id: 2, nome: "alface" },
      ],
      variedades: [{ id: 1, nome: "Vanda" }],
      caixas: [{ id: 10, nome: "Caixa 1", volumeLitros: null }],
      planos: [{ id: 7, variedadeNome: "Vanda", status: "planejado", torreDestinoId: null, andarDestinoId: null }],
      medicoes: [{ id: 3, caixaNome: "Caixa 1", ec: 1.2, ph: 0 }],
      estoque: [{ id: 4, nome: "Semente", fornecedor: null, precoUnitario: null, nivelMinimo: null }],
    });
    expect(pendencias.map((p) => p.tipo)).toEqual([
      "receita_duplicada",
      "caixa_sem_volume",
      "plano_sem_destino",
      "medicao_invalida",
      "estoque_incompleto",
    ]);
    expect(pendencias.every((p) => p.detalhe.includes("Nada foi alterado") || p.detalhe.length > 0)).toBe(true);
  });

  it("ignora plano já colhido e caixa com volume", () => {
    const pendencias = checarQualidadeDados({
      receitas: [],
      variedades: [],
      caixas: [{ id: 1, nome: "Caixa", volumeLitros: 310 }],
      planos: [{ id: 2, status: "colhido", torreDestinoId: null, andarDestinoId: null }],
      medicoes: [{ id: 1, caixaNome: "Caixa", ec: 1.6, ph: 5.9, temperaturaAgua: 22 }],
      estoque: [{ id: 1, nome: "Item", fornecedor: "Forn", precoUnitario: 2, nivelMinimo: 1 }],
    });
    expect(pendencias).toEqual([]);
  });

  it("não cobra volume de caixa antiga sem torre", () => {
    const pendencias = checarQualidadeDados({
      receitas: [],
      variedades: [],
      caixas: [
        { id: 1, nome: "Caixa Torre Mudas 1", volumeLitros: null, emUso: false },
        { id: 38, nome: "Caixa Torre Mudas 1", volumeLitros: 310, emUso: true },
        { id: 52, nome: "Caixa Maturação Principal", volumeLitros: 3000, slug: "ca-maturacao-principal", emUso: true },
      ],
      planos: [],
      medicoes: [],
      estoque: [],
    });
    expect(pendencias).toEqual([]);
  });

  it("cobra volume da caixa em uso e da principal de maturação", () => {
    const pendencias = checarQualidadeDados({
      receitas: [],
      variedades: [],
      caixas: [
        { id: 38, nome: "Caixa Torre Mudas 1", volumeLitros: null, emUso: true },
        { id: 52, nome: "Caixa Maturação Principal", volumeLitros: null, slug: "ca-maturacao-principal", emUso: true },
        { id: 37, nome: "Caixa Torre Microverdes", volumeLitros: null, emUso: false },
      ],
      planos: [],
      medicoes: [],
      estoque: [],
    });
    expect(pendencias.map((p) => p.titulo)).toEqual([
      "Caixa Torre Mudas 1 sem volume",
      "Caixa Maturação Principal sem volume",
    ]);
  });
});

describe("caixa em uso para pendência de volume", () => {
  it("considera torre ligada e principal de maturação", () => {
    const ids = new Set([38, 5]);
    const caixas = [
      { id: 38, slug: "ca-torre-mudas-1-mumy9038", caixaPrincipalId: null },
      { id: 1, slug: "ca-torre-mudas-1-mp0m3wxb", caixaPrincipalId: null },
      { id: 5, slug: "ca-torre-maturao-1-mp0m3xas", caixaPrincipalId: 52 },
      { id: 52, slug: "ca-maturacao-principal", caixaPrincipalId: null },
      { id: 37, slug: "ca-torre-microverdes-mumpfajj", caixaPrincipalId: null },
    ];
    expect(caixaEmUsoParaPendencia(caixas[0], ids, caixas)).toBe(true);
    expect(caixaEmUsoParaPendencia(caixas[1], ids, caixas)).toBe(false);
    expect(caixaEmUsoParaPendencia(caixas[3], ids, caixas)).toBe(true);
    expect(caixaEmUsoParaPendencia(caixas[4], ids, caixas)).toBe(false);
  });
});
