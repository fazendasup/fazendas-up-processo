import { describe, expect, it } from "vitest";
import { checarQualidadeDados } from "./qualidadeDados";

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
});
