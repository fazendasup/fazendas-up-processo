import { beforeEach, describe, expect, it, vi } from "vitest";
import { aplicacoesCaixa, cicloRecorrenteEventos, cicloRecorrenteProtocolos } from "../drizzle/schema";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));

import { aplicacaoCaixaDoEvento, registrarAplicacaoDoCiclo, type NovoEventoCiclo } from "./cicloRecorrenteDb";

const dataHora = new Date("2026-12-30T21:42:23.000Z");
const evento: NovoEventoCiclo = {
  protocoloId: 1,
  projetoId: 2,
  tipo: "aplicacao",
  produto: "infinito",
  produtoNome: "Infinito",
  dose: "210 ml",
  volumeLitros: 3000,
  dataHora,
  operadorId: 1,
  operadorNome: "Administrador",
};

function dbFalso(falharEm?: unknown) {
  const inseridos: { tabela: unknown; valores: unknown }[] = [];
  const atualizados: { tabela: unknown; valores: unknown }[] = [];
  const tx = {
    insert: (tabela: unknown) => ({
      values: async (valores: unknown) => {
        if (tabela === falharEm) throw new Error("falha no insert");
        inseridos.push({ tabela, valores });
        return [{ insertId: 77 }];
      },
    }),
    update: (tabela: unknown) => ({
      set: (valores: unknown) => ({
        where: async () => {
          atualizados.push({ tabela, valores });
        },
      }),
    }),
  };
  const transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
  mocks.getDb.mockResolvedValue({ transaction });
  return { inseridos, atualizados, transaction };
}

describe("aplicação do ciclo recorrente no histórico da caixa", () => {
  beforeEach(() => mocks.getDb.mockReset());

  it("grava o evento, o histórico da caixa principal e o UV na mesma transação", async () => {
    const db = dbFalso();
    const uv = { uvEstado: "desligado", uvOffInicio: dataHora };
    const id = await registrarAplicacaoDoCiclo({ evento, caixaAguaId: 52, uv });

    expect(id).toBe(77);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.inseridos.map((i) => i.tabela)).toEqual([cicloRecorrenteEventos, aplicacoesCaixa]);
    expect(db.inseridos[1]!.valores).toEqual({
      projetoId: 2,
      caixaAguaId: 52,
      tipo: "Solução",
      produto: "Infinito",
      quantidade: "210 ml",
      dataHora,
      executadoPorId: 1,
      executadoPorNome: "Administrador",
    });
    expect(db.atualizados).toEqual([{ tabela: cicloRecorrenteProtocolos, valores: uv }]);
  });

  it("não mexe no UV quando o produto não desliga (Thyper)", async () => {
    const db = dbFalso();
    await registrarAplicacaoDoCiclo({ evento: { ...evento, produto: "thyper", produtoNome: "Thyper" }, caixaAguaId: 52, uv: null });
    expect(db.inseridos).toHaveLength(2);
    expect(db.atualizados).toHaveLength(0);
  });

  it("propaga a falha do histórico para a transação ser desfeita", async () => {
    dbFalso(aplicacoesCaixa);
    await expect(registrarAplicacaoDoCiclo({ evento, caixaAguaId: 52, uv: null })).rejects.toThrow("falha no insert");
  });

  it("usa o nome do produto e um texto padrão quando faltam nome e dose", () => {
    const linha = aplicacaoCaixaDoEvento({ ...evento, produtoNome: null, dose: null }, 52);
    expect(linha.produto).toBe("Infinito");
    expect(linha.quantidade).toBe("conforme ciclo");
  });
});
