import { projetoIdFromCtx, projectProcedure, adminProjectProcedure, router } from "../_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import * as db from "../db";
import { getComercialPrisma } from "../comercial/db";
import {
  PROCESSAMENTO_CAUSAS_AVARIA,
  PROCESSAMENTO_ETAPAS,
  PROCESSAMENTO_TIPOS,
  calcKgPerdaNatural,
  calcPctPerda,
  produtoEhLinhaProcessamento,
  rendimentoPct,
  statusVsPadrao,
} from "../../shared/processamentoPerdas";
import { categoriaOperacaoDoProduto } from "../../shared/produtoCategoriaOperacao";

const tipoZ = z.enum(PROCESSAMENTO_TIPOS);
const etapaZ = z.enum(PROCESSAMENTO_ETAPAS);
const causaZ = z.enum(PROCESSAMENTO_CAUSAS_AVARIA);

function ymd(d: Date | string): string {
  if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const x = d instanceof Date ? d : new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, "0");
  const day = String(x.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

async function listProdutosProcessamentoAtivos() {
  const prisma = getComercialPrisma();
  const rows = await prisma.produtoComercial.findMany({
    where: { ativo: true },
    select: {
      id: true,
      nome: true,
      categoria: true,
      grupoLoja: true,
    },
    orderBy: { nome: "asc" },
  });
  return rows
    .filter((p) =>
      produtoEhLinhaProcessamento({
        nome: p.nome,
        categoria: p.categoria,
        grupoLoja: p.grupoLoja,
      }),
    )
    .map((p) => {
      const categoria =
        p.categoria?.trim() ||
        categoriaOperacaoDoProduto(p.nome, p.categoria) ||
        p.grupoLoja;
      return {
        id: p.id,
        nome: p.nome,
        categoria: categoria === "Outros" ? p.grupoLoja : categoria,
        grupoLoja: p.grupoLoja,
      };
    });
}

export const processamentoPerdasRouter = router({
  listProdutos: projectProcedure.query(async () => {
    try {
      return await listProdutosProcessamentoAtivos();
    } catch (e) {
      console.error("[processamentoPerdas.listProdutos]", e);
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Não foi possível carregar os produtos comerciais.",
      });
    }
  }),

  listPadroes: projectProcedure.query(async ({ ctx }) => {
    return db.listProcessamentoPerdaPadroes(projetoIdFromCtx(ctx));
  }),

  upsertPadrao: adminProjectProcedure
    .input(
      z.object({
        produtoComercialId: z.string().min(1).max(64),
        perdaNaturalPct: z.number().min(0).max(100),
        observacoes: z.string().max(2000).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const produtos = await listProdutosProcessamentoAtivos();
      const produto = produtos.find((p) => p.id === input.produtoComercialId);
      if (!produto) {
        // ainda permite padrão se produto existir no catálogo (mesmo fora do filtro)
        const prisma = getComercialPrisma();
        const full = await prisma.produtoComercial.findUnique({
          where: { id: input.produtoComercialId },
          select: { id: true, nome: true, ativo: true },
        });
        if (!full?.ativo) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Produto não encontrado." });
        }
        return db.upsertProcessamentoPerdaPadrao({
          projetoId: pid,
          produtoComercialId: full.id,
          produtoNome: full.nome,
          perdaNaturalPct: input.perdaNaturalPct,
          observacoes: input.observacoes?.trim() || null,
          updatedById: ctx.user.id,
          updatedByNome: ctx.user.name || "Admin",
        });
      }
      return db.upsertProcessamentoPerdaPadrao({
        projetoId: pid,
        produtoComercialId: produto.id,
        produtoNome: produto.nome,
        perdaNaturalPct: input.perdaNaturalPct,
        observacoes: input.observacoes?.trim() || null,
        updatedById: ctx.user.id,
        updatedByNome: ctx.user.name || "Admin",
      });
    }),

  listLancamentos: projectProcedure
    .input(
      z
        .object({
          produtoComercialId: z.string().min(1).max(64).optional(),
          tipo: tipoZ.optional(),
          limit: z.number().int().min(1).max(500).optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      return db.listProcessamentoPerdaLancamentos(projetoIdFromCtx(ctx), input);
    }),

  resumoPorProduto: projectProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const [produtos, padroes, lancamentos] = await Promise.all([
      listProdutosProcessamentoAtivos(),
      db.listProcessamentoPerdaPadroes(pid),
      db.listProcessamentoPerdaLancamentos(pid, { limit: 500 }),
    ]);
    const padraoByProd = new Map(padroes.map((p) => [p.produtoComercialId, p]));
    return produtos.map((p) => {
      const daProd = lancamentos.filter((l) => l.produtoComercialId === p.id);
      const naturais = daProd.filter((l) => l.tipo === "natural");
      const avarias = daProd.filter((l) => l.tipo === "avaria");
      const kgEntradaNat = naturais.reduce((s, l) => s + Number(l.kgEntrada || 0), 0);
      const kgPerdaNat = naturais.reduce((s, l) => s + Number(l.kgPerda || 0), 0);
      const kgSaidaNat = naturais.reduce((s, l) => s + Number(l.kgSaidaBoa || 0), 0);
      const kgAvaria = avarias.reduce((s, l) => s + Number(l.kgPerda || 0), 0);
      const kgEntradaAv = avarias.reduce((s, l) => s + Number(l.kgEntrada || 0), 0);
      const padrao = padraoByProd.get(p.id);
      const pctNatural = calcPctPerda(kgEntradaNat, kgPerdaNat);
      return {
        produtoComercialId: p.id,
        produtoNome: p.nome,
        categoria: p.categoria,
        grupoLoja: p.grupoLoja,
        padraoPerdaNaturalPct: padrao?.perdaNaturalPct ?? null,
        lancamentosNatural: naturais.length,
        lancamentosAvaria: avarias.length,
        kgEntradaNatural: kgEntradaNat,
        kgSaidaNatural: kgSaidaNat,
        kgPerdaNatural: kgPerdaNat,
        pctPerdaNatural: pctNatural,
        rendimentoPct: rendimentoPct(kgEntradaNat, kgSaidaNat),
        statusVsPadrao: statusVsPadrao(pctNatural, padrao?.perdaNaturalPct ?? null),
        kgAvaria,
        pctAvaria: calcPctPerda(kgEntradaAv > 0 ? kgEntradaAv : kgEntradaNat, kgAvaria),
      };
    });
  }),

  createLancamento: projectProcedure
    .input(
      z.object({
        produtoComercialId: z.string().min(1).max(64),
        tipo: tipoZ,
        dataProcesso: z.coerce.date(),
        kgEntrada: z.number().min(0),
        kgSaidaBoa: z.number().min(0).optional(),
        kgPerda: z.number().min(0).optional(),
        etapa: etapaZ.nullable().optional(),
        causa: causaZ.nullable().optional(),
        observacoes: z.string().max(2000).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const prisma = getComercialPrisma();
      const produto = await prisma.produtoComercial.findUnique({
        where: { id: input.produtoComercialId },
        select: { id: true, nome: true, ativo: true },
      });
      if (!produto?.ativo) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Produto não encontrado." });
      }

      let kgEntrada = input.kgEntrada;
      let kgSaidaBoa = input.kgSaidaBoa ?? 0;
      let kgPerda = input.kgPerda ?? 0;

      if (input.tipo === "natural") {
        if (!(kgEntrada > 0)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o kg de entrada." });
        }
        if (input.kgSaidaBoa == null) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o kg de saída boa." });
        }
        kgSaidaBoa = input.kgSaidaBoa;
        if (kgSaidaBoa > kgEntrada) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Saída boa não pode ser maior que a entrada.",
          });
        }
        kgPerda = calcKgPerdaNatural(kgEntrada, kgSaidaBoa);
      } else {
        kgPerda = input.kgPerda ?? 0;
        if (!(kgPerda > 0)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o kg de avaria." });
        }
        if (!input.causa) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Informe a causa da avaria." });
        }
        if (!input.etapa) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Informe a etapa do processo." });
        }
        kgSaidaBoa = 0;
      }

      return db.createProcessamentoPerdaLancamento({
        projetoId: pid,
        produtoComercialId: produto.id,
        produtoNome: produto.nome,
        tipo: input.tipo,
        dataProcesso: ymd(input.dataProcesso) as unknown as Date,
        kgEntrada,
        kgSaidaBoa,
        kgPerda,
        etapa: input.etapa ?? null,
        causa: input.tipo === "avaria" ? input.causa ?? null : null,
        observacoes: input.observacoes?.trim() || null,
        criadoPorId: ctx.user.id,
        criadoPorNome: ctx.user.name || "Operador",
      });
    }),

  deleteLancamento: adminProjectProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await db.deleteProcessamentoPerdaLancamento(projetoIdFromCtx(ctx), input.id);
      return { ok: true };
    }),
});
