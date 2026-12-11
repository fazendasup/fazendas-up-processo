/**
 * Maturação — modelo de vasos comunicantes.
 *
 * UMA caixa principal (4500 L) alimenta todas as torres de maturação.
 * Cada torre tem uma caixa satélite (500 L) que fica `conectado` ao circuito
 * da principal. Quando um novo ciclo entra, a satélite é `isolado` para
 * aplicação individual (Infinito/Cercobin) e depois religada manualmente.
 *
 * Medição EC/pH quando `conectado` → grava na principal.
 * Aplicação química quando `conectado` → principal.
 * Aplicação quando `isolado` → satélite.
 */

export const SLUG_CAIXA_MATURACAO_PRINCIPAL = "ca-maturacao-principal";
export const NOME_CAIXA_MATURACAO_PRINCIPAL = "Caixa Maturação Principal";
export const VOLUME_CAIXA_MATURACAO_PRINCIPAL_L = 4500;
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

/** Escala doses do protocolo ×9 (500 → 4500). */
export function escalarDoseProtocolo(dose500: string, fator = 9): string {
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
