import { describe, expect, it } from "vitest";
import {
  caixaIdParaQuimica,
  caixaSlugParaQuimica,
  escalarDoseProtocolo,
  isSateliteMaturacao,
  agruparCaixasMaturacaoParaProgramacao,
  caixaEfetivaDoCircuito,
  idsDoCircuitoOperacional,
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

describe("circuito unificado na programação", () => {
  const principal = { id: "p", nome: "Caixa Maturação Principal", fase: "maturacao", circuito: "normal" };
  const ligada = { id: "s1", nome: "Caixa Torre Maturação 1", fase: "maturacao", circuito: "conectado", caixaPrincipalId: "p" };
  const isolada = { id: "s2", nome: "Caixa Torre Maturação 5", fase: "maturacao", circuito: "isolado", caixaPrincipalId: "p" };
  const todas = [principal, ligada, isolada];

  it("satélite conectada usa a principal; isolada permanece nela", () => {
    expect(caixaEfetivaDoCircuito(ligada, todas).nome).toBe("Caixa Maturação Principal");
    expect(caixaEfetivaDoCircuito(isolada, todas).id).toBe("s2");
    expect(idsDoCircuitoOperacional("p", todas)).toEqual(["p", "s1"]);
  });

  it("agrupa torres conectadas na principal e mantém a isolada", () => {
    const agrupadas = agruparCaixasMaturacaoParaProgramacao(
      [
        { caixa: ligada, torres: [{ nome: "Torre 1" }] },
        { caixa: isolada, torres: [{ nome: "Torre 5" }] },
      ],
      todas,
      (id) => (id === "s1" ? [{ nome: "Torre 1" }, { nome: "Torre 2" }] : id === "s2" ? [{ nome: "Torre 5" }] : []),
    );
    expect(agrupadas.map((a) => a.caixa.nome)).toEqual(["Caixa Maturação Principal", "Caixa Torre Maturação 5"]);
    expect(agrupadas[0]?.torres.map((t) => t.nome)).toEqual(["Torre 1", "Torre 2"]);
  });
});

describe("constantes de volume", () => {
  it("principal = 4500 L, isolada = 500 L", () => {
    expect(VOLUME_CAIXA_MATURACAO_PRINCIPAL_L).toBe(4500);
    expect(VOLUME_CAIXA_MATURACAO_ISOLADA_L).toBe(500);
  });
});
