import type { ComponenteCalculoInput, CategoriaProdutoCusto, EtapaCalculoInput, FichaCalculoInput } from "@shared/custosProduto";
import type { EtapaProcessoPadrao, PerfilProcessoProduto } from "@shared/custosProdutoProcessoPadrao";
import {
  calcularCustoProduto,
  deduplicarEtapasLogistica,
  LABEL_ETAPA_PROCESSO,
  precoCompraKgEfetivo,
  temEtapaLogistica,
} from "@shared/custosProduto";
import { LOGISTICA_PERCENTUAL_PADRAO } from "@shared/custosProdutoProcessoPadrao";
import { aplicarInsumoNaFicha, ehMixReceita, type AjustesSimulacaoInsumo } from "@shared/custosInsumo";
import { gramasTotaisReceita } from "@shared/custosMixReceita";
import { receitaResolvidaDoProduto } from "./custosMixReceitaDb";
import { mapaCustoHoraProcessamento, type MoEquipeInput } from "@shared/custosMoEquipe";
import type {
  CustoProdutoComponenteRow,
  CustoProdutoEtapaRow,
  CustoProdutoFichaRow,
} from "../drizzle/schema";
import { getComercialPrisma } from "./comercial/db";
import * as db from "./db";
import { custoDiretoPorPlantaPorVariedade } from "./custosProducaoRateio";
import * as moEquipeDb from "./custosMoEquipeDb";
import { mapMoEquipeRowToInput } from "./moEquipeMapper";

