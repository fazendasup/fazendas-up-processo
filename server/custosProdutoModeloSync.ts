import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { custosProdutosComercialMap, custosProdutosEtapas, custosProdutosFichas } from "../drizzle/schema";
import { getDb } from "./db";
import type { CategoriaProdutoCusto, TipoEtapaProcesso } from "@shared/custosProduto";
import type { RegimeMoEtapa } from "@shared/custosMoEquipe";
import { mapaCustoHoraProcessamento } from "@shared/custosMoEquipe";
import type { ProcessoModeloRecord } from "@shared/custosLinhaProcessoIndustrial";
import {
  ajustarEtapasAlhoDescascado,
  etapasProcessoDeModelo,
  etapasProcessoPadraoParaPerfil,
  inferirPerfilDeEtapas,
  mapeamentoEfetivoParaCalculo,
  mesmaRotaDeCusto,
  mesmoVinculoDeCusto,
  perfilTemProcessamentoIndustrial,
  sugerirMapeamentoProduto,
  type CustosProdutoProcessoConfig,
  type EtapaProcessoPadrao,
  type MapeamentoProdutoComercial,
  type PerfilProcessoProduto,
} from "@shared/custosProdutoProcessoPadrao";
import type {
  CustoProdutoComponenteRow,
  CustoProdutoEtapaRow,
  CustoProdutoFichaRow,
  InsertCustoProdutoComponente,
  InsertCustoProdutoEtapa,
} from "../drizzle/schema";
import { getComercialPrisma } from "./comercial/db";
import * as mapDb from "./custosProdutoComercialMapDb";
import * as custosProdutoDb from "./custosProdutoDb";
import { getProcessoConfig } from "./custosProdutoProcessoDb";
import * as modelosDb from "./custosProdutoProcessoModelosDb";
import { mapMoEquipeRowToInput } from "./moEquipeMapper";
import * as moEquipeDb from "./custosMoEquipeDb";

type EtapaPersist = Omit<InsertCustoProdutoEtapa, "fichaId">;

function etapaSignature(etapas: EtapaPersist[]): string {
  return JSON.stringify(
    etapas.map((e) => ({
      t: e.tipo,
      n: e.nome,
      u: numOuNull(e.custoPorUnidade),
      kg: numOuNull(e.custoPorKgProcessado, 8),
      p: numOuNull(e.custoPercentual, 4),
      m: numOuNull(e.minutosPorUnidade, 4),
      r: e.regimeMo ?? "qualquer",
    })),
  );
}

function etapasPadraoParaPersist(etapas: EtapaProcessoPadrao[]): EtapaPersist[] {
  return etapas.map((e, i) => ({
    tipo: e.tipo as TipoEtapaProcesso,
    nome: e.nome,
    custoPorUnidade: String(e.custoPorUnidade),
    custoPorKgProcessado: e.custoPorKgProcessado != null ? String(e.custoPorKgProcessado) : null,
    custoPercentual: e.custoPercentual != null ? String(e.custoPercentual) : null,
    minutosPorUnidade: e.minutosPorUnidade != null ? String(e.minutosPorUnidade) : null,
    regimeMo: e.regimeMo as RegimeMoEtapa,
    ordem: i,
  }));
}

/** Compara na precisão DECIMAL de cada coluna de custos_produtos_etapas. */
function numOuNull(v: string | number | null | undefined, casas = 6): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  const escala = 10 ** casas;
  return Number.isFinite(n) ? Math.round(n * escala) / escala : null;
}

function chaveEtapa(e: EtapaPersist): string {
  // Desfolhagem e descasque são a mesma etapa; o nome muda com o processo.
  if (e.tipo === "descasque_corte") return "descasque_corte";
  if (e.tipo === "mao_de_obra" && /^(Colheita|Seleção) \(MO\)$/.test(e.nome)) return "mao_de_obra|inicio";
  return `${e.tipo}|${e.nome}`;
}

function valoresEtapaIguais(a: EtapaPersist, b: EtapaPersist): boolean {
  return (
    chaveEtapa(a) === chaveEtapa(b) &&
    numOuNull(a.custoPorUnidade) === numOuNull(b.custoPorUnidade) &&
    numOuNull(a.custoPorKgProcessado, 8) === numOuNull(b.custoPorKgProcessado, 8) &&
    numOuNull(a.custoPercentual, 4) === numOuNull(b.custoPercentual, 4) &&
    numOuNull(a.minutosPorUnidade, 4) === numOuNull(b.minutosPorUnidade, 4) &&
    (a.regimeMo ?? "qualquer") === (b.regimeMo ?? "qualquer")
  );
}

/**
 * Mescla a mudança do modelo (anteriores → novas) nas etapas da ficha sem perder ajustes manuais:
 * etapa igual à versão anterior do modelo segue o modelo novo; etapa editada fica como está;
 * etapa que a ficha removeu não volta; etapa nova no modelo entra antes da logística.
 */
export function mesclarEtapasComMudancaModelo(
  atuais: EtapaPersist[],
  anteriores: EtapaPersist[],
  novas: EtapaPersist[],
): EtapaPersist[] {
  const anteriorPorChave = new Map(anteriores.map((e) => [chaveEtapa(e), e]));
  const novaPorChave = new Map(novas.map((e) => [chaveEtapa(e), e]));
  const out: EtapaPersist[] = [];
  for (const atual of atuais) {
    const anterior = anteriorPorChave.get(chaveEtapa(atual));
    if (!anterior || !valoresEtapaIguais(atual, anterior)) {
      out.push(atual);
      continue;
    }
    const nova = novaPorChave.get(chaveEtapa(atual));
    if (nova) out.push(nova);
  }
  const chavesAtuais = new Set(atuais.map(chaveEtapa));
  for (const nova of novas) {
    const k = chaveEtapa(nova);
    if (chavesAtuais.has(k) || anteriorPorChave.has(k)) continue;
    const idxLogistica = out.findIndex((e) => e.tipo === "logistica");
    out.splice(idxLogistica >= 0 ? idxLogistica : out.length, 0, nova);
  }
  return out.map((e, i) => ({ ...e, ordem: i }));
}

function rowsToPersist(etapas: CustoProdutoEtapaRow[]): EtapaPersist[] {
  return [...etapas]
    .sort((a, b) => a.ordem - b.ordem || a.id - b.id)
    .map((e, i) => ({
      tipo: e.tipo as TipoEtapaProcesso,
      nome: e.nome,
      custoPorUnidade: e.custoPorUnidade,
      custoPorKgProcessado: e.custoPorKgProcessado,
      custoPercentual: e.custoPercentual,
      minutosPorUnidade: e.minutosPorUnidade,
      regimeMo: (e.regimeMo ?? "qualquer") as RegimeMoEtapa,
      ordem: i,
    }));
}

function componenteToInsert(c: CustoProdutoComponenteRow): Omit<InsertCustoProdutoComponente, "fichaId"> {
  return {
    tipo: c.tipo,
    variedadeId: c.variedadeId,
    estoqueItemId: c.estoqueItemId,
    produtoComercialId: c.produtoComercialId,
    componenteFichaId: c.componenteFichaId,
    nomeManual: c.nomeManual,
    quantidadePorUnidade: c.quantidadePorUnidade,
    unidadeComponente: c.unidadeComponente,
    custoUnitarioManual: c.custoUnitarioManual,
    ordem: c.ordem,
  };
}

export function etapasEsperadasParaMapeamento(
  perfil: PerfilProcessoProduto,
  categoria: CategoriaProdutoCusto,
  modelo: ProcessoModeloRecord,
  mapaHora: ReturnType<typeof mapaCustoHoraProcessamento>,
): EtapaProcessoPadrao[] {
  return etapasProcessoDeModelo(perfil, categoria, modelo, mapaHora);
}

export function etapasEsperadasParaConfigLegacy(
  perfil: PerfilProcessoProduto,
  categoria: CategoriaProdutoCusto,
  config: CustosProdutoProcessoConfig,
): EtapaProcessoPadrao[] {
  return etapasProcessoPadraoParaPerfil(perfil, categoria, config);
}

export type ProcessoCalculoOverride = {
  processoModeloId?: number | null;
  perfilProcesso?: PerfilProcessoProduto;
  categoriaCusto?: CategoriaProdutoCusto;
};

