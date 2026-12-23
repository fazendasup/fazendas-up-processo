import { describe, expect, it } from "vitest";
import { alteracaoAfetaContaAzul, pedidoJaEnviadoAoContaAzul } from "./pedido-alterado-apos-envio";

const base = {
  itens: [
    { produtoId: "a", quantidade: 10, precoUnit: 5 },
    { produtoId: "b", quantidade: 2, precoUnit: 12.5 },
  ],
  freteCortesia: false,
};

describe("alteracaoAfetaContaAzul", () => {
  it("mesmos itens em outra ordem / linhas divididas não contam", () => {
    expect(
      alteracaoAfetaContaAzul({
        antes: base,
        depois: {
          itens: [
            { produtoId: "b", quantidade: "2", precoUnit: "12.50" },
            { produtoId: "a", quantidade: 4, precoUnit: 5 },
            { produtoId: "a", quantidade: 6, precoUnit: 5 },
          ],
          freteCortesia: false,
        },
      }),
    ).toBe(false);
  });

  it("quantidade, preço, item novo e frete contam", () => {
    const mudar = (depois: typeof base) => alteracaoAfetaContaAzul({ antes: base, depois });
    expect(mudar({ ...base, itens: [{ ...base.itens[0]!, quantidade: 11 }, base.itens[1]!] })).toBe(true);
    expect(mudar({ ...base, itens: [{ ...base.itens[0]!, precoUnit: 5.5 }, base.itens[1]!] })).toBe(true);
    expect(mudar({ ...base, itens: [...base.itens, { produtoId: "c", quantidade: 1, precoUnit: 1 }] })).toBe(true);
    expect(mudar({ ...base, freteCortesia: true })).toBe(true);
  });
});

describe("pedidoJaEnviadoAoContaAzul", () => {
  it("só venda/orçamento enviados", () => {
    expect(pedidoJaEnviadoAoContaAzul("ENVIADO_VENDA")).toBe(true);
    expect(pedidoJaEnviadoAoContaAzul("ENVIADO_ORCAMENTO")).toBe(true);
    expect(pedidoJaEnviadoAoContaAzul("NAO_ENVIADO")).toBe(false);
    expect(pedidoJaEnviadoAoContaAzul("ERRO")).toBe(false);
  });
});
