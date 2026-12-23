/**
 * API tRPC — composição dos routers por domínio.
 * Permissões: publicProcedure → leitura; protectedProcedure → operador+admin; adminProcedure → só admin.
 */
import { router } from "../_core/trpc";
import { systemRouter } from "../_core/systemRouter";
import { adminRouter } from "./admin";
import { andaresRouter } from "./andares";
import { aplicacoesAndarRouter } from "./aplicacoesAndar";
import { aplicacoesCaixaRouter } from "./aplicacoesCaixa";
import { authRouter } from "./auth";
import { caixasAguaRouter } from "./caixasAgua";
import { ciclosRouter } from "./ciclos";
import { cicloRecorrenteRouter } from "./cicloRecorrente";
import { fasesConfigRouter } from "./fasesConfig";
import { fazendaRouter } from "./fazenda";
import { furosRouter } from "./furos";
import { germinacaoRouter } from "./germinacao";
import { inteligenciaRouter } from "./inteligencia";
import { lotesRouter } from "./lotes";
import { manutencoesRouter } from "./manutencoes";
import { medicoesCaixaRouter } from "./medicoesCaixa";
import { perfisRouter } from "./perfis";
import { planosPlantioRouter } from "./planosPlantio";
import { processamentoPerdasRouter } from "./processamentoPerdas";
import { receitasRouter } from "./receitas";
import { registrosColheitaRouter } from "./registrosColheita";
import { regrasRouter } from "./regras";
import { tarefasRouter } from "./tarefas";
import { torresRouter } from "./torres";
import { transplantiosRouter } from "./transplantios";
import { usersRouter } from "./users";
import { variedadesRouter } from "./variedades";
import { visaoRouter } from "./visao";
import { estoqueRouter } from "./estoque";
import { automacaoRouter } from "./automacao";
import { projetosRouter } from "./projetos";
import { bancadasRouter } from "./bancadas";
import { medicoesBancadaRouter } from "./medicoesBancada";
import { aplicacoesBancadaRouter } from "./aplicacoesBancada";
import { caixasBancadaRouter } from "./caixasBancada";
import { chatRouter } from "./chat";
import { custosProducaoRouter } from "./custosProducao";
import { financeiroCfoRouter } from "./financeiroCfo";
import { terceirosRouter } from "./terceiros";
import { comercialRouter } from "./comercial";
import { pushRouter } from "./push";
import { testesRouter } from "./testes";

export const appRouter = router({
  system: systemRouter,
  auth: authRouter,
  projetos: projetosRouter,
  bancadas: bancadasRouter,
  medicoesBancada: medicoesBancadaRouter,
  aplicacoesBancada: aplicacoesBancadaRouter,
  caixasBancada: caixasBancadaRouter,
  fazenda: fazendaRouter,
  variedades: variedadesRouter,
  fasesConfig: fasesConfigRouter,
  torres: torresRouter,
  caixasAgua: caixasAguaRouter,
  medicoesCaixa: medicoesCaixaRouter,
  aplicacoesCaixa: aplicacoesCaixaRouter,
  andares: andaresRouter,
  perfis: perfisRouter,
  furos: furosRouter,
  aplicacoesAndar: aplicacoesAndarRouter,
  germinacao: germinacaoRouter,
  transplantios: transplantiosRouter,
  manutencoes: manutencoesRouter,
  ciclos: ciclosRouter,
  cicloRecorrente: cicloRecorrenteRouter,
  users: usersRouter,
  receitas: receitasRouter,
  tarefas: tarefasRouter,
  registrosColheita: registrosColheitaRouter,
  planosPlantio: planosPlantioRouter,
  processamentoPerdas: processamentoPerdasRouter,
  inteligencia: inteligenciaRouter,
  lotes: lotesRouter,
  visao: visaoRouter,
  regras: regrasRouter,
  admin: adminRouter,
  estoque: estoqueRouter,
  automacao: automacaoRouter,
  chat: chatRouter,
  custosProducao: custosProducaoRouter,
  financeiroCfo: financeiroCfoRouter,
  terceiros: terceirosRouter,
  comercial: comercialRouter,
  push: pushRouter,
  testes: testesRouter,
});

export type AppRouter = typeof appRouter;
