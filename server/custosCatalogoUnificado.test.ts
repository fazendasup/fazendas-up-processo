import { describe, expect, it } from "vitest";
import { fichaCompativelUnica } from "./custosCatalogoUnificado";

describe("conciliação do catálogo de custos", () => {
  const avulsa = { nome: "Batata Portuguesa", unidadeVenda: "kg", kgBrutoPorUnidade: "1" };
  const kg = "Batata Portuguesa Kg";
  const pacote = "Batata Portuguesa Higienizada e Descascada- 500g";
  const processada = "Batata Portuguesa Higienizada e Descascada 1kg";
  const nomes = [kg, pacote, processada];

  it("aproveita a ficha por kg apenas no produto in natura", () => {
    expect(fichaCompativelUnica(kg, [avulsa], nomes)).toBe(avulsa);
    expect(fichaCompativelUnica(pacote, [avulsa], nomes)).toBeUndefined();
    expect(fichaCompativelUnica(processada, [avulsa], nomes)).toBeUndefined();
  });

  it("não escolhe a primeira de duas candidatas nem associa produtos homônimos", () => {
    expect(fichaCompativelUnica(kg, [avulsa, { ...avulsa, nome: kg }], nomes)).toBeUndefined();
    expect(fichaCompativelUnica(kg, [avulsa], [...nomes, avulsa.nome])).toBeUndefined();
    expect(fichaCompativelUnica(kg, [avulsa], [...nomes, kg.toLowerCase()])).toBeUndefined();
  });

  it("preserva a gramatura e não confunde corte ou apresentação", () => {
    const f = { nome: pacote.replace("- 500g", " 500 G"), kgBrutoPorUnidade: "0.5", unidadeVenda: "unidade" };
    expect(fichaCompativelUnica(pacote, [f], nomes)).toBe(f);
    expect(fichaCompativelUnica(pacote, [{ ...f, kgBrutoPorUnidade: "0.9" }], nomes)).toBeUndefined();
    expect(fichaCompativelUnica(processada, [f], nomes)).toBeUndefined();
    expect(fichaCompativelUnica(pacote, [{ ...f, nome: f.nome.replace("Descascada", "Fatiada") }], nomes)).toBeUndefined();
    expect(fichaCompativelUnica(kg, [{ ...avulsa, kgBrutoPorUnidade: "0.5" }], nomes)).toBeUndefined();
  });
});
