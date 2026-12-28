import { describe, expect, it } from "vitest";
import { montarExportacaoTabelaClientes, textoTabelaClientes } from "./tabelaValoresClientes";

describe("montarExportacaoTabelaClientes", () => {
  const agora = new Date("2026-12-28T16:00:00.000Z");

  it("leva só o nome do item e o valor final atualizado", () => {
    const exportacao = montarExportacaoTabelaClientes([
      { item: "Alface Americana 100g", centavos: 861 },
      { item: "Batata Portuguesa 500g", centavos: 812 },
    ], agora);

    expect(exportacao.headers).toEqual(["Item", "Valor"]);
    expect(exportacao.rows).toEqual([
      ["Alface Americana 100g", "R$ 8,61"],
      ["Batata Portuguesa 500g", "R$ 8,12"],
    ]);
    expect(exportacao.filename).toBe("fazendas-up-tabela-valores-2026-12-28.pdf");
    expect(exportacao.omitidas).toBe(0);
  });

  it("não inclui margem, custo nem percentual no arquivo", () => {
    const exportacao = montarExportacaoTabelaClientes([
      { item: "Cenoura 200g", centavos: 484 },
    ], agora);
    const texto = JSON.stringify(exportacao) + textoTabelaClientes(exportacao);
    expect(texto).not.toMatch(/margem/i);
    expect(texto).not.toMatch(/%/);
    expect(texto).not.toMatch(/custo/i);
    expect(textoTabelaClientes(exportacao)).toBe("Item\tValor\nCenoura 200g\tR$ 4,84");
  });

  it("omite itens sem valor final", () => {
    const exportacao = montarExportacaoTabelaClientes([
      { item: "Alface", centavos: 759 },
      { item: "Sem preço", centavos: null },
      { item: "   ", centavos: 100 },
    ], agora);
    expect(exportacao.rows).toEqual([["Alface", "R$ 7,59"]]);
    expect(exportacao.omitidas).toBe(2);
  });
});
