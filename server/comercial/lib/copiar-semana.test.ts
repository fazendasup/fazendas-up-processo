import { describe, expect, it } from "vitest";
import {
  chaveDestinoCopia,
  dataDestinoFallbackSemanaAnterior,
  dataNaSemanaPorDowCopia,
  fonteCopiaSemanal,
  mensagemCopiaSemanal,
} from "./copiar-semana";

describe("fonteCopiaSemanal", () => {
  it("usa o padrão quando o cliente tem dias com itens", () => {
    expect(fonteCopiaSemanal(2)).toBe("padrao");
  });

  it("cai na semana anterior quando ainda não há padrão", () => {
    expect(fonteCopiaSemanal(0)).toBe("semana_anterior");
  });
});

describe("dataDestinoFallbackSemanaAnterior", () => {
  const segunda = new Date(2026, 11, 28, 0, 0, 0, 0); // 28/12/2026 é segunda

  it("mapeia o 1º e o 2º pedido para os dias da regra", () => {
    const primeiro = dataDestinoFallbackSemanaAnterior({
      semanaDestinoInicio: segunda,
      dataOrigem: new Date(2026, 11, 22, 12, 0, 0, 0),
      diasRegra: [1, 4],
      indicePedidoCliente: 0,
    });
    const segundo = dataDestinoFallbackSemanaAnterior({
      semanaDestinoInicio: segunda,
      dataOrigem: new Date(2026, 11, 25, 12, 0, 0, 0),
      diasRegra: [1, 4],
      indicePedidoCliente: 1,
    });
    expect(primeiro.getDay()).toBe(1);
    expect(primeiro.getDate()).toBe(28);
    expect(segundo.getDay()).toBe(4);
    expect(segundo.getDate()).toBe(31);
  });

  it("sem dias na regra, avança 7 dias no mesmo dia da semana", () => {
    const destino = dataDestinoFallbackSemanaAnterior({
      semanaDestinoInicio: segunda,
      dataOrigem: new Date(2026, 11, 23, 8, 0, 0, 0),
      diasRegra: [],
      indicePedidoCliente: 0,
    });
    expect(destino.getDate()).toBe(30);
    expect(destino.getDay()).toBe(3);
  });
});

describe("chaveDestinoCopia", () => {
  it("usa a data local, sem deslocar o dia pelo UTC", () => {
    const localMidnight = new Date(2026, 11, 28, 0, 0, 0, 0);
    expect(chaveDestinoCopia("cli-1", localMidnight)).toBe("cli-1:2026-12-28");
  });
});

describe("dataNaSemanaPorDowCopia", () => {
  it("coloca domingo no fim da semana operacional", () => {
    const segunda = new Date(2026, 11, 28, 0, 0, 0, 0);
    const domingo = dataNaSemanaPorDowCopia(segunda, 0);
    expect(domingo.getDate()).toBe(3);
    expect(domingo.getMonth()).toBe(0);
  });
});

describe("mensagemCopiaSemanal", () => {
  it("explica quando nada foi copiado por falta de padrão e de origem", () => {
    const msg = mensagemCopiaSemanal({
      criados: 0,
      copiadosDoPadrao: 0,
      copiadosDaSemanaAnterior: 0,
      ignorados: 0,
      semPadrao: 115,
      semOrigem: 115,
      falhasEspaco: 0,
    });
    expect(msg).toMatch(/Nenhum pedido novo/);
    expect(msg).toMatch(/115 cliente/);
  });

  it("informa a origem mista quando o fallback entra", () => {
    const msg = mensagemCopiaSemanal({
      criados: 10,
      copiadosDoPadrao: 2,
      copiadosDaSemanaAnterior: 8,
      ignorados: 1,
      semPadrao: 8,
      semOrigem: 0,
      falhasEspaco: 0,
    });
    expect(msg).toMatch(/padrão da regra/);
    expect(msg).toMatch(/semana anterior/);
  });
});
