import { describe, expect, it } from "vitest";
import {
  MARGEM_AVULSO_PADRAO_PCT,
  canalDoPedido,
  clienteRecorrente,
  margemAvulsoPct,
  precoAvulsoSite,
  precoUnitarioVenda,
} from "./precoCanal";

describe("precoCanal", () => {
  it("avulso no site divide por 0,7 (margem 30%) por padrão", () => {
    expect(MARGEM_AVULSO_PADRAO_PCT).toBe(30);
    expect(precoAvulsoSite(7, null)).toBe(10);
    expect(precoAvulsoSite(10, null)).toBe(14.29);
    expect(precoUnitarioVenda({ canal: "site", precoBase: 7 })).toEqual({
      preco: 10,
      origem: "avulso_site",
    });
  });

  it("margem por produto sobrepõe o padrão (0 = sem margem, >=100 cai no padrão)", () => {
    expect(precoAvulsoSite(8, 20)).toBe(10);
    expect(precoAvulsoSite(10, 0)).toBe(10);
    expect(precoAvulsoSite("8.90", "30")).toBe(12.71);
    expect(margemAvulsoPct(100)).toBe(30);
  });

  it("sistema usa a tabela do Conta Azul", () => {
    expect(precoUnitarioVenda({ canal: "sistema", precoBase: 10, margemSite: 30 })).toEqual({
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

  it("pedido manual marcado como site usa o preço avulso do site", () => {
    expect(canalDoPedido({ marcadoPeloPortal: false })).toBe("sistema");
    expect(canalDoPedido({ marcadoPeloPortal: false, escolhido: "SITE" })).toBe("site");
    expect(canalDoPedido({ marcadoPeloPortal: true, escolhido: "SISTEMA" })).toBe("site");
    // edição sem escolha mantém o canal gravado; escolha explícita vence
    expect(canalDoPedido({ marcadoPeloPortal: false, gravado: "SITE" })).toBe("site");
    expect(canalDoPedido({ marcadoPeloPortal: false, escolhido: "SISTEMA", gravado: "SITE" })).toBe("sistema");
    const canal = canalDoPedido({ marcadoPeloPortal: false, escolhido: "SITE" });
    expect(precoUnitarioVenda({ canal, precoBase: 7 }).preco).toBe(10);
    expect(precoUnitarioVenda({ canal, precoBase: 7, recorrente: true }).preco).toBe(7);
  });

  it("recorrência vem do tipo de venda padrão ou de preços negociados", () => {
    expect(clienteRecorrente(null)).toBe(false);
    expect(clienteRecorrente({ tipoVendaPadrao: "AVULSO" })).toBe(false);
    expect(clienteRecorrente({ tipoVendaPadrao: "RECORRENTE_SEMANAL" })).toBe(true);
    expect(clienteRecorrente({ tipoVendaPadrao: "PLANO" })).toBe(true);
    expect(clienteRecorrente({ tipoVendaPadrao: null, temPrecosEspeciais: true })).toBe(true);
  });
});
