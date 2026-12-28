import { mapaProdutosComerciaisPorIds, produtoForaDaOperacao, sincronizarCatalogoComFichasCusto } from "../custosCatalogoUnificado";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { isOperationalAdminRole } from "@shared/const";
import { getComercialOwnerProjetoId } from "../comercial/owner-projeto";
import { CAMPOS_PERDA, ehMixReceita } from "@shared/custosInsumo";
import { receitaResolvidaDoProduto } from "../custosMixReceitaDb";
import { gramasTotaisReceita } from "@shared/custosMixReceita";
import {
  CATEGORIAS_PRODUTO_CUSTO,
  MIX_SEM_RECEITA,
  MIX_SEM_CUSTO,
  LOGISTICA_PERCENTUAL_PADRAO,
  TIPOS_COMPONENTE_CUSTO,
  TIPOS_ETAPA_PROCESSO,
  TIPOS_FICHA_CUSTO_PRODUTO,
  UNIDADES_VENDA_PRODUTO,
  deduplicarEtapasLogistica,
  type TipoComponenteCusto,
  type TipoEtapaProcesso,
  type TipoFichaCustoProduto,
  MODOS_COMPRA_MP,
  type ModoCompraMp,
  parseOrcamentosCompraKg,
  mediaOrcamentosCompraKg,
  precoCompraKgEfetivo,
} from "@shared/custosProduto";
import { REGIMES_MO_ETAPA, mapaCustoHoraProcessamento, type RegimeMoEtapa } from "@shared/custosMoEquipe";
import {
  calcularLinhaProcessoIndustrial,
  configFromProcessoModelo,
  FAMILIAS_PROCESSO_MODELO,
  type FamiliaProcessoModelo,
} from "@shared/custosLinhaProcessoIndustrial";
import {
  avisosMapeamentoProduto,
  etapasProcessoDeModelo,
  etapasProcessoPadraoParaPerfil,
  inferirCategoriaProdutoCusto,
  inferirPerfilProcessoSugerido,
  PERFIS_PROCESSO_PRODUTO,
  sugerirMapeamentoProduto,
  type CustosProdutoProcessoConfig,
  type EtapaProcessoPadrao,
  type MapeamentoProdutoComercial,
} from "@shared/custosProdutoProcessoPadrao";
import {
  adminCustosProducaoProjectProcedure,
  commercialEditorCustosProducaoProjectProcedure,
  custosProducaoModuleProcedure,
  projetoIdFromCtx,
  router,
} from "../_core/trpc";
import {
  consultarPrecoContaAzul, exigirProjetoComercial, margensPublicadas,
  produtoPrecoInput, publicarPrecoContaAzul, publicarPrecoInput,
} from "../custosPrecoContaAzul";
import * as custosProdutoDb from "../custosProdutoDb";
import * as processoDb from "../custosProdutoProcessoDb";
import * as modelosDb from "../custosProdutoProcessoModelosDb";
import * as mapDb from "../custosProdutoComercialMapDb";
import {
  etapasDbEquivalemAoModelo,
  etapasDoVinculo,
  repararMapeamentoComercialProdutos,
  resolverMapeamentoEfetivo,
  salvarVinculosAlterados,
} from "../custosProdutoModeloSync";
import { getComercialPrisma } from "../comercial/db";
import type {
  CustoProdutoComponenteRow,
  CustoProdutoEtapaRow,
  CustoProdutoFichaRow,
  InsertCustoProdutoFicha,
} from "../../drizzle/schema";
import {
  calcularFichaCompleta,
  calcularFichaFromRows,
  catalogosCustosProduto,
  registrarPrecosBaseCatalogo,
  type CalcularFichaOptions,
} from "../custosProdutoResolver";

const tipoFichaZ = z.enum(TIPOS_FICHA_CUSTO_PRODUTO);
const categoriaZ = z.enum(CATEGORIAS_PRODUTO_CUSTO);
const unidadeZ = z.enum(UNIDADES_VENDA_PRODUTO);
const tipoCompZ = z.enum(TIPOS_COMPONENTE_CUSTO);
const tipoEtapaZ = z.enum(TIPOS_ETAPA_PROCESSO);
const regimeMoZ = z.enum(REGIMES_MO_ETAPA);
const modoCompraMpZ = z.enum(MODOS_COMPRA_MP);

const perfilZ = z.enum(PERFIS_PROCESSO_PRODUTO);
const familiaModeloZ = z.enum(FAMILIAS_PROCESSO_MODELO);

const custoMaquinaInput = z.object({
  ativo: z.boolean(),
  potenciaKw: z.number().nonnegative(),
  modoContinuo: z.boolean(),
  minutosCiclo: z.number().nonnegative(),
  kgPorCiclo: z.number().positive(),
  tarifaKwh: z.number().nonnegative().nullable(),
  depreciacaoReaisKg: z.number().nonnegative(),
  consumiveisReaisKg: z.number().nonnegative(),
});

const operadorLinhaZ = z.object({
  id: z.string().min(1).max(32),
  nome: z.string().min(1).max(120),
  regimeMo: regimeMoZ.default("qualquer"),
});

const linhaProcessoInput = z.object({
  usarEquipesMo: z.boolean().default(true),
  custoHoraMo: z.number().nonnegative(),
  tarifaKwh: z.number().positive().default(0.75),
  operadores: z
    .array(operadorLinhaZ)
    .min(1)
    .default([{ id: "1", nome: "Operador 1", regimeMo: "qualquer" }]),
  pesPorUnidadeRef: z.number().nonnegative(),
  kgPorUnidadeRef: z.number().nonnegative().default(0),
  colheitaMinPorUn: z.number().nonnegative().default(0),
  colheitaOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  desfolhagemSegPorPe: z.number().nonnegative(),
  desfolhagemOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  preLavagemKgHora: z.number().nonnegative(),
  preLavagemEficienciaPct: z.number().min(0).max(100),
  preLavagemOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  preLavagemConsumiveisReaisKg: z.number().nonnegative().default(0),
  preLavagemMaquina: custoMaquinaInput.default({
    ativo: false,
    potenciaKw: 0,
    modoContinuo: true,
    minutosCiclo: 0,
    kgPorCiclo: 1,
    tarifaKwh: null,
    depreciacaoReaisKg: 0,
    consumiveisReaisKg: 0,
  }),
  lavagemKgHora: z.number().nonnegative(),
  lavagemEficienciaPct: z.number().min(0).max(100),
  lavagemAcompanhaPreLavagem: z.boolean().optional(),
  lavagemUsaMo: z.boolean().default(false),
  lavagemOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  lavagemMaquina: custoMaquinaInput,
  enxagueSeg: z.number().nonnegative(),
  enxagueKg: z.number().positive(),
  enxagueOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  enxagueConsumiveisReaisKg: z.number().nonnegative().default(0),
  secagemSegOperador: z.number().nonnegative(),
  secagemKg: z.number().positive(),
  secagemOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  secagemMaquina: custoMaquinaInput,
  embalagemMinPorUn: z.number().nonnegative(),
  embalagemOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  selagemMinPorCiclo: z.number().nonnegative(),
  selagemUnPorCiclo: z.number().positive(),
  selagemOperadorIds: z.array(z.string().min(1)).min(1).default(["1"]),
  selagemMaquina: custoMaquinaInput.default({
    ativo: false,
    potenciaKw: 0,
    modoContinuo: false,
    minutosCiclo: 0,
    kgPorCiclo: 1,
    tarifaKwh: null,
    depreciacaoReaisKg: 0,
    consumiveisReaisKg: 0,
  }),
  rotuloEtapaColheita: z.string().max(64).optional(),
  rotuloEtapaCorte: z.string().max(64).optional(),
});

