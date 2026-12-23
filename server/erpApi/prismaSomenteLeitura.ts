import type { PrismaClient } from "../comercial/generated/prisma";

const OPERACOES_ESCRITA = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
  "$executeRaw",
  "$executeRawUnsafe",
  "executeRaw",
  "executeRawUnsafe",
]);

const SQL_ESCRITA = /^\s*(insert|update|delete|replace|alter|drop|create|truncate|rename|grant|revoke|lock|set)\b/i;

export class EscritaBloqueadaError extends Error {
  constructor(alvo: string) {
    super(`API somente leitura: escrita bloqueada (${alvo}).`);
    this.name = "EscritaBloqueadaError";
  }
}

export function operacaoEhEscrita(operation: string, args?: unknown): boolean {
  if (OPERACOES_ESCRITA.has(operation)) return true;
  if (operation === "$queryRawUnsafe" || operation === "queryRawUnsafe") {
    const sqlTexto = Array.isArray(args) ? args[0] : args;
    return typeof sqlTexto === "string" && SQL_ESCRITA.test(sqlTexto);
  }
  return false;
}

/** Cliente Prisma comercial que recusa qualquer escrita (uso exclusivo da API de leitura). */
export function prismaSomenteLeitura(base: PrismaClient): PrismaClient {
  return base.$extends({
    query: {
      $allOperations({ model, operation, args, query }) {
        if (operacaoEhEscrita(operation, args)) {
          throw new EscritaBloqueadaError(model ? `${model}.${operation}` : operation);
        }
        return query(args);
      },
    },
  }) as unknown as PrismaClient;
}
