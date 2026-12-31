import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  terceirosAcordos,
  terceirosAjustes,
  terceirosDiasSemExpediente,
  terceirosPeriodosPagos,
  terceirosPrestadores,
  terceirosRegistros,
  type InsertTerceiroAjuste,
  type InsertTerceiroPrestador,
  type InsertTerceiroRegistro,
  type TerceiroAcordoRow,
  type TerceiroAjusteRow,
  type TerceiroDiaSemExpedienteRow,
  type TerceiroPrestadorRow,
  type TerceiroRegistroRow,
} from "../drizzle/schema";
import {
  acordoVigenteEm,
  normalizarModeloPagamento,
  type ModeloPagamentoTerceiros,
} from "@shared/terceirosAcordo";
import { getDb } from "./db";
import {
  horarioNaRegraAlmocoEmpresa,
  normalizarCpf,
} from "@shared/terceirosPagamento";

export async function ensureTerceirosTables(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`terceiros_prestadores\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`cpf\` varchar(11) NOT NULL,
  \`nomeCompleto\` varchar(255) NOT NULL,
  \`acessoToken\` varchar(64) NOT NULL,
  \`ativo\` boolean NOT NULL DEFAULT true,
  \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_terceiros_prestadores_cpf\` (\`cpf\`),
  UNIQUE KEY \`uq_terceiros_prestadores_token\` (\`acessoToken\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/already exists|ER_TABLE_EXISTS/i.test(msg)) {
      console.error("[Database] ensureTerceirosTables prestadores:", err);
    }
  }
  try {
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`terceiros_registros\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`prestadorId\` int NOT NULL,
  \`dataServico\` varchar(10) NOT NULL,
  \`horaEntrada\` varchar(5) NOT NULL,
  \`horaSaida\` varchar(5) NOT NULL,
  \`pagoAt\` timestamp NULL,
  \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_terceiros_registros_prest_dia\` (\`prestadorId\`,\`dataServico\`),
  KEY \`idx_terceiros_registros_data\` (\`dataServico\`),
  KEY \`idx_terceiros_registros_prest\` (\`prestadorId\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/already exists|ER_TABLE_EXISTS/i.test(msg)) {
      console.error("[Database] ensureTerceirosTables registros:", err);
    }
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_registros\` ADD COLUMN \`pagoAt\` timestamp NULL`,
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_prestadores\` ADD COLUMN \`diariaBase\` decimal(10, 2) NULL`,
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_prestadores\` ADD COLUMN \`observacao\` text NULL`,
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_registros\` ADD COLUMN \`almocouNaEmpresaOverride\` boolean NULL`,
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_registros\` ADD COLUMN \`descontaDescansoOverride\` boolean NULL`,
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_prestadores\` ADD COLUMN \`pausaMinutos\` int NOT NULL DEFAULT 60`,
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_registros\` ADD COLUMN \`minutosDescansoOverride\` int NULL`,
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(
      sql.raw(
        `ALTER TABLE \`terceiros_prestadores\` DROP COLUMN \`descontaAlmoco\``,
      ),
    );
  } catch {
    // coluna já removida
  }
  try {
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`terceiros_ajustes\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`registroId\` int NOT NULL,
  \`prestadorId\` int NOT NULL,
  \`tipo\` varchar(32) NOT NULL,
  \`descricao\` text NOT NULL,
  \`detalheJson\` text NULL,
  \`adminUserId\` int NULL,
  \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  KEY \`idx_terceiros_ajustes_registro\` (\`registroId\`),
  KEY \`idx_terceiros_ajustes_prestador\` (\`prestadorId\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/already exists|ER_TABLE_EXISTS/i.test(msg)) {
      console.error("[Database] ensureTerceirosTables ajustes:", err);
    }
  }
  // Acordo do Reinaldo Bentes Mendonça (diária R$ 116 + almoço R$ 25 no turno diurno).
  // Só preenche se ainda não houver diária/observação (não sobrescreve edição manual).
  try {
    await db.execute(
      sql.raw(
        `UPDATE \`terceiros_prestadores\` SET \`diariaBase\` = COALESCE(\`diariaBase\`, 116.00), \`observacao\` = COALESCE(NULLIF(TRIM(\`observacao\`), ''), 'Diária R$ 116 (8h de trabalho). Almoço R$ 25 descontado porque trabalha de dia.') WHERE \`cpf\` = '77046609268'`,
      ),
    );
  } catch (err) {
    console.error("[Database] seed diária Reinaldo:", err);
  }
  try {
    await db.execute(
      sql.raw(
        "ALTER TABLE `terceiros_prestadores` ADD COLUMN `modeloPagamento` varchar(32) NOT NULL DEFAULT 'regra_atual'",
      ),
    );
  } catch {
    // coluna já existe
  }
  try {
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`terceiros_acordos\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`prestadorId\` int NOT NULL,
  \`valorMensal\` decimal(10, 2) NOT NULL,
  \`vigenciaInicio\` varchar(10) NOT NULL,
  \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_terceiros_acordos_prest_vigencia\` (\`prestadorId\`, \`vigenciaInicio\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`terceiros_dias_sem_expediente\` (
  \`data\` varchar(10) NOT NULL,
  \`motivo\` varchar(255) NOT NULL,
  \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`data\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`terceiros_periodos_pagos\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`prestadorId\` int NOT NULL,
  \`periodoInicio\` varchar(10) NOT NULL,
  \`periodoFim\` varchar(10) NOT NULL,
  \`pagoAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_terceiros_periodos_pagos\` (\`prestadorId\`, \`periodoInicio\`, \`periodoFim\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
  } catch (err) {
    console.error("[Database] ensureTerceirosTables acordo:", err);
  }
  try {
    await db.execute(
      sql.raw(
        "INSERT IGNORE INTO `terceiros_dias_sem_expediente` (`data`, `motivo`) VALUES ('2026-12-25', 'Natal')",
      ),
    );
    const acordosIniciais: Array<{ nome: string; valor: string }> = [
      { nome: "ana beatriz lima", valor: "2000.00" },
      { nome: "natalie de figueiredo pereira", valor: "2000.00" },
      { nome: "vanessa das chagas jacauna", valor: "2000.00" },
      { nome: "thalita da costa silva", valor: "2000.00" },
      { nome: "mirtene dos santos rocha lins", valor: "2500.00" },
    ];
    const prestadores = await db
      .select({
        id: terceirosPrestadores.id,
        nomeCompleto: terceirosPrestadores.nomeCompleto,
      })
      .from(terceirosPrestadores);
    for (const item of acordosIniciais) {
      const prestador = prestadores.find(
        p => p.nomeCompleto.trim().toLowerCase() === item.nome,
      );
      if (!prestador) continue;
      const existentes = await db
        .select({ id: terceirosAcordos.id })
        .from(terceirosAcordos)
        .where(eq(terceirosAcordos.prestadorId, prestador.id))
        .limit(1);
      if (existentes[0]) continue;
      await db.insert(terceirosAcordos).values({
        prestadorId: prestador.id,
        valorMensal: item.valor,
        vigenciaInicio: "2026-12-01",
      });
      await db
        .update(terceirosPrestadores)
        .set({ modeloPagamento: "acordo_mensal" })
        .where(eq(terceirosPrestadores.id, prestador.id));
    }
  } catch (err) {
    console.error("[Database] seed acordo mensal terceiros:", err);
  }
}

function novoToken(): string {
  return randomBytes(24).toString("hex");
}

export async function identificarPrestador(input: {
  cpf: string;
  nomeCompleto: string;
}): Promise<TerceiroPrestadorRow> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const cpf = normalizarCpf(input.cpf);
  const nomeCompleto = input.nomeCompleto.trim().replace(/\s+/g, " ");
  if (!nomeCompleto) throw new Error("Nome completo obrigatório.");

  const existing = await db
    .select()
    .from(terceirosPrestadores)
    .where(eq(terceirosPrestadores.cpf, cpf))
    .limit(1);

  const token = novoToken();

  if (existing[0]) {
    if (!existing[0].ativo) {
      throw new Error("Cadastro desativado. Contate a administração.");
    }
    await db
      .update(terceirosPrestadores)
      .set({
        nomeCompleto,
        acessoToken: token,
      })
      .where(eq(terceirosPrestadores.id, existing[0].id));
    const row = await db
      .select()
      .from(terceirosPrestadores)
      .where(eq(terceirosPrestadores.id, existing[0].id))
      .limit(1);
    return row[0]!;
  }

  const payload: InsertTerceiroPrestador = {
    cpf,
    nomeCompleto,
    acessoToken: token,
    ativo: true,
  };
  await db.insert(terceirosPrestadores).values(payload);
  const row = await db
    .select()
    .from(terceirosPrestadores)
    .where(eq(terceirosPrestadores.cpf, cpf))
    .limit(1);
  return row[0]!;
}

export async function getPrestadorById(
  id: number,
): Promise<TerceiroPrestadorRow | null> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(terceirosPrestadores)
    .where(eq(terceirosPrestadores.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function getPrestadorByToken(
  token: string,
): Promise<TerceiroPrestadorRow | null> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return null;
  const t = token.trim();
  if (!t) return null;
  const rows = await db
    .select()
    .from(terceirosPrestadores)
    .where(
      and(
        eq(terceirosPrestadores.acessoToken, t),
        eq(terceirosPrestadores.ativo, true),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function listRegistrosPrestador(
  prestadorId: number,
): Promise<TerceiroRegistroRow[]> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(terceirosRegistros)
    .where(eq(terceirosRegistros.prestadorId, prestadorId))
    .orderBy(desc(terceirosRegistros.dataServico));
}

export async function upsertRegistroPrestador(input: {
  prestadorId: number;
  dataServico: string;
  horaEntrada: string;
  horaSaida: string;
}): Promise<TerceiroRegistroRow> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const dataServico = input.dataServico.trim();
  const horaEntrada = input.horaEntrada.trim().slice(0, 5);
  const horaSaida = input.horaSaida.trim().slice(0, 5);

  const existing = await db
    .select()
    .from(terceirosRegistros)
    .where(
      and(
        eq(terceirosRegistros.prestadorId, input.prestadorId),
        eq(terceirosRegistros.dataServico, dataServico),
      ),
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(terceirosRegistros)
      .set({ horaEntrada, horaSaida })
      .where(eq(terceirosRegistros.id, existing[0].id));
    const row = await db
      .select()
      .from(terceirosRegistros)
      .where(eq(terceirosRegistros.id, existing[0].id))
      .limit(1);
    return row[0]!;
  }

  const payload: InsertTerceiroRegistro = {
    prestadorId: input.prestadorId,
    dataServico,
    horaEntrada,
    horaSaida,
  };
  await db.insert(terceirosRegistros).values(payload);
  const row = await db
    .select()
    .from(terceirosRegistros)
    .where(
      and(
        eq(terceirosRegistros.prestadorId, input.prestadorId),
        eq(terceirosRegistros.dataServico, dataServico),
      ),
    )
    .limit(1);
  return row[0]!;
}

function overrideAlmocoAtual(
  raw: boolean | number | null | undefined,
): boolean | null {
  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0) return false;
  return null;
}

/**
 * O prestador informa refeição fora da empresa.
 * Só vale quando o horário cai na regra das 11h–13h e o dia ainda está em aberto.
 * true grava override false (mantém os R$ 25). false volta ao automático,
 * sem apagar um “almoçou na empresa” definido pela administração.
 */
export async function declararRefeicaoForaPrestador(input: {
  prestadorId: number;
  registroId: number;
  refeicaoForaDaEmpresa: boolean;
}): Promise<{ registro: TerceiroRegistroRow; mudou: boolean }> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const cur = await db
    .select()
    .from(terceirosRegistros)
    .where(
      and(
        eq(terceirosRegistros.id, input.registroId),
        eq(terceirosRegistros.prestadorId, input.prestadorId),
      ),
    )
    .limit(1);
  const before = cur[0];
  if (!before) throw new Error("Registro não encontrado.");
  if (before.pagoAt != null) {
    throw new Error("Dia já pago não pode ser alterado. Contate a administração.");
  }
  if (!horarioNaRegraAlmocoEmpresa(before.horaEntrada, before.horaSaida)) {
    throw new Error("Este horário não entra na regra de almoço.");
  }

  const prev = overrideAlmocoAtual(before.almocouNaEmpresaOverride);
  if (!input.refeicaoForaDaEmpresa && prev === true) {
    return { registro: before, mudou: false };
  }
  const next = input.refeicaoForaDaEmpresa ? false : null;
  if (next === prev) return { registro: before, mudou: false };

  await db
    .update(terceirosRegistros)
    .set({ almocouNaEmpresaOverride: next })
    .where(eq(terceirosRegistros.id, before.id));
  await db.insert(terceirosAjustes).values({
    registroId: before.id,
    prestadorId: before.prestadorId,
    tipo: "alimentacao",
    descricao: input.refeicaoForaDaEmpresa
      ? "Registrou refeição fora da empresa."
      : "Removeu o registro de refeição fora da empresa. O desconto volta a seguir o horário.",
    detalheJson: JSON.stringify({ antes: prev, depois: next }),
    adminUserId: null,
  });

  const row = await db
    .select()
    .from(terceirosRegistros)
    .where(eq(terceirosRegistros.id, before.id))
    .limit(1);
  if (!row[0]) throw new Error("Registro não encontrado.");
  return { registro: row[0], mudou: true };
}

export async function deleteRegistroPrestador(
  prestadorId: number,
  registroId: number,
): Promise<void> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .delete(terceirosAjustes)
    .where(
      and(
        eq(terceirosAjustes.registroId, registroId),
        eq(terceirosAjustes.prestadorId, prestadorId),
      ),
    );
  await db
    .delete(terceirosRegistros)
    .where(
      and(
        eq(terceirosRegistros.id, registroId),
        eq(terceirosRegistros.prestadorId, prestadorId),
      ),
    );
}

export async function listPrestadoresAdmin(): Promise<TerceiroPrestadorRow[]> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(terceirosPrestadores)
    .where(eq(terceirosPrestadores.ativo, true))
    .orderBy(asc(terceirosPrestadores.nomeCompleto));
}

export async function listRegistrosAdmin(opts: {
  inicioIso: string;
  fimIso: string;
  prestadorId?: number | null;
}): Promise<
  Array<
    TerceiroRegistroRow & {
      cpf: string;
      nomeCompleto: string;
      diariaBase: string | null;
      pausaMinutos: number;
      observacao: string | null;
      modeloPagamento: string;
    }
  >
> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];

  const conds = [
    gte(terceirosRegistros.dataServico, opts.inicioIso),
    lte(terceirosRegistros.dataServico, opts.fimIso),
  ];
  if (opts.prestadorId != null) {
    conds.push(eq(terceirosRegistros.prestadorId, opts.prestadorId));
  }

  const rows = await db
    .select({
      id: terceirosRegistros.id,
      prestadorId: terceirosRegistros.prestadorId,
      dataServico: terceirosRegistros.dataServico,
      horaEntrada: terceirosRegistros.horaEntrada,
      horaSaida: terceirosRegistros.horaSaida,
      almocouNaEmpresaOverride: terceirosRegistros.almocouNaEmpresaOverride,
      descontaDescansoOverride: terceirosRegistros.descontaDescansoOverride,
      minutosDescansoOverride: terceirosRegistros.minutosDescansoOverride,
      pagoAt: terceirosRegistros.pagoAt,
      createdAt: terceirosRegistros.createdAt,
      updatedAt: terceirosRegistros.updatedAt,
      cpf: terceirosPrestadores.cpf,
      nomeCompleto: terceirosPrestadores.nomeCompleto,
      diariaBase: terceirosPrestadores.diariaBase,
      pausaMinutos: terceirosPrestadores.pausaMinutos,
      observacao: terceirosPrestadores.observacao,
      modeloPagamento: terceirosPrestadores.modeloPagamento,
    })
    .from(terceirosRegistros)
    .innerJoin(
      terceirosPrestadores,
      eq(terceirosRegistros.prestadorId, terceirosPrestadores.id),
    )
    .where(and(...conds))
    .orderBy(
      desc(terceirosRegistros.dataServico),
      asc(terceirosPrestadores.nomeCompleto),
    );

  return rows;
}

export async function updatePrestadorAdmin(input: {
  id: number;
  diariaBase?: number | null;
  observacao?: string | null;
  pausaMinutos?: number | null;
}): Promise<TerceiroPrestadorRow> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const patch: Partial<InsertTerceiroPrestador> = {};
  if (input.diariaBase !== undefined) {
    patch.diariaBase =
      input.diariaBase == null || !Number.isFinite(input.diariaBase)
        ? null
        : String(Math.round(input.diariaBase * 100) / 100);
  }
  if (input.observacao !== undefined) {
    const t = input.observacao?.trim() ?? "";
    patch.observacao = t.length ? t : null;
  }
  if (input.pausaMinutos !== undefined) {
    patch.pausaMinutos =
      input.pausaMinutos === 30 || input.pausaMinutos === 60
        ? input.pausaMinutos
        : 60;
  }
  if (Object.keys(patch).length === 0) {
    const cur = await db
      .select()
      .from(terceirosPrestadores)
      .where(eq(terceirosPrestadores.id, input.id))
      .limit(1);
    if (!cur[0]) throw new Error("Prestador não encontrado.");
    return cur[0];
  }

  await db
    .update(terceirosPrestadores)
    .set(patch)
    .where(eq(terceirosPrestadores.id, input.id));
  const row = await db
    .select()
    .from(terceirosPrestadores)
    .where(eq(terceirosPrestadores.id, input.id))
    .limit(1);
  if (!row[0]) throw new Error("Prestador não encontrado.");
  return row[0];
}

export async function softDeletePrestador(id: number): Promise<void> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(terceirosPrestadores)
    .set({ ativo: false, acessoToken: novoToken() })
    .where(eq(terceirosPrestadores.id, id));
}

export async function deleteRegistroAdmin(id: number): Promise<void> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(terceirosAjustes).where(eq(terceirosAjustes.registroId, id));
  await db.delete(terceirosRegistros).where(eq(terceirosRegistros.id, id));
}

function rotuloAlimentacao(v: boolean | null | undefined): string {
  if (v === true) return "almoço na empresa neste dia (sem R$ 25)";
  if (v === false) return "não almoçou na empresa (mantém os R$ 25 a partir de 6h)";
  return "automático pelo horário de 11h–13h";
}

function rotuloDescanso(v: boolean | null | undefined): string {
  if (v === false) return "não descontar pausa neste dia";
  if (v === true) return "descontar 1h de pausa neste dia";
  return "pausa padrão do prestador";
}

function rotuloMinutosDescanso(v: number | null | undefined): string {
  if (v === 0) return "não descontar pausa neste dia";
  if (v === 30) return "descontar 30 min de pausa neste dia";
  if (v === 60) return "descontar 1h de pausa neste dia";
  return "pausa padrão do prestador";
}

/** Admin ajusta horário e/ou regra de alimentação; grava histórico para o PJ. */
export async function ajustarRegistroAdmin(input: {
  id: number;
  horaEntrada?: string;
  horaSaida?: string;
  /** undefined = não alterar; null = automático; true/false = override */
  almocouNaEmpresaOverride?: boolean | null;
  /** undefined = não alterar; null = automático; true/false = override (legado) */
  descontaDescansoOverride?: boolean | null;
  /** undefined = não alterar; null = padrão; 0 | 30 | 60 = forçar */
  minutosDescansoOverride?: number | null;
  adminUserId?: number | null;
}): Promise<{
  registro: TerceiroRegistroRow;
  ajustes: TerceiroAjusteRow[];
}> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const cur = await db
    .select()
    .from(terceirosRegistros)
    .where(eq(terceirosRegistros.id, input.id))
    .limit(1);
  if (!cur[0]) throw new Error("Registro não encontrado.");
  const before = cur[0];

  const horaEntrada =
    input.horaEntrada != null
      ? input.horaEntrada.trim().slice(0, 5)
      : before.horaEntrada;
  const horaSaida =
    input.horaSaida != null
      ? input.horaSaida.trim().slice(0, 5)
      : before.horaSaida;

  const patch: Partial<InsertTerceiroRegistro> = {};
  const novosAjustes: InsertTerceiroAjuste[] = [];

  const horarioMudou =
    horaEntrada !== before.horaEntrada || horaSaida !== before.horaSaida;
  if (horarioMudou) {
    patch.horaEntrada = horaEntrada;
    patch.horaSaida = horaSaida;
    novosAjustes.push({
      registroId: before.id,
      prestadorId: before.prestadorId,
      tipo: "horario",
      descricao: `Horário ajustado de ${before.horaEntrada}–${before.horaSaida} para ${horaEntrada}–${horaSaida}.`,
      detalheJson: JSON.stringify({
        antes: {
          horaEntrada: before.horaEntrada,
          horaSaida: before.horaSaida,
        },
        depois: { horaEntrada, horaSaida },
      }),
      adminUserId: input.adminUserId ?? null,
    });
  }

  if (input.almocouNaEmpresaOverride !== undefined) {
    const next = input.almocouNaEmpresaOverride;
    const prev = before.almocouNaEmpresaOverride ?? null;
    const same =
      (next == null && prev == null) ||
      (next === true && prev === true) ||
      (next === false && prev === false);
    if (!same) {
      patch.almocouNaEmpresaOverride = next;
      novosAjustes.push({
        registroId: before.id,
        prestadorId: before.prestadorId,
        tipo: "alimentacao",
        descricao: `Almoço ajustado: de ${rotuloAlimentacao(prev)} para ${rotuloAlimentacao(next)}.`,
        detalheJson: JSON.stringify({
          antes: prev,
          depois: next,
        }),
        adminUserId: input.adminUserId ?? null,
      });
    }
  }

  if (input.minutosDescansoOverride !== undefined) {
    const next =
      input.minutosDescansoOverride === 0 ||
      input.minutosDescansoOverride === 30 ||
      input.minutosDescansoOverride === 60
        ? input.minutosDescansoOverride
        : null;
    const prev = before.minutosDescansoOverride ?? null;
    if (next !== prev) {
      patch.minutosDescansoOverride = next;
      // Mantém boolean legado alinhado para leituras antigas.
      patch.descontaDescansoOverride =
        next === 0 ? false : next == null ? null : true;
      novosAjustes.push({
        registroId: before.id,
        prestadorId: before.prestadorId,
        tipo: "descanso",
        descricao: `Pausa ajustada: de ${rotuloMinutosDescanso(prev)} para ${rotuloMinutosDescanso(next)}.`,
        detalheJson: JSON.stringify({
          antes: prev,
          depois: next,
        }),
        adminUserId: input.adminUserId ?? null,
      });
    }
  } else if (input.descontaDescansoOverride !== undefined) {
    const next = input.descontaDescansoOverride;
    const prev = before.descontaDescansoOverride ?? null;
    const same =
      (next == null && prev == null) ||
      (next === true && prev === true) ||
      (next === false && prev === false);
    if (!same) {
      patch.descontaDescansoOverride = next;
      patch.minutosDescansoOverride =
        next === false ? 0 : next === true ? 60 : null;
      novosAjustes.push({
        registroId: before.id,
        prestadorId: before.prestadorId,
        tipo: "descanso",
        descricao: `Descanso ajustado: de ${rotuloDescanso(prev)} para ${rotuloDescanso(next)}.`,
        detalheJson: JSON.stringify({
          antes: prev,
          depois: next,
        }),
        adminUserId: input.adminUserId ?? null,
      });
    }
  }

  if (Object.keys(patch).length === 0) {
    const ajustesExistentes = await listAjustesPorRegistroIds([before.id]);
    return { registro: before, ajustes: ajustesExistentes };
  }

  await db
    .update(terceirosRegistros)
    .set(patch)
    .where(eq(terceirosRegistros.id, before.id));

  if (novosAjustes.length > 0) {
    await db.insert(terceirosAjustes).values(novosAjustes);
  }

  const row = await db
    .select()
    .from(terceirosRegistros)
    .where(eq(terceirosRegistros.id, before.id))
    .limit(1);
  if (!row[0]) throw new Error("Registro não encontrado.");
  const ajustes = await listAjustesPorRegistroIds([before.id]);
  return { registro: row[0], ajustes };
}

export async function listAjustesPorPrestador(
  prestadorId: number,
): Promise<TerceiroAjusteRow[]> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(terceirosAjustes)
    .where(eq(terceirosAjustes.prestadorId, prestadorId))
    .orderBy(desc(terceirosAjustes.createdAt), desc(terceirosAjustes.id));
}

export async function listAjustesPorRegistroIds(
  registroIds: number[],
): Promise<TerceiroAjusteRow[]> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db || registroIds.length === 0) return [];
  return db
    .select()
    .from(terceirosAjustes)
    .where(inArray(terceirosAjustes.registroId, registroIds))
    .orderBy(desc(terceirosAjustes.createdAt), desc(terceirosAjustes.id));
}

export async function setRegistroPago(
  id: number,
  pago: boolean,
): Promise<TerceiroRegistroRow> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(terceirosRegistros)
    .set({ pagoAt: pago ? new Date() : null })
    .where(eq(terceirosRegistros.id, id));
  const row = await db
    .select()
    .from(terceirosRegistros)
    .where(eq(terceirosRegistros.id, id))
    .limit(1);
  if (!row[0]) throw new Error("Registro não encontrado.");
  return row[0];
}

export async function listAcordosPrestador(prestadorId: number): Promise<TerceiroAcordoRow[]> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(terceirosAcordos)
    .where(eq(terceirosAcordos.prestadorId, prestadorId))
    .orderBy(asc(terceirosAcordos.vigenciaInicio));
}

export async function listAcordosTodos(): Promise<TerceiroAcordoRow[]> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];
  return db.select().from(terceirosAcordos).orderBy(asc(terceirosAcordos.vigenciaInicio));
}

export async function salvarAcordoPrestador(input: {
  prestadorId: number;
  valorMensal: number;
  vigenciaInicio: string;
  modeloPagamento?: ModeloPagamentoTerceiros;
}): Promise<TerceiroAcordoRow> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  if (!Number.isFinite(input.valorMensal) || input.valorMensal <= 0) {
    throw new Error("Valor mensal inválido.");
  }
  const valor = String(Math.round(input.valorMensal * 100) / 100);
  const existente = await db
    .select()
    .from(terceirosAcordos)
    .where(
      and(
        eq(terceirosAcordos.prestadorId, input.prestadorId),
        eq(terceirosAcordos.vigenciaInicio, input.vigenciaInicio),
      ),
    )
    .limit(1);
  if (existente[0]) {
    await db
      .update(terceirosAcordos)
      .set({ valorMensal: valor })
      .where(eq(terceirosAcordos.id, existente[0].id));
  } else {
    await db.insert(terceirosAcordos).values({
      prestadorId: input.prestadorId,
      valorMensal: valor,
      vigenciaInicio: input.vigenciaInicio,
    });
  }
  if (input.modeloPagamento) {
    await db
      .update(terceirosPrestadores)
      .set({ modeloPagamento: normalizarModeloPagamento(input.modeloPagamento) })
      .where(eq(terceirosPrestadores.id, input.prestadorId));
  }
  const row = await db
    .select()
    .from(terceirosAcordos)
    .where(
      and(
        eq(terceirosAcordos.prestadorId, input.prestadorId),
        eq(terceirosAcordos.vigenciaInicio, input.vigenciaInicio),
      ),
    )
    .limit(1);
  if (!row[0]) throw new Error("Acordo não gravado.");
  return row[0];
}

export async function salvarModeloPagamento(
  prestadorId: number,
  modelo: ModeloPagamentoTerceiros,
): Promise<void> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(terceirosPrestadores)
    .set({ modeloPagamento: normalizarModeloPagamento(modelo) })
    .where(eq(terceirosPrestadores.id, prestadorId));
}

export async function listDiasSemExpediente(
  inicioIso?: string,
  fimIso?: string,
): Promise<TerceiroDiaSemExpedienteRow[]> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];
  const conds = [];
  if (inicioIso) conds.push(gte(terceirosDiasSemExpediente.data, inicioIso));
  if (fimIso) conds.push(lte(terceirosDiasSemExpediente.data, fimIso));
  return db
    .select()
    .from(terceirosDiasSemExpediente)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(terceirosDiasSemExpediente.data));
}

export async function salvarDiaSemExpediente(data: string, motivo: string): Promise<void> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const texto = motivo.trim() || "Sem expediente";
  await db
    .insert(terceirosDiasSemExpediente)
    .values({ data, motivo: texto })
    .onDuplicateKeyUpdate({ set: { motivo: texto } });
}

export async function removerDiaSemExpediente(data: string): Promise<void> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(terceirosDiasSemExpediente).where(eq(terceirosDiasSemExpediente.data, data));
}

export async function listPeriodosPagos(
  inicioIso: string,
  fimIso: string,
): Promise<Array<{ prestadorId: number; periodoInicio: string; periodoFim: string; pagoAt: Date }>> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      prestadorId: terceirosPeriodosPagos.prestadorId,
      periodoInicio: terceirosPeriodosPagos.periodoInicio,
      periodoFim: terceirosPeriodosPagos.periodoFim,
      pagoAt: terceirosPeriodosPagos.pagoAt,
    })
    .from(terceirosPeriodosPagos)
    .where(
      and(
        eq(terceirosPeriodosPagos.periodoInicio, inicioIso),
        eq(terceirosPeriodosPagos.periodoFim, fimIso),
      ),
    );
}

export async function marcarPeriodoPago(input: {
  prestadorId: number;
  periodoInicio: string;
  periodoFim: string;
  pago: boolean;
}): Promise<void> {
  await ensureTerceirosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  if (!input.pago) {
    await db
      .delete(terceirosPeriodosPagos)
      .where(
        and(
          eq(terceirosPeriodosPagos.prestadorId, input.prestadorId),
          eq(terceirosPeriodosPagos.periodoInicio, input.periodoInicio),
          eq(terceirosPeriodosPagos.periodoFim, input.periodoFim),
        ),
      );
    return;
  }
  await db
    .insert(terceirosPeriodosPagos)
    .values({
      prestadorId: input.prestadorId,
      periodoInicio: input.periodoInicio,
      periodoFim: input.periodoFim,
    })
    .onDuplicateKeyUpdate({ set: { pagoAt: new Date() } });
}

export function valorMensalVigente(
  acordos: Array<{ vigenciaInicio: string; valorMensal: string | number }>,
  dataIso: string,
): number | null {
  const parsed = acordos.map(a => ({
    vigenciaInicio: a.vigenciaInicio,
    valorMensal: Number(a.valorMensal),
  }));
  return acordoVigenteEm(parsed, dataIso)?.valorMensal ?? null;
}
