import { afterEach, describe, expect, it, vi } from "vitest";
import * as db from "./db";
import * as comercial from "./comercial/db";
import * as mapas from "./custosProdutoComercialMapDb";
import * as fichas from "./custosProdutoDb";
import * as modelos from "./custosProdutoProcessoModelosDb";
import * as equipes from "./custosMoEquipeDb";
import { custosProdutosComercialMap } from "../drizzle/schema";
import {
  etapasDbEquivalemAoModelo, etapasEsperadasParaMapeamento, etapasParaTrocaDeVinculo,
  mesclarEtapasComMudancaModelo, salvarVinculosAlterados,
} from "./custosProdutoModeloSync";
import { mesmaRotaDeCusto, mesmoVinculoDeCusto, sugerirMapeamentoProduto } from "@shared/custosProdutoProcessoPadrao";
import type { ProcessoModeloRecord } from "@shared/custosLinhaProcessoIndustrial";
import { LINHA_PROCESSO_INDUSTRIAL_PADRAO } from "@shared/custosLinhaProcessoIndustrial";

const modeloBase: ProcessoModeloRecord = {
  id: 1,
  nome: "Folhosas",
  slug: "folhosas",
  descricao: null,
  familia: "folhosas",
  isDefault: true,
  kgReferenciaMes: 1000,
  embalagemMicroverdeUn: 0.95,
  embalagemOutrosUn: 0.6,
  lavagemReaisKg: 0.05,
  corteMinutosUn: null,
  embalagemMinutosUn: null,
  adesivoCustoUn: null,
  regimeMoPadrao: "clt",
  incluirAdesivo: false,
  linhaProcesso: LINHA_PROCESSO_INDUSTRIAL_PADRAO,
};

