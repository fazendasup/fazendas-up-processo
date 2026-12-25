import { describe, expect, it } from "vitest";
import {
  ajustarEtapasAlhoDescascado,
  calcularLavagemReaisKgDeLote,
  CUSTOS_PRODUTO_PROCESSO_CONFIG_PADRAO,
  etapasProcessoPadraoParaPerfil,
  etapasProcessoPadraoParaProduto,
  inferirCategoriaProdutoCusto,
  inferirPerfilProcessoSugerido,
  mapeamentoEfetivoParaCalculo,
  PERFIS_PROCESSO_PRODUTO,
  sugerirMapeamentoProduto,
} from "./custosProdutoProcessoPadrao";
import {
  calcularLinhaProcessoIndustrial,
  LINHA_PROCESSO_FLORES_PADRAO,
  LINHA_PROCESSO_INDUSTRIAL_PADRAO,
  LINHA_PROCESSO_MICROVERDES_PADRAO,
} from "./custosLinhaProcessoIndustrial";

describe("custosProdutoProcessoPadrao", () => {
  it.each(PERFIS_PROCESSO_PRODUTO)("aplica logística padrão de 15%% uma única vez em %s", (perfil) => {
    const etapas = etapasProcessoPadraoParaPerfil(perfil, "outros");
    expect(etapas.filter(e => e.tipo === "logistica")).toMatchObject([{ custoPercentual: 15 }]);
  });

  it("sacola mantém a embalagem e a logística sem cobrar seladora, preparo nem etiqueta", () => {
    const linha = {
      ...LINHA_PROCESSO_INDUSTRIAL_PADRAO, embalagemMinPorUn: 2,
      selagemMinPorCiclo: 2, selagemUnPorCiclo: 4, tarifaKwh: 0.86,
      selagemMaquina: { ...LINHA_PROCESSO_INDUSTRIAL_PADRAO.selagemMaquina, ativo: true, potenciaKw: 2.5 },
    };
    const config = {
      ...CUSTOS_PRODUTO_PROCESSO_CONFIG_PADRAO,
      linhaProcesso: linha, lavagemReaisKg: 0.1958, corteMinutosUn: 0.5,
      embalagemOutrosUn: 0.55, embalagemMinutosUn: 2.5, adesivoCustoUn: 0.05,
    };
    const calc = calcularLinhaProcessoIndustrial(linha);
    const etapas = etapasProcessoPadraoParaPerfil("sacola_sem_selagem", "outros", config, calc);
    expect(etapas.map((e) => e.tipo)).toEqual(["embalagem", "mao_de_obra", "logistica"]);
    expect(etapas[0].custoPorUnidade).toBe(0.55);
    expect(etapas[1].minutosPorUnidade).toBe(2);
    expect(etapas[2].custoPercentual).toBe(15);
    expect(etapasProcessoPadraoParaPerfil("sacola_sem_selagem", "revenda", config)).toEqual(etapas);
    const completa = etapasProcessoPadraoParaPerfil("lavagem_corte_embalagem", "outros", config, calc);
    expect(completa.find((e) => e.nome === "Selagem (máquina/energia)")?.custoPorUnidade).toBe(0.0179);
    expect(completa.find((e) => e.tipo === "adesivo")?.custoPorUnidade).toBe(0.05);
  });

  it("não inclui o tempo combinado de embalagem e selagem legado na sacola", () => {
    const etapas = etapasProcessoPadraoParaPerfil("sacola_sem_selagem", "outros", {
      ...CUSTOS_PRODUTO_PROCESSO_CONFIG_PADRAO, embalagemMinutosUn: 2.5,
    });
    expect(etapas.some((e) => e.tipo === "mao_de_obra")).toBe(false);
  });

  it("infere microverde e perfil sem lavagem", () => {
    expect(inferirCategoriaProdutoCusto("Acelga / Microverdes")).toBe("microverde");
    expect(inferirPerfilProcessoSugerido("Acelga / Microverdes")).toBe("microverde_embalagem");
    const calc = calcularLinhaProcessoIndustrial(LINHA_PROCESSO_MICROVERDES_PADRAO);
    const etapas = etapasProcessoPadraoParaPerfil("microverde_embalagem", "microverde", {
      embalagemMicroverdeUn: 0.95,
      embalagemOutrosUn: 0.6,
      lavagemReaisKg: 0,
      lavagemMinutosUn: null,
      embalagemMinutosUn: null,
      corteMinutosUn: null,
      adesivoCustoUn: null,
      regimeMoPadrao: "qualquer",
      incluirAdesivo: false,
      logisticaPercentualPadrao: 10,
    }, calc);
    expect(etapas.some((e) => e.tipo === "lavagem")).toBe(false);
    expect(etapas.find((e) => e.nome === "Colheita (MO)")?.minutosPorUnidade).toBe(1.5);
    expect(etapas.find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe(0.95);
    expect(etapas.find((e) => e.tipo === "logistica")?.custoPercentual).toBe(10);
  });

  it("infere flores comestíveis e perfil colheita + embalagem", () => {
    expect(inferirCategoriaProdutoCusto("Mix de flores / Restaurante")).toBe("flores");
    expect(inferirPerfilProcessoSugerido("Mix de flores / Restaurante")).toBe("colheita_embalagem");
    const calc = calcularLinhaProcessoIndustrial(LINHA_PROCESSO_FLORES_PADRAO);
    const etapas = etapasProcessoPadraoParaPerfil("colheita_embalagem", "flores", {
      embalagemMicroverdeUn: 0.95,
      embalagemOutrosUn: 0.6,
      lavagemReaisKg: 0,
      lavagemMinutosUn: null,
      embalagemMinutosUn: null,
      corteMinutosUn: null,
      adesivoCustoUn: null,
      regimeMoPadrao: "qualquer",
      incluirAdesivo: true,
      logisticaPercentualPadrao: 10,
    }, calc);
    expect(etapas.some((e) => e.tipo === "lavagem")).toBe(false);
    expect(etapas.some((e) => e.tipo === "descasque_corte")).toBe(false);
    expect(etapas.find((e) => e.nome === "Seleção (MO)")?.minutosPorUnidade).toBe(2);
    expect(etapas.find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe(0.6);
    expect(etapas.find((e) => e.tipo === "logistica")?.custoPercentual).toBe(10);
  });

  it("baby leaf sugere colheita sem lavagem", () => {
    expect(inferirPerfilProcessoSugerido("Baby Leaf - Manjericão")).toBe("colheita_embalagem");
  });

  it("alface a granel sugere revenda simples sem lavagem", () => {
    expect(inferirCategoriaProdutoCusto("Alface americana bola")).toBe("revenda");
    expect(inferirPerfilProcessoSugerido("Alface americana bola")).toBe("colheita_embalagem");
    const etapas = etapasProcessoPadraoParaPerfil("colheita_embalagem", "revenda", {
      embalagemMicroverdeUn: 0.95,
      embalagemOutrosUn: 0.6,
      lavagemReaisKg: 0.25,
      lavagemMinutosUn: null,
      embalagemMinutosUn: null,
      corteMinutosUn: null,
      adesivoCustoUn: 0.5,
      regimeMoPadrao: "qualquer",
      incluirAdesivo: true,
      logisticaPercentualPadrao: 10,
    });
    expect(etapas.some((e) => e.tipo === "lavagem")).toBe(false);
    expect(etapas.find((e) => e.tipo === "adesivo")?.custoPorUnidade).toBe(0.5);
  });

  it("alface higienizada e fatiada sugere lavagem e corte", () => {
    expect(inferirCategoriaProdutoCusto("Alface americana bola – Higienizada e fatiada")).toBe("alface");
    expect(inferirPerfilProcessoSugerido("Alface americana bola – Higienizada e fatiada")).toBe(
      "lavagem_corte_embalagem",
    );
  });

  it("alface embalada sugere lavagem por kg", () => {
    expect(inferirPerfilProcessoSugerido("Alface 240g Plano 3")).toBe("lavagem_embalagem");
    const etapas = etapasProcessoPadraoParaPerfil("lavagem_embalagem", "alface", {
      embalagemMicroverdeUn: 0.95,
      embalagemOutrosUn: 0.6,
      lavagemReaisKg: 0.25,
      lavagemMinutosUn: null,
      embalagemMinutosUn: null,
      corteMinutosUn: null,
      adesivoCustoUn: null,
      regimeMoPadrao: "qualquer",
      incluirAdesivo: true,
      logisticaPercentualPadrao: 10,
    });
    expect(etapas.find((e) => e.tipo === "lavagem")?.custoPorKgProcessado).toBe(0.25);
    expect(etapas.find((e) => e.tipo === "logistica")?.custoPercentual).toBe(10);
  });

  it("perfil lavagem_embalagem NÃO inclui desfolhagem mesmo com corteMinutosUn", () => {
    const etapas = etapasProcessoPadraoParaPerfil("lavagem_embalagem", "alface", {
      embalagemMicroverdeUn: 0.95,
      embalagemOutrosUn: 0.6,
      lavagemReaisKg: 0.25,
      lavagemMinutosUn: null,
      embalagemMinutosUn: 3,
      corteMinutosUn: 0.5,
      adesivoCustoUn: null,
      regimeMoPadrao: "qualquer",
      incluirAdesivo: false,
      logisticaPercentualPadrao: 10,
    });
    expect(etapas.some((e) => e.tipo === "descasque_corte")).toBe(false);
  });

  it("dois operadores na embalagem — ficha usa homem-minutos (2×)", () => {
    const linha = {
      ...LINHA_PROCESSO_INDUSTRIAL_PADRAO,
      embalagemOperadorIds: ["1", "2"],
      selagemMinPorCiclo: 3,
      selagemUnPorCiclo: 4,
      desfolhagemSegPorPe: 0,
      selagemMaquina: {
        ativo: true,
        potenciaKw: 1,
        modoContinuo: false,
        minutosCiclo: 0,
        kgPorCiclo: 1,
        tarifaKwh: 0.9,
        depreciacaoReaisKg: 0,
        consumiveisReaisKg: 0,
      },
      operadores: [
        { id: "1", nome: "A", regimeMo: "qualquer" as const },
        { id: "2", nome: "B", regimeMo: "qualquer" as const },
      ],
    };
    const calc = calcularLinhaProcessoIndustrial(linha, { clt: 30, pj: 30, misto: 30 });
    const etapas = etapasProcessoPadraoParaPerfil(
      "lavagem_embalagem",
      "alface",
      {
        embalagemMicroverdeUn: 0.95,
        embalagemOutrosUn: 0.6,
        lavagemReaisKg: calc.processamentoLinhaMolhadaReaisKg,
        lavagemMinutosUn: null,
        embalagemMinutosUn: calc.embalagemSelagemMinPorUn,
        corteMinutosUn: calc.desfolhagemMinPorUn,
        adesivoCustoUn: null,
        regimeMoPadrao: "qualquer",
        incluirAdesivo: false,
        logisticaPercentualPadrao: 10,
      },
      calc,
    );
    const embMo = etapas.find((e) => e.nome === "Embalagem (MO)");
    expect(embMo?.minutosPorUnidade).toBeCloseTo(linha.embalagemMinPorUn * 2);
    expect(etapas.some((e) => e.tipo === "descasque_corte")).toBe(false);
    const selMaq = etapas.find((e) => e.nome === "Selagem (máquina/energia)");
    expect(selMaq?.custoPorUnidade).toBeCloseTo(1 * (0.75 / 60) * 0.9, 4);
  });

  it("calcula R$/kg de lote de lavagem", () => {
    expect(
      calcularLavagemReaisKgDeLote({
        minutosLote: 40,
        kgTotalLote: 80,
        custoHoraMo: 30,
      }),
    ).toBeCloseTo(0.25, 4);
  });

  it("mapeamento sugerido traz ids", () => {
    const m = sugerirMapeamentoProduto("abc", "Agrião", null);
    expect(m.produtoComercialId).toBe("abc");
    expect(m.categoriaCusto).toBe("revenda");
    expect(m.perfilProcesso).toBe("colheita_embalagem");
  });

  it("escolha salva com lavagem vale mesmo quando o nome sugere revenda", () => {
    const sugerido = sugerirMapeamentoProduto("x", "Cebola Branca Higienizada e Descascada- 200G", null);
    expect(sugerido.perfilProcesso).toBe("colheita_embalagem");
    const salvo = {
      ...sugerido,
      categoriaCusto: "outros" as const,
      perfilProcesso: "lavagem_corte_embalagem" as const,
      processoModeloId: 2,
      kgPorUnidade: 0.2,
    };
    expect(mapeamentoEfetivoParaCalculo(salvo, sugerido)).toEqual(salvo);
  });

  it("sem escolha salva usa a sugestão pelo nome", () => {
    const sugerido = sugerirMapeamentoProduto("x", "Alface americana bola", null);
    expect(mapeamentoEfetivoParaCalculo(null, sugerido)).toBe(sugerido);
  });

  it("revenda só adesivo e logística — sem embalagem ou MO", () => {
    const etapas = etapasProcessoPadraoParaPerfil("colheita_embalagem", "revenda", {
      embalagemMicroverdeUn: 0.95,
      embalagemOutrosUn: 0.6,
      lavagemReaisKg: 0.25,
      lavagemMinutosUn: null,
      embalagemMinutosUn: null,
      corteMinutosUn: null,
      adesivoCustoUn: 0.5,
      regimeMoPadrao: "qualquer",
      incluirAdesivo: true,
      logisticaPercentualPadrao: 10,
    });
    expect(etapas.some((e) => e.tipo === "embalagem")).toBe(false);
    expect(etapas.some((e) => e.tipo === "lavagem")).toBe(false);
    expect(etapas.find((e) => e.tipo === "adesivo")?.custoPorUnidade).toBe(0.5);
    expect(etapas.find((e) => e.tipo === "logistica")?.custoPercentual).toBe(10);
  });

  it("revenda com lavagem + corte mantém etapas industriais completas", () => {
    const etapas = etapasProcessoPadraoParaPerfil("lavagem_corte_embalagem", "revenda", {
      embalagemMicroverdeUn: 0.95,
      embalagemOutrosUn: 0.6,
      lavagemReaisKg: 0.7,
      lavagemMinutosUn: null,
      embalagemMinutosUn: null,
      corteMinutosUn: 2,
      adesivoCustoUn: 0.05,
      regimeMoPadrao: "qualquer",
      incluirAdesivo: true,
      logisticaPercentualPadrao: 10,
    });
    expect(etapas.some((e) => e.tipo === "lavagem")).toBe(true);
    expect(etapas.some((e) => e.tipo === "descasque_corte")).toBe(true);
    expect(etapas.find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe(0.6);
    expect(etapas.find((e) => e.tipo === "adesivo")?.custoPorUnidade).toBe(0.05);
    expect(etapas.find((e) => e.tipo === "logistica")?.custoPercentual).toBe(10);
  });

  it("alho descascado usa 5 min por kg; alho com casca não", () => {
    const etapas = [{ tipo: "descasque_corte", minutosPorUnidade: 0.5 }];
    expect(ajustarEtapasAlhoDescascado(etapas, "Alho Higienizado 150g", 0.15)[0]?.minutosPorUnidade).toBe(0.75);
    expect(ajustarEtapasAlhoDescascado(etapas, "Alho Inteiro Descascado e Higienizado Kg", 0.8)[0]?.minutosPorUnidade).toBe(4);
    expect(ajustarEtapasAlhoDescascado(etapas, "Alho com Casca Kg", 1)[0]?.minutosPorUnidade).toBe(0.5);
    expect(ajustarEtapasAlhoDescascado(etapas, "Cebola Branca Kg", 1)[0]?.minutosPorUnidade).toBe(0.5);
  });

  it("compat etapasProcessoPadraoParaProduto", () => {
    expect(etapasProcessoPadraoParaProduto("outros").find((e) => e.tipo === "embalagem")?.custoPorUnidade).toBe(
      0.6,
    );
  });
});
