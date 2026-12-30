import { describe, expect, it } from "vitest";
import { EMPTY_FAZENDA_DATA } from "./fazendaTransform";
import { montarGruposHoje, ymdManaus } from "./hojeProducao";
import type { FazendaData } from "./types";

function fazendaBase(): FazendaData {
  return {
    ...EMPTY_FAZENDA_DATA,
    torres: [
      {
        id: "t-1",
        nome: "Torre 1",
        fase: "vegetativa",
        numeroTorre: 1,
        caixaAguaId: "cx-1",
        ativa: true,
      },
    ],
    caixasAgua: [
      {
        id: "cx-1",
        nome: "Caixa Vegetativa 1",
        fase: "vegetativa",
        torreIds: ["t-1"],
        medicoes: [],
        aplicacoes: [],
      },
    ],
    manutencoes: [
      {
        id: "m-1",
        torreId: "t-1",
        tipo: "outro",
        descricao: "Vazamento no coletor",
        dataAbertura: "2026-12-20T12:00:00.000Z",
        prazo: "2026-12-24T12:00:00.000Z",
        status: "aberta",
        abertoPorNome: "Karla",
      },
    ],
    estoqueItens: [
      {
        id: 9,
        categoria: "nutrientes",
        nome: "Nitrato",
        quantidadeTotal: 1,
        unidadeTipo: "kg",
        usoPorEvento: 1,
        frequenciaDias: 7,
        prazoEntregaDias: 3,
        diasMargemCompra: 2,
        nivelMinimo: 2,
        precoUnitario: null,
        fornecedor: null,
        observacoes: null,
        consumoAplicadoAte: null,
        createdAt: null,
        updatedAt: null,
      },
    ],
  };
}

