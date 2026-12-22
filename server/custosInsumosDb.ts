import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  custosInsumos,
  custosInsumosComponentes,
  custosInsumosPrecos,
  custosProdutosFichas,
  type CustoInsumoPrecoRow,
  type CustoInsumoRow,
  type InsertCustoInsumo,
} from "../drizzle/schema";
import { getDb } from "./db";
import { ensureCustosProdutosTables } from "./custosProdutoDb";
import type { InsumoCalculoInput } from "@shared/custosInsumo";

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function insumoRowToCalculoInput(row: CustoInsumoRow): InsumoCalculoInput {
  return {
    modoCompra: row.modoCompra === "unidade" ? "unidade" : "kg",
    preco: num(row.preco),
    kgPorUnidadeCompra: num(row.kgPorUnidadeCompra),
    perdaLavagemPct: num(row.perdaLavagemPct),
    perdaDescasquePct: num(row.perdaDescasquePct),
    perdaSelecaoPct: num(row.perdaSelecaoPct),
  };
}

export async function listInsumos(projetoId: number): Promise<CustoInsumoRow[]> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(custosInsumos)
    .where(eq(custosInsumos.projetoId, projetoId))
    .orderBy(asc(custosInsumos.nome));
}

export async function getInsumoById(
  projetoId: number,
  id: number,
): Promise<CustoInsumoRow | undefined> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(custosInsumos)
    .where(and(eq(custosInsumos.projetoId, projetoId), eq(custosInsumos.id, id)))
    .limit(1);
  return rows[0];
}

export async function insertInsumo(data: InsertCustoInsumo): Promise<number> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const res = await db.insert(custosInsumos).values(data);
  return Number(res[0].insertId);
}

export async function updateInsumo(
  projetoId: number,
  id: number,
  data: Partial<InsertCustoInsumo>,
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(custosInsumos)
    .set(data)
    .where(and(eq(custosInsumos.projetoId, projetoId), eq(custosInsumos.id, id)));
}

/** Registra um novo preço (atualiza o insumo e grava histórico). Retorna o preço anterior. */
export async function registrarPrecoInsumo(opts: {
  projetoId: number;
  insumoId: number;
  preco: number;
  fornecedor?: string | null;
  origem?: string;
  criadoPorNome?: string | null;
}): Promise<{ anterior: number | null; alterado: boolean }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const atual = await getInsumoById(opts.projetoId, opts.insumoId);
  if (!atual) throw new Error("Insumo não encontrado");
  const anterior = num(atual.preco);
  const fornecedor = opts.fornecedor?.trim() || atual.fornecedor || null;
  const alterado = anterior == null || Math.abs(anterior - opts.preco) > 1e-9;
  await updateInsumo(opts.projetoId, opts.insumoId, {
    preco: String(opts.preco),
    fornecedor,
    precoAtualizadoEm: new Date(),
  });
  if (alterado || (opts.fornecedor && opts.fornecedor.trim() !== (atual.fornecedor ?? ""))) {
    await db.insert(custosInsumosPrecos).values({
      insumoId: opts.insumoId,
      preco: String(opts.preco),
      fornecedor,
      origem: opts.origem ?? "manual",
      criadoPorNome: opts.criadoPorNome ?? null,
    });
  }
  return { anterior, alterado };
}

export async function listHistoricoInsumo(
  insumoId: number,
  limit = 30,
): Promise<CustoInsumoPrecoRow[]> {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(custosInsumosPrecos)
    .where(eq(custosInsumosPrecos.insumoId, insumoId))
    .orderBy(desc(custosInsumosPrecos.createdAt), desc(custosInsumosPrecos.id))
    .limit(limit);
}

/** Últimos dois preços de cada insumo (para mostrar variação). */
export async function mapaPrecoAnteriorPorInsumo(
  insumoIds: number[],
): Promise<Map<number, number | null>> {
  const out = new Map<number, number | null>();
  if (insumoIds.length === 0) return out;
  const db = await getDb();
  if (!db) return out;
  const rows = await db
    .select()
    .from(custosInsumosPrecos)
    .where(inArray(custosInsumosPrecos.insumoId, insumoIds))
    .orderBy(desc(custosInsumosPrecos.createdAt), desc(custosInsumosPrecos.id));
  const vistos = new Map<number, number[]>();
  for (const r of rows) {
    const arr = vistos.get(r.insumoId) ?? [];
    if (arr.length < 2) arr.push(Number(r.preco));
    vistos.set(r.insumoId, arr);
  }
  for (const id of insumoIds) {
    const arr = vistos.get(id) ?? [];
    out.set(id, arr.length >= 2 ? (arr[1] ?? null) : null);
  }
  return out;
}

export async function deleteInsumo(projetoId: number, id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(custosProdutosFichas)
    .set({ insumoId: null })
    .where(and(eq(custosProdutosFichas.projetoId, projetoId), eq(custosProdutosFichas.insumoId, id)));
  await db.delete(custosInsumosPrecos).where(eq(custosInsumosPrecos.insumoId, id));
  await db
    .delete(custosInsumosComponentes)
    .where(and(eq(custosInsumosComponentes.projetoId, projetoId), eq(custosInsumosComponentes.insumoId, id)));
  await db
    .delete(custosInsumos)
    .where(and(eq(custosInsumos.projetoId, projetoId), eq(custosInsumos.id, id)));
}

/** Liga (ou desliga, com insumoId null) fichas a um insumo. */
export async function vincularFichasAoInsumo(
  projetoId: number,
  fichaIds: number[],
  insumoId: number | null,
): Promise<void> {
  if (fichaIds.length === 0) return;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(custosProdutosFichas)
    .set({ insumoId })
    .where(and(eq(custosProdutosFichas.projetoId, projetoId), inArray(custosProdutosFichas.id, fichaIds)));
}
