import { dataMuitoDistante, hojeYmdManaus } from "./plantioLista";

/** Data longe do calendário atual (ex.: ano trocado) só segue se a pessoa confirmar. */
export function confirmarDataDistante(ymd: string): boolean {
  if (!dataMuitoDistante(ymd, hojeYmdManaus())) return true;
  const br = ymd.split("-").reverse().join("/");
  return window.confirm(`A data ${br} está longe do calendário atual. Confirma que o ano está certo?`);
}

/** Confirmação curta antes de gravar, com projeto e local visíveis. */
export function confirmarContextoGravacao(input: {
  projeto: string;
  local: string;
  acao: string;
}): boolean {
  return window.confirm(`${input.acao}\n\nProjeto: ${input.projeto}\nLocal: ${input.local}\n\nConfirma este registro?`);
}

/**
 * Exclusão administrativa: mostra o que some e só segue se a pessoa digitar a frase.
 * Não existe fluxo de aprovação separado; produção não chega nesta confirmação.
 */
export function confirmarExclusaoForte(input: {
  tipo: string;
  nome: string;
  data?: string | null;
  consequencia: string;
  frase: string;
}): boolean {
  const data = input.data?.trim() ? input.data : "sem data";
  const typed = window.prompt(
    `Excluir ${input.tipo}: ${input.nome}\nData: ${data}\n${input.consequencia}\n\nDigite ${input.frase} para confirmar.`,
  );
  return typed === input.frase;
}
