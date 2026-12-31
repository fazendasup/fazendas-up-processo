import { describe, expect, it } from "vitest";
import {
  extrairPesoLiquidoKgContaAzul,
  mapPessoaApiItem,
  mapProdutoContaAzulItem,
  pessoaContaAzulEstaAtiva,
} from "./mappers";

describe("mapProdutoContaAzulItem", () => {
  it("aceita PRODUTO, VARIACAO_PRODUTO, KIT_PRODUTO e outros tipos com id+nome", () => {
    const base = { id: "ca-1", nome: "Mix Clássico 500g", codigo: "MIXCL4" };
    expect(mapProdutoContaAzulItem({ ...base, tipo: "PRODUTO" })?.id).toBe("ca-1");
    expect(mapProdutoContaAzulItem({ ...base, tipo: "KIT_PRODUTO" })?.codigo).toBe(
      "MIXCL4",
    );
    expect(mapProdutoContaAzulItem({ ...base, tipo: "SERVICO" })?.nome).toBe(
      "Mix Clássico 500g",
    );
  });

  it("prioriza peso_bruto em pesos_dimensoes", () => {
    const mapped = mapProdutoContaAzulItem({
      id: "ca-peso",
      nome: "Alface Americana",
      tipo: "PRODUTO",
      pesos_dimensoes: { peso_bruto: 0.1, peso_liquido: 0.08 },
    });
    expect(mapped?.pesoLiquidoKg).toBe(0.1);
    expect(extrairPesoLiquidoKgContaAzul({ peso_bruto: 0.24 })).toBe(0.24);
    expect(
      extrairPesoLiquidoKgContaAzul({
        pesos_dimensoes: { peso_liquido: 0.15 },
      }),
    ).toBe(0.15);
  });

  it("lê sku quando codigo ausente", () => {
    expect(
      mapProdutoContaAzulItem({
        id: "ca-3",
        nome: "Mix",
        sku: "MIXCL4",
        tipo: "PRODUTO",
      })?.codigo,
    ).toBe("MIXCL4");
  });

  it("default status ATIVO quando a API omite o campo", () => {
    expect(
      mapProdutoContaAzulItem({
        id: "ca-2",
        nome: "Mix Clássico 500g",
        tipo: "PRODUTO",
      })?.status,
    ).toBe("ATIVO");
  });

  it("aceita id numérico (coerce para string)", () => {
    expect(
      mapProdutoContaAzulItem({
        id: 12345,
        nome: "Mix Clássico 500g",
        tipo: "PRODUTO",
      })?.id,
    ).toBe("12345");
  });

  it("exige id e nome", () => {
    expect(mapProdutoContaAzulItem({ id: "x", nome: "" })).toBeNull();
    expect(mapProdutoContaAzulItem({ nome: "Só nome" })).toBeNull();
  });
});

describe("pessoaContaAzulEstaAtiva", () => {
  it("trata ausente/true como ativo e false como inativo", () => {
    expect(pessoaContaAzulEstaAtiva({})).toBe(true);
    expect(pessoaContaAzulEstaAtiva({ ativo: true })).toBe(true);
    expect(pessoaContaAzulEstaAtiva({ ativo: false })).toBe(false);
  });
});

describe("mapPessoaApiItem endereço", () => {
  it("monta o endereço da listagem com com_endereco", () => {
    const mapped = mapPessoaApiItem({
      id: "cli-1",
      nome: "Cliente teste",
      endereco: {
        logradouro: "Rua das Flores",
        numero: "100",
        bairro: "Centro",
        cidade: "Manaus",
        estado: "AM",
        cep: "69000000",
      },
    });
    expect(mapped.endereco).toBe("Rua das Flores, 100, Centro, Manaus, AM, 69000000");
  });

  it("lê enderecos do detalhe da pessoa", () => {
    const mapped = mapPessoaApiItem({
      id: "cli-2",
      nome: "Cliente detalhe",
      enderecos: [
        {
          logradouro: "Av. Brasil",
          numero: "50",
          cidade: "Manaus",
          uf: "AM",
        },
      ],
    });
    expect(mapped.endereco).toBe("Av. Brasil, 50, Manaus, AM");
  });
});