/** Etapas derivadas do modelo vinculado + R$/h atual (sem ler valores congelados no DB). */
export async function etapasProcessoAoVivoParaFicha(
  projetoId: number,
  ficha: CustoProdutoFichaRow,
  etapasDb: CustoProdutoEtapaRow[],
  mapaHora: ReturnType<typeof mapaCustoHoraProcessamento>,
  override?: ProcessoCalculoOverride,
): Promise<EtapaProcessoPadrao[] | null> {
  const defaultModelo = await modelosDb.getDefaultProcessoModelo(projetoId);
  const defaultModeloId = defaultModelo?.id ?? null;
  const mapRows = await mapDb.listComercialMap(projetoId);
  const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));

  let perfil: PerfilProcessoProduto;
  let categoria: CategoriaProdutoCusto;
  let modeloId: number | null;
  let nomeProduto = ficha.nome;

  if (ficha.produtoComercialId) {
    let prodCat: string | null = null;
    try {
      const prisma = getComercialPrisma();
      const p = await prisma.produtoComercial.findUnique({
        where: { id: ficha.produtoComercialId },
        select: { nome: true, categoria: true },
      });
      if (p) {
        nomeProduto = p.nome;
        prodCat = p.categoria;
      }
    } catch {
      /* comercial opcional */
    }
    const m = resolverMapeamentoEfetivo(ficha.produtoComercialId, nomeProduto, prodCat, map);
    perfil = m.perfilProcesso;
    categoria = m.categoriaCusto;
    modeloId = modeloIdDoMapeamento(m, defaultModeloId);
  } else {
    const sugerido = sugerirMapeamentoProduto("", ficha.nome, null);
    perfil = inferirPerfilDeEtapas(etapasDb);
    categoria = (ficha.categoria ?? "outros") as CategoriaProdutoCusto;
    if (
      perfilTemProcessamentoIndustrial(perfil) &&
      !perfilTemProcessamentoIndustrial(sugerido.perfilProcesso)
    ) {
      perfil = sugerido.perfilProcesso;
      categoria = sugerido.categoriaCusto;
    }
    modeloId = defaultModeloId;
  }

  if (override?.perfilProcesso) perfil = override.perfilProcesso;
  if (override?.categoriaCusto) categoria = override.categoriaCusto;
  if (override?.processoModeloId !== undefined) {
    modeloId = override.processoModeloId ?? defaultModeloId;
  }

  const kgFicha = Number(ficha.kgBrutoPorUnidade);
  const kg = Number.isFinite(kgFicha) && kgFicha > 0 ? kgFicha : null;

  if (modeloId == null) {
    const config = await getProcessoConfig(projetoId);
    return ajustarEtapasAlhoDescascado(
      etapasProcessoPadraoParaPerfil(perfil, categoria, config),
      nomeProduto,
      kg,
    );
  }

  const modelo = await modelosDb.getProcessoModeloById(projetoId, modeloId);
  if (!modelo) {
    const config = await getProcessoConfig(projetoId);
    return ajustarEtapasAlhoDescascado(
      etapasProcessoPadraoParaPerfil(perfil, categoria, config),
      nomeProduto,
      kg,
    );
  }

  return ajustarEtapasAlhoDescascado(
    etapasEsperadasParaMapeamento(perfil, categoria, modelo, mapaHora),
    nomeProduto,
    kg,
  );
}

/** Detecta se etapas gravadas divergem do modelo ao vivo (modo manual). */
export async function detectarEtapasModoManualFicha(
  projetoId: number,
  ficha: CustoProdutoFichaRow,
  etapasDb: CustoProdutoEtapaRow[],
  mapaHora: ReturnType<typeof mapaCustoHoraProcessamento>,
): Promise<boolean> {
  const aoVivo = await etapasProcessoAoVivoParaFicha(projetoId, ficha, etapasDb, mapaHora);
  if (!aoVivo) return false;
  return !etapasDbEquivalemAoModelo(etapasDb, aoVivo);
}

export type RepararMapeamentoResult = {
  mapasAtualizados: number;
  fichasCategoriaAtualizadas: number;
};

/** Corrige mapas comerciais stale e alinha categoria das fichas vinculadas. */
export async function repararMapeamentoComercialProdutos(projetoId: number): Promise<RepararMapeamentoResult> {
  const mapRows = await mapDb.listComercialMap(projetoId);
  const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));
  let produtos: Array<{ id: string; nome: string; categoria: string | null }> = [];
  try {
    const prisma = getComercialPrisma();
    produtos = await prisma.produtoComercial.findMany({
      where: { ativo: true },
      select: { id: true, nome: true, categoria: true },
    });
  } catch {
    return { mapasAtualizados: 0, fichasCategoriaAtualizadas: 0 };
  }

  const toUpsert: MapeamentoProdutoComercial[] = [];
  for (const p of produtos) {
    const mapeado = resolveMapeamentoProduto(p.id, p.nome, p.categoria, map);
    const efetivo = resolverMapeamentoEfetivo(p.id, p.nome, p.categoria, map);
    const changed =
      mapeado.categoriaCusto !== efetivo.categoriaCusto ||
      mapeado.perfilProcesso !== efetivo.perfilProcesso ||
      (mapeado.processoModeloId ?? null) !== (efetivo.processoModeloId ?? null);
    if (changed || !map.has(p.id)) toUpsert.push(efetivo);
  }

  if (toUpsert.length > 0) await mapDb.upsertComercialMap(projetoId, toUpsert);

  const fichas = await custosProdutoDb.listCustosProdutoFichas(projetoId);
  let fichasCategoriaAtualizadas = 0;
  for (const ficha of fichas) {
    if (!ficha.produtoComercialId) continue;
    const prod = produtos.find((p) => p.id === ficha.produtoComercialId);
    if (!prod) continue;
    const efetivo = resolverMapeamentoEfetivo(ficha.produtoComercialId, prod.nome, prod.categoria, map);
    if (ficha.categoria === efetivo.categoriaCusto) continue;
    await custosProdutoDb.updateCustoProdutoFicha(projetoId, ficha.id, {
      categoria: efetivo.categoriaCusto,
    });
    fichasCategoriaAtualizadas += 1;
  }

  return { mapasAtualizados: toUpsert.length, fichasCategoriaAtualizadas };
}

async function mapaHoraProjeto(projetoId: number) {
  const [equipesRows, modoMo] = await Promise.all([
    moEquipeDb.listMoEquipes(projetoId),
    moEquipeDb.getModoCustoMoEquipe(projetoId),
  ]);
  return mapaCustoHoraProcessamento(equipesRows.map(mapMoEquipeRowToInput), modoMo);
}

function resolveMapeamentoProduto(
  produtoComercialId: string,
  nome: string,
  categoriaComercial: string | null,
  map: Map<string, MapeamentoProdutoComercial>,
): MapeamentoProdutoComercial {
  return map.get(produtoComercialId) ?? sugerirMapeamentoProduto(produtoComercialId, nome, categoriaComercial);
}

/** Mapa persistido + sugestão pelo nome — corrige mapas antigos (ex.: alface granel com lavagem). */
export function resolverMapeamentoEfetivo(
  produtoComercialId: string,
  nome: string,
  categoriaComercial: string | null,
  map: Map<string, MapeamentoProdutoComercial>,
): MapeamentoProdutoComercial {
  const sugerido = sugerirMapeamentoProduto(produtoComercialId, nome, categoriaComercial);
  const mapeado = resolveMapeamentoProduto(produtoComercialId, nome, categoriaComercial, map);
  return mapeamentoEfetivoParaCalculo(mapeado, sugerido);
}

export function etapasDbEquivalemAoModelo(
  etapasDb: CustoProdutoEtapaRow[],
  esperadas: EtapaProcessoPadrao[],
): boolean {
  return etapaSignature(rowsToPersist(etapasDb)) === etapaSignature(etapasPadraoParaPersist(esperadas));
}

/** Resolve o modelo e a exceção de peso da mesma forma na conferência e na troca de vínculo. */
export function etapasDoVinculo(
  mapa: MapeamentoProdutoComercial,
  modelos: ProcessoModeloRecord[],
  mapaHora: ReturnType<typeof mapaCustoHoraProcessamento>,
  nome: string,
  kgFicha: string | null,
) {
  const modelo = mapa.processoModeloId == null
    ? modelos.find((m) => m.isDefault) ?? modelos[0]
    : modelos.find((m) => m.id === mapa.processoModeloId);
  if (!modelo) return null;
  return ajustarEtapasAlhoDescascado(
    etapasEsperadasParaMapeamento(mapa.perfilProcesso, mapa.categoriaCusto, modelo, mapaHora),
    nome,
    Number(kgFicha) || null,
  );
}

export function etapasParaTrocaDeVinculo(
  etapas: CustoProdutoEtapaRow[],
  anteriores: EtapaProcessoPadrao[],
  novas: EtapaProcessoPadrao[],
) {
  const atuais = rowsToPersist(etapas);
  const destino = etapasPadraoParaPersist(novas);
  // Uma ficha padrão recebe a ordem exata do destino (lavagem antes da embalagem).
  const depois = etapasDbEquivalemAoModelo(etapas, anteriores)
    ? destino
    : mesclarEtapasComMudancaModelo(atuais, etapasPadraoParaPersist(anteriores), destino);
  return etapaSignature(atuais) === etapaSignature(depois) ? null : depois;
}

