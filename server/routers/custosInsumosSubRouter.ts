import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { MODOS_COMPRA_MP, precoCompraKgEfetivo } from "@shared/custosProduto";
import {
  chaveInsumo,
  sugerirInsumosDeFichas,
  variacaoPrecoPct,
} from "@shared/custosInsumo";
import {
  commercialEditorCustosProducaoProjectProcedure,
  custosProducaoModuleProcedure,
  projetoIdFromCtx,
  router,
} from "../_core/trpc";
import {
  gramasTotaisReceita,
  receitaEntraNoCusto,
  resolverComponentesReceita,
} from "@shared/custosMixReceita";
import * as insumosDb from "../custosInsumosDb";
import * as mixDb from "../custosMixReceitaDb";
import * as custosProdutoDb from "../custosProdutoDb";
import type { CustoInsumoRow } from "../../drizzle/schema";

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const pctZ = z.number().min(0).max(100).nullable().optional();

const insumoInput = z.object({
  id: z.number().int().positive().optional(),
  nome: z.string().trim().min(1).max(200),
  modoCompra: z.enum(MODOS_COMPRA_MP).default("kg"),
  preco: z.number().positive().nullable().optional(),
  kgPorUnidadeCompra: z.number().positive().nullable().optional(),
  perdaLavagemPct: pctZ,
  perdaDescasquePct: pctZ,
  perdaSelecaoPct: pctZ,
  fornecedor: z.string().trim().max(160).nullable().optional(),
  observacoes: z.string().max(4000).nullable().optional(),
  ativo: z.boolean().optional(),
});

function serializar(
  row: CustoInsumoRow,
  anterior: number | null,
  fichas: Array<{ id: number; nome: string; ativo: boolean }>,
) {
  const preco = num(row.preco);
  return {
    id: row.id,
    nome: row.nome,
    modoCompra: row.modoCompra === "unidade" ? ("unidade" as const) : ("kg" as const),
    preco,
    precoAnterior: anterior,
    variacaoPct: variacaoPrecoPct(preco, anterior),
    kgPorUnidadeCompra: num(row.kgPorUnidadeCompra),
    perdaLavagemPct: num(row.perdaLavagemPct),
    perdaDescasquePct: num(row.perdaDescasquePct),
    perdaSelecaoPct: num(row.perdaSelecaoPct),
    fornecedor: row.fornecedor ?? null,
    precoAtualizadoEm: row.precoAtualizadoEm ? new Date(row.precoAtualizadoEm).toISOString() : null,
    observacoes: row.observacoes ?? null,
    ativo: row.ativo !== false && (row.ativo as unknown) !== 0,
    fichas,
  };
}

