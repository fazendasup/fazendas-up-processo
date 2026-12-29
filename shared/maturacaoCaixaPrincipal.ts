/**
 * Maturação — modelo de vasos comunicantes.
 *
 * UMA caixa principal (3000 L) alimenta todas as torres de maturação.
 * Cada par de torres tem uma caixa satélite (500 L) que fica `conectado` ao circuito
 * da principal. Quando um novo ciclo entra, a satélite é `isolado` para
 * aplicação individual (Infinito/Cercobin) e depois religada manualmente.
 *
 * Medição EC/pH quando `conectado` → grava na principal.
 * Aplicação química quando `conectado` → principal.
 * Aplicação quando `isolado` → satélite.
 */

export const SLUG_CAIXA_MATURACAO_PRINCIPAL = "ca-maturacao-principal";
export const NOME_CAIXA_MATURACAO_PRINCIPAL = "Caixa Maturação Principal";
export const VOLUME_CAIXA_MATURACAO_PRINCIPAL_L = 3000;
export const VOLUME_CAIXA_MATURACAO_ISOLADA_L = 500;

export type CircuitoCaixa = "normal" | "conectado" | "isolado";

/**
 * Resolve qual caixa recebe a operação de química (medição EC/pH, aplicação de
 * nutriente/corretor). Se a satélite está `conectado`, redireciona para a principal.
 */
export function caixaIdParaQuimica(caixa: {
  id: number;
  circuito?: string | null;
  caixaPrincipalId?: number | null;
}): number {
  if ((caixa.circuito ?? "normal") === "conectado" && caixa.caixaPrincipalId != null) {
    return caixa.caixaPrincipalId;
  }
  return caixa.id;
}

/**
 * Mesma lógica para o front-end (ids como string/slug).
 */
export function caixaSlugParaQuimica(caixa: {
  id: string;
  circuito?: string | null;
  caixaPrincipalId?: string | null;
}): string {
  if ((caixa.circuito ?? "normal") === "conectado" && caixa.caixaPrincipalId != null) {
    return caixa.caixaPrincipalId;
  }
  return caixa.id;
}

/** Verifica se a caixa é uma satélite de maturação (tem principal). */
export function isSateliteMaturacao(caixa: {
  caixaPrincipalId?: number | string | null;
}): boolean {
  return caixa.caixaPrincipalId != null;
}

export type CaixaCircuitoRef = {
  id: string;
  nome: string;
  fase?: string;
  circuito?: string | null;
  caixaPrincipalId?: string | null;
};

/** Caixa que recebe medição e aplicação: a principal, se a satélite estiver conectada. */
export function caixaEfetivaDoCircuito<T extends CaixaCircuitoRef>(caixa: T, todas: T[]): T {
  const id = caixaSlugParaQuimica(caixa);
  return todas.find((c) => c.id === id) ?? caixa;
}

/** Principal conectada e as satélites ainda ligadas a ela. Caixa isolada fica sozinha. */
export function idsDoCircuitoOperacional(caixaEfetivaId: string, todas: CaixaCircuitoRef[]): string[] {
  const ids = new Set<string>([caixaEfetivaId]);
  for (const caixa of todas) {
    if (caixa.circuito === "conectado" && caixa.caixaPrincipalId === caixaEfetivaId) {
      ids.add(caixa.id);
    }
  }
  return Array.from(ids);
}

/**
 * Na programação, satélites conectadas viram uma única caixa principal.
 * Satélite isolada continua como caixa própria.
 */
export function agruparCaixasMaturacaoParaProgramacao<T extends CaixaCircuitoRef>(
  itens: { caixa: T; torres: { nome: string }[] }[],
  todas: T[],
  torresDaCaixa: (caixaId: string) => { nome: string }[],
): { caixa: T; torres: { nome: string }[] }[] {
  const saida: { caixa: T; torres: { nome: string }[] }[] = [];
  const principais = new Set<string>();

  for (const item of itens) {
    const efetiva = caixaEfetivaDoCircuito(item.caixa, todas);
    if (efetiva.id === item.caixa.id) {
      saida.push(item);
      continue;
    }
    if (principais.has(efetiva.id)) continue;
    principais.add(efetiva.id);
    const ids = idsDoCircuitoOperacional(efetiva.id, todas);
    const torres = ids.flatMap((id) => torresDaCaixa(id));
    const vistos = new Set<string>();
    saida.push({
      caixa: efetiva,
      torres: torres.filter((t) => {
        if (vistos.has(t.nome)) return false;
        vistos.add(t.nome);
        return true;
      }),
    });
  }
  return saida;
}

/** Escala doses do protocolo ×6 (500 → 3000). */
export function escalarDoseProtocolo(dose500: string, fator = 6): string {
  const match = dose500.match(/^([\d,.]+)\s*(.*)$/);
  if (!match) return dose500;
  const valor = parseFloat(match[1].replace(",", "."));
  if (!Number.isFinite(valor)) return dose500;
  const unidade = match[2].trim();
  const escalado = valor * fator;
  const fmt = escalado % 1 === 0
    ? String(escalado)
    : escalado.toFixed(1).replace(".", ",");
  return `${fmt} ${unidade}`.trim();
}
