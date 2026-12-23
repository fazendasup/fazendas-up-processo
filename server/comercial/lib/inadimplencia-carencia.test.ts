import { describe, expect, it } from "vitest";
import {
  diasCorridosDeAtraso,
  passouCarenciaInadimplencia,
  ultimoDiaDaCarenciaYmd,
} from "./inadimplencia-carencia";

describe("carência de inadimplência (2 dias úteis)", () => {
  // 2026-12-14 = segunda-feira
  it("vencimento na segunda: carência vai até quarta", () => {
    expect(ultimoDiaDaCarenciaYmd("2026-12-14")).toBe("2026-12-16");
    expect(passouCarenciaInadimplencia("2026-12-14", "2026-12-15")).toBe(false);
    expect(passouCarenciaInadimplencia("2026-12-14", "2026-12-16")).toBe(false);
    expect(passouCarenciaInadimplencia("2026-12-14", "2026-12-17")).toBe(true);
  });

  it("fim de semana não conta: vencimento na quinta vai até segunda", () => {
    expect(ultimoDiaDaCarenciaYmd("2026-12-17")).toBe("2026-12-21");
    expect(passouCarenciaInadimplencia("2026-12-17", "2026-12-21")).toBe(false);
    expect(passouCarenciaInadimplencia("2026-12-17", "2026-12-22")).toBe(true);
  });

  it("vencimento em sábado conta a partir da segunda", () => {
    expect(ultimoDiaDaCarenciaYmd("2026-12-19")).toBe("2026-12-22");
  });

  it("feriado não conta (25/12/2026)", () => {
    // quarta 23 → quinta 24 (1) → sexta 25 é feriado → segunda 28 (2)
    expect(ultimoDiaDaCarenciaYmd("2026-12-23")).toBe("2026-12-28");
  });

  it("sem vencimento vale o status de atraso do Conta Azul", () => {
    expect(passouCarenciaInadimplencia(null, "2026-12-23")).toBe(true);
  });

  it("dias corridos de atraso", () => {
    expect(diasCorridosDeAtraso("2026-12-14", "2026-12-23")).toBe(9);
    expect(diasCorridosDeAtraso("2026-12-30", "2026-12-23")).toBe(0);
  });
});
