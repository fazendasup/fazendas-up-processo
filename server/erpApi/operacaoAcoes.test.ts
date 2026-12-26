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
    for (const pagina of ["Dashboard", "Ciclos", "Testes", "Correção EC/pH", "Plantio", "Perdas processamento", "Automação", "Manutenção", "Estoque"]) {
      expect(paginas.has(pagina)).toBe(true);
    }
    expect(ACOES_OPERACAO.some((a) => a.procedimento.startsWith("torres.") && a.tipo === "mutation")).toBe(false);
    expect(acaoOperacao("ciclos.aplicarNaCaixa")?.tipo).toBe("mutation");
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
  });
});
