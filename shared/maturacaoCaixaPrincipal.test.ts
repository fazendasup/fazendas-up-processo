import { describe, expect, it } from "vitest";
import {
  caixaIdParaQuimica,
  caixaSlugParaQuimica,
  escalarDoseProtocolo,
  isSateliteMaturacao,
  VOLUME_CAIXA_MATURACAO_PRINCIPAL_L,
  VOLUME_CAIXA_MATURACAO_ISOLADA_L,
} from "./maturacaoCaixaPrincipal";

describe("caixaIdParaQuimica", () => {
  it("redireciona satélite conectada para principal", () => {
    expect(
      caixaIdParaQuimica({ id: 10, circuito: "conectado", caixaPrincipalId: 1 }),
    ).toBe(1);
  });

  it("retorna a própria caixa quando isolada", () => {
    expect(
      caixaIdParaQuimica({ id: 10, circuito: "isolado", caixaPrincipalId: 1 }),
    ).toBe(10);
  });

  it("retorna a própria caixa para circuito normal", () => {
    expect(
      caixaIdParaQuimica({ id: 5, circuito: "normal" }),
    ).toBe(5);
  });

  it("retorna a própria caixa quando circuito é null/undefined", () => {
    expect(caixaIdParaQuimica({ id: 5 })).toBe(5);
    expect(caixaIdParaQuimica({ id: 5, circuito: null })).toBe(5);
  });
});

describe("caixaSlugParaQuimica", () => {
  it("redireciona slug conectada para principal", () => {
    expect(
      caixaSlugParaQuimica({ id: "ca-mat-1", circuito: "conectado", caixaPrincipalId: "ca-maturacao-principal" }),
    ).toBe("ca-maturacao-principal");
  });

  it("retorna slug da própria caixa quando isolada", () => {
    expect(
      caixaSlugParaQuimica({ id: "ca-mat-1", circuito: "isolado", caixaPrincipalId: "ca-maturacao-principal" }),
    ).toBe("ca-mat-1");
  });
});

describe("isSateliteMaturacao", () => {
  it("reconhece satélite com caixaPrincipalId numérico", () => {
    expect(isSateliteMaturacao({ caixaPrincipalId: 1 })).toBe(true);
  });

  it("não é satélite sem caixaPrincipalId", () => {
    expect(isSateliteMaturacao({ caixaPrincipalId: null })).toBe(false);
    expect(isSateliteMaturacao({})).toBe(false);
  });
});

describe("escalarDoseProtocolo", () => {
  it("escala ×9 de 500 → 4500 L", () => {
    expect(escalarDoseProtocolo("1,5 ml")).toBe("13,5 ml");
    expect(escalarDoseProtocolo("10 ml")).toBe("90 ml");
    expect(escalarDoseProtocolo("35 ml")).toBe("315 ml");
    expect(escalarDoseProtocolo("10 g")).toBe("90 g");
    expect(escalarDoseProtocolo("50 ml")).toBe("450 ml");
  });

  it("retorna string inalterada se não for numérica", () => {
    expect(escalarDoseProtocolo("N/A")).toBe("N/A");
  });
});

describe("constantes de volume", () => {
  it("principal = 4500 L, isolada = 500 L", () => {
    expect(VOLUME_CAIXA_MATURACAO_PRINCIPAL_L).toBe(4500);
    expect(VOLUME_CAIXA_MATURACAO_ISOLADA_L).toBe(500);
  });
});