describe("vínculos do assistente", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const mapa = sugerirMapeamentoProduto("p1", "Cenoura");
  const anteriores = etapasEsperadasParaMapeamento("colheita_embalagem", "outros", modeloBase, null);
  const novas = etapasEsperadasParaMapeamento("lavagem_corte_embalagem", "outros", modeloBase, null);
  const gravadas = anteriores.map((e, ordem) => ({
    id: ordem + 1, fichaId: 1, ordem, tipo: e.tipo, nome: e.nome,
    custoPorUnidade: e.custoPorUnidade.toFixed(6),
    custoPorKgProcessado: e.custoPorKgProcessado?.toFixed(8) ?? null,
    custoPercentual: e.custoPercentual?.toFixed(4) ?? null,
    minutosPorUnidade: e.minutosPorUnidade?.toFixed(4) ?? null,
    regimeMo: e.regimeMo,
  }));

  function simularBanco(kg: string | null) {
    const salvar = vi.fn();
    const travar = vi.fn(async () => [{ ...mapa, kgPorUnidade: kg }]);
    const tx = {
      select: vi.fn(() => ({ from: () => ({ where: () => ({ for: travar }) }) })),
      insert: vi.fn(() => ({ values: (row: unknown) => ({ onDuplicateKeyUpdate: () => salvar(row) }) })),
    };
    vi.spyOn(db, "getDb").mockResolvedValue({
      transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    } as unknown as NonNullable<Awaited<ReturnType<typeof db.getDb>>>);
    vi.spyOn(comercial, "getComercialPrisma").mockReturnValue({
      produtoComercial: { findMany: async () => [{ id: "p1", nome: "Cenoura", categoria: null }] },
    } as unknown as ReturnType<typeof comercial.getComercialPrisma>);
    vi.spyOn(mapas, "ensureCustosProdutoComercialMapTable").mockResolvedValue(undefined);
    vi.spyOn(fichas, "ensureCustosProdutosTables").mockResolvedValue(undefined);
    vi.spyOn(modelos, "listProcessoModelos").mockResolvedValue([modeloBase]);
    vi.spyOn(equipes, "listMoEquipes").mockResolvedValue([]);
    vi.spyOn(equipes, "getModoCustoMoEquipe").mockResolvedValue("empregador");
    return { tx, salvar, travar };
  }

  it("em uma alteração de peso, grava somente o vínculo modificado e não acessa fichas", async () => {
    const { tx, salvar, travar } = simularBanco(null);
    const outro = sugerirMapeamentoProduto("p2", "Rúcula");
    const result = await salvarVinculosAlterados(2, [
      { anterior: mapa, novo: { ...mapa, kgPorUnidade: 0.25 } },
      { anterior: outro, novo: outro },
    ]);
    expect(result).toEqual({ total: 1, fichasSync: { atualizadas: 0 } });
    expect(travar).toHaveBeenCalledWith("update");
    expect(tx.select).toHaveBeenCalledTimes(1);
    expect(tx.insert).toHaveBeenCalledWith(custosProdutosComercialMap);
    expect(salvar).toHaveBeenCalledWith(expect.objectContaining({ projetoId: 2, produtoComercialId: "p1", kgPorUnidade: "0.25" }));
  });

  it("recusa gravar sobre uma edição concorrente", async () => {
    const { salvar } = simularBanco("0.35");
    await expect(salvarVinculosAlterados(2, [
      { anterior: mapa, novo: { ...mapa, kgPorUnidade: 0.25 } },
    ])).rejects.toMatchObject({ code: "CONFLICT" });
    expect(salvar).not.toHaveBeenCalled();
  });

  it("não abre gravação para vínculos inalterados", async () => {
    expect(await salvarVinculosAlterados(1, [{ anterior: mapa, novo: { ...mapa } }])).toEqual({
      total: 0, fichasSync: { atualizadas: 0 },
    });
  });
  it("separa mudança de peso de mudança de rota", () => {
    const novo = { ...mapa, kgPorUnidade: 0.15 };
    expect(mesmoVinculoDeCusto(mapa, novo)).toBe(false);
    expect(mesmaRotaDeCusto(mapa, novo)).toBe(true);
    expect(mesmaRotaDeCusto(mapa, { ...novo, processoModeloId: 2 })).toBe(false);
  });
  it("ignora zeros decimais do MySQL e segue a ordem do novo modelo", () => {
    expect(etapasDbEquivalemAoModelo(gravadas, anteriores)).toBe(true);
    expect(etapasParaTrocaDeVinculo(gravadas, anteriores, anteriores)).toBeNull();
    const resultado = etapasParaTrocaDeVinculo(gravadas, anteriores, novas);
    expect(resultado?.map((e) => e.nome)).toEqual(novas.map((e) => e.nome));
  });
  it("mantém custo personalizado ao trocar o perfil de um produto", () => {
    const manual = gravadas.map((e) => e.tipo === "embalagem" ? { ...e, custoPorUnidade: "1.23" } : e);
    expect(etapasDbEquivalemAoModelo(manual, anteriores)).toBe(false);
    const resultado = etapasParaTrocaDeVinculo(manual, anteriores, novas);
    expect(resultado?.find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe("1.23");
    expect(resultado?.filter((e) => e.tipo === "lavagem")).toHaveLength(1);
  });
});