const processoModeloInput = z.object({
  id: z.number().int().positive().optional(),
  nome: z.string().min(1).max(120),
  slug: z.string().max(64).optional(),
  descricao: z.string().max(2000).nullable().optional(),
  familia: familiaModeloZ.default("folhosas"),
  isDefault: z.boolean().default(false),
  kgReferenciaMes: z.number().positive().nullable().optional(),
  embalagemMicroverdeUn: z.number().nonnegative(),
  embalagemOutrosUn: z.number().nonnegative(),
  adesivoCustoUn: z.number().nonnegative().nullable().optional(),
  regimeMoPadrao: regimeMoZ.default("qualquer"),
  incluirAdesivo: z.boolean().default(true),
  linhaProcesso: linhaProcessoInput,
});

const processoConfigInput = z.object({
  embalagemMicroverdeUn: z.number().nonnegative(),
  embalagemOutrosUn: z.number().nonnegative(),
  lavagemReaisKg: z.number().nonnegative().nullable().optional(),
  lavagemMinutosUn: z.number().nonnegative().nullable().optional(),
  embalagemMinutosUn: z.number().nonnegative().nullable().optional(),
  corteMinutosUn: z.number().nonnegative().nullable().optional(),
  adesivoCustoUn: z.number().nonnegative().nullable().optional(),
  regimeMoPadrao: regimeMoZ.default("qualquer"),
  incluirAdesivo: z.boolean().default(true),
  logisticaPercentualPadrao: z.number().nonnegative().default(LOGISTICA_PERCENTUAL_PADRAO),
  linhaProcesso: linhaProcessoInput.optional().nullable(),
});

const mapeamentoInput = z.object({
  produtoComercialId: z.string().min(1).max(64),
  categoriaCusto: categoriaZ,
  perfilProcesso: perfilZ,
  kgPorUnidade: z.number().positive().nullable(),
  modoCompraMp: modoCompraMpZ,
  processoModeloId: z.number().int().positive().nullable(),
});

function etapasPadraoParaDb(etapas: EtapaProcessoPadrao[]) {
  return etapas.map((e, i) => ({
    tipo: e.tipo as TipoEtapaProcesso,
    nome: e.nome,
    custoPorUnidade: String(e.custoPorUnidade),
    custoPorKgProcessado: e.custoPorKgProcessado != null ? String(e.custoPorKgProcessado) : null,
    custoPercentual: e.custoPercentual != null ? String(e.custoPercentual) : null,
    minutosPorUnidade: e.minutosPorUnidade != null ? String(e.minutosPorUnidade) : null,
    regimeMo: e.regimeMo,
    ordem: i,
  }));
}

function previewProcesso(config: CustosProdutoProcessoConfig) {
  return {
    microverde_embalagem: etapasProcessoPadraoParaPerfil("microverde_embalagem", "microverde", config),
    colheita_embalagem: etapasProcessoPadraoParaPerfil("colheita_embalagem", "outros", config),
    sacola_sem_selagem: etapasProcessoPadraoParaPerfil("sacola_sem_selagem", "outros", config),
    lavagem_embalagem: etapasProcessoPadraoParaPerfil("lavagem_embalagem", "alface", config),
    lavagem_corte_embalagem: etapasProcessoPadraoParaPerfil(
      "lavagem_corte_embalagem",
      "alface",
      config,
    ),
  };
}

async function mapaHoraProjeto(projetoId: number) {
  const moEquipeDb = await import("../custosMoEquipeDb");
  const { mapMoEquipeRowToInput } = await import("../moEquipeMapper");
  const [equipesRows, modoMo] = await Promise.all([
    moEquipeDb.listMoEquipes(projetoId),
    moEquipeDb.getModoCustoMoEquipe(projetoId),
  ]);
  return mapaCustoHoraProcessamento(equipesRows.map(mapMoEquipeRowToInput), modoMo);
}

function resolverMapeamentoProduto(
  produtoComercialId: string,
  nome: string,
  categoriaComercial: string | null,
  map: Map<string, MapeamentoProdutoComercial>,
): MapeamentoProdutoComercial {
  return resolverMapeamentoEfetivo(produtoComercialId, nome, categoriaComercial, map);
}

const componenteInput = z.object({
  tipo: tipoCompZ,
  variedadeId: z.number().int().positive().optional().nullable(),
  estoqueItemId: z.number().int().positive().optional().nullable(),
  produtoComercialId: z.string().optional().nullable(),
  componenteFichaId: z.number().int().positive().optional().nullable(),
  nomeManual: z.string().max(200).optional().nullable(),
  quantidadePorUnidade: z.number().positive(),
  unidadeComponente: z.string().max(32).default("kg"),
  custoUnitarioManual: z.number().nonnegative().optional().nullable(),
  ordem: z.number().int().optional(),
});

const etapaInput = z.object({
  tipo: tipoEtapaZ,
  nome: z.string().min(1).max(160),
  custoPorUnidade: z.number().nonnegative().default(0),
  custoPorKgProcessado: z.number().nonnegative().optional().nullable(),
  custoPercentual: z.number().min(0).max(100).optional().nullable(),
  minutosPorUnidade: z.number().nonnegative().optional().nullable(),
  regimeMo: regimeMoZ.optional().default("qualquer"),
  ordem: z.number().int().optional(),
});