export const custosInsumosSubRouter = router({
  listar: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const [insumos, fichas] = await Promise.all([
      insumosDb.listInsumos(pid),
      custosProdutoDb.listCustosProdutoFichas(pid),
    ]);
    const anteriores = await insumosDb.mapaPrecoAnteriorPorInsumo(insumos.map((i) => i.id));
    const fichasPorInsumo = new Map<number, Array<{ id: number; nome: string; ativo: boolean }>>();
    for (const f of fichas) {
      if (f.insumoId == null) continue;
      const arr = fichasPorInsumo.get(f.insumoId) ?? [];
      arr.push({ id: f.id, nome: f.nome, ativo: f.ativo !== false && (f.ativo as unknown) !== 0 });
      fichasPorInsumo.set(f.insumoId, arr);
    }
    return insumos.map((i) =>
      serializar(i, anteriores.get(i.id) ?? null, fichasPorInsumo.get(i.id) ?? []),
    );
  }),

  historico: custosProducaoModuleProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const insumo = await insumosDb.getInsumoById(pid, input.id);
      if (!insumo) return [];
      const rows = await insumosDb.listHistoricoInsumo(input.id, 30);
      return rows.map((r) => ({
        id: r.id,
        preco: Number(r.preco),
        fornecedor: r.fornecedor ?? null,
        origem: r.origem,
        criadoPorNome: r.criadoPorNome ?? null,
        createdAt: new Date(r.createdAt).toISOString(),
      }));
    }),

  salvar: commercialEditorCustosProducaoProjectProcedure
    .input(insumoInput)
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const existentes = await insumosDb.listInsumos(pid);
      const chave = chaveInsumo(input.nome);
      const duplicado = existentes.find(
        (i) => i.id !== input.id && chaveInsumo(i.nome) === chave,
      );
      if (duplicado) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `Já existe o insumo «${duplicado.nome}».`,
        });
      }
      const campos = {
        nome: input.nome,
        modoCompra: input.modoCompra,
        kgPorUnidadeCompra:
          input.kgPorUnidadeCompra != null ? String(input.kgPorUnidadeCompra) : null,
        perdaLavagemPct: input.perdaLavagemPct != null ? String(input.perdaLavagemPct) : null,
        perdaDescasquePct: input.perdaDescasquePct != null ? String(input.perdaDescasquePct) : null,
        perdaSelecaoPct: input.perdaSelecaoPct != null ? String(input.perdaSelecaoPct) : null,
        fornecedor: input.fornecedor?.trim() || null,
        observacoes: input.observacoes?.trim() || null,
        ...(input.ativo != null ? { ativo: input.ativo } : {}),
      };
      let id = input.id;
      if (id) {
        const atual = await insumosDb.getInsumoById(pid, id);
        if (!atual) throw new TRPCError({ code: "NOT_FOUND", message: "Insumo não encontrado." });
        await insumosDb.updateInsumo(pid, id, campos);
      } else {
        id = await insumosDb.insertInsumo({ projetoId: pid, ...campos });
      }
      if (input.preco != null) {
        await insumosDb.registrarPrecoInsumo({
          projetoId: pid,
          insumoId: id,
          preco: input.preco,
          fornecedor: input.fornecedor,
          criadoPorNome: ctx.user.name || "Admin",
        });
      }
      return { id };
    }),

  atualizarPrecos: commercialEditorCustosProducaoProjectProcedure
    .input(
      z.object({
        itens: z
          .array(
            z.object({
              id: z.number().int().positive(),
              preco: z.number().positive(),
              fornecedor: z.string().trim().max(160).nullable().optional(),
            }),
          )
          .min(1)
          .max(500),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const fichas = await custosProdutoDb.listCustosProdutoFichas(pid);
      let alterados = 0;
      const afetadas = new Set<number>();
      for (const item of input.itens) {
        const r = await insumosDb.registrarPrecoInsumo({
          projetoId: pid,
          insumoId: item.id,
          preco: item.preco,
          fornecedor: item.fornecedor,
          criadoPorNome: ctx.user.name || "Admin",
        });
        if (r.alterado) {
          alterados += 1;
          for (const f of fichas) if (f.insumoId === item.id) afetadas.add(f.id);
        }
      }
      return { atualizados: input.itens.length, alterados, fichasAfetadas: afetadas.size };
    }),

  excluir: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await insumosDb.deleteInsumo(projetoIdFromCtx(ctx), input.id);
      return { success: true };
    }),

  vincularFichas: commercialEditorCustosProducaoProjectProcedure
    .input(
      z.object({
        insumoId: z.number().int().positive().nullable(),
        fichaIds: z.array(z.number().int().positive()).min(1).max(500),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      if (input.insumoId != null) {
        const insumo = await insumosDb.getInsumoById(pid, input.insumoId);
        if (!insumo) throw new TRPCError({ code: "NOT_FOUND", message: "Insumo não encontrado." });
      }
      await insumosDb.vincularFichasAoInsumo(pid, input.fichaIds, input.insumoId);
      return { success: true };
    }),

  /** Receitas de mix (2+ itens) com o insumo e o custo de cada componente. */
  receitasMix: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const [receitas, insumos, mapa, fichas] = await Promise.all([
      mixDb.receitasMixPorProduto(),
      mixDb.insumosParaReceita(pid),
      mixDb.mapaInsumoComponentes(pid),
      custosProdutoDb.listCustosProdutoFichas(pid),
    ]);
    return Array.from(receitas.values())
      .filter((r) => receitaEntraNoCusto(r))
      .map((r) => {
        const componentes = resolverComponentesReceita(r, insumos, mapa);
        const completo = componentes.every((c) => c.custo != null);
        return {
          mixId: r.mixId,
          nome: r.nome,
          produtoReferenciaId: r.produtoReferenciaId,
          perdaPct: r.perdaPct,
          gramasTotais: gramasTotaisReceita(r),
          custoMateriaPrima: completo ? componentes.reduce((s, c) => s + (c.custo ?? 0), 0) : null,
          pendencias: componentes.filter((c) => c.alerta).length,
          componentes,
          fichas: fichas
            .filter((f) => f.produtoComercialId === r.produtoReferenciaId)
            .map((f) => ({ id: f.id, nome: f.nome, ativo: f.ativo !== false && (f.ativo as unknown) !== 0 })),
        };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }),

  definirInsumoComponente: commercialEditorCustosProducaoProjectProcedure
    .input(
      z.object({
        produtoComercialId: z.string().min(1).max(64),
        insumoId: z.union([z.number().int().positive(), z.null(), z.literal("auto")]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      if (typeof input.insumoId === "number") {
        const insumo = await insumosDb.getInsumoById(pid, input.insumoId);
        if (!insumo) throw new TRPCError({ code: "NOT_FOUND", message: "Insumo não encontrado." });
      }
      await mixDb.definirInsumoComponente(pid, input.produtoComercialId, input.insumoId);
      return { success: true };
    }),

  salvarReceitaMix: commercialEditorCustosProducaoProjectProcedure
    .input(
      z.object({
        id: z.string().optional().nullable(),
        nome: z.string().trim().min(1).max(200),
        produtoReferenciaId: z.string().min(1).max(64),
        perdaPercentual: z.number().min(0).max(99.99).default(0),
        ativo: z.boolean().optional().default(true),
        componentes: z
          .array(
            z.object({
              produtoId: z.string().min(1).max(64),
              quantidade: z.number().positive(),
            }),
          )
          .min(2),
      }),
    )
    .mutation(async ({ input }) => {
      const { salvarReceitaMixUnificada } = await import("../custosCatalogoUnificado");
      return salvarReceitaMixUnificada(input);
    }),

  excluirReceitaMix: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { excluirReceitaMixUnificada } = await import("../custosCatalogoUnificado");
      return excluirReceitaMixUnificada(input.id);
    }),

  sugestoes: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const [fichas, insumos] = await Promise.all([
      custosProdutoDb.listCustosProdutoFichas(pid),
      insumosDb.listInsumos(pid),
    ]);
    return sugerirInsumosDeFichas(
      fichas.map((f) => ({
        id: f.id,
        nome: f.nome,
        tipo: f.tipo,
        categoria: f.categoria,
        modoCompraMp: f.modoCompraMp ?? "kg",
        precoKg: precoCompraKgEfetivo({
          orcamentosCompraKg: f.orcamentosCompraKg,
          precoCompraKg: num(f.precoCompraKg),
        }),
        custoCompraUn: num(f.custoCompraUn),
        kgPorUnidadeCompra: num(f.kgPorUnidadeCompra),
        insumoId: f.insumoId ?? null,
        updatedAt: f.updatedAt,
      })),
      insumos.map((i) => ({
        nome: i.nome,
        modoCompra: i.modoCompra === "unidade" ? ("unidade" as const) : ("kg" as const),
      })),
    );
  }),

  /** Cria os insumos sugeridos (ou reaproveita um existente de mesmo nome-base) e liga as fichas. */
  criarSugeridos: commercialEditorCustosProducaoProjectProcedure
    .input(
      z.object({
        itens: z
          .array(
            z.object({
              nome: z.string().trim().min(1).max(200),
              modoCompra: z.enum(MODOS_COMPRA_MP).default("kg"),
              preco: z.number().positive().nullable().optional(),
              kgPorUnidadeCompra: z.number().positive().nullable().optional(),
              fichaIds: z.array(z.number().int().positive()).min(1),
            }),
          )
          .min(1)
          .max(300),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const existentes = await insumosDb.listInsumos(pid);
      const porChave = new Map(existentes.map((i) => [chaveInsumo(i.nome), i.id]));
      let criados = 0;
      let ligadas = 0;
      for (const item of input.itens) {
        const chave = chaveInsumo(item.nome);
        let insumoId = porChave.get(chave);
        if (insumoId == null) {
          insumoId = await insumosDb.insertInsumo({
            projetoId: pid,
            nome: item.nome,
            modoCompra: item.modoCompra,
            kgPorUnidadeCompra:
              item.kgPorUnidadeCompra != null ? String(item.kgPorUnidadeCompra) : null,
          });
          if (item.preco != null) {
            await insumosDb.registrarPrecoInsumo({
              projetoId: pid,
              insumoId,
              preco: item.preco,
              origem: "sugestao",
              criadoPorNome: ctx.user.name || "Admin",
            });
          }
          porChave.set(chave, insumoId);
          criados += 1;
        }
        await insumosDb.vincularFichasAoInsumo(pid, item.fichaIds, insumoId);
        ligadas += item.fichaIds.length;
      }
      return { criados, fichasLigadas: ligadas };
    }),
});
