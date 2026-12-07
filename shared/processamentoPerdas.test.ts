import { describe, expect, it } from "vitest";
import {
  calcKgPerdaNatural,
  calcPctPerda,
  produtoEhLinhaProcessamento,
  rendimentoPct,
  statusVsPadrao,
} from "./processamentoPerdas";

describe("processamentoPerdas", () => {
  it("calcula perda natural e rendimento", () => {
    expect(calcKgPerdaNatural(100, 78)).toBe(22);
    expect(calcPctPerda(100, 22)).toBe(22);
    expect(rendimentoPct(100, 78)).toBe(78);
  });

  it("classifica vs padrão com tolerância 3pp", () => {
    expect(statusVsPadrao(22, 20)).toBe("ok");
    expect(statusVsPadrao(25, 20)).toBe("acima");
    expect(statusVsPadrao(16, 20)).toBe("abaixo");
    expect(statusVsPadrao(null, 20)).toBe("sem_padrao");
  });

  it("reconhece legumes / minimamente processados", () => {
    expect(
      produtoEhLinhaProcessamento({
        nome: "Cenoura Higienizada e Descascada- 200g",
        categoria: "Minimamente processados",
      }),
    ).toBe(true);
    expect(
      produtoEhLinhaProcessamento({
        nome: "Batata Bolinha Kg",
        grupoLoja: "Verduras/Legumes In Natura",
      }),
    ).toBe(true);
    expect(
      produtoEhLinhaProcessamento({
        nome: "Cenoura 3A Kg",
        categoria: null,
        grupoLoja: "Verduras/Legumes In Natura",
      }),
    ).toBe(true);
    expect(
      produtoEhLinhaProcessamento({
        nome: "Alface Crespa Verde 120g",
        categoria: "Folhas",
        grupoLoja: "Folhas",
      }),
    ).toBe(false);
    expect(
      produtoEhLinhaProcessamento({
        nome: "Beterraba / Broto 30g",
        categoria: "Microverdes",
        grupoLoja: "Microverdes",
      }),
    ).toBe(false);
  });
});