/** Salvar vínculos não é uma ressincronização geral. Não toca nos componentes nem em outros produtos. */
export async function salvarVinculosAlterados(
  projetoId: number,
  itens: { anterior: MapeamentoProdutoComercial; novo: MapeamentoProdutoComercial }[],
) {
  if (itens.some(({ anterior, novo }) => anterior.produtoComercialId !== novo.produtoComercialId)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "O produto do vínculo não pode ser trocado." });
  }
  const alterados = itens
    .filter(({ anterior, novo }) => !mesmoVinculoDeCusto(anterior, novo))
    .sort((a, b) => a.novo.produtoComercialId.localeCompare(b.novo.produtoComercialId));
  if (!alterados.length) return { total: 0, fichasSync: { atualizadas: 0 } };
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");
  const ids = alterados.map(({ novo }) => novo.produtoComercialId);
  const [modelos, mapaHora, produtos] = await Promise.all([
    modelosDb.listProcessoModelos(projetoId),
    mapaHoraProjeto(projetoId),
    getComercialPrisma().produtoComercial.findMany({
      where: { id: { in: ids }, ativo: true },
      select: { id: true, nome: true, categoria: true },
    }),
    mapDb.ensureCustosProdutoComercialMapTable(),
    custosProdutoDb.ensureCustosProdutosTables(),
  ]);
  const porId = new Map(produtos.map((p) => [p.id, p]));
  if (porId.size !== ids.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Produto inativo, inexistente ou repetido. Recarregue a lista." });
  }
  return db.transaction(async (tx) => {
    let atualizadas = 0;
    for (const { anterior, novo } of alterados) {
      const id = novo.produtoComercialId;
      const produto = porId.get(id)!;
      const [row] = await tx.select().from(custosProdutosComercialMap).where(and(
        eq(custosProdutosComercialMap.projetoId, projetoId),
        eq(custosProdutosComercialMap.produtoComercialId, id),
      )).for("update");
      const salvo = row ? mapDb.mapeamentoDaLinha(row) : sugerirMapeamentoProduto(id, produto.nome, produto.categoria);
      if (!mesmoVinculoDeCusto(salvo, anterior)) {
        throw new TRPCError({ code: "CONFLICT", message: `O vínculo de ${produto.nome} mudou. Recarregue antes de salvar.` });
      }
      if (novo.processoModeloId != null && !modelos.some((m) => m.id === novo.processoModeloId)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Modelo não encontrado neste projeto." });
      }
      const valores = mapDb.valoresMapeamento(novo);
      await tx.insert(custosProdutosComercialMap)
        .values({ projetoId, produtoComercialId: id, ...valores })
        .onDuplicateKeyUpdate({ set: valores });
      if (mesmaRotaDeCusto(salvo, novo)) continue;
      const fichas = await tx.select().from(custosProdutosFichas).where(and(
        eq(custosProdutosFichas.projetoId, projetoId),
        eq(custosProdutosFichas.produtoComercialId, id),
      )).for("update");
      for (const ficha of fichas) {
        const origem = etapasDoVinculo(salvo, modelos, mapaHora, produto.nome, ficha.kgBrutoPorUnidade);
        const destino = etapasDoVinculo(novo, modelos, mapaHora, produto.nome, ficha.kgBrutoPorUnidade);
        if (!origem || !destino) {
          throw new TRPCError({ code: "CONFLICT", message: `Revise o modelo de ${produto.nome} antes de salvar.` });
        }
        const filtro = eq(custosProdutosEtapas.fichaId, ficha.id);
        const atuais = await tx.select().from(custosProdutosEtapas).where(filtro).for("update");
        const etapas = etapasParaTrocaDeVinculo(atuais, origem, destino);
        if (!etapas) continue;
        await tx.delete(custosProdutosEtapas).where(filtro);
        if (etapas.length) await tx.insert(custosProdutosEtapas).values(etapas.map((e) => ({ ...e, fichaId: ficha.id })));
        atualizadas++;
      }
    }
    return { total: alterados.length, fichasSync: { atualizadas } };
  });
}

