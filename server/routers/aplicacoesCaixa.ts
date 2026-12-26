import { projetoIdFromCtx, adminProjectProcedure, projectProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { caixaIdParaQuimica } from "@shared/maturacaoCaixaPrincipal";
import * as db from "../db";

export const aplicacoesCaixaRouter = router({
  listByCaixa: projectProcedure
    .input(z.object({ caixaAguaId: z.number() }))
    .query(async ({ ctx, input }) => {
      const caixa = await db.getCaixaAguaById(projetoIdFromCtx(ctx), input.caixaAguaId);
      if (!caixa) return [];
      return db.getAplicacoesByCaixaId(projetoIdFromCtx(ctx), input.caixaAguaId);
    }),
  create: projectProcedure
    .input(
      z.object({
        caixaAguaId: z.number(),
        tipo: z.string(),
        produto: z.string(),
        quantidade: z.string(),
        dataHora: z.date(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const caixa = await db.getCaixaAguaById(projetoIdFromCtx(ctx), input.caixaAguaId);
      if (!caixa) {
        throw new Error("Caixa não encontrada");
      }
      const caixaAguaId = caixaIdParaQuimica({
        id: caixa.id,
        circuito: caixa.circuito,
        caixaPrincipalId: caixa.caixaPrincipalId,
      });
      return db.createAplicacaoCaixa({
        ...input,
        caixaAguaId,
        projetoId: projetoIdFromCtx(ctx),
        executadoPorId: ctx.user.id,
        executadoPorNome: ctx.user.name || "Usuário",
      });
    }),
  delete: adminProjectProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await db.deleteAplicacaoCaixa(projetoIdFromCtx(ctx), input.id);
      return { success: true };
    }),
});
