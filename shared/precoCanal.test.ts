import { describe, expect, it } from "vitest";
import {
  ACRESCIMO_AVULSO_PADRAO_PCT,
  clienteRecorrente,
  precoAvulsoSite,
  precoUnitarioVenda,
} from "./precoCanal";

describe("precoCanal", () => {
  it("avulso no site paga tabela + 30% por padrão", () => {
    expect(ACRESCIMO_AVULSO_PADRAO_PCT).toBe(30);
    expect(precoAvulsoSite(10, null)).toBe(13);
    expect(precoUnitarioVenda({ canal: "site", precoBase: 10 })).toEqual({
      preco: 13,
      origem: "avulso_site",
    });
  });

  it("acréscimo por produto sobrepõe o padrão (0 = sem acréscimo)", () => {
    expect(precoAvulsoSite(10, 20)).toBe(12);
    expect(precoAvulsoSite(10, 0)).toBe(10);
    expect(precoAvulsoSite("8.90", "30")).toBe(11.57);
  });

  it("sistema usa a tabela do Conta Azul", () => {
    expect(precoUnitarioVenda({ canal: "sistema", precoBase: 10, acrescimoAvulsoOverride: 30 })).toEqual({
      preco: 10,
      origem: "conta_azul",
    });
  });

  it("cliente recorrente no site paga a tabela", () => {
    expect(precoUnitarioVenda({ canal: "site", precoBase: 10, recorrente: true }).preco).toBe(10);
  });

  it("preço especial vence em qualquer canal", () => {
    expect(precoUnitarioVenda({ canal: "site", precoBase: 10, precoEspecial: 9 })).toEqual({
      preco: 9,
      origem: "especial",
    });
    expect(precoUnitarioVenda({ canal: "sistema", precoBase: 10, precoEspecial: "8.5" }).preco).toBe(8.5);
  });

  it("sem preço no Conta Azul não inventa valor", () => {
    expect(precoUnitarioVenda({ canal: "site", precoBase: null }).preco).toBeNull();
    expect(precoUnitarioVenda({ canal: "sistema", precoBase: 0 }).preco).toBeNull();
  });

  it("recorrência vem do tipo de venda padrão ou de preços negociados", () => {
    expect(clienteRecorrente(null)).toBe(false);
    expect(clienteRecorrente({ tipoVendaPadrao: "AVULSO" })).toBe(false);
    expect(clienteRecorrente({ tipoVendaPadrao: "RECORRENTE_SEMANAL" })).toBe(true);
    expect(clienteRecorrente({ tipoVendaPadrao: "PLANO" })).toBe(true);
    expect(clienteRecorrente({ tipoVendaPadrao: null, temPrecosEspeciais: true })).toBe(true);
  });
});