const fichaInput = z
  .object({
    id: z.number().int().positive().optional(),
    tipo: tipoFichaZ,
    categoria: categoriaZ.default("outros"),
    nome: z.string().min(1).max(200),
    produtoComercialId: z.string().max(64).optional().nullable(),
    unidadeVenda: unidadeZ.default("unidade"),
    precoVendaReferencia: z.number().nonnegative().optional().nullable(),
    precoVendaReferenciaModo: z.enum(["automatico", "manual"]).optional().default("automatico"),
    orcamentosCompraKg: z.array(z.number().positive()).max(3).optional(),
    precoCompraKg: z.number().nonnegative().optional().nullable(),
    custoCompraUn: z.number().nonnegative().optional().nullable(),
    modoCompraMp: modoCompraMpZ.optional().default("kg"),
    unidadesMpPorUnidade: z.number().positive().optional().nullable(),
    kgPorUnidadeCompra: z.number().positive().optional().nullable(),
    kgBrutoPorUnidade: z.number().nonnegative().optional().nullable(),
    perdaLavagemPct: z.number().min(0).max(100).optional().nullable(),
    perdaDescasquePct: z.number().min(0).max(100).optional().nullable(),
    perdaSelecaoPct: z.number().min(0).max(100).optional().nullable(),
    variedadeId: z.number().int().positive().optional().nullable(),
    kgColhidoPorPlanta: z.number().nonnegative().optional().nullable(),
    kgProducaoPorUnidade: z.number().nonnegative().optional().nullable(),
    insumoId: z.number().int().positive().optional().nullable(),
    observacoes: z.string().max(4000).optional().nullable(),
    ordem: z.number().int().optional(),
    ativo: z.boolean().optional(),
    componentes: z.array(componenteInput).default([]),
    etapas: z.array(etapaInput).default([]),
    etapasModoManual: z.boolean().optional().default(false),
    processoModeloId: z.number().int().positive().nullable().optional(),
    perfilProcesso: perfilZ.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.ativo === false) return;
    if (val.tipo === "producao_propria" && !ehMixReceita(val)) {
      if (val.variedadeId == null || val.kgColhidoPorPlanta == null || val.kgProducaoPorUnidade == null) {
        ctx.addIssue({
          code: "custom",
          message: "Produção própria exige variedade, kg colhido/planta e kg usado por unidade.",
        });
      }
    }
  });

/** Revenda ativa sem insumo precisa de preço próprio — exceto quando o custo vem da receita do mix. */
function erroMateriaPrimaFicha(val: z.infer<typeof fichaInput>): string | null {
  if (val.ativo === false || val.insumoId != null) return null;
  const precisaMp =
    val.tipo === "revenda_processada" || (val.tipo === "manual" && val.produtoComercialId);
  if (!precisaMp) return null;
  if ((val.modoCompraMp ?? "kg") === "unidade") {
    return val.custoCompraUn == null || val.custoCompraUn <= 0
      ? "Revenda (compra/un): informe o preço por unidade de matéria-prima."
      : null;
  }
  const precoEfetivo = precoCompraKgEfetivo({
    orcamentosCompraKg: val.orcamentosCompraKg,
    precoCompraKg: val.precoCompraKg,
  });
  return precoEfetivo == null || precoEfetivo <= 0 || val.kgBrutoPorUnidade == null
    ? "Revenda (compra/kg): informe ao menos 1 orçamento R$/kg (> 0) e kg final vendido por unidade."
    : null;
}

function fichaPayload(pid: number, input: z.infer<typeof fichaInput>): InsertCustoProdutoFicha {
  const orcamentos = parseOrcamentosCompraKg(input.orcamentosCompraKg);
  const precoCompraKg = precoCompraKgEfetivo({
    orcamentosCompraKg: orcamentos,
    precoCompraKg: input.precoCompraKg,
  });
  return {
    projetoId: pid,
    tipo: input.tipo as TipoFichaCustoProduto,
    categoria: input.categoria,
    nome: input.nome,
    produtoComercialId: input.produtoComercialId ?? null,
    unidadeVenda: input.unidadeVenda,
    precoVendaReferencia:
      input.precoVendaReferencia != null ? String(input.precoVendaReferencia) : null,
    precoVendaReferenciaModo: input.precoVendaReferenciaModo ?? "automatico",
    orcamentosCompraKg: orcamentos.length > 0 ? JSON.stringify(orcamentos) : null,
    precoCompraKg: precoCompraKg != null ? String(precoCompraKg) : null,
    custoCompraUn: input.custoCompraUn != null ? String(input.custoCompraUn) : null,
    modoCompraMp: (input.modoCompraMp ?? "kg") as ModoCompraMp,
    unidadesMpPorUnidade:
      input.unidadesMpPorUnidade != null ? String(input.unidadesMpPorUnidade) : null,
    kgPorUnidadeCompra:
      input.kgPorUnidadeCompra != null ? String(input.kgPorUnidadeCompra) : null,
    kgBrutoPorUnidade: input.kgBrutoPorUnidade != null ? String(input.kgBrutoPorUnidade) : null,
    perdaLavagemPct: input.perdaLavagemPct != null ? String(input.perdaLavagemPct) : null,
    perdaDescasquePct: input.perdaDescasquePct != null ? String(input.perdaDescasquePct) : null,
    perdaSelecaoPct: input.perdaSelecaoPct != null ? String(input.perdaSelecaoPct) : null,
    variedadeId: input.variedadeId ?? null,
    kgColhidoPorPlanta: input.kgColhidoPorPlanta != null ? String(input.kgColhidoPorPlanta) : null,
    kgProducaoPorUnidade:
      input.kgProducaoPorUnidade != null ? String(input.kgProducaoPorUnidade) : null,
    insumoId: input.insumoId ?? null,
    observacoes: input.observacoes ?? null,
    ordem: input.ordem ?? 0,
    ativo: input.ativo ?? true,
  };
}

function calcularFichaOptsFromInput(input: z.infer<typeof fichaInput>): CalcularFichaOptions {
  const processo: NonNullable<CalcularFichaOptions["processo"]> = {};
  if (input.perfilProcesso) processo.perfilProcesso = input.perfilProcesso;
  if (input.processoModeloId !== undefined) processo.processoModeloId = input.processoModeloId ?? null;
  if (input.categoria) processo.categoriaCusto = input.categoria;

  return {
    usarEtapasInformadas: input.etapasModoManual ?? false,
    processo: Object.keys(processo).length > 0 ? processo : undefined,
  };
}

