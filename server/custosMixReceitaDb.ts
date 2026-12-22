import { and, eq } from "drizzle-orm";
import { custosInsumosComponentes } from "../drizzle/schema";
import {
  receitaEntraNoCusto,
  resolverComponentesReceita,
  type ComponenteReceitaResolvido,
  type InsumoParaReceita,
  type MapaInsumoComponente,
  type ReceitaMix,
} from "@shared/custosMixReceita";
import { getComercialPrisma } from "./comercial/db";
import { insumoRowToCalculoInput, listInsumos } from "./custosInsumosDb";
import { ensureCustosProdutosTables } from "./custosProdutoDb";
import { getDb } from "./db";

export async function insumosParaReceita(projetoId: number): Promise<InsumoParaReceita[]> {
  const rows = await listInsumos(projetoId);
  return rows.map((r) => ({ id: r.id, nome: r.nome, ...insumoRowToCalculoInput(r) }));
}

/** Receita (2+ itens) do produto vendido, já com o insumo e o custo de cada componente. */
export async function receitaResolvidaDoProduto(
  projetoId: number,
  produtoComercialId: string | null | undefined,
): Promise<{ receita: ReceitaMix; componentes: ComponenteReceitaResolvido[] } | null> {
  if (!produtoComercialId) return null;
  const receita = (await receitasMixPorProduto()).get(produtoComercialId);
  if (!receitaEntraNoCusto(receita)) return null;
  const [insumos, mapa] = await Promise.all([insumosParaReceita(projetoId), mapaInsumoComponentes(projetoId)]);
  return { receita, componentes: resolverComponentesReceita(receita, insumos, mapa) };
}

const CACHE_RECEITAS_MS = 30_000;
let cacheReceitas: { em: number; porProduto: Map<string, ReceitaMix> } | null = null;

export function invalidarCacheReceitasMix(): void {
  cacheReceitas = null;
}

/**
 * Receitas ativas do Estoque vivo, por produto de referência (o produto vendido).
 * Com mais de uma receita para o mesmo produto, vale a de mais componentes.
 */
export async function receitasMixPorProduto(): Promise<Map<string, ReceitaMix>> {
  if (cacheReceitas && Date.now() - cacheReceitas.em < CACHE_RECEITAS_MS) return cacheReceitas.porProduto;
  const porProduto = new Map<string, ReceitaMix>();
  try {
    const prisma = getComercialPrisma();
    const rows = await prisma.estoqueVivoMix.findMany({
      where: { ativo: true, produtoReferenciaId: { not: null } },
      select: {
        id: true,
        nome: true,
        produtoReferenciaId: true,
        perdaPercentual: true,
        componentes: { select: { produtoId: true, quantidade: true, produto: { select: { nome: true } } } },
      },
      orderBy: { nome: "asc" },
    });
    for (const r of rows) {
      if (!r.produtoReferenciaId) continue;
      const receita: ReceitaMix = {
        mixId: r.id,
        nome: r.nome,
        produtoReferenciaId: r.produtoReferenciaId,
        perdaPct: Number(r.perdaPercentual) || 0,
        componentes: r.componentes.map((c) => ({
          produtoId: c.produtoId,
          produtoNome: c.produto.nome,
          gramas: Number(c.quantidade) || 0,
        })),
      };
      const atual = porProduto.get(r.produtoReferenciaId);
      if (!atual || receita.componentes.length > atual.componentes.length) {
        porProduto.set(r.produtoReferenciaId, receita);
      }
    }
  } catch (err) {
    console.warn("[custosMixReceita] receitas indisponíveis:", err instanceof Error ? err.message : err);
    return porProduto;
  }
  cacheReceitas = { em: Date.now(), porProduto };
  return porProduto;
}

export async function mapaInsumoComponentes(projetoId: number): Promise<MapaInsumoComponente> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  const out: MapaInsumoComponente = new Map();
  if (!db) return out;
  const rows = await db
    .select()
    .from(custosInsumosComponentes)
    .where(eq(custosInsumosComponentes.projetoId, projetoId));
  for (const r of rows) out.set(r.produtoComercialId, r.insumoId ?? null);
  return out;
}

/** `insumoId` number = liga; null = «nenhum»; "auto" = remove a ligação e volta à sugestão pelo nome. */
export async function definirInsumoComponente(
  projetoId: number,
  produtoComercialId: string,
  insumoId: number | null | "auto",
): Promise<void> {
  await ensureCustosProdutosTables();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const where = and(
    eq(custosInsumosComponentes.projetoId, projetoId),
    eq(custosInsumosComponentes.produtoComercialId, produtoComercialId),
  );
  if (insumoId === "auto") {
    await db.delete(custosInsumosComponentes).where(where);
    return;
  }
  await db
    .insert(custosInsumosComponentes)
    .values({ projetoId, produtoComercialId, insumoId })
    .onDuplicateKeyUpdate({ set: { insumoId } });
}