import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  custosProdutosComponentes,
  custosProdutosEtapas,
  custosProdutosFichas,
  type CustoProdutoComponenteRow,
  type CustoProdutoEtapaRow,
  type CustoProdutoFichaRow,
  type InsertCustoProdutoComponente,
  type InsertCustoProdutoEtapa,
  type InsertCustoProdutoFicha,
} from "../drizzle/schema";
import { getDb } from "./db";

function fichasDoCatalogo(projetoId: number) {
  return and(eq(custosProdutosFichas.projetoId, projetoId), isNull(custosProdutosFichas.consolidadaEmFichaId));
}

function tratarConflitoProduto(err: unknown): never {
  const causa = (err as { cause?: { code?: string; message?: string } })?.cause ?? err;
  if (causa instanceof Error && /Duplicate entry.*uq_ficha_projeto_produto/i.test(causa.message)) {
    throw new TRPCError({ code: "CONFLICT", message: "Este produto já tem uma ficha. Abra a ficha existente para editá-la." });
  }
  throw err;
}

let catalogoVerificado = false;

function isMysqlDuplicateColumnError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /Duplicate column name/i.test(msg);
}

export async function ensureCustosProdutosTables(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS \`custos_produtos_fichas\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`projetoId\` int NOT NULL,
  \`tipo\` enum('producao_propria','revenda_processada','mix','manual') NOT NULL DEFAULT 'manual',
  \`categoria\` varchar(32) NOT NULL DEFAULT 'outros',
  \`nome\` varchar(200) NOT NULL,
  \`produtoComercialId\` varchar(64) NULL,
  \`consolidadaEmFichaId\` int NULL,
  \`unidadeVenda\` varchar(32) NOT NULL DEFAULT 'unidade',
  \`precoVendaReferencia\` decimal(14,2) NULL,
  \`precoCompraKg\` decimal(18,8) NULL,
  \`kgBrutoPorUnidade\` decimal(20,10) NULL,
  \`perdaLavagemPct\` decimal(8,4) NULL,
  \`perdaDescasquePct\` decimal(8,4) NULL,
  \`perdaSelecaoPct\` decimal(8,4) NULL,
  \`variedadeId\` int NULL,
  \`kgColhidoPorPlanta\` decimal(20,10) NULL,
  \`kgProducaoPorUnidade\` decimal(20,10) NULL,
  \`observacoes\` text NULL,
  \`ordem\` int NOT NULL DEFAULT 0,
  \`ativo\` tinyint(1) NOT NULL DEFAULT 1,
  \`createdAt\` timestamp NOT NULL DEFAULT (now()),
  \`updatedAt\` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT \`custos_produtos_fichas_id\` PRIMARY KEY(\`id\`),
  UNIQUE KEY \`uq_ficha_projeto_produto\` (\`projetoId\`, \`produtoComercialId\`),
  KEY \`idx_custos_prod_fichas_proj\` (\`projetoId\`)
)`,
    `CREATE TABLE IF NOT EXISTS \`custos_produtos_componentes\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`fichaId\` int NOT NULL,
  \`tipo\` enum('variedade','estoque','produto_comercial','manual','ficha') NOT NULL DEFAULT 'manual',
  \`variedadeId\` int NULL,
  \`estoqueItemId\` int NULL,
  \`produtoComercialId\` varchar(64) NULL,
  \`componenteFichaId\` int NULL,
  \`nomeManual\` varchar(200) NULL,
  \`quantidadePorUnidade\` decimal(20,10) NOT NULL,
  \`unidadeComponente\` varchar(32) NOT NULL DEFAULT 'kg',
  \`custoUnitarioManual\` decimal(18,8) NULL,
  \`ordem\` int NOT NULL DEFAULT 0,
  CONSTRAINT \`custos_produtos_componentes_id\` PRIMARY KEY(\`id\`),
  KEY \`idx_custos_prod_comp_ficha\` (\`fichaId\`)
)`,
    `CREATE TABLE IF NOT EXISTS \`custos_produtos_etapas\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`fichaId\` int NOT NULL,
  \`tipo\` enum('lavagem','descasque_corte','embalagem','adesivo','mao_de_obra','logistica','outros') NOT NULL DEFAULT 'outros',
  \`nome\` varchar(160) NOT NULL,
  \`custoPorUnidade\` decimal(14,6) NOT NULL DEFAULT 0,
  \`custoPorKgProcessado\` decimal(18,8) NULL,
  \`custoPercentual\` decimal(8,4) NULL,
  \`minutosPorUnidade\` decimal(10,4) NULL,
  \`regimeMo\` enum('clt','pj','qualquer') NOT NULL DEFAULT 'qualquer',
  \`ordem\` int NOT NULL DEFAULT 0,
  CONSTRAINT \`custos_produtos_etapas_id\` PRIMARY KEY(\`id\`),
  KEY \`idx_custos_prod_etapas_ficha\` (\`fichaId\`)
)`,
    `CREATE TABLE IF NOT EXISTS \`custos_insumos\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`projetoId\` int NOT NULL,
  \`nome\` varchar(200) NOT NULL,
  \`modoCompra\` enum('kg','unidade') NOT NULL DEFAULT 'kg',
  \`preco\` decimal(18,8) NULL,
  \`kgPorUnidadeCompra\` decimal(20,10) NULL,
  \`perdaLavagemPct\` decimal(8,4) NULL,
  \`perdaDescasquePct\` decimal(8,4) NULL,
  \`perdaSelecaoPct\` decimal(8,4) NULL,
  \`fornecedor\` varchar(160) NULL,
  \`precoAtualizadoEm\` timestamp NULL,
  \`observacoes\` text NULL,
  \`ativo\` tinyint(1) NOT NULL DEFAULT 1,
  \`createdAt\` timestamp NOT NULL DEFAULT (now()),
  \`updatedAt\` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT \`custos_insumos_id\` PRIMARY KEY(\`id\`),
  KEY \`idx_custos_insumos_proj\` (\`projetoId\`)
)`,
    `CREATE TABLE IF NOT EXISTS \`custos_insumos_precos\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`insumoId\` int NOT NULL,
  \`preco\` decimal(18,8) NOT NULL,
  \`fornecedor\` varchar(160) NULL,
  \`origem\` varchar(32) NOT NULL DEFAULT 'manual',
  \`criadoPorNome\` varchar(128) NULL,
  \`createdAt\` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT \`custos_insumos_precos_id\` PRIMARY KEY(\`id\`),
  KEY \`idx_custos_insumos_precos_insumo\` (\`insumoId\`, \`createdAt\`)
)`,
    `CREATE TABLE IF NOT EXISTS \`custos_insumos_componentes\` (
  \`id\` int AUTO_INCREMENT NOT NULL,
  \`projetoId\` int NOT NULL,
  \`produtoComercialId\` varchar(64) NOT NULL,
  \`insumoId\` int NULL,
  \`updatedAt\` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT \`custos_insumos_componentes_id\` PRIMARY KEY(\`id\`),
  UNIQUE KEY \`uq_custos_insumos_componentes\` (\`projetoId\`, \`produtoComercialId\`)
)`,
  ];
  for (const stmt of stmts) {
    try {
      await db.execute(sql.raw(stmt));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/already exists/i.test(msg) && !/ER_TABLE_EXISTS_ERROR/i.test(msg)) {
        console.warn("[custosProdutoDb] ensure:", msg.slice(0, 160));
      }
    }
  }
  if (!catalogoVerificado) {
    // O MySQL aceita várias fichas sem SKU (NULL), mas apenas uma por produto no projeto.
    for (const [ddl, permitido] of [
      ["ALTER TABLE custos_produtos_fichas ADD COLUMN consolidadaEmFichaId int NULL", "ER_DUP_FIELDNAME"],
      ["ALTER TABLE custos_produtos_fichas ADD UNIQUE INDEX uq_ficha_projeto_produto (projetoId, produtoComercialId)", "ER_DUP_KEYNAME"],
    ] as const) {
      try {
        await db.execute(sql.raw(ddl));
      } catch (err) {
        const mysql = err as { code?: string; cause?: { code?: string } };
        if ((mysql.cause?.code ?? mysql.code) !== permitido) throw err;
      }
    }
    catalogoVerificado = true;
  }
  try {
    await db.execute(
      sql.raw("ALTER TABLE `custos_produtos_etapas` ADD COLUMN `custoPercentual` decimal(8,4) NULL"),
    );
  } catch (err: unknown) {
    if (!isMysqlDuplicateColumnError(err)) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[custosProdutoDb] ensure custoPercentual:", msg.slice(0, 160));
    }
  }
  for (const stmt of [
    "ALTER TABLE `custos_produtos_etapas` ADD COLUMN `minutosPorUnidade` decimal(10,4) NULL",
    "ALTER TABLE `custos_produtos_etapas` ADD COLUMN `regimeMo` enum('clt','pj','qualquer') NOT NULL DEFAULT 'qualquer'",
    "ALTER TABLE `custos_produtos_fichas` ADD COLUMN `custoCompraUn` decimal(14,6) NULL",
    "ALTER TABLE `custos_produtos_fichas` ADD COLUMN `modoCompraMp` enum('kg','unidade') NULL DEFAULT 'kg'",
    "ALTER TABLE `custos_produtos_fichas` ADD COLUMN `unidadesMpPorUnidade` decimal(10,4) NULL",
    "ALTER TABLE `custos_produtos_fichas` ADD COLUMN `kgPorUnidadeCompra` decimal(20,10) NULL",
    "ALTER TABLE `custos_produtos_fichas` ADD COLUMN `precoVendaReferenciaModo` enum('automatico','manual') NOT NULL DEFAULT 'automatico'",
    "ALTER TABLE `custos_produtos_fichas` ADD COLUMN `orcamentosCompraKg` text NULL",
    "ALTER TABLE `custos_produtos_fichas` ADD COLUMN `insumoId` int NULL",
  ]) {
    try {
      await db.execute(sql.raw(stmt));
    } catch (err: unknown) {
      if (!isMysqlDuplicateColumnError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn("[custosProdutoDb] ensure etapa mo:", msg.slice(0, 160));
      }
    }
  }
}

export async function listCustosProdutoFichas(projetoId: number): Promise<CustoProdutoFichaRow[]> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(custosProdutosFichas)
    .where(fichasDoCatalogo(projetoId))
    .orderBy(asc(custosProdutosFichas.ordem), asc(custosProdutosFichas.nome));
}

export async function getCustoProdutoFichaById(
  projetoId: number,
  id: number,
): Promise<CustoProdutoFichaRow | undefined> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(custosProdutosFichas)
    .where(and(fichasDoCatalogo(projetoId), eq(custosProdutosFichas.id, id)))
    .limit(1);
  return rows[0];
}

export async function listComponentesByFichaIds(fichaIds: number[]): Promise<CustoProdutoComponenteRow[]> {
  if (fichaIds.length === 0) return [];
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(custosProdutosComponentes)
    .where(inArray(custosProdutosComponentes.fichaId, fichaIds))
    .orderBy(asc(custosProdutosComponentes.ordem), asc(custosProdutosComponentes.id));
}

export async function listEtapasByFichaIds(fichaIds: number[]): Promise<CustoProdutoEtapaRow[]> {
  if (fichaIds.length === 0) return [];
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(custosProdutosEtapas)
    .where(inArray(custosProdutosEtapas.fichaId, fichaIds))
    .orderBy(asc(custosProdutosEtapas.ordem), asc(custosProdutosEtapas.id));
}

export async function insertCustoProdutoFicha(data: InsertCustoProdutoFicha): Promise<number> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const res = await db.insert(custosProdutosFichas).values(data).catch(tratarConflitoProduto);
  return Number(res[0].insertId);
}

export async function atualizarNomeFichaVinculada(
  projetoId: number, id: number, produtoComercialId: string, nome: string,
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(custosProdutosFichas).set({ nome }).where(and(
    fichasDoCatalogo(projetoId),
    eq(custosProdutosFichas.id, id),
    eq(custosProdutosFichas.produtoComercialId, produtoComercialId),
  ));
}

export async function updateCustoProdutoFicha(
  projetoId: number,
  id: number,
  data: Partial<InsertCustoProdutoFicha>,
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(custosProdutosFichas)
    .set(data)
    .where(and(fichasDoCatalogo(projetoId), eq(custosProdutosFichas.id, id)))
    .catch(tratarConflitoProduto);
}

export async function setAtivoTodasFichas(projetoId: number, ativo: boolean): Promise<void> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(custosProdutosFichas)
    .set({ ativo })
    .where(fichasDoCatalogo(projetoId));
}

export async function setAtivoFichasPorIds(
  projetoId: number,
  ids: number[],
  ativo: boolean,
): Promise<void> {
  if (ids.length === 0) return;
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(custosProdutosFichas)
    .set({ ativo })
    .where(and(fichasDoCatalogo(projetoId), inArray(custosProdutosFichas.id, ids)));
}

export async function deleteCustoProdutoFicha(projetoId: number, id: number): Promise<void> {
  if (!(await getCustoProdutoFichaById(projetoId, id))) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Ficha ausente ou já consolidada." });
  }
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(custosProdutosComponentes).where(eq(custosProdutosComponentes.fichaId, id));
  await db.delete(custosProdutosEtapas).where(eq(custosProdutosEtapas.fichaId, id));
  await db
    .delete(custosProdutosFichas)
    .where(and(eq(custosProdutosFichas.projetoId, projetoId), eq(custosProdutosFichas.id, id)));
}

export async function replaceComponentesEtapas(
  fichaId: number,
  componentes: Omit<InsertCustoProdutoComponente, "fichaId">[],
  etapas: Omit<InsertCustoProdutoEtapa, "fichaId">[],
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Sem transação, duas gravações simultâneas da mesma ficha (apaga, apaga, insere, insere) duplicavam as etapas.
  await db.transaction(async (tx) => {
    await tx.delete(custosProdutosComponentes).where(eq(custosProdutosComponentes.fichaId, fichaId));
    await tx.delete(custosProdutosEtapas).where(eq(custosProdutosEtapas.fichaId, fichaId));
    if (componentes.length > 0) {
      await tx.insert(custosProdutosComponentes).values(componentes.map((c) => ({ ...c, fichaId })));
    }
    if (etapas.length > 0) {
      await tx.insert(custosProdutosEtapas).values(etapas.map((e) => ({ ...e, fichaId })));
    }
  });
}
