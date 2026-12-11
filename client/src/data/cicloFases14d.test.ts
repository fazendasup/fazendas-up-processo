import { describe, expect, it } from "vitest";
import {
  caldaFoliar,
  caldasNoMesmoDia,
  cartaoSolucao,
  dosesDaVariante,
  mensagemRegraSolucao,
  produtoSolucaoDoNome,
  programacaoCiclos,
  protocoloFoliar,
  rotulosNoDia,
} from "./cicloFases14d";

describe("protocolo fases 10 dias (veg/mat)", () => {
  it("troca a dose exata ao mudar o tanque", () => {
    expect(dosesDaVariante("310")).toMatchObject({
      h2o2: "1,0 ml",
      thyper: "6,2 ml",
      infinito: "20 ml",
      cercobin: "6 g",
      bio: "31 ml",
    });
    expect(dosesDaVariante("500").h2o2).toBe("1,5 ml");
    expect(dosesDaVariante("500").thyper).toBe("10 ml");
    expect(dosesDaVariante("500").cercobin).toBe("10 g");
    expect(dosesDaVariante("4500")).toMatchObject({
      h2o2: "13,5 ml",
      thyper: "90 ml",
      infinito: "315 ml",
      cercobin: "90 g",
      bio: "450 ml",
    });
  });

  it("não sugere Infinito nem Cercobin em Mudas", () => {
    expect(rotulosNoDia("mudas", 2)).toEqual([]);
    expect(rotulosNoDia("vegetativa", 1)).toContain("Infinito");
    expect(rotulosNoDia("vegetativa", 5)).toContain("Cercobin");
    expect(rotulosNoDia("maturacao", 8)).toContain("Sem sistêmico novo");
  });

  it("guarda a calda foliar de 5 L com as doses da receita", () => {
    const foliar = protocoloFoliar();
    expect(foliar.produtos).toEqual(["Biozenith", "Nutrisolve", "Magleaf", "Forticell"]);
    expect(foliar.volume).toBe("5 L");
    const a = caldaFoliar("A");
    expect(a.itens.map((item) => `${item.produto} ${item.dose}`)).toEqual([
      "Biozenith 12,5 mL",
      "Nutrisolve 12,5 mL",
      "Magleaf 10 mL",
    ]);
    const b = caldaFoliar("B");
    expect(b.itens[0]).toMatchObject({
      produto: "Forticell",
      dose: "15 mL",
      crise: "Tip burn: 20–25 mL",
    });
    expect(b.aviso).toMatch(/Magleaf/);
    expect(a.dosagemAgenda.length).toBeLessThanOrEqual(128);
    expect(b.dosagemAgenda.length).toBeLessThanOrEqual(128);
  });

  it("impede Calda A e Calda B no mesmo dia", () => {
    const ciclos = [
      {
        id: "a",
        nome: "Calda A",
        ativo: true,
        frequencia: "semanal",
        diasSemana: [1],
      },
    ];
    expect(
      caldasNoMesmoDia(ciclos, {
        nome: "Calda B",
        frequencia: "semanal",
        diasSemana: [1],
      }),
    ).toBe(true);
    expect(
      caldasNoMesmoDia(ciclos, {
        nome: "Calda B",
        frequencia: "semanal",
        diasSemana: [4],
      }),
    ).toBe(false);
  });

  it("expõe Thyper no lugar do peróxido e reconhece o nome", () => {
    expect(cartaoSolucao("thyper")).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 2,
    });
    expect(cartaoSolucao("thyper").linhas.map((linha) => linha.valor)).toEqual([
      "6,2 ml",
      "10 ml",
      "90 ml",
    ]);
    expect(cartaoSolucao("thyper").dosagemAgenda).toMatch(/6,2 ml/);
    expect(cartaoSolucao("thyper").dosagemAgenda).toMatch(/10 ml/);
    expect(cartaoSolucao("thyper").dosagemAgenda).toMatch(/20 ppm/i);
    expect(cartaoSolucao("thyper").dosagemAgenda).not.toMatch(/Conforme SOP/i);
    expect(cartaoSolucao("infinito").fases).toEqual(["vegetativa", "maturacao"]);
    expect(cartaoSolucao("cercobin").linhas.map((linha) => linha.valor)).toEqual(["6 g", "10 g", "90 g"]);
    expect(cartaoSolucao("koh").dosagemAgenda.length).toBeLessThanOrEqual(128);
    expect(produtoSolucaoDoNome("Biozenith")).toBeNull();
    expect(produtoSolucaoDoNome("Thyper S-50")).toBe("thyper");
    expect(produtoSolucaoDoNome("H₂O₂ 200V (~50%)")).toBe("peroxido");
  });

  it("aplica os bloqueios do protocolo ao agendar a solução", () => {
    const thyper = {
      id: "t",
      nome: "Thyper S-50",
      ativo: true,
      frequencia: "personalizada",
      intervaloDias: 2,
      dataInicio: "2026-10-01",
      fasesAplicaveis: ["mudas", "vegetativa", "maturacao"],
    };
    expect(
      mensagemRegraSolucao([thyper], {
        id: "i",
        nome: "Infinito",
        ativo: true,
        frequencia: "personalizada",
        intervaloDias: 10,
        dataInicio: "2026-10-01",
        fasesAplicaveis: ["vegetativa", "maturacao"],
      }),
    ).toMatch(/Thyper/);
    expect(
      mensagemRegraSolucao([], {
        id: "m",
        nome: "Cercobin",
        ativo: true,
        frequencia: "personalizada",
        intervaloDias: 10,
        dataInicio: "2026-10-01",
        fasesAplicaveis: ["mudas"],
      }),
    ).toMatch(/Mudas/);
    expect(
      mensagemRegraSolucao(
        [
          {
            id: "i",
            nome: "Infinito",
            ativo: true,
            frequencia: "personalizada",
            intervaloDias: 10,
            dataInicio: "2026-10-01",
            fasesAplicaveis: ["vegetativa"],
          },
        ],
        {
          id: "c",
          nome: "Cercobin",
          ativo: true,
          frequencia: "personalizada",
          intervaloDias: 10,
          dataInicio: "2026-10-03",
          fasesAplicaveis: ["vegetativa"],
        },
      ),
    ).toMatch(/3 dias/);
    expect(
      mensagemRegraSolucao([], {
        id: "cedo",
        nome: "Infinito",
        ativo: true,
        frequencia: "semanal",
        diasSemana: [1],
        dataInicio: "2026-10-05",
        fasesAplicaveis: ["vegetativa"],
      }),
    ).toMatch(/10 dias/);
  });

  it("programa a fase de 10 dias com Thyper, Infinito e Cercobin sem Bio", () => {
    const agenda = programacaoCiclos("2026-10-02");
    const porChave = Object.fromEntries(agenda.map((item) => [item.chave, item]));
    expect(porChave.thyper).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 2,
      dataInicio: "2026-10-02",
    });
    expect(porChave.bio).toBeUndefined();
    expect(porChave.peroxido).toBeUndefined();
    expect(porChave.infinito).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 10,
      dataInicio: "2026-10-09",
      fases: ["vegetativa", "maturacao"],
    });
    expect(porChave.cercobin).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 10,
      dataInicio: "2026-10-03",
    });
    expect(porChave.A.diasSemana).toEqual([5]);
    expect(porChave.A.dataInicio).toBe("2026-10-02");
    expect(porChave.B.diasSemana).toEqual([1]);
    expect(porChave.B.dataInicio).toBe("2026-10-05");
    expect(porChave.koh).toBeUndefined();

    for (const item of agenda) {
      if (item.tipo !== "Solução") continue;
      const outros = agenda
        .filter((ciclo) => ciclo.chave !== item.chave && ciclo.tipo === "Solução")
        .map((ciclo) => ({
          id: String(ciclo.chave),
          nome: ciclo.nome,
          produto: ciclo.produto,
          ativo: true,
          frequencia: ciclo.frequencia,
          intervaloDias: ciclo.intervaloDias,
          diasSemana: ciclo.diasSemana,
          dataInicio: ciclo.dataInicio,
          fasesAplicaveis: ciclo.fases,
        }));
      expect(
        mensagemRegraSolucao(outros, {
          id: String(item.chave),
          nome: item.nome,
          produto: item.produto,
          ativo: true,
          frequencia: item.frequencia,
          intervaloDias: item.intervaloDias,
          diasSemana: item.diasSemana,
          dataInicio: item.dataInicio,
          fasesAplicaveis: item.fases,
        }),
      ).toBeNull();
    }
  });

  it("recomeça em 7 de outubro sem KOH nem Bio na agenda", () => {
    const agenda = programacaoCiclos("2026-10-07");
    const porChave = Object.fromEntries(agenda.map((item) => [item.chave, item]));
    expect(porChave.koh).toBeUndefined();
    expect(porChave.bio).toBeUndefined();
    expect(porChave.thyper.dataInicio).toBe("2026-10-07");
    expect(porChave.infinito).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 10,
      dataInicio: "2026-10-16",
      fases: ["vegetativa", "maturacao"],
      caixas: "sem-mudas",
    });
    expect(porChave.cercobin).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 10,
      dataInicio: "2026-10-10",
      fases: ["vegetativa", "maturacao"],
      caixas: "sem-mudas",
    });
    expect(porChave.A.dataInicio).toBe("2026-10-09");
    expect(porChave.B.dataInicio).toBe("2026-10-12");
  });

  it("Infinito e Cercobin usam cadência de 10 dias (1× por fase)", () => {
    const agenda = programacaoCiclos("2026-10-05");
    const infinito = agenda.find((item) => item.chave === "infinito")!;
    const cercobin = agenda.find((item) => item.chave === "cercobin")!;
    expect(infinito).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 10,
    });
    expect(cercobin).toMatchObject({
      frequencia: "personalizada",
      intervaloDias: 10,
    });
    expect(cartaoSolucao("infinito").frequenciaLabel).toMatch(/10 dias/);
    expect(cartaoSolucao("cercobin").frequenciaLabel).toMatch(/10 dias/);
  });
});