describe("etapasEsperadasParaMapeamento", () => {
  it("atualiza valor de embalagem quando modelo muda", () => {
    const etapas = etapasEsperadasParaMapeamento("colheita_embalagem", "outros", modeloBase, null);
    expect(etapas.find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe(0.6);

    const modeloNovo = { ...modeloBase, embalagemOutrosUn: 0.85 };
    const etapasNovo = etapasEsperadasParaMapeamento("colheita_embalagem", "outros", modeloNovo, null);
    expect(etapasNovo.find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe(0.85);
  });

  it("usa embalagem microverde no perfil microverde_embalagem", () => {
    const etapas = etapasEsperadasParaMapeamento("microverde_embalagem", "microverde", modeloBase, null);
    expect(etapas.find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe(0.95);
  });

  it("recalcula lavagem R$/kg quando R$/h das equipes muda", () => {
    const modeloComLinha: ProcessoModeloRecord = {
      ...modeloBase,
      linhaProcesso: LINHA_PROCESSO_INDUSTRIAL_PADRAO,
    };
    const mapaBaixo = { clt: 20, pj: 15, misto: 17.5 };
    const mapaAlto = { clt: 40, pj: 30, misto: 35 };
    const etapasBaixo = etapasEsperadasParaMapeamento(
      "lavagem_embalagem",
      "alface",
      modeloComLinha,
      mapaBaixo,
    );
    const etapasAlto = etapasEsperadasParaMapeamento(
      "lavagem_embalagem",
      "alface",
      modeloComLinha,
      mapaAlto,
    );
    const lavagemBaixo = etapasBaixo.find((e) => e.tipo === "lavagem")?.custoPorKgProcessado ?? 0;
    const lavagemAlto = etapasAlto.find((e) => e.tipo === "lavagem")?.custoPorKgProcessado ?? 0;
    expect(lavagemBaixo).toBeGreaterThan(0);
    expect(lavagemAlto).toBeGreaterThan(lavagemBaixo);
  });
});

type E = Parameters<typeof mesclarEtapasComMudancaModelo>[0][number];
const et = (tipo: E["tipo"], nome: string, patch: Partial<E> = {}): E => ({
  tipo,
  nome,
  custoPorUnidade: "0",
  custoPorKgProcessado: null,
  custoPercentual: null,
  minutosPorUnidade: null,
  regimeMo: "qualquer",
  ordem: 0,
  ...patch,
});

describe("mesclarEtapasComMudancaModelo", () => {
  const anteriores = [
    et("lavagem", "Lavagem", { custoPorKgProcessado: "1.8" }),
    et("mao_de_obra", "Embalagem (MO)", { minutosPorUnidade: "6" }),
    et("logistica", "Logística", { custoPercentual: "10" }),
  ];
  const novas = [
    et("lavagem", "Lavagem", { custoPorKgProcessado: "1.8" }),
    et("mao_de_obra", "Embalagem (MO)", { minutosPorUnidade: "3" }),
    et("logistica", "Logística", { custoPercentual: "10" }),
  ];

  it("ficha igual ao modelo anterior recebe o modelo novo (decimais do banco com zeros)", () => {
    const atuais = [
      et("lavagem", "Lavagem", { custoPorKgProcessado: "1.80000000" }),
      et("mao_de_obra", "Embalagem (MO)", { minutosPorUnidade: "6.0000" }),
      et("logistica", "Logística", { custoPercentual: "10.0000" }),
    ];
    const r = mesclarEtapasComMudancaModelo(atuais, anteriores, novas);
    expect(r.map((e) => Number(e.minutosPorUnidade ?? e.custoPorKgProcessado ?? e.custoPercentual))).toEqual([
      1.8, 3, 10,
    ]);
  });

  it("preserva etapa ajustada à mão e não recoloca etapa removida", () => {
    const atuais = [
      et("lavagem", "Lavagem", { custoPorKgProcessado: "0.19" }),
      et("logistica", "Logística", { custoPercentual: "10" }),
    ];
    const r = mesclarEtapasComMudancaModelo(atuais, anteriores, novas);
    expect(r).toHaveLength(2);
    expect(r[0].custoPorKgProcessado).toBe("0.19");
  });

  it("renomear desfolhagem para descasque atualiza a ficha sem duplicar a etapa", () => {
    const anteriores = [et("descasque_corte", "Desfolhagem / corte (MO)", { minutosPorUnidade: "0.5" })];
    const novas = [et("descasque_corte", "Descasque (MO)", { minutosPorUnidade: "0.5" })];
    const r = mesclarEtapasComMudancaModelo(anteriores, anteriores, novas);
    expect(r.map((e) => e.nome)).toEqual(["Descasque (MO)"]);
  });

  it("etapa nova no modelo entra antes da logística", () => {
    const atuais = [et("logistica", "Logística", { custoPercentual: "10" })];
    const comDescasque = [et("descasque_corte", "Descasque", { minutosPorUnidade: "2" }), ...novas];
    const r = mesclarEtapasComMudancaModelo(atuais, anteriores, comDescasque);
    expect(r.map((e) => e.nome)).toEqual(["Descasque", "Logística"]);
    expect(r.map((e) => e.ordem)).toEqual([0, 1]);
  });
});
