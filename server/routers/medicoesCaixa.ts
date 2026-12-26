import { projetoIdFromCtx, adminProjectProcedure, projectProcedure, router } from "../_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { caixaIdParaQuimica } from "@shared/maturacaoCaixaPrincipal";
import { erroMedicao } from "@shared/medicaoValidacao";
import * as db from "../db";

function assertMedicao(input: { ec: number; ph: number; temperaturaAgua?: number | null }) {
  const erro = erroMedicao(input);
  if (erro) throw new TRPCError({ code: "BAD_REQUEST", message: erro });
}

export const medicoesCaixaRouter = router({
  listByCaixa: projectProcedure
    .input(z.object({ caixaAguaId: z.number() }))
    .query(async ({ ctx, input }) => {
      const caixa = await db.getCaixaAguaById(projetoIdFromCtx(ctx), input.caixaAguaId);
      if (!caixa) return [];
      return db.getMedicoesByCaixaId(projetoIdFromCtx(ctx), input.caixaAguaId);
    }),
  create: projectProcedure
    .input(
      z.object({
        caixaAguaId: z.number(),
        ec: z.number(),
        ph: z.number(),
        temperaturaAgua: z.number().min(-5).max(60),
        dataHora: z.date(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      assertMedicao(input);
      const caixa = await db.getCaixaAguaById(projetoIdFromCtx(ctx), input.caixaAguaId);
      if (!caixa) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Caixa não encontrada" });
      }
      const caixaAguaId = caixaIdParaQuimica({
        id: caixa.id,
        circuito: caixa.circuito,
        caixaPrincipalId: caixa.caixaPrincipalId,
      });
      return db.createMedicaoCaixa({
        ...input,
        caixaAguaId,
        projetoId: projetoIdFromCtx(ctx),
        executadoPorId: ctx.user.id,
        executadoPorNome: ctx.user.name || "Usuário",
      });
    }),
  /** Corrige EC, pH e temperatura sem apagar o registro; grava auditoria com os valores anteriores. */
  update: projectProcedure
    .input(
      z.object({
        id: z.number(),
        ec: z.number(),
        ph: z.number(),
        temperaturaAgua: z.number().min(-5).max(60),
        dataHora: z.date().optional(),
        motivo: z.string().max(255).optional().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertMedicao(input);
      const pid = projetoIdFromCtx(ctx);
      const updated = await db.updateMedicaoCaixa(
        pid,
        input.id,
        {
          ec: input.ec,
          ph: input.ph,
          temperaturaAgua: input.temperaturaAgua,
          dataHora: input.dataHora,
        },
        {
          usuarioId: ctx.user.id,
          usuarioNome: ctx.user.name || "Operador",
          motivo: input.motivo ?? null,
        },
      );
      if (!updated) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Medição não encontrada" });
      }
      return { success: true as const };
    }),
  delete: adminProjectProcedure
    .input(z.object({ id: z.number(), motivo: z.string().max(255).optional().nullable() }))
    .mutation(async ({ ctx, input }) => {
      await db.deleteMedicaoCaixa(projetoIdFromCtx(ctx), input.id, {
        usuarioId: ctx.user.id,
        usuarioNome: ctx.user.name || "Admin",
        motivo: input.motivo ?? null,
      });
      return { success: true };
    }),
});
