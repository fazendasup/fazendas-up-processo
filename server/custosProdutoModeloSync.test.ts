import { describe, expect, it } from "vitest";
import { etapasEsperadasParaMapeamento, mesclarEtapasComMudancaModelo } from "./custosProdutoModeloSync";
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
  linhaProcesso: { etapas: [] },
};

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
