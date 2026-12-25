import { describe, expect, it } from "vitest";
import { fichaCompativelUnica, produtoForaDaOperacao } from "./custosCatalogoUnificado";

describe("conciliação do catálogo de custos", () => {
  const avulsa = { nome: "Batata Portuguesa", unidadeVenda: "kg", kgBrutoPorUnidade: "1" };
  const kg = "Batata Portuguesa Kg";
  const pacote = "Batata Portuguesa Higienizada e Descascada- 500g";
  const processada = "Batata Portuguesa Higienizada e Descascada 1kg";
  const nomes = [kg, pacote, processada];

  it("distingue um SKU retirado da operação de uma ficha local ou de um produto atual", () => {
    const antigo = { contaAzulProdutoId: "ca-120", ativo: false, importadoOperacao: false };
    expect(produtoForaDaOperacao(antigo)).toBe(true);
    expect(produtoForaDaOperacao({ ...antigo, contaAzulProdutoId: null })).toBe(false);
    expect(produtoForaDaOperacao({ ...antigo, ativo: true, importadoOperacao: true })).toBe(false);
    expect(produtoForaDaOperacao(undefined)).toBe(false);
  });

  it("não reaproveita a ficha histórica de 120 g para vender 100 g", () => {
    const atual = "Alface Americana 100g";
    const antiga = { nome: "Alface Americana 120g", unidadeVenda: "unidade", kgBrutoPorUnidade: "0.12" };
    expect(fichaCompativelUnica(atual, [antiga], [atual])).toBeUndefined();
  });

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