function modeloIdDoMapeamento(
  m: MapeamentoProdutoComercial,
  defaultModeloId: number | null,
): number | null {
  return m.processoModeloId ?? defaultModeloId;
}

export type SyncModeloFichasResult = {
  total: number;
  fichas: number;
  atualizadas: number;
};

export async function sincronizarFichasComModeloProcesso(
  projetoId: number,
  opts: {
    processoModeloId: number;
    isDefault: boolean;
    /** Versão do modelo antes de salvar: preserva etapas ajustadas à mão nas fichas. */
    modeloAnterior?: ProcessoModeloRecord | null;
    /** Para quem herda o padrão, a origem pode ser outro modelo. */
    padraoAnterior?: ProcessoModeloRecord | null;
  },
): Promise<SyncModeloFichasResult> {
  await custosProdutoDb.ensureCustosProdutosTables();
  const modelo = await modelosDb.getProcessoModeloById(projetoId, opts.processoModeloId);
  if (!modelo) return { total: 0, fichas: 0, atualizadas: 0 };

  const defaultModelo = await modelosDb.getDefaultProcessoModelo(projetoId);
  const defaultModeloId = defaultModelo?.id ?? null;
  const mapaHora = await mapaHoraProjeto(projetoId);
  const mapRows = await mapDb.listComercialMap(projetoId);
  const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));

  let produtoById = new Map<string, { nome: string; categoria: string | null }>();
  try {
    const prisma = getComercialPrisma();
    const produtos = await prisma.produtoComercial.findMany({
      where: { ativo: true, importadoOperacao: true },
      select: { id: true, nome: true, categoria: true },
    });
    produtoById = new Map(produtos.map((p) => [p.id, { nome: p.nome, categoria: p.categoria }]));
  } catch {
    produtoById = new Map();
  }

  const fichas = await custosProdutoDb.listCustosProdutoFichas(projetoId);
  if (fichas.length === 0) return { total: 0, fichas: 0, atualizadas: 0 };

  const ids = fichas.map((f) => f.id);
  const [allComp, allEtapas] = await Promise.all([
    custosProdutoDb.listComponentesByFichaIds(ids),
    custosProdutoDb.listEtapasByFichaIds(ids),
  ]);
  const compByFicha = new Map<number, CustoProdutoComponenteRow[]>();
  const etapByFicha = new Map<number, CustoProdutoEtapaRow[]>();
  for (const c of allComp) {
    const list = compByFicha.get(c.fichaId) ?? [];
    list.push(c);
    compByFicha.set(c.fichaId, list);
  }
  for (const e of allEtapas) {
    const list = etapByFicha.get(e.fichaId) ?? [];
    list.push(e);
    etapByFicha.set(e.fichaId, list);
  }

  let atualizadas = 0;
  let fichasAlvo = 0;

  for (const ficha of fichas) {
    const etapasAtuais = etapByFicha.get(ficha.id) ?? [];
    let perfil: PerfilProcessoProduto;
    let categoria: CategoriaProdutoCusto;
    let anterior = opts.padraoAnterior ?? opts.modeloAnterior;

    if (ficha.produtoComercialId) {
      const prod = produtoById.get(ficha.produtoComercialId);
      const m = resolverMapeamentoEfetivo(
        ficha.produtoComercialId,
        prod?.nome ?? ficha.nome,
        prod?.categoria ?? null,
        map,
      );
      if (modeloIdDoMapeamento(m, defaultModeloId) !== opts.processoModeloId) continue;
      if (m.processoModeloId != null) anterior = opts.modeloAnterior;
      perfil = m.perfilProcesso;
      categoria = m.categoriaCusto;
    } else if (opts.isDefault) {
      perfil = inferirPerfilDeEtapas(etapasAtuais);
      categoria = (ficha.categoria ?? "outros") as CategoriaProdutoCusto;
    } else {
      continue;
    }

    fichasAlvo += 1;
    const kgFicha = Number(ficha.kgBrutoPorUnidade);
    const kg = Number.isFinite(kgFicha) && kgFicha > 0 ? kgFicha : null;
    const nomeProduto = ficha.produtoComercialId
      ? (produtoById.get(ficha.produtoComercialId)?.nome ?? ficha.nome)
      : ficha.nome;
    const esperadas = ajustarEtapasAlhoDescascado(
      etapasEsperadasParaMapeamento(perfil, categoria, modelo, mapaHora),
      nomeProduto,
      kg,
    );
    const depois = anterior
      ? etapasParaTrocaDeVinculo(
          etapasAtuais,
          ajustarEtapasAlhoDescascado(
            etapasEsperadasParaMapeamento(perfil, categoria, anterior, mapaHora),
            nomeProduto,
            kg,
          ),
          esperadas,
        )
      : etapasDbEquivalemAoModelo(etapasAtuais, esperadas) ? null : etapasPadraoParaPersist(esperadas);
    if (!depois) continue;

    const componentes = (compByFicha.get(ficha.id) ?? []).map(componenteToInsert);
    await custosProdutoDb.replaceComponentesEtapas(ficha.id, componentes, depois);
    atualizadas += 1;
  }

  return { total: fichas.length, fichas: fichasAlvo, atualizadas };
}