function componentesRowsFromInput(
  input: z.infer<typeof fichaInput>,
  fichaId: number,
): CustoProdutoComponenteRow[] {
  return input.componentes.map((c, i) => ({
    id: i,
    fichaId,
    tipo: c.tipo as TipoComponenteCusto,
    variedadeId: c.variedadeId ?? null,
    estoqueItemId: c.estoqueItemId ?? null,
    produtoComercialId: c.produtoComercialId ?? null,
    componenteFichaId: c.componenteFichaId ?? null,
    nomeManual: c.nomeManual ?? null,
    quantidadePorUnidade: String(c.quantidadePorUnidade),
    unidadeComponente: c.unidadeComponente,
    custoUnitarioManual: c.custoUnitarioManual != null ? String(c.custoUnitarioManual) : null,
    ordem: c.ordem ?? i,
  }));
}

function etapasRowsFromInput(
  input: z.infer<typeof fichaInput>,
  fichaId: number,
): CustoProdutoEtapaRow[] {
  return deduplicarEtapasLogistica(input.etapas).map((e, i) => ({
    id: i,
    fichaId,
    tipo: e.tipo as TipoEtapaProcesso,
    nome: e.nome,
    custoPorUnidade: String(e.custoPorUnidade),
    custoPorKgProcessado: e.custoPorKgProcessado != null ? String(e.custoPorKgProcessado) : null,
    custoPercentual: e.custoPercentual != null ? String(e.custoPercentual) : null,
    minutosPorUnidade: e.minutosPorUnidade != null ? String(e.minutosPorUnidade) : null,
    regimeMo: (e.regimeMo ?? "qualquer") as RegimeMoEtapa,
    ordem: e.ordem ?? i,
  }));
}

function fichaFakeFromInput(
  pid: number,
  input: z.infer<typeof fichaInput>,
  payload: InsertCustoProdutoFicha,
): CustoProdutoFichaRow {
  return {
    id: 0,
    projetoId: payload.projetoId,
    consolidadaEmFichaId: null,
    tipo: payload.tipo ?? input.tipo,
    categoria: payload.categoria ?? input.categoria,
    nome: payload.nome,
    produtoComercialId: payload.produtoComercialId ?? null,
    unidadeVenda: payload.unidadeVenda ?? input.unidadeVenda,
    precoVendaReferencia: payload.precoVendaReferencia ?? null,
    precoVendaReferenciaModo: payload.precoVendaReferenciaModo ?? "automatico",
    orcamentosCompraKg: payload.orcamentosCompraKg ?? null,
    precoCompraKg: payload.precoCompraKg ?? null,
    custoCompraUn: payload.custoCompraUn ?? null,
    modoCompraMp: payload.modoCompraMp ?? "kg",
    unidadesMpPorUnidade: payload.unidadesMpPorUnidade ?? null,
    kgPorUnidadeCompra: payload.kgPorUnidadeCompra ?? null,
    kgBrutoPorUnidade: payload.kgBrutoPorUnidade ?? null,
    perdaLavagemPct: payload.perdaLavagemPct ?? null,
    perdaDescasquePct: payload.perdaDescasquePct ?? null,
    perdaSelecaoPct: payload.perdaSelecaoPct ?? null,
    variedadeId: payload.variedadeId ?? null,
    kgColhidoPorPlanta: payload.kgColhidoPorPlanta ?? null,
    kgProducaoPorUnidade: payload.kgProducaoPorUnidade ?? null,
    insumoId: payload.insumoId ?? null,
    observacoes: payload.observacoes ?? null,
    ordem: payload.ordem ?? 0,
    ativo: payload.ativo ?? true,
    createdAt: new Date(),
    updatedAt: new Date(),
  } satisfies CustoProdutoFichaRow;
}

const precosCaProcedure = adminCustosProducaoProjectProcedure.use(async ({ ctx, next }) => {
  await exigirProjetoComercial(projetoIdFromCtx(ctx), ctx.projetoModulos?.comercial);
  return next({ ctx });
});

