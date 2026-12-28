import { describe, expect, it } from "vitest";
import { linhasSelecionadasParaExportacao, montarExportacaoTabelaClientes, nomeItemExportacaoCliente, textoTabelaClientes } from "./tabelaValoresClientes";

describe("montarExportacaoTabelaClientes", () => {
  const agora = new Date("2026-12-28T16:00:00.000Z");

  it("leva só o nome do item e o valor final atualizado", () => {
    const exportacao = montarExportacaoTabelaClientes([
      { item: "Alface Americana 100g", centavos: 861 },
      { item: "Batata Portuguesa 500g", centavos: 812 },
    ], agora);

    expect(exportacao.headers).toEqual(["Item", "Valor"]);
    expect(exportacao.rows).toEqual([
      ["Alface Americana", "R$ 8,61"],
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

  it("tira o 100g das alfaces e mantém o peso dos outros itens", () => {
    expect(nomeItemExportacaoCliente("Alface Americana 100g")).toBe("Alface Americana");
    expect(nomeItemExportacaoCliente("Alface Crespa Verde 100g")).toBe("Alface Crespa Verde");
    expect(nomeItemExportacaoCliente("Mix Alfaces Desfolhados 100g")).toBe("Mix Alfaces Desfolhados");
    expect(nomeItemExportacaoCliente("MIx de Alfaces com Rúcula 100g")).toBe("MIx de Alfaces com Rúcula");
    expect(nomeItemExportacaoCliente("Alface Excentric - Frisee")).toBe("Alface Excentric - Frisee");
    expect(nomeItemExportacaoCliente("Batata Portuguesa 500g")).toBe("Batata Portuguesa 500g");
    expect(nomeItemExportacaoCliente("Cenoura 200g")).toBe("Cenoura 200g");
  });

  it("exporta só os itens selecionados", () => {
    const linhas = [
      { id: 1, item: "Alface Americana 100g", centavos: 861 },
      { id: 2, item: "Batata Portuguesa 500g", centavos: 812 },
      { id: 3, item: "Mix exclusivo", centavos: 1500 },
    ];
    expect(linhasSelecionadasParaExportacao(linhas, [1, 3]).map((l) => l.item)).toEqual([
      "Alface Americana 100g",
      "Mix exclusivo",
    ]);
    expect(linhasSelecionadasParaExportacao(linhas, [])).toEqual([]);
  });
});
