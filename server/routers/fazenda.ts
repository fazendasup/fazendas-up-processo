import { projetoIdFromCtx, projectProcedure, router } from "../_core/trpc";
import * as db from "../db";
import { loadFazendaResumo, loadHojeLeve, loadQualidadeDados } from "../fazendaResumo";

export const fazendaRouter = router({
  loadAll: projectProcedure.query(async ({ ctx }) => {
    return db.loadFullFazendaData(projetoIdFromCtx(ctx));
  }),
  resumo: projectProcedure.query(async ({ ctx }) => {
    return loadFazendaResumo(projetoIdFromCtx(ctx));
  }),
  qualidade: projectProcedure.query(async ({ ctx }) => {
    return loadQualidadeDados(projetoIdFromCtx(ctx));
  }),
  hoje: projectProcedure.query(async ({ ctx }) => {
    return loadHojeLeve(projetoIdFromCtx(ctx));
  }),
});