function num(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const PRECO_BASE_TTL_MS = 30_000;
const precosBaseCache = new Map<string, { ate: number; preco: number | null }>();
let precosBasePendentes = new Map<string, Array<(preco: number | null | undefined) => void>>();
let precosBaseFlushAgendado = false;

export function limparPrecosBaseCatalogoCache() {
  precosBaseCache.clear();
  precosBasePendentes = new Map();
  precosBaseFlushAgendado = false;
}

export function registrarPrecosBaseCatalogo(
  produtos: Iterable<{ id: string; precoBase: number | null }>,
) {
  const ate = Date.now() + PRECO_BASE_TTL_MS;
  for (const produto of Array.from(produtos)) {
    precosBaseCache.set(produto.id, { ate, preco: produto.precoBase });
  }
}

function precoBaseEmCache(id: string): number | null | undefined {
  const hit = precosBaseCache.get(id);
  if (!hit || hit.ate <= Date.now()) return undefined;
  return hit.preco;
}

async function flushPrecosBaseCatalogo() {
  precosBaseFlushAgendado = false;
  const lote = precosBasePendentes;
  precosBasePendentes = new Map();
  const ids = Array.from(lote.keys());
  if (ids.length === 0) return;
  const ate = Date.now() + PRECO_BASE_TTL_MS;
  try {
    const rows = await getComercialPrisma().produtoComercial.findMany({
      where: { id: { in: ids } },
      select: { id: true, precoBase: true },
    });
    const achados = new Set<string>();
    for (const row of rows) {
      achados.add(row.id);
      const preco = num(row.precoBase);
      precosBaseCache.set(row.id, { ate, preco });
      for (const resolve of lote.get(row.id) ?? []) resolve(preco);
    }
    for (const id of ids) {
      if (achados.has(id)) continue;
      precosBaseCache.set(id, { ate, preco: null });
      for (const resolve of lote.get(id) ?? []) resolve(null);
    }
  } catch {
    for (const resolves of Array.from(lote.values())) {
      for (const resolve of resolves) resolve(undefined);
    }
  }
}

function agendarPrecoBase(id: string): Promise<number | null | undefined> {
  const cached = precoBaseEmCache(id);
  if (cached !== undefined) return Promise.resolve(cached);
  return new Promise((resolve) => {
    const espera = precosBasePendentes.get(id) ?? [];
    espera.push(resolve);
    precosBasePendentes.set(id, espera);
    if (!precosBaseFlushAgendado) {
      precosBaseFlushAgendado = true;
      queueMicrotask(() => {
        void flushPrecosBaseCatalogo();
      });
    }
  });
}

/** Margem da ficha usa o preço-base do cadastro comercial quando o produto está vinculado. */
export async function precoVendaParaCalculo(
  ficha: Pick<CustoProdutoFichaRow, "produtoComercialId" | "precoVendaReferencia">,
): Promise<number | null> {
  if (ficha.produtoComercialId) {
    const precoBase = await agendarPrecoBase(ficha.produtoComercialId);
    if (precoBase != null && precoBase > 0) return precoBase;
  }
  return num(ficha.precoVendaReferencia);
}

export async function mapaCustoPorVariedade(projetoId: number): Promise<Map<number, number>> {
  const [variedades, itens] = await Promise.all([
    db.getAllVariedades(projetoId),
    db.getAllCustosProducaoItens(projetoId),
  ]);
  const ids = variedades.map((v) => v.id);
  const direct = custoDiretoPorPlantaPorVariedade(itens, ids);
  const shared = itens.filter((r) => r.variedadeId == null);
  const { alocacaoRateioPorVariedade } = await import("./custosProducaoRateio");
  const aloc = await alocacaoRateioPorVariedade(projetoId, ids, shared);
  const pop = await db.getPlantasOcupadasPorVariedadeFromFuros(projetoId);
  const out = new Map<number, number>();
  for (const id of ids) {
    const d = direct.get(id)?.total ?? 0;
    const al = aloc.get(id) ?? 0;
    const po = Math.max(0, pop.get(id) ?? 0);
    const rateio = al > 0 && po > 0 ? al / po : 0;
    out.set(id, d + rateio);
  }
  return out;
}

async function resolveCustoUnitarioComponente(
  projetoId: number,
  row: CustoProdutoComponenteRow,
  custoVariedade: Map<number, number>,
  fichaCustoCache: Map<number, number | null>,
): Promise<{ nome: string; custoUnitario: number | null }> {
  const nome =
    row.nomeManual ??
    (row.tipo === "variedade" && row.variedadeId != null
      ? `Variedade #${row.variedadeId}`
      : row.tipo === "estoque" && row.estoqueItemId != null
        ? `Estoque #${row.estoqueItemId}`
        : row.tipo === "produto_comercial" && row.produtoComercialId
          ? `Produto ${row.produtoComercialId}`
          : "Componente");

  if (row.tipo === "manual") {
    return { nome, custoUnitario: num(row.custoUnitarioManual) };
  }
  if (row.tipo === "variedade" && row.variedadeId != null) {
    const cpp = custoVariedade.get(row.variedadeId) ?? null;
    const variedade = await db.getVariedadeById(projetoId, row.variedadeId);
    const label = variedade?.nome ?? nome;
    if (cpp == null) return { nome: label, custoUnitario: null };
    const col = await db.getColheitaAggPorVariedade(projetoId, 90);
    const agg = col.get(row.variedadeId);
    const kgPlanta = agg && agg.plantas > 0 ? agg.kg / agg.plantas : null;
    const un = row.unidadeComponente.toLowerCase();
    if (un === "planta" || un === "unidade") {
      return { nome: label, custoUnitario: cpp };
    }
    if (kgPlanta != null && kgPlanta > 0) {
      return { nome: label, custoUnitario: cpp / kgPlanta };
    }
    return { nome: label, custoUnitario: cpp };
  }
  if (row.tipo === "estoque" && row.estoqueItemId != null) {
    const item = await db.getEstoqueItemById(projetoId, row.estoqueItemId);
    if (!item) return { nome, custoUnitario: null };
    return { nome: item.nome, custoUnitario: item.precoUnitario };
  }
  if (row.tipo === "produto_comercial" && row.produtoComercialId) {
    try {
      const custosDb = await import("./custosProdutoDb");
      const fichas = await custosDb.listCustosProdutoFichas(projetoId);
      const linked = fichas.find((f) => f.produtoComercialId === row.produtoComercialId);
      if (linked) {
        const calc = await calcularFichaCompleta(projetoId, linked);
        return {
          nome: linked.nome,
          custoUnitario: calc.custoPorUnidade,
        };
      }
      const prisma = getComercialPrisma();
      const p = await prisma.produtoComercial.findUnique({
        where: { id: row.produtoComercialId },
        select: { nome: true },
      });
      return { nome: p?.nome ?? nome, custoUnitario: null };
    } catch {
      return { nome, custoUnitario: null };
    }
  }
  if (row.tipo === "ficha" && row.componenteFichaId != null) {
    if (!fichaCustoCache.has(row.componenteFichaId)) {
      const ficha = await import("./custosProdutoDb").then((m) =>
        m.getCustoProdutoFichaById(projetoId, row.componenteFichaId!),
      );
      if (!ficha) {
        fichaCustoCache.set(row.componenteFichaId, null);
      } else {
        const calc = await calcularFichaCompleta(projetoId, ficha);
        fichaCustoCache.set(row.componenteFichaId, calc.custoPorUnidade);
      }
    }
    return { nome: `Ficha #${row.componenteFichaId}`, custoUnitario: fichaCustoCache.get(row.componenteFichaId) ?? null };
  }
  return { nome, custoUnitario: null };
}

function etapasPadraoParaCalculo(etapas: EtapaProcessoPadrao[]): EtapaCalculoInput[] {
  return etapas.map((e) => ({
    tipo: e.tipo,
    nome: e.nome,
    custoPorUnidadeFinal: e.custoPorUnidade,
    custoPorKgProcessado: e.custoPorKgProcessado,
    custoPercentual: e.custoPercentual,
    minutosPorUnidade: e.minutosPorUnidade,
    regimeMo: e.regimeMo,
  }));
}

async function garantirEtapaLogisticaCalculo(
  projetoId: number,
  etapasCalculo: EtapaCalculoInput[],
): Promise<EtapaCalculoInput[]> {
  if (temEtapaLogistica(etapasCalculo)) return etapasCalculo;
  const processoDb = await import("./custosProdutoProcessoDb");
  const config = await processoDb.getProcessoConfig(projetoId);
  return [
    ...etapasCalculo,
    {
      tipo: "logistica",
      nome: LABEL_ETAPA_PROCESSO.logistica,
      custoPorUnidadeFinal: 0,
      custoPercentual: config.logisticaPercentualPadrao ?? LOGISTICA_PERCENTUAL_PADRAO,
    },
  ];
}

export async function fichaParaCalculoInput(
  projetoId: number,
  ficha: CustoProdutoFichaRow,
  componentes: CustoProdutoComponenteRow[],
  etapas: CustoProdutoEtapaRow[],
  simulacao?: AjustesSimulacaoInsumo,
): Promise<FichaCalculoInput> {
  // Receitas de Produtos substituem a composição legada, inclusive nas fichas manuais.
  const mix = await receitaResolvidaDoProduto(projetoId, ficha.produtoComercialId);
  const usaReceita = !!mix || ehMixReceita(ficha);
  const itens = usaReceita ? [] : componentes;
  const custoVariedade = !usaReceita && (ficha.variedadeId != null || itens.some(c => c.tipo === "variedade"))
    ? await mapaCustoPorVariedade(projetoId)
    : new Map<number, number>();
  const fichaCache = new Map<number, number | null>();
  const componentesCalculo: ComponenteCalculoInput[] = [];
  for (const c of itens) {
    const resolved = await resolveCustoUnitarioComponente(projetoId, c, custoVariedade, fichaCache);
    componentesCalculo.push({
      tipo: c.tipo as ComponenteCalculoInput["tipo"],
      nome: resolved.nome,
      quantidadePorUnidadeFinal: num(c.quantidadePorUnidade) ?? 0,
      unidadeComponente: c.unidadeComponente,
      custoUnitario: resolved.custoUnitario,
    });
  }
  let etapasCalculo: EtapaCalculoInput[] = deduplicarEtapasLogistica(
    etapas.map((e) => ({
      tipo: e.tipo as EtapaCalculoInput["tipo"],
      nome: e.nome,
      custoPorUnidadeFinal: num(e.custoPorUnidade) ?? 0,
      custoPorKgProcessado: num(e.custoPorKgProcessado),
      custoPercentual: num(e.custoPercentual),
      minutosPorUnidade: num(e.minutosPorUnidade),
      regimeMo: (e.regimeMo ?? "qualquer") as EtapaCalculoInput["regimeMo"],
    })),
  );
  etapasCalculo = await garantirEtapaLogisticaCalculo(projetoId, etapasCalculo);

  const variedadeId = ficha.variedadeId;
  const custoVp =
    variedadeId != null ? (custoVariedade.get(variedadeId) ?? null) : null;

  const base: FichaCalculoInput = {
    tipo: ficha.tipo as FichaCalculoInput["tipo"],
    unidadeVenda: ficha.unidadeVenda as FichaCalculoInput["unidadeVenda"],
    precoVendaReferencia: await precoVendaParaCalculo(ficha),
    precoCompraKg: precoCompraKgEfetivo({
      orcamentosCompraKg: ficha.orcamentosCompraKg,
      precoCompraKg: num(ficha.precoCompraKg),
    }),
    custoCompraUn: num(ficha.custoCompraUn),
    modoCompraMp: (ficha.modoCompraMp ?? "kg") as FichaCalculoInput["modoCompraMp"],
    unidadesMpPorUnidade: num(ficha.unidadesMpPorUnidade),
    kgPorUnidadeCompra: num(ficha.kgPorUnidadeCompra),
    kgBrutoPorUnidade: num(ficha.kgBrutoPorUnidade),
    perdaLavagemPct: num(ficha.perdaLavagemPct) ?? 0,
    perdaDescasquePct: num(ficha.perdaDescasquePct) ?? 0,
    perdaSelecaoPct: num(ficha.perdaSelecaoPct) ?? 0,
    custoVariedadePorPlanta: custoVp,
    kgColhidoPorPlanta: num(ficha.kgColhidoPorPlanta),
    kgProducaoPorUnidade: num(ficha.kgProducaoPorUnidade),
    componentes: componentesCalculo,
    etapas: etapasCalculo,
  };

  if (usaReceita) {
    return {
      ...base,
      tipo: "mix",
      kgBrutoPorUnidade: mix ? gramasTotaisReceita(mix.receita) / 1000 : null,
      componentes: (mix?.componentes ?? []).map(c => ({
        tipo: "produto_comercial",
        nome: c.produtoNome,
        quantidadePorUnidadeFinal: c.kgBruto,
        unidadeComponente: "kg",
        custoUnitario: c.custoKg,
      })),
    };
  }

  if (ficha.insumoId != null) {
    const insumosDb = await import("./custosInsumosDb");
    const insumo = await insumosDb.getInsumoById(projetoId, ficha.insumoId);
    if (insumo) return aplicarInsumoNaFicha(base, insumosDb.insumoRowToCalculoInput(insumo), simulacao);
  }
  return base;
}

export type ProcessoCalculoOverride = {
  processoModeloId?: number | null;
  perfilProcesso?: PerfilProcessoProduto;
  categoriaCusto?: CategoriaProdutoCusto;
};

export type CalcularFichaOptions = {
  simulacaoInsumo?: AjustesSimulacaoInsumo;
  /** Usa etapas do formulário/DB; quando false, deriva do modelo industrial + MO ao vivo. */
  usarEtapasInformadas?: boolean;
  /** Preferências do formulário (modelo/perfil/categoria) sobre o mapa comercial ao vivo. */
  processo?: ProcessoCalculoOverride;
};

export async function calcularFichaFromRows(
  projetoId: number,
  ficha: CustoProdutoFichaRow,
  componentes: CustoProdutoComponenteRow[],
  etapas: CustoProdutoEtapaRow[],
  opts?: CalcularFichaOptions,
) {
  const moEquipeDb = await import("./custosMoEquipeDb");
  const { etapasProcessoAoVivoParaFicha } = await import("./custosProdutoModeloSync");
  const [equipesRows, modoMo] = await Promise.all([
    moEquipeDb.listMoEquipes(projetoId),
    moEquipeDb.getModoCustoMoEquipe(projetoId),
  ]);
  const equipes: MoEquipeInput[] = equipesRows.map(mapMoEquipeRowToInput);
  const mapaHora = mapaCustoHoraProcessamento(equipes, modoMo);
  const input = await fichaParaCalculoInput(projetoId, ficha, componentes, etapas, opts?.simulacaoInsumo);
  input.perfilProcesso = opts?.processo?.perfilProcesso
    ?? (ficha.produtoComercialId ? (await processoOverrideFromFichaArmazenada(projetoId, ficha))?.perfilProcesso : undefined);
  if (!opts?.usarEtapasInformadas) {
    const etapasAoVivo = await etapasProcessoAoVivoParaFicha(
      projetoId,
      ficha,
      etapas,
      mapaHora,
      opts?.processo,
    );
    if (etapasAoVivo) {
      input.etapas = await garantirEtapaLogisticaCalculo(
        projetoId,
        deduplicarEtapasLogistica(etapasPadraoParaCalculo(etapasAoVivo)),
      );
    }
  }
  input.custoHoraMo = mapaHora;
  const { resolverDeducoesVenda } = await import("./custosDeducoesVendaDb");
  input.deducoesVenda = (await resolverDeducoesVenda(projetoId)).calculo;
  return calcularCustoProduto(input);
}

export async function calcularFichaCompleta(projetoId: number, ficha: CustoProdutoFichaRow) {
  const { listComponentesByFichaIds, listEtapasByFichaIds } = await import("./custosProdutoDb");
  const moEquipeDb = await import("./custosMoEquipeDb");
  const { detectarEtapasModoManualFicha } = await import("./custosProdutoModeloSync");
  const { mapMoEquipeRowToInput } = await import("./moEquipeMapper");
  const [componentes, etapas, equipesRows, modoMo] = await Promise.all([
    listComponentesByFichaIds([ficha.id]),
    listEtapasByFichaIds([ficha.id]),
    moEquipeDb.listMoEquipes(projetoId),
    moEquipeDb.getModoCustoMoEquipe(projetoId),
  ]);
  const mapaHora = mapaCustoHoraProcessamento(equipesRows.map(mapMoEquipeRowToInput), modoMo);
  const processo = await processoOverrideFromFichaArmazenada(projetoId, ficha);
  const usarEtapasInformadas = await detectarEtapasModoManualFicha(projetoId, ficha, etapas, mapaHora);
  return calcularFichaFromRows(projetoId, ficha, componentes, etapas, {
    usarEtapasInformadas,
    processo,
  });
}

async function processoOverrideFromFichaArmazenada(
  projetoId: number,
  ficha: CustoProdutoFichaRow,
): Promise<ProcessoCalculoOverride | undefined> {
  const mapDb = await import("./custosProdutoComercialMapDb");
  const { resolverMapeamentoEfetivo } = await import("./custosProdutoModeloSync");
  const processo: ProcessoCalculoOverride = {};

  if (ficha.produtoComercialId) {
    let prodNome = ficha.nome;
    let prodCat: string | null = null;
    try {
      const prisma = getComercialPrisma();
      const p = await prisma.produtoComercial.findUnique({
        where: { id: ficha.produtoComercialId },
        select: { nome: true, categoria: true },
      });
      if (p) {
        prodNome = p.nome;
        prodCat = p.categoria;
      }
    } catch {
      /* comercial opcional */
    }
    const mapRows = await mapDb.listComercialMap(projetoId);
    const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));
    const m = resolverMapeamentoEfetivo(ficha.produtoComercialId, prodNome, prodCat, map);
    processo.perfilProcesso = m.perfilProcesso;
    processo.categoriaCusto = m.categoriaCusto;
    processo.processoModeloId = m.processoModeloId ?? null;
  } else {
    processo.categoriaCusto = (ficha.categoria ?? "outros") as CategoriaProdutoCusto;
  }

  return Object.keys(processo).length > 0 ? processo : undefined;
}