export const custosProdutoSubRouter = router({
  margensContaAzul: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const projetoId = projetoIdFromCtx(ctx);
    if (!isOperationalAdminRole(ctx.user?.role) || !ctx.projetoModulos?.comercial ||
        projetoId !== await getComercialOwnerProjetoId()) return null;
    return margensPublicadas(projetoId);
  }),

  consultarPrecoContaAzul: precosCaProcedure.input(produtoPrecoInput).mutation(({ ctx, input }) =>
    consultarPrecoContaAzul(projetoIdFromCtx(ctx), input)),

  atualizarPrecoContaAzul: precosCaProcedure.input(publicarPrecoInput).mutation(({ ctx, input }) =>
    publicarPrecoContaAzul(projetoIdFromCtx(ctx), ctx.user.id, input)),

  catalogos: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    return catalogosCustosProduto(projetoIdFromCtx(ctx));
  }),

  listarFichas: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    await sincronizarCatalogoComFichasCusto(pid);
    await repararMapeamentoComercialProdutos(pid);
    const fichas = await custosProdutoDb.listCustosProdutoFichas(pid);
    const ids = fichas.map((f) => f.id);
    const prodIds = fichas
      .map((f) => f.produtoComercialId)
      .filter((id): id is string => Boolean(id));
    const [componentes, etapas, produtosMap] = await Promise.all([
      custosProdutoDb.listComponentesByFichaIds(ids),
      custosProdutoDb.listEtapasByFichaIds(ids),
      mapaProdutosComerciaisPorIds(prodIds),
    ]);
    registrarPrecosBaseCatalogo(produtosMap.values());
    const compByFicha = new Map<number, typeof componentes>();
    const etapByFicha = new Map<number, typeof etapas>();
    for (const c of componentes) {
      const arr = compByFicha.get(c.fichaId) ?? [];
      arr.push(c);
      compByFicha.set(c.fichaId, arr);
    }
    for (const e of etapas) {
      const arr = etapByFicha.get(e.fichaId) ?? [];
      arr.push(e);
      etapByFicha.set(e.fichaId, arr);
    }
    // Preserva o vínculo e o custo para consultas de vendas antigas.
    const operacionais = fichas.filter(f => f.ativo || !f.produtoComercialId ||
      !produtoForaDaOperacao(produtosMap.get(f.produtoComercialId)));
    const itens = await Promise.all(
      operacionais.map(async (f) => {
        const resultado = await calcularFichaCompleta(pid, f);
        return {
          ficha: f,
          produtoComercial: f.produtoComercialId ? (produtosMap.get(f.produtoComercialId) ?? null) : null,
          componentes: compByFicha.get(f.id) ?? [],
          etapas: etapByFicha.get(f.id) ?? [],
          resultado,
        };
      }),
    );
    return itens;
  }),

  sincronizarPrecoVendaReferencia: custosProducaoModuleProcedure
    .input(
      z.object({
        inicio: z.coerce.date(),
        fim: z.coerce.date(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { sincronizarPrecoVendaReferenciaDasVendas } = await import("../custosPrecoVendaMedioCa");
      return sincronizarPrecoVendaReferenciaDasVendas(projetoIdFromCtx(ctx), input.inicio, input.fim);
    }),

  obterFicha: custosProducaoModuleProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const ficha = await custosProdutoDb.getCustoProdutoFichaById(pid, input.id);
      if (!ficha) return null;
      const [componentes, etapas] = await Promise.all([
        custosProdutoDb.listComponentesByFichaIds([ficha.id]),
        custosProdutoDb.listEtapasByFichaIds([ficha.id]),
      ]);
      const resultado = await calcularFichaCompleta(pid, ficha);
      return { ficha, componentes, etapas, resultado };
    }),

  salvarFicha: commercialEditorCustosProducaoProjectProcedure
    .input(fichaInput)
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const payload = fichaPayload(pid, input);
      if (input.id && !(await custosProdutoDb.getCustoProdutoFichaById(pid, input.id))) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Ficha ausente ou já consolidada. Atualize a lista." });
      }
      if (input.produtoComercialId) {
        const produto = await getComercialPrisma().produtoComercial.findUnique({
          where: { id: input.produtoComercialId },
          select: { nome: true, contaAzulProdutoId: true, ativo: true, importadoOperacao: true },
        });
        if (!produto) throw new TRPCError({ code: "NOT_FOUND", message: "Produto comercial não encontrado." });
        if (payload.ativo && produtoForaDaOperacao(produto)) {
          throw new TRPCError({ code: "CONFLICT", message: "Este produto saiu da operação. Selecione a apresentação atual." });
        }
        if (produto.contaAzulProdutoId) payload.nome = produto.nome.trim();
      }
      const mix = await receitaResolvidaDoProduto(pid, payload.produtoComercialId);
      if (mix || ehMixReceita(payload)) {
        if (payload.ativo && !mix) {
          throw new TRPCError({ code: "BAD_REQUEST", message: MIX_SEM_RECEITA });
        }
        if (payload.ativo && mix?.componentes.some(c => c.alerta)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: MIX_SEM_CUSTO });
        }
        input = {
          ...input,
          componentes: [],
          kgBrutoPorUnidade: mix ? gramasTotaisReceita(mix.receita) / 1000 : input.kgBrutoPorUnidade,
        };
        payload.tipo = "mix";
        payload.insumoId = null;
        if (mix) payload.kgBrutoPorUnidade = String(input.kgBrutoPorUnidade);
      } else {
        const erroMp = erroMateriaPrimaFicha(input);
        if (erroMp) throw new TRPCError({ code: "BAD_REQUEST", message: erroMp });
      }
      const calcOpts = calcularFichaOptsFromInput(input);
      let fichaId = input.id;
      if (fichaId) {
        await custosProdutoDb.updateCustoProdutoFicha(pid, fichaId, payload);
      } else {
        fichaId = await custosProdutoDb.insertCustoProdutoFicha(payload);
      }
      await custosProdutoDb.replaceComponentesEtapas(
        fichaId,
        input.componentes.map((c, i) => ({
          tipo: c.tipo as TipoComponenteCusto,
          variedadeId: c.variedadeId ?? null,
          estoqueItemId: c.estoqueItemId ?? null,
          produtoComercialId: c.produtoComercialId ?? null,
          componenteFichaId: c.componenteFichaId ?? null,
          nomeManual: c.nomeManual ?? null,
          quantidadePorUnidade: String(c.quantidadePorUnidade),
          unidadeComponente: c.unidadeComponente,
          custoUnitarioManual:
            c.custoUnitarioManual != null ? String(c.custoUnitarioManual) : null,
          ordem: c.ordem ?? i,
        })),
        deduplicarEtapasLogistica(input.etapas).map((e, i) => ({
          tipo: e.tipo as TipoEtapaProcesso,
          nome: e.nome,
          custoPorUnidade: String(e.custoPorUnidade),
          custoPorKgProcessado:
            e.custoPorKgProcessado != null ? String(e.custoPorKgProcessado) : null,
          custoPercentual:
            e.custoPercentual != null ? String(e.custoPercentual) : null,
          minutosPorUnidade:
            e.minutosPorUnidade != null ? String(e.minutosPorUnidade) : null,
          regimeMo: (e.regimeMo ?? "qualquer") as RegimeMoEtapa,
          ordem: e.ordem ?? i,
        })),
      );
      if (input.produtoComercialId && (input.processoModeloId != null || input.perfilProcesso)) {
        await mapDb.upsertComercialMap(pid, [
          {
            produtoComercialId: input.produtoComercialId,
            categoriaCusto: input.categoria,
            perfilProcesso: input.perfilProcesso ?? "colheita_embalagem",
            kgPorUnidade: input.kgBrutoPorUnidade ?? null,
            modoCompraMp: input.modoCompraMp ?? "kg",
            processoModeloId: input.processoModeloId ?? null,
          },
        ]);
      }
      const ficha = await custosProdutoDb.getCustoProdutoFichaById(pid, fichaId);
      if (!ficha) throw new Error("Ficha não encontrada após salvar");
      const componentes = componentesRowsFromInput(input, fichaId);
      const etapas = etapasRowsFromInput(input, fichaId);
      const resultado = await calcularFichaFromRows(pid, ficha, componentes, etapas, calcOpts);
      return { id: fichaId, resultado };
    }),

  excluirFicha: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await custosProdutoDb.deleteCustoProdutoFicha(projetoIdFromCtx(ctx), input.id);
      return { success: true };
    }),

  alterarAtivoTodasFichas: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ ativo: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      if (!input.ativo) {
        await custosProdutoDb.setAtivoTodasFichas(pid, false);
        const fichas = await custosProdutoDb.listCustosProdutoFichas(pid);
        return { atualizadas: fichas.length, ignoradas: 0 };
      }
      const fichas = await custosProdutoDb.listCustosProdutoFichas(pid);
      const produtos = await mapaProdutosComerciaisPorIds(
        fichas.flatMap(f => !f.ativo && f.produtoComercialId ? [f.produtoComercialId] : []),
      );
      const idsAtivar: number[] = [];
      let ignoradas = 0;
      for (const ficha of fichas) {
        const jaAtiva = Boolean(ficha.ativo);
        if (jaAtiva) continue;
        if (ficha.produtoComercialId) {
          const produto = produtos.get(ficha.produtoComercialId);
          if (!produto || produtoForaDaOperacao(produto)) {
            ignoradas++;
            continue;
          }
        }
        const resultado = await calcularFichaCompleta(pid, ficha);
        if ((resultado.alertas?.length ?? 0) > 0) {
          ignoradas += 1;
          continue;
        }
        idsAtivar.push(ficha.id);
      }
      await custosProdutoDb.setAtivoFichasPorIds(pid, idsAtivar, true);
      return { atualizadas: idsAtivar.length, ignoradas };
    }),

  simularCusto: custosProducaoModuleProcedure
    .input(fichaInput.omit({ id: true }).safeExtend({
      simulacaoInsumo: z.object({
        compra: z.object({ modoCompra: modoCompraMpZ, preco: z.number().positive() }).optional(),
        perdasZeradas: z.array(z.enum(CAMPOS_PERDA)).max(CAMPOS_PERDA.length).optional(),
      }).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const payload = fichaPayload(pid, input);
      const fichaFake = fichaFakeFromInput(pid, input, payload);
      const componentes = componentesRowsFromInput(input, 0);
      const etapas = etapasRowsFromInput(input, 0);
      return calcularFichaFromRows(pid, fichaFake, componentes, etapas, {
        ...calcularFichaOptsFromInput(input),
        simulacaoInsumo: input.simulacaoInsumo,
      });
    }),

  processoConfig: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const [config, modelos, mapaHora] = await Promise.all([
      processoDb.getProcessoConfig(pid),
      modelosDb.listProcessoModelos(pid),
      mapaHoraProjeto(pid),
    ]);
    const padrao = modelos.find((m) => m.isDefault) ?? modelos[0] ?? null;
    return {
      config,
      modelos,
      mapaHora,
      preview: previewProcesso(padrao ? configFromProcessoModelo(padrao) : config),
    };
  }),

  deducoesVenda: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const { resolverDeducoesVenda } = await import("../custosDeducoesVendaDb");
    return resolverDeducoesVenda(pid);
  }),

  salvarDeducoesVenda: commercialEditorCustosProducaoProjectProcedure
    .input(
      z.object({
        impostoPct: z.number().min(0).max(60),
        taxaBoletoReais: z.number().min(0).max(1000),
        pctVendasBoleto: z.number().min(0).max(100),
        unidadesModo: z.enum(["auto", "manual"]),
        unidadesPorVendaManual: z.number().positive().max(100000).nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      if (input.unidadesModo === "manual" && input.unidadesPorVendaManual == null) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Informe as unidades por venda ou use a média automática.",
        });
      }
      const { salvarDeducoesVendaConfig, resolverDeducoesVenda } = await import("../custosDeducoesVendaDb");
      await salvarDeducoesVendaConfig(pid, input);
      return resolverDeducoesVenda(pid);
    }),

  listarProcessoModelos: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const [modelos, mapaHora] = await Promise.all([
      modelosDb.listProcessoModelos(pid),
      mapaHoraProjeto(pid),
    ]);
    return {
      modelos: modelos.map((m) => ({
        ...m,
        calc: calcularLinhaProcessoIndustrial(m.linhaProcesso, mapaHora),
      })),
      mapaHora,
    };
  }),

  salvarProcessoModelo: commercialEditorCustosProducaoProjectProcedure
    .input(processoModeloInput)
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const mapaHora = await mapaHoraProjeto(pid);
      const modeloAnterior = input.id ? await modelosDb.getProcessoModeloById(pid, input.id) : null;
      const padraoAnterior = input.isDefault && !modeloAnterior?.isDefault
        ? await modelosDb.getDefaultProcessoModelo(pid)
        : null;
      const saved = await modelosDb.salvarProcessoModelo(
        pid,
        {
          id: input.id,
          nome: input.nome,
          slug: input.nome,
          descricao: input.descricao ?? null,
          familia: input.familia as FamiliaProcessoModelo,
          isDefault: input.isDefault,
          kgReferenciaMes: input.kgReferenciaMes ?? null,
          embalagemMicroverdeUn: input.embalagemMicroverdeUn,
          embalagemOutrosUn: input.embalagemOutrosUn,
          adesivoCustoUn: input.adesivoCustoUn ?? null,
          regimeMoPadrao: input.regimeMoPadrao,
          incluirAdesivo: input.incluirAdesivo,
          linhaProcesso: input.linhaProcesso,
        },
        mapaHora,
      );
      const { sincronizarFichasComModeloProcesso } = await import("../custosProdutoModeloSync");
      const fichasSync = await sincronizarFichasComModeloProcesso(pid, {
        processoModeloId: saved.id,
        isDefault: saved.isDefault,
        modeloAnterior,
        padraoAnterior,
      });
      return {
        modelo: saved,
        calc: calcularLinhaProcessoIndustrial(saved.linhaProcesso, mapaHora),
        preview: previewProcesso(configFromProcessoModelo(saved)),
        fichasSync,
      };
    }),

  excluirProcessoModelo: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      if ((await mapDb.listComercialMap(pid)).some((m) => m.processoModeloId === input.id)) {
        throw new TRPCError({ code: "CONFLICT", message: "Transfira os produtos vinculados antes de excluir o processo." });
      }
      await modelosDb.excluirProcessoModelo(pid, input.id);
      return { success: true };
    }),

  definirProcessoModeloPadrao: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const padraoAnterior = await modelosDb.getDefaultProcessoModelo(pid);
      const modeloAnterior = await modelosDb.getProcessoModeloById(pid, input.id);
      if (!modeloAnterior) throw new TRPCError({ code: "NOT_FOUND", message: "Modelo não encontrado." });
      const saved = await modelosDb.definirProcessoModeloPadrao(pid, input.id);
      const { sincronizarFichasComModeloProcesso } = await import("../custosProdutoModeloSync");
      const fichasSync = await sincronizarFichasComModeloProcesso(pid, {
        processoModeloId: saved.id,
        isDefault: true,
        modeloAnterior,
        padraoAnterior,
      });
      return { modelo: saved, fichasSync };
    }),

  salvarProcessoConfig: commercialEditorCustosProducaoProjectProcedure
    .input(processoConfigInput)
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const config = await processoDb.setProcessoConfig(pid, {
        embalagemMicroverdeUn: input.embalagemMicroverdeUn,
        embalagemOutrosUn: input.embalagemOutrosUn,
        lavagemReaisKg: input.lavagemReaisKg ?? null,
        lavagemMinutosUn: input.lavagemMinutosUn ?? null,
        embalagemMinutosUn: input.embalagemMinutosUn ?? null,
        corteMinutosUn: input.corteMinutosUn ?? null,
        adesivoCustoUn: input.adesivoCustoUn ?? null,
        regimeMoPadrao: input.regimeMoPadrao,
        incluirAdesivo: input.incluirAdesivo,
        logisticaPercentualPadrao: input.logisticaPercentualPadrao,
        linhaProcesso: input.linhaProcesso ?? null,
      });
      const { sincronizarFichasComProcessoConfig } = await import("../custosProdutoModeloSync");
      const fichasSync = await sincronizarFichasComProcessoConfig(pid);
      return { config, preview: previewProcesso(config), fichasSync };
    }),

  listarProdutosComercial: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const [fichas, mapRows, modelos, mapaHora] = await Promise.all([
      custosProdutoDb.listCustosProdutoFichas(pid),
      mapDb.listComercialMap(pid),
      modelosDb.listProcessoModelos(pid),
      mapaHoraProjeto(pid),
    ]);
    const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));
    const porProduto = new Map(fichas.map((f) => [f.produtoComercialId, f]));
    const porFicha = new Map<number, CustoProdutoEtapaRow[]>();
    for (const e of await custosProdutoDb.listEtapasByFichaIds(fichas.map((f) => f.id))) {
      const etapas = porFicha.get(e.fichaId) ?? [];
      etapas.push(e);
      porFicha.set(e.fichaId, etapas);
    }
    try {
      const prisma = getComercialPrisma();
      const produtos = await prisma.produtoComercial.findMany({
        where: { ativo: true },
        select: { id: true, nome: true, sku: true, precoBase: true, categoria: true },
        orderBy: { nome: "asc" },
      });
      return produtos.map((p) => {
        const mapeamento = resolverMapeamentoProduto(p.id, p.nome, p.categoria, map);
        const ficha = porProduto.get(p.id);
        const esperadas = ficha && etapasDoVinculo(mapeamento, modelos, mapaHora, p.nome, ficha.kgBrutoPorUnidade);
        return {
          id: p.id,
          nome: p.nome,
          sku: p.sku,
          precoBase: p.precoBase != null ? Number(p.precoBase) : null,
          categoria: p.categoria,
          semFicha: !ficha,
          fichaId: ficha?.id ?? null,
          fichaAtiva: ficha?.ativo ?? false,
          etapasDivergentes: ficha && esperadas
            ? !etapasDbEquivalemAoModelo(porFicha.get(ficha.id) ?? [], esperadas)
            : null,
          mapeamento,
          perfilSugerido: inferirPerfilProcessoSugerido(p.nome, p.categoria),
          categoriaSugerida: inferirCategoriaProdutoCusto(p.nome, p.categoria),
        };
      });
    } catch (cause) {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Não foi possível conferir os produtos e as fichas.", cause });
    }
  }),

  salvarMapeamentos: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ itens: z.array(z.object({ anterior: mapeamentoInput, novo: mapeamentoInput })).min(1) }))
    .mutation(async ({ ctx, input }) => {
      const result = await salvarVinculosAlterados(projetoIdFromCtx(ctx), input.itens);
      return { success: true, ...result };
    }),

  produtosSemFicha: custosProducaoModuleProcedure.query(async ({ ctx }) => {
    const pid = projetoIdFromCtx(ctx);
    const fichas = await custosProdutoDb.listCustosProdutoFichas(pid);
    const comFicha = new Set(
      fichas.filter((f) => f.produtoComercialId).map((f) => f.produtoComercialId as string),
    );
    const mapRows = await mapDb.listComercialMap(pid);
    const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));
    try {
      const prisma = getComercialPrisma();
      const produtos = await prisma.produtoComercial.findMany({
        where: { ativo: true },
        select: { id: true, nome: true, sku: true, precoBase: true, categoria: true },
        orderBy: { nome: "asc" },
      });
      return produtos
        .filter((p) => !comFicha.has(p.id))
        .map((p) => {
          const m = resolverMapeamentoProduto(p.id, p.nome, p.categoria, map);
          return {
            id: p.id,
            nome: p.nome,
            sku: p.sku,
            precoBase: p.precoBase != null ? Number(p.precoBase) : null,
            categoria: p.categoria,
            categoriaCusto: m.categoriaCusto,
            perfilProcesso: m.perfilProcesso,
            kgPorUnidade: m.kgPorUnidade,
          };
        });
    } catch {
      return [];
    }
  }),

  /** Produtos que apareceram em vendas CA recentes sem ficha de custo vinculada. */
  listarVendasSemFicha: custosProducaoModuleProcedure
    .input(z.object({ dias: z.number().int().min(30).max(730).optional() }).optional())
    .query(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const { buscarVendasContaAzulPorPeriodo } = await import("../custosRentabilidadeContaAzul");
      const { PRODUTO_VENDA_SEM_ITENS_CHAVE } = await import("@shared/custosRentabilidadeVendasCa");
      const fim = new Date();
      fim.setHours(23, 59, 59, 999);
      const inicio = new Date(fim);
      inicio.setDate(inicio.getDate() - (input?.dias ?? 90));
      inicio.setHours(0, 0, 0, 0);
      const vendas = await buscarVendasContaAzulPorPeriodo(pid, inicio, fim);
      return vendas.produtos
        .filter((p) => p.fichaId == null && p.chave !== PRODUTO_VENDA_SEM_ITENS_CHAVE)
        .map((p) => ({
          chave: p.chave,
          nome: p.produtoNome,
          sku: p.sku,
          produtoComercialId: p.produtoComercialId,
          quantidade: p.quantidade,
          receitaTotal: p.receitaTotal,
          linhasPedido: p.linhasPedido,
        }));
    }),

  gerarFichasContaAzul: commercialEditorCustosProducaoProjectProcedure
    .input(
      z.object({
        produtoIds: z.array(z.string().min(1)).min(1).optional(),
        somenteAusentes: z.boolean().optional(),
        sobrescreverEtapas: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const mapaHora = await mapaHoraProjeto(pid);
      const mapRows = await mapDb.listComercialMap(pid);
      const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));
      const prisma = getComercialPrisma();
      const [produtos, fichas] = await Promise.all([
        prisma.produtoComercial.findMany({
          where: { ativo: true },
          select: { id: true, nome: true, sku: true, precoBase: true, categoria: true },
          orderBy: { nome: "asc" },
        }),
        custosProdutoDb.listCustosProdutoFichas(pid),
      ]);
      const fichaPorProduto = new Map(
        fichas.filter((f) => f.produtoComercialId).map((f) => [f.produtoComercialId as string, f]),
      );
      const alvo =
        input.produtoIds && input.produtoIds.length > 0
          ? produtos.filter((p) => input.produtoIds!.includes(p.id) && (!input.somenteAusentes || !fichaPorProduto.has(p.id)))
          : produtos.filter((p) => !fichaPorProduto.has(p.id));

      let inseridos = 0;
      let atualizados = 0;
      const nomes: string[] = [];
      const avisos: string[] = [];

      for (const p of alvo) {
        const m = resolverMapeamentoProduto(p.id, p.nome, p.categoria, map);
        const config = await modelosDb.resolveProcessoConfigForModelo(
          pid,
          m.processoModeloId,
          mapaHora,
        );
        const modeloRecord =
          m.processoModeloId != null
            ? await modelosDb.getProcessoModeloById(pid, m.processoModeloId)
            : await modelosDb.getDefaultProcessoModelo(pid);
        for (const av of avisosMapeamentoProduto(m, config)) {
          const msg = `${p.nome}: ${av}`;
          if (!avisos.includes(msg)) avisos.push(msg);
        }
        const etapasPadrao = modeloRecord
          ? etapasProcessoDeModelo(m.perfilProcesso, m.categoriaCusto, modeloRecord, mapaHora)
          : etapasProcessoPadraoParaPerfil(m.perfilProcesso, m.categoriaCusto, config);
        const etapas = etapasPadraoParaDb(etapasPadrao);
        const prev = fichaPorProduto.get(p.id);
        const kgModelo =
          modeloRecord?.linhaProcesso.kgPorUnidadeRef != null && modeloRecord.linhaProcesso.kgPorUnidadeRef > 0
            ? modeloRecord.linhaProcesso.kgPorUnidadeRef
            : null;
        const kgBrutoDefault =
          m.categoriaCusto === "flores" && kgModelo != null ? String(kgModelo) : null;
        const kgBruto =
          m.kgPorUnidade != null && m.kgPorUnidade > 0
            ? String(m.kgPorUnidade)
            : kgBrutoDefault;
        const modoMp = m.categoriaCusto === "flores" ? "kg" : (m.modoCompraMp ?? "kg");

        await mapDb.upsertComercialMap(pid, [
          {
            produtoComercialId: p.id,
            categoriaCusto: m.categoriaCusto,
            perfilProcesso: m.perfilProcesso,
            kgPorUnidade: m.kgPorUnidade,
            modoCompraMp: modoMp,
            processoModeloId: m.processoModeloId ?? null,
          },
        ]);

        if (prev) {
          if (!input.sobrescreverEtapas) continue;
          await custosProdutoDb.replaceComponentesEtapas(prev.id, [], etapas);
          await custosProdutoDb.updateCustoProdutoFicha(pid, prev.id, {
            categoria: m.categoriaCusto,
            kgBrutoPorUnidade: kgBruto,
            modoCompraMp: modoMp,
          });
          atualizados += 1;
          nomes.push(p.nome);
          continue;
        }

        const fichaId = await custosProdutoDb.insertCustoProdutoFicha({
          projetoId: pid,
          tipo: "revenda_processada",
          categoria: m.categoriaCusto,
          nome: p.nome.trim(),
          produtoComercialId: p.id,
          unidadeVenda: "unidade",
          precoVendaReferencia: p.precoBase != null ? String(p.precoBase) : null,
          precoVendaReferenciaModo: p.precoBase != null ? "manual" : "automatico",
          kgBrutoPorUnidade: kgBruto,
          modoCompraMp: modoMp,
          perdaLavagemPct: "0",
          perdaDescasquePct: "0",
          perdaSelecaoPct: "0",
          observacoes:
            "Ficha gerada do Conta Azul. Perfil: " +
            m.perfilProcesso +
            ". Complete matéria-prima (" +
            (modoMp === "unidade" ? "R$/un" : "R$/kg") +
            (m.categoriaCusto === "flores"
              ? ", rendimento potes/kg) e ative a ficha."
              : ") e ative a ficha. Lavagem = R$/kg × kg/un quando informado."),
          ordem: 0,
          ativo: false,
        });
        await custosProdutoDb.replaceComponentesEtapas(fichaId, [], etapas);
        fichaPorProduto.set(p.id, { id: fichaId } as (typeof fichas)[number]);
        inseridos += 1;
        nomes.push(p.nome);
      }

      return { inseridos, atualizados, nomes, totalAlvo: alvo.length, avisos };
    }),

  repararMapeamentoComercial: commercialEditorCustosProducaoProjectProcedure.mutation(async ({ ctx }) => {
    return repararMapeamentoComercialProdutos(projetoIdFromCtx(ctx));
  }),

  sincronizarLogisticaFichas: commercialEditorCustosProducaoProjectProcedure.mutation(async ({ ctx }) => {
    const { sincronizarLogisticaFichasProjeto } = await import("../custosProdutoLogisticaSync");
    return sincronizarLogisticaFichasProjeto(projetoIdFromCtx(ctx));
  }),

  sincronizarModeloFichas: commercialEditorCustosProducaoProjectProcedure
    .input(z.object({ processoModeloId: z.number().int().positive().optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      const pid = projetoIdFromCtx(ctx);
      const { sincronizarFichasComModeloProcesso, sincronizarFichasComProcessoConfig } =
        await import("../custosProdutoModeloSync");
      if (input?.processoModeloId != null) {
        const modelo = await modelosDb.getProcessoModeloById(pid, input.processoModeloId);
        if (!modelo) throw new Error("Modelo não encontrado");
        return sincronizarFichasComModeloProcesso(pid, {
          processoModeloId: modelo.id,
          isDefault: modelo.isDefault,
        });
      }
      const defaultModelo = await modelosDb.getDefaultProcessoModelo(pid);
      if (defaultModelo) {
        return sincronizarFichasComModeloProcesso(pid, {
          processoModeloId: defaultModelo.id,
          isDefault: true,
        });
      }
      return sincronizarFichasComProcessoConfig(pid);
    }),

  copiarPadraoCoentroRestaurante: commercialEditorCustosProducaoProjectProcedure.mutation(async () => {
    const {
      COPIA_PADRAO_COENTRO_DESTINOS,
      COPIA_PADRAO_COENTRO_ORIGEM,
      copiarPadraoFichaCustos,
    } = await import("../custosProdutoCopiarPadrao");
    return copiarPadraoFichaCustos(COPIA_PADRAO_COENTRO_ORIGEM, COPIA_PADRAO_COENTRO_DESTINOS);
  }),
});