export async function sincronizarFichasComProcessoConfig(
  projetoId: number,
): Promise<SyncModeloFichasResult> {
  await custosProdutoDb.ensureCustosProdutosTables();
  const config = await getProcessoConfig(projetoId);
  const defaultModelo = await modelosDb.getDefaultProcessoModelo(projetoId);
  if (defaultModelo) {
    return sincronizarFichasComModeloProcesso(projetoId, {
      processoModeloId: defaultModelo.id,
      isDefault: true,
    });
  }

  const mapRows = await mapDb.listComercialMap(projetoId);
  const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));
  const fichas = await custosProdutoDb.listCustosProdutoFichas(projetoId);
  if (fichas.length === 0) return { total: 0, fichas: 0, atualizadas: 0 };

  const ids = fichas.map((f) => f.id);
  const [allComp, allEtapas] = await Promise.all([
    custosProdutoDb.listComponentesByFichaIds(ids),
    custosProdutoDb.listEtapasByFichaIds(ids),
  ]);
  const compByFicha = new Map<number, CustoProdutoComponenteRow[]>();
  const etapByFicha = new Map<number, CustoProdutoEtapaRow[]>();
  for (const c of allComp) {
    const list = compByFicha.get(c.fichaId) ?? [];
    list.push(c);
    compByFicha.set(c.fichaId, list);
  }
  for (const e of allEtapas) {
    const list = etapByFicha.get(e.fichaId) ?? [];
    list.push(e);
    etapByFicha.set(e.fichaId, list);
  }

  let produtoById = new Map<string, { nome: string; categoria: string | null }>();
  try {
    const prisma = getComercialPrisma();
    const produtos = await prisma.produtoComercial.findMany({
      where: { ativo: true, importadoOperacao: true },
      select: { id: true, nome: true, categoria: true },
    });
    produtoById = new Map(produtos.map((p) => [p.id, { nome: p.nome, categoria: p.categoria }]));
  } catch {
    produtoById = new Map();
  }

  let atualizadas = 0;
  let fichasAlvo = 0;

  for (const ficha of fichas) {
    const etapasAtuais = etapByFicha.get(ficha.id) ?? [];
    let perfil: PerfilProcessoProduto;
    let categoria: CategoriaProdutoCusto;

    if (ficha.produtoComercialId) {
      const m = map.get(ficha.produtoComercialId);
      if (m?.processoModeloId != null) continue;
      const prod = produtoById.get(ficha.produtoComercialId);
      const resolved = resolverMapeamentoEfetivo(
        ficha.produtoComercialId,
        prod?.nome ?? ficha.nome,
        prod?.categoria ?? null,
        map,
      );
      if (resolved.processoModeloId != null) continue;
      perfil = resolved.perfilProcesso;
      categoria = resolved.categoriaCusto;
    } else {
      perfil = inferirPerfilDeEtapas(etapasAtuais);
      categoria = (ficha.categoria ?? "outros") as CategoriaProdutoCusto;
    }

    fichasAlvo += 1;
    const esperadas = etapasEsperadasParaConfigLegacy(perfil, categoria, config);
    const depois = etapasPadraoParaPersist(esperadas);
    const antes = rowsToPersist(etapasAtuais);

    if (etapaSignature(antes) === etapaSignature(depois)) continue;

    const componentes = (compByFicha.get(ficha.id) ?? []).map(componenteToInsert);
    await custosProdutoDb.replaceComponentesEtapas(ficha.id, componentes, depois);
    atualizadas += 1;
  }

  return { total: fichas.length, fichas: fichasAlvo, atualizadas };
}