describe("hoje da produção", () => {
  it("agrupa caixas sem medição e mostra manutenção aberta com responsável e prazo", () => {
    const grupos = montarGruposHoje({
      data: fazendaBase(),
      planos: [],
      agora: new Date("2026-12-26T16:00:00-04:00"),
    });
    const medicao = grupos.find((g) => g.causa === "Medir EC e pH");
    expect(medicao?.itens).toHaveLength(1);
    expect(medicao?.itens[0]?.detalhe).toBe("Medir EC e pH");
    expect(medicao?.itens[0]?.href).toBe("/torre/t-1?acao=medir");
    const manut = grupos.find((g) => g.secao === "manutencao");
    expect(manut?.itens[0]?.detalhe).toContain("Karla");
    expect(manut?.causa).toBe("Manutenção aberta");
    expect(manut?.itens[0]?.detalhe).toContain("Aberta");
    const estoque = grupos.find((g) => g.secao === "estoque");
    expect(estoque?.itens[0]?.href).toBe("/estoque?item=9");
  });

  it("agrupa EC fora da faixa pela mesma causa", () => {
    const data = fazendaBase();
    data.caixasAgua[0]!.medicoes = [
      { id: "med-1", ec: 0.4, ph: 6, temperaturaAgua: 22, dataHora: "2026-12-26T12:00:00-04:00" },
    ];
    data.caixasAgua.push({
      id: "cx-2",
      nome: "Caixa Vegetativa 2",
      fase: "vegetativa",
      torreIds: ["t-2"],
      medicoes: [{ id: "med-2", ec: 0.5, ph: 6, temperaturaAgua: 22, dataHora: "2026-12-26T12:00:00-04:00" }],
      aplicacoes: [],
    });
    data.torres.push({
      id: "t-2",
      nome: "Torre 2",
      fase: "vegetativa",
      numeroTorre: 2,
      caixaAguaId: "cx-2",
      ativa: true,
    });
    const grupos = montarGruposHoje({
      data,
      planos: [],
      agora: new Date("2026-12-26T16:00:00-04:00"),
    });
    const ec = grupos.find((g) => g.causa === "EC abaixo da faixa");
    expect(ec?.itens).toHaveLength(2);
    expect(ec?.itens[0]?.detalhe).toBe("EC 0,4 · hoje");
  });

  it("usa EC e pH fora da faixa da medição de ontem", () => {
    const data = fazendaBase();
    data.caixasAgua[0]!.medicoes = [
      { id: "med-1", ec: 0.4, ph: 5.2, temperaturaAgua: 22, dataHora: "2026-12-25T12:00:00-04:00" },
    ];
    const grupos = montarGruposHoje({
      data,
      planos: [],
      agora: new Date("2026-12-26T16:00:00-04:00"),
    });
    expect(grupos.find((g) => g.causa === "EC abaixo da faixa")?.itens[0]?.detalhe).toBe("EC 0,4 · ontem");
    expect(grupos.find((g) => g.causa === "pH abaixo da faixa")?.itens[0]?.detalhe).toBe("pH 5,2 · ontem");
  });

  it("ignora EC e pH fora da faixa de medição anterior a ontem", () => {
    const data = fazendaBase();
    data.caixasAgua[0]!.medicoes = [
      { id: "med-1", ec: 0.4, ph: 5.2, temperaturaAgua: 22, dataHora: "2026-12-24T12:00:00-04:00" },
    ];
    const grupos = montarGruposHoje({
      data,
      planos: [],
      agora: new Date("2026-12-26T16:00:00-04:00"),
    });
    expect(grupos.find((g) => g.secao === "faixa")).toBeUndefined();
    expect(grupos.find((g) => g.causa === "Medir EC e pH")?.itens).toHaveLength(1);
  });

  it("cobra a medição diária de EC e pH quando a caixa ainda não foi medida hoje", () => {
    const data = fazendaBase();
    data.caixasAgua[0]!.medicoes = [
      { id: "med-1", ec: 1.2, ph: 6, temperaturaAgua: 22, dataHora: "2026-12-25T12:00:00-04:00" },
    ];
    const grupos = montarGruposHoje({
      data,
      planos: [],
      agora: new Date("2026-12-26T16:00:00-04:00"),
    });
    const medicao = grupos.find((g) => g.causa === "Medir EC e pH");
    expect(medicao?.itens).toHaveLength(1);
    expect(medicao?.itens[0]?.titulo).toBe("Caixa Vegetativa 1");
    expect(medicao?.itens[0]?.detalhe).toBe("Medir EC e pH");
    expect(JSON.stringify(grupos)).not.toMatch(/há \d+ dias|Última medição/);
  });

  it("não cobra medição de EC e pH quando a caixa já foi medida hoje", () => {
    const data = fazendaBase();
    data.caixasAgua[0]!.medicoes = [
      { id: "med-1", ec: 1.2, ph: 6, temperaturaAgua: 22, dataHora: "2026-12-26T12:00:00-04:00" },
    ];
    const grupos = montarGruposHoje({
      data,
      planos: [],
      agora: new Date("2026-12-26T16:00:00-04:00"),
    });
    expect(grupos.find((g) => g.causa === "Medir EC e pH")).toBeUndefined();
  });

  it("mostra o plantio do dia e deixa de fora germinação vencida, futura ou já iniciada", () => {
    const plano = (id: number, germ: string, status = "planejado") => ({
      id,
      variedadeNome: `Alface ${id}`,
      quantidadePlantas: 1345,
      status,
      dataInicioGerminacao: new Date(`${germ}T16:00:00.000Z`),
      dataTransplantioMudas: new Date("2027-01-05T16:00:00.000Z"),
      dataTransplantioVeg: new Date("2027-01-20T16:00:00.000Z"),
      dataTransplantioMat: new Date("2027-01-30T16:00:00.000Z"),
      dataColheitaPrevista: new Date("2027-02-10T16:00:00.000Z"),
    });
    const grupos = montarGruposHoje({
      data: fazendaBase(),
      planos: [
        plano(1, "2026-12-26"),
        plano(2, "2026-12-25"),
        plano(3, "2026-12-27"),
        plano(4, "2026-12-26", "em_germinacao"),
      ],
      agora: new Date("2026-12-26T16:00:00-04:00"),
    });
    const plantio = grupos.filter((g) => g.secao === "plantio");
    expect(plantio).toHaveLength(1);
    expect(plantio[0]?.itens).toEqual([
      {
        id: "plano-1",
        titulo: "Alface 1",
        detalhe: "Germinar 1.345 plantas",
        href: "/planejamento?plano=1",
      },
    ]);
  });

  it("usa o dia de Manaus", () => {
    expect(ymdManaus(new Date("2026-12-26T03:30:00.000Z"))).toBe("2026-12-25");
  });
});
