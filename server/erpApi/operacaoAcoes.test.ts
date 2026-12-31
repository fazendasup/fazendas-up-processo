import { describe, expect, it } from "vitest";
import {
  ACOES_OPERACAO,
  ConfirmacaoObrigatoria,
  FRASE_EXCLUIR_PLANOS,
  acaoOperacao,
  exigirConfirmacao,
  reviverDatas,
} from "./operacaoAcoes";
import { validarAcoesOperacao } from "./operacaoRoutes";

describe("API de operação", () => {
  it("só aponta para procedimentos existentes do tipo declarado", () => {
    expect(() => validarAcoesOperacao()).not.toThrow();
  });

  it("cobre as páginas pedidas e não inclui exclusão de torres", () => {
    const paginas = new Set(ACOES_OPERACAO.map((a) => a.pagina));
    for (const pagina of ["Dashboard", "Ciclos", "Testes", "Correção EC/pH", "Plantio", "Perdas processamento", "Automação", "Manutenção", "Estoque", "Terceiros"]) {
      expect(paginas.has(pagina)).toBe(true);
    }
    expect(ACOES_OPERACAO.some((a) => a.procedimento.startsWith("torres.") && a.tipo === "mutation")).toBe(false);
    expect(acaoOperacao("ciclos.aplicarNaCaixa")?.tipo).toBe("mutation");
    expect(acaoOperacao("terceiros.registros")?.procedimento).toBe("terceiros.listRegistros");
    expect(acaoOperacao("terceiros.fechamento")?.procedimento).toBe("terceiros.fechamento");
    expect(acaoOperacao("terceiros.identificar")).toBeUndefined();
    expect(acaoOperacao("terceiros.salvarRegistro")).toBeUndefined();
  });

  it("converte datas ISO sem alterar textos comuns", () => {
    const saida = reviverDatas({
      dataHora: "2026-11-10T08:30:00-04:00",
      dataVencimento: "2026-11-10",
      titulo: "2026-11-10",
      updates: [{ dataColheita: "2026-11-12" }],
    }) as { dataHora: Date; dataVencimento: Date; titulo: string; updates: { dataColheita: Date }[] };
    expect(saida.dataHora).toBeInstanceOf(Date);
    expect(saida.dataVencimento.toISOString()).toBe("2026-11-10T16:00:00.000Z");
    expect(saida.titulo).toBe("2026-11-10");
    expect(saida.updates[0]?.dataColheita).toBeInstanceOf(Date);
  });

  it("mantém datas civis de terceiros como texto", () => {
    const saida = reviverDatas({
      inicio: "2026-12-28",
      fim: "2026-12-31",
      dataServico: "2026-12-30",
      vigenciaInicio: "2026-12-01",
      horaEntrada: "07:00",
      horaSaida: "16:00",
    }) as {
      inicio: string;
      fim: string;
      dataServico: string;
      vigenciaInicio: string;
      horaEntrada: string;
      horaSaida: string;
    };
    expect(saida.inicio).toBe("2026-12-28");
    expect(saida.fim).toBe("2026-12-31");
    expect(saida.dataServico).toBe("2026-12-30");
    expect(saida.vigenciaInicio).toBe("2026-12-01");
    expect(saida.horaEntrada).toBe("07:00");
    expect(saida.horaSaida).toBe("16:00");
  });

  it("exige confirmação para exclusões", () => {
    const excluir = acaoOperacao("tarefas.excluir")!;
    expect(() => exigirConfirmacao(excluir, {})).toThrow(ConfirmacaoObrigatoria);
    expect(() => exigirConfirmacao(excluir, { confirmar: true })).not.toThrow();
    const todos = acaoOperacao("plantio.excluirTodos")!;
    expect(() => exigirConfirmacao(todos, { confirmar: true })).toThrow(/APAGAR TODOS OS PLANOS/);
    expect(() => exigirConfirmacao(todos, { confirmacao: FRASE_EXCLUIR_PLANOS })).not.toThrow();
    const ciclo = acaoOperacao("ciclos.excluir")!;
    expect(() => exigirConfirmacao(ciclo, { confirmar: true })).toThrow(/EXCLUIR CICLO/);
    expect(() => exigirConfirmacao(ciclo, { confirmacao: "EXCLUIR CICLO" })).not.toThrow();
    const plano = acaoOperacao("plantio.excluir")!;
    expect(() => exigirConfirmacao(plano, { confirmar: true })).toThrow(/EXCLUIR PLANO/);
    expect(() => exigirConfirmacao(plano, { confirmacao: "EXCLUIR PLANO" })).not.toThrow();
    const excluirDia = acaoOperacao("terceiros.excluirRegistro")!;
    expect(() => exigirConfirmacao(excluirDia, {})).toThrow(ConfirmacaoObrigatoria);
    expect(() => exigirConfirmacao(excluirDia, { confirmar: true })).not.toThrow();
    const marcar = acaoOperacao("terceiros.marcarPago")!;
    expect(() => exigirConfirmacao(marcar, {})).not.toThrow();
  });
});
