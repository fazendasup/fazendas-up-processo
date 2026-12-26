import { describe, expect, it } from "vitest";
import { erroMedicao } from "./medicaoValidacao";

describe("validação de medição", () => {
  it("bloqueia pH zero", () => {
    expect(erroMedicao({ ec: 1.4, ph: 0, temperaturaAgua: 22 })).toMatch(/pH zero/);
  });

  it("bloqueia EC negativa e temperatura impossível", () => {
    expect(erroMedicao({ ec: -0.2, ph: 6, temperaturaAgua: 22 })).toMatch(/EC negativa/);
    expect(erroMedicao({ ec: 1.4, ph: 6, temperaturaAgua: 80 })).toMatch(/Temperatura/);
  });

  it("aceita leitura plausível fora do ideal", () => {
    expect(erroMedicao({ ec: 1.1, ph: 6.8, temperaturaAgua: 24 })).toBeNull();
  });
});
