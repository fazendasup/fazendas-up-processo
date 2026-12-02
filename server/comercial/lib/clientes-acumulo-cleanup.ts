import type { PrismaClient } from "../generated/prisma/index.js";

type PrismaAcumuloCleanup = Pick<PrismaClient, "regraComercialCliente">;

/**
 * Antes desligava `acumulaPedidos` fora de uma allowlist por nome.
 * Agora a flag da regra é soberana — qualquer cliente pode acumular se marcado.
 * Mantido como no-op idempotente para não quebrar callers (conciliação / scripts).
 */
export async function desligarAcumuloForaAllowlist(
  _prisma: PrismaAcumuloCleanup,
): Promise<{ desligadas: number; mantidas: number }> {
  return { desligadas: 0, mantidas: 0 };
}

/** Flag efetiva = o que está na regra (sem filtro por nome). */
export function acumulaPedidosEfetivo(
  acumulaPedidos: boolean | null | undefined,
  _nomeCliente?: string | null | undefined,
): boolean {
  return Boolean(acumulaPedidos);
}
