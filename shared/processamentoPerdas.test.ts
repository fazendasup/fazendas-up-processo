import { describe, expect, it } from "vitest";
import {
  calcKgPerdaNatural,
  calcPctPerda,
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
});
