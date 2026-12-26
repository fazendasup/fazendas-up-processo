import { describe, expect, it } from "vitest";
import {
  dataMuitoDistante,
  limitesSemana,
  pendenciasPlanejamento,
  planoCombinaBusca,
  planoFuturoDistante,
  planoNaSemana,
} from "./plantioLista";

const base = {
  status: "planejado",
  variedadeNome: "Alface Crespa",
  receitaNome: "Receita Crespa",
  criadoPorNome: "Ana",
  torreDestinoId: 1,
  andarDestinoId: 2,
  dataInicioGerminacao: "2026-12-22",
  dataTransplantioMudas: "2026-12-27",
  dataTransplantioVeg: "2027-01-10",
  dataTransplantioMat: "2027-01-31",
  dataColheitaPrevista: "2027-02-28",
};

describe("lista de plantio", () => {
  it("abre a semana de segunda a domingo", () => {
    expect(limitesSemana("2026-12-26")).toEqual({ inicio: "2026-12-21", fim: "2026-12-27" });
  });

  it("coloca na semana o plano com marco nesta semana", () => {
    expect(planoNaSemana(base, "2026-12-26")).toBe(true);
  });

  it("separa plano só com datas depois desta semana", () => {
    const futuro = {
      ...base,
      dataInicioGerminacao: "2027-12-01",
      dataTransplantioMudas: "2027-12-10",
      dataTransplantioVeg: "2027-12-20",
      dataTransplantioMat: "2028-01-10",
      dataColheitaPrevista: "2028-01-30",
    };
    expect(planoNaSemana(futuro, "2026-12-26")).toBe(false);
    expect(planoFuturoDistante(futuro, "2026-12-26")).toBe(true);
  });

  it("marca plano sem destino como pendência", () => {
    expect(pendenciasPlanejamento({ ...base, torreDestinoId: null, andarDestinoId: null })).toContain(
      "sem torre de destino",
    );
  });

  it("encontra variedade pela busca", () => {
    expect(planoCombinaBusca(base, "crespa")).toBe(true);
    expect(planoCombinaBusca(base, "rúcula")).toBe(false);
  });

  it("pede confirmação para ano distante", () => {
    expect(dataMuitoDistante("2028-01-15", "2026-12-26")).toBe(true);
    expect(dataMuitoDistante("2027-01-15", "2026-12-26")).toBe(false);
  });
});
