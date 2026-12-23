import { addBusinessDays } from "../../portal/portalCalendario";

/**
 * A baixa no Conta Azul às vezes é feita 1 dia útil depois do pagamento. Por isso um título
 * só vira inadimplência depois de 2 dias úteis além do vencimento.
 */
export const CARENCIA_INADIMPLENCIA_DIAS_UTEIS = 2;

/** Último dia ainda dentro da carência (vencimento + 2 dias úteis; fim de semana e feriado não contam). */
export function ultimoDiaDaCarenciaYmd(dataVencimento: string): string {
  return addBusinessDays(dataVencimento.slice(0, 10), CARENCIA_INADIMPLENCIA_DIAS_UTEIS);
}

/**
 * `hoje` (YYYY-MM-DD) já passou da carência do título?
 * Sem vencimento não há como contar a carência: vale o status de atraso do Conta Azul.
 */
export function passouCarenciaInadimplencia(
  dataVencimento: string | null | undefined,
  hoje: string,
): boolean {
  if (!dataVencimento) return true;
  return hoje > ultimoDiaDaCarenciaYmd(dataVencimento);
}

/** Dias corridos de atraso (0 se ainda não venceu). */
export function diasCorridosDeAtraso(dataVencimento: string, hoje: string): number {
  const a = Date.parse(`${dataVencimento.slice(0, 10)}T12:00:00Z`);
  const b = Date.parse(`${hoje}T12:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