export async function catalogosCustosProduto(projetoId: number) {
  const [variedades, estoque, custoVar] = await Promise.all([
    db.getAllVariedades(projetoId),
    db.getAllEstoqueItens(projetoId),
    mapaCustoPorVariedade(projetoId),
  ]);
  let produtosComerciais: Array<{ id: string; nome: string; precoBase: number | null; categoria: string | null }> =
    [];
  try {
    const prisma = getComercialPrisma();
    const rows = await prisma.produtoComercial.findMany({
      where: { ativo: true },
      select: { id: true, nome: true, precoBase: true, categoria: true },
      orderBy: { nome: "asc" },
      take: 500,
    });
    produtosComerciais = rows.map((r) => ({
      id: r.id,
      nome: r.nome,
      precoBase: r.precoBase != null ? Number(r.precoBase) : null,
      categoria: r.categoria,
    }));
  } catch {
    produtosComerciais = [];
  }
  return {
    variedades: variedades.map((v) => ({
      id: v.id,
      nome: v.nome,
      custoPorPlanta: custoVar.get(v.id) ?? null,
    })),
    estoque: estoque.map((e) => ({
      id: e.id,
      nome: e.nome,
      categoria: e.categoria,
      precoUnitario: e.precoUnitario,
      unidadeTipo: e.unidadeTipo,
    })),
    produtosComerciais,
  };
}
