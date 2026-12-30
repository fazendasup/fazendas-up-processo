import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  aplicacoesCaixa,
  caixasAgua,
  cicloRecorrenteEventos,
  cicloRecorrenteProtocolos,
  type CicloRecorrenteEvento,
  type CicloRecorrenteProtocolo,
  type InsertAplicacaoCaixa,
} from "../drizzle/schema";
import {
  ANCORA_INICIAL_CICLO_RECORRENTE,
  NOME_PRODUTO,
} from "../shared/cicloRecorrente14d";
import {
  NOME_CAIXA_MATURACAO_PRINCIPAL,
  SLUG_CAIXA_MATURACAO_PRINCIPAL,
} from "../shared/maturacaoCaixaPrincipal";
import { getDb } from "./db";

export const NOME_CICLO_RECORRENTE = "Ciclo recorrente · 14 dias";

export async function ensureCicloRecorrenteTables(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS \`ciclo_recorrente_protocolos\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`projetoId\` int NOT NULL,
  \`caixaAguaId\` int NOT NULL,
  \`nome\` varchar(128) NOT NULL,
  \`ancoraData\` varchar(10) NOT NULL,
  \`volumeLitros\` int NULL,
  \`ativo\` boolean NOT NULL DEFAULT true,
  \`uvEstado\` varchar(16) NOT NULL DEFAULT 'ligado',
  \`uvOffInicio\` timestamp NULL,
  \`uvPodeLigarEm\` timestamp NULL,
  \`uvReligadoEm\` timestamp NULL,
  \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_ciclo_recorrente_projeto_caixa\` (\`projetoId\`, \`caixaAguaId\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`ciclo_recorrente_eventos\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`protocoloId\` int NOT NULL,
  \`projetoId\` int NOT NULL,
  \`tipo\` varchar(32) NOT NULL,
  \`produto\` varchar(32) NULL,
  \`produtoNome\` varchar(128) NULL,
  \`dose\` varchar(64) NULL,
  \`volumeLitros\` int NULL,
  \`phAntes\` float NULL,
  \`phFinal\` float NULL,
  \`phConfirmadoEm\` timestamp NULL,
  \`dataHora\` timestamp NOT NULL,
  \`diaCiclo\` int NULL,
  \`cicloInicio\` varchar(10) NULL,
  \`uvOffInicio\` timestamp NULL,
  \`uvPodeLigarEm\` timestamp NULL,
  \`uvReligadoEm\` timestamp NULL,
  \`operadorId\` int NULL,
  \`operadorNome\` varchar(128) NULL,
  \`observacoes\` text NULL,
  \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  KEY \`idx_ciclo_recorrente_eventos_protocolo\` (\`protocoloId\`, \`dataHora\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  ];
  for (const stmt of stmts) {
    try {
      await db.execute(sql.raw(stmt));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/already exists|ER_TABLE_EXISTS/i.test(msg)) {
        console.error("[Database] ensureCicloRecorrenteTables:", err);
        return;
      }
    }
  }
  try {
    await seedCicloRecorrente();
  } catch (err) {
    console.error("[Database] seedCicloRecorrente:", err);
  }
}

/** Cria o protocolo (âncora 23/12/2026) na caixa principal de cada fazenda que ainda não tem. */
async function seedCicloRecorrente(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const principais = await db
    .select({ id: caixasAgua.id, projetoId: caixasAgua.projetoId })
    .from(caixasAgua)
    .where(
      sql`${caixasAgua.slug} = ${SLUG_CAIXA_MATURACAO_PRINCIPAL} OR ${caixasAgua.nome} = ${NOME_CAIXA_MATURACAO_PRINCIPAL}`,
    );
  if (principais.length === 0) return;
  const existentes = await db
    .select({ projetoId: cicloRecorrenteProtocolos.projetoId })
    .from(cicloRecorrenteProtocolos);
  const comProtocolo = new Set(existentes.map((p) => p.projetoId));
  for (const caixa of principais) {
    if (comProtocolo.has(caixa.projetoId)) continue;
    comProtocolo.add(caixa.projetoId);
    await criarProtocolo({
      projetoId: caixa.projetoId,
      caixaAguaId: caixa.id,
      ancoraData: ANCORA_INICIAL_CICLO_RECORRENTE,
      operador: null,
    });
  }
}

export async function criarProtocolo(input: {
  projetoId: number;
  caixaAguaId: number;
  ancoraData: string;
  operador: { id: number; nome: string | null } | null;
}): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(cicloRecorrenteProtocolos).values({
    projetoId: input.projetoId,
    caixaAguaId: input.caixaAguaId,
    nome: NOME_CICLO_RECORRENTE,
    ancoraData: input.ancoraData,
  });
  const id = Number(result[0].insertId);
  await registrarEvento({
    protocoloId: id,
    projetoId: input.projetoId,
    tipo: "protocolo_ativado",
    dataHora: new Date(),
    observacoes: `Âncora ${input.ancoraData} = dia 0 (Infinito). Ciclos avulsos de Infinito, Cercobin e Thyper deixam de agendar as caixas deste circuito.`,
    operadorId: input.operador?.id ?? null,
    operadorNome: input.operador?.nome ?? "Sistema",
  });
  return id;
}

export async function getProtocoloDoProjeto(projetoId: number): Promise<CicloRecorrenteProtocolo | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(cicloRecorrenteProtocolos)
    .where(eq(cicloRecorrenteProtocolos.projetoId, projetoId))
    .orderBy(desc(cicloRecorrenteProtocolos.ativo), asc(cicloRecorrenteProtocolos.id))
    .limit(1);
  return rows[0] ?? null;
}

export async function getProtocolo(projetoId: number, id: number): Promise<CicloRecorrenteProtocolo | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(cicloRecorrenteProtocolos)
    .where(and(eq(cicloRecorrenteProtocolos.id, id), eq(cicloRecorrenteProtocolos.projetoId, projetoId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function atualizarProtocolo(
  id: number,
  dados: Partial<
    Pick<
      CicloRecorrenteProtocolo,
      "ancoraData" | "volumeLitros" | "ativo" | "uvEstado" | "uvOffInicio" | "uvPodeLigarEm" | "uvReligadoEm"
    >
  >,
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(cicloRecorrenteProtocolos).set(dados).where(eq(cicloRecorrenteProtocolos.id, id));
}

export type NovoEventoCiclo = Omit<typeof cicloRecorrenteEventos.$inferInsert, "id" | "createdAt">;

export async function registrarEvento(evento: NovoEventoCiclo): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(cicloRecorrenteEventos).values(evento);
  return Number(result[0].insertId);
}

/** Linha do histórico da caixa (`aplicacoes_caixa`) equivalente a uma aplicação do ciclo. */
export function aplicacaoCaixaDoEvento(evento: NovoEventoCiclo, caixaAguaId: number): InsertAplicacaoCaixa {
  return {
    projetoId: evento.projetoId,
    caixaAguaId,
    tipo: "Solução",
    produto: evento.produtoNome ?? nomeProduto(evento.produto) ?? "Produto do ciclo",
    quantidade: evento.dose?.trim() || "conforme ciclo",
    dataHora: evento.dataHora,
    executadoPorId: evento.operadorId ?? null,
    executadoPorNome: evento.operadorNome ?? null,
  };
}

/**
 * Grava a aplicação no ciclo, o estado do UV e o histórico da caixa principal.
 * Tudo ou nada: sem isso, a aplicação ficaria no ciclo e fora do histórico da caixa.
 */
export async function registrarAplicacaoDoCiclo(input: {
  evento: NovoEventoCiclo;
  caixaAguaId: number;
  uv: Partial<Pick<CicloRecorrenteProtocolo, "uvEstado" | "uvOffInicio" | "uvPodeLigarEm" | "uvReligadoEm">> | null;
}): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx) => {
    const result = await tx.insert(cicloRecorrenteEventos).values(input.evento);
    await tx.insert(aplicacoesCaixa).values(aplicacaoCaixaDoEvento(input.evento, input.caixaAguaId));
    if (input.uv) {
      await tx
        .update(cicloRecorrenteProtocolos)
        .set(input.uv)
        .where(eq(cicloRecorrenteProtocolos.id, input.evento.protocoloId));
    }
    return Number(result[0].insertId);
  });
}

export async function atualizarEvento(id: number, dados: Partial<NovoEventoCiclo>): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(cicloRecorrenteEventos).set(dados).where(eq(cicloRecorrenteEventos.id, id));
}

export async function listarEventos(protocoloId: number, limite = 200): Promise<CicloRecorrenteEvento[]> {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(cicloRecorrenteEventos)
    .where(eq(cicloRecorrenteEventos.protocoloId, protocoloId))
    .orderBy(desc(cicloRecorrenteEventos.dataHora), desc(cicloRecorrenteEventos.id))
    .limit(limite);
}

/** Principal + satélites conectadas (vasos comunicantes) de um protocolo. */
export async function caixasDoCircuito(projetoId: number, caixaPrincipalId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: caixasAgua.id,
      nome: caixasAgua.nome,
      volumeLitros: caixasAgua.volumeLitros,
      circuito: caixasAgua.circuito,
      caixaPrincipalId: caixasAgua.caixaPrincipalId,
    })
    .from(caixasAgua)
    .where(
      and(
        eq(caixasAgua.projetoId, projetoId),
        sql`(${caixasAgua.id} = ${caixaPrincipalId} OR (${caixasAgua.caixaPrincipalId} = ${caixaPrincipalId} AND ${caixasAgua.circuito} = 'conectado'))`,
      ),
    );
}

/**
 * Caixas cobertas por um ciclo recorrente ativo, por fazenda.
 * Os ciclos avulsos de Infinito/Cercobin/Thyper não podem agendá-las de novo.
 */
export async function caixasCobertasPorCicloRecorrente(): Promise<Map<number, Set<number>>> {
  const cobertas = new Map<number, Set<number>>();
  const db = await getDb();
  if (!db) return cobertas;
  let ativos: { projetoId: number; caixaAguaId: number }[] = [];
  try {
    ativos = await db
      .select({ projetoId: cicloRecorrenteProtocolos.projetoId, caixaAguaId: cicloRecorrenteProtocolos.caixaAguaId })
      .from(cicloRecorrenteProtocolos)
      .where(eq(cicloRecorrenteProtocolos.ativo, true));
  } catch {
    return cobertas;
  }
  if (ativos.length === 0) return cobertas;
  const principais = ativos.map((p) => p.caixaAguaId);
  const satelites = await db
    .select({ id: caixasAgua.id, projetoId: caixasAgua.projetoId, caixaPrincipalId: caixasAgua.caixaPrincipalId })
    .from(caixasAgua)
    .where(and(inArray(caixasAgua.caixaPrincipalId, principais), eq(caixasAgua.circuito, "conectado")));
  for (const p of ativos) {
    const set = cobertas.get(p.projetoId) ?? new Set<number>();
    set.add(p.caixaAguaId);
    for (const s of satelites) {
      if (s.projetoId === p.projetoId && s.caixaPrincipalId === p.caixaAguaId) set.add(s.id);
    }
    cobertas.set(p.projetoId, set);
  }
  return cobertas;
}

export function nomeProduto(produto: string | null | undefined): string | null {
  if (!produto) return null;
  return (NOME_PRODUTO as Record<string, string>)[produto] ?? produto;
}
