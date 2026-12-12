/**
 * Planejamento para colheita contínua (ex.: a cada 2 dias).
 * Taxas de desperdício e capacidades por perfil conforme operação.
 */

import type { Fase } from '@/lib/types';
import {
  CELULAS_POR_FURO_BABY_LEAF_FV,
  PLANTAS_POR_PERFIL_FV,
  plantasPorAndarFvComFuros,
  posicoesColheitaPorAndarBabyLeafFv,
} from '@shared/plantasPorPerfil';
import {
  ESTRUTURA_OVERRIDE_FV_12x6,
  estruturaFaseParaProjeto,
  torreEstruturaOverrideIgual,
  type TorreEstruturaOverride,
} from '@shared/types';

/** Germinação fixa em 24h antes de ir para mudas. */
export const GERMINACAO_DIAS = 1;

/** Plantas por perfil em cada fase (operacional). */
export const PLANTAS_POR_PERFIL: Record<Fase, number> = {
  mudas: PLANTAS_POR_PERFIL_FV.mudas,
  vegetativa: PLANTAS_POR_PERFIL_FV.vegetativa,
  maturacao: PLANTAS_POR_PERFIL_FV.maturacao,
};

export const DESPERDICIO = {
  /** Germinação (todas as variedades) */
  germinacao: 0.1,
  /** Mudas → vegetativa */
  mudasParaVegetativa: 0.1,
  /** Vegetativa → maturação */
  vegetativaParaMaturacao: 0.05,
} as const;

export function taxaSobrevivenciaAcumulada(): number {
  return (
    (1 - DESPERDICIO.germinacao) *
    (1 - DESPERDICIO.mudasParaVegetativa) *
    (1 - DESPERDICIO.vegetativaParaMaturacao)
  );
}

/** Quantidade mínima de sementes/mudas a plantar na germinação para esperar `plantasNaColheita` na maturação. */
export function sementesParaColheitaEsperada(
  plantasNaColheita: number,
  opts?: { multiplicadorPlantio?: number },
): number {
  const t = taxaSobrevivenciaAcumulada();
  const m = opts?.multiplicadorPlantio ?? 1;
  const alvo = plantasNaColheita * m;
  if (alvo <= 0) return 0;
  return Math.ceil(alvo / t);
}

/** Etapas a partir das sementes do lote (após cada taxa de desperdício). */
export function etapasPlantasAPartirDeSementes(sementes: number): {
  aposGerminacao: number;
  passarParaVegetativa: number;
  passarParaMaturacao: number;
} {
  const s = Math.max(0, Math.floor(sementes));
  if (s <= 0) {
    return { aposGerminacao: 0, passarParaVegetativa: 0, passarParaMaturacao: 0 };
  }
  const aposGerminacao = Math.ceil(s * (1 - DESPERDICIO.germinacao));
  const passarParaVegetativa = Math.ceil(
    aposGerminacao * (1 - DESPERDICIO.mudasParaVegetativa),
  );
  const passarParaMaturacao = Math.ceil(
    passarParaVegetativa * (1 - DESPERDICIO.vegetativaParaMaturacao),
  );
  return { aposGerminacao, passarParaVegetativa, passarParaMaturacao };
}

/**
 * Quantas plantas devem seguir no transplantio.
 * A taxa de perda é sempre contabilizada no momento do passe (independente de
 * haver planta morta visível): mudas→próxima 10%; vegetativa→maturação 5%.
 */
export function plantasEsperadasNoTransplantio(
  plantasOrigem: number,
  faseOrigem: Fase,
): { esperadoPassar: number; perdaPercentual: number; descarteContabilizado: number } {
  const n = Math.max(0, Math.floor(plantasOrigem));
  if (n <= 0) return { esperadoPassar: 0, perdaPercentual: 0, descarteContabilizado: 0 };
  const perda =
    faseOrigem === "mudas"
      ? DESPERDICIO.mudasParaVegetativa
      : faseOrigem === "vegetativa"
        ? DESPERDICIO.vegetativaParaMaturacao
        : 0;
  const esperadoPassar = Math.max(0, Math.floor(n * (1 - perda)));
  return {
    esperadoPassar,
    perdaPercentual: Math.round(perda * 100),
    descarteContabilizado: Math.max(0, n - esperadoPassar),
  };
}

export function diasCicloTotal(diasMudas: number, diasVegetativa: number, diasMaturacao: number): number {
  return GERMINACAO_DIAS + diasMudas + diasVegetativa + diasMaturacao;
}

/** Ciclo sem período em vegetativa (mudas → maturação direto). */
export function diasCicloTotalSemVegetativa(diasMudas: number, diasMaturacao: number): number {
  return GERMINACAO_DIAS + diasMudas + diasMaturacao;
}

export interface TorreCapInput {
  fase: Fase;
  numAndares: number;
  ativa?: boolean;
  estruturaOverride?: TorreEstruturaOverride | null;
  nome?: string;
}

/**
 * - colheita: ocupação / meta de colheita (baby leaf mat = 1 posição por furo).
 * - plantio: capacidade física de células (baby leaf veg/mat = 2 por furo).
 */
export type PropositoCapacidadeFv = 'colheita' | 'plantio';

export interface LinhaCapacidadeTorre {
  nome?: string;
  fase: Fase;
  numAndares: number;
  perfis: number;
  furosPorPerfil: number;
  celulasPorFuro: number;
  plantasPorAndar: number;
  subtotal: number;
  modelo: 'padrao' | 'baby_leaf_12x6';
}

function celulasPorFuroBabyLeaf(fase: Fase, proposito: PropositoCapacidadeFv): number {
  if (proposito === 'plantio') return CELULAS_POR_FURO_BABY_LEAF_FV;
  if (fase === 'maturacao') return 1;
  return CELULAS_POR_FURO_BABY_LEAF_FV;
}

/** Plantas (ou posições de colheita) por andar de uma torre. */
export function plantasPorAndarTorre(
  t: TorreCapInput,
  projetoTipo?: string | null,
  proposito: PropositoCapacidadeFv = 'colheita',
): number {
  const mv = projetoTipo === 'microverdes';
  const f = t.fase;
  const e = estruturaFaseParaProjeto(projetoTipo, f, t.estruturaOverride ?? null);
  const torreBaby12x6 = !mv && torreReservadaGrelhaBabyLeaf(t);
  if (f === 'mudas') {
    return e.perfis * PLANTAS_POR_PERFIL.mudas;
  }
  if (f === 'vegetativa') {
    return mv
      ? e.perfis * Math.max(1, e.furosPorPerfil)
      : torreBaby12x6
        ? plantasPorAndarFvComFuros(e, celulasPorFuroBabyLeaf(f, proposito))
        : e.perfis * PLANTAS_POR_PERFIL.vegetativa;
  }
  if (torreBaby12x6) {
    if (proposito === 'colheita') return posicoesColheitaPorAndarBabyLeafFv(e);
    return plantasPorAndarFvComFuros(e, celulasPorFuroBabyLeaf(f, proposito));
  }
  return mv
    ? e.perfis * Math.max(1, e.furosPorPerfil)
    : e.perfis * e.furosPorPerfil;
}

export function linhaCapacidadeTorre(
  t: TorreCapInput,
  projetoTipo?: string | null,
  proposito: PropositoCapacidadeFv = 'colheita',
): LinhaCapacidadeTorre | null {
  const n = Math.max(0, t.numAndares | 0);
  if (n <= 0) return null;
  const f = t.fase;
  const e = estruturaFaseParaProjeto(projetoTipo, f, t.estruturaOverride ?? null);
  const baby = torreReservadaGrelhaBabyLeaf(t);
  const porAndar = plantasPorAndarTorre(t, projetoTipo, proposito);
  const celulas =
    baby && f !== 'mudas'
      ? celulasPorFuroBabyLeaf(f, proposito)
      : f === 'mudas'
        ? 0
        : 1;
  return {
    nome: t.nome,
    fase: f,
    numAndares: n,
    perfis: e.perfis,
    furosPorPerfil: e.furosPorPerfil,
    celulasPorFuro: celulas,
    plantasPorAndar: porAndar,
    subtotal: porAndar * n,
    modelo: baby ? 'baby_leaf_12x6' : 'padrao',
  };
}

/** Torre desativada na configuração não entra na capacidade do cronograma. */
export function torreCapAtiva(t: { ativa?: boolean | number | null }): boolean {
  const ativa = t.ativa as boolean | number | null | undefined;
  if (ativa === false || ativa === 0) return false;
  return true;
}

function filtrarTorresCapacidade(torres: TorreCapInput[], filtro: FiltroTorresBabyLeafFv): TorreCapInput[] {
  const ativas = torres.filter(torreCapAtiva);
  if (filtro === 'todas') return ativas;
  if (filtro === 'apenas_baby_leaf') return ativas.filter(torreReservadaGrelhaBabyLeaf);
  return ativas.filter((t) => !torreReservadaGrelhaBabyLeaf(t));
}

/** Detalhe por torre (para exibir de onde vem a capacidade instalada). */
export function linhasCapacidadeInstalacao(
  torres: TorreCapInput[],
  projetoTipo?: string | null,
  filtro: FiltroTorresBabyLeafFv = 'todas',
  proposito: PropositoCapacidadeFv = 'colheita',
): LinhaCapacidadeTorre[] {
  const linhas: LinhaCapacidadeTorre[] = [];
  for (const t of filtrarTorresCapacidade(torres, filtro)) {
    const linha = linhaCapacidadeTorre(t, projetoTipo, proposito);
    if (linha) linhas.push(linha);
  }
  return linhas;
}

/** Capacidade máxima de plantas por fase (torres ativas × andares × perfis × densidade). */
export function capacidadePorFaseInstalacao(
  torres: TorreCapInput[],
  projetoTipo?: string | null,
  proposito: PropositoCapacidadeFv = 'colheita',
): Record<Fase, number> {
  const cap: Record<Fase, number> = { mudas: 0, vegetativa: 0, maturacao: 0 };
  for (const t of torres.filter(torreCapAtiva)) {
    const n = Math.max(0, t.numAndares | 0);
    const porAndar = plantasPorAndarTorre(t, projetoTipo, proposito);
    cap[t.fase] += porAndar * n;
  }
  return cap;
}

/** Torres com override 12 perfis × 6 furos (veg/mat): reservadas a variedades baby leaf na FV. */
export function torreReservadaGrelhaBabyLeaf(t: TorreCapInput): boolean {
  const o = t.estruturaOverride;
  if (!o) return false;
  if (torreEstruturaOverrideIgual(o, ESTRUTURA_OVERRIDE_FV_12x6)) return true;
  const m = o.maturacao;
  const v = o.vegetativa;
  if (m && m.perfis === 12 && m.furosPorPerfil === 6) return true;
  if (v && v.perfis === 12 && v.furosPorPerfil === 6) return true;
  return false;
}

export type FiltroTorresBabyLeafFv = 'todas' | 'apenas_baby_leaf' | 'exceto_baby_leaf';

export function capacidadePorFaseInstalacaoComFiltro(
  torres: TorreCapInput[],
  projetoTipo: string | null | undefined,
  filtro: FiltroTorresBabyLeafFv,
  proposito: PropositoCapacidadeFv = 'colheita',
): Record<Fase, number> {
  return capacidadePorFaseInstalacao(filtrarTorresCapacidade(torres, filtro), projetoTipo, proposito);
}

export interface ResumoGrupoMaturacao {
  quantidadeTorres: number;
  totalAndares: number;
  capacidadeColheita: number;
  linhas: LinhaCapacidadeTorre[];
}

export interface ResumoInstalacaoFv {
  torresCadastradas: number;
  torresPorFase: Record<Fase, number>;
  torresBabyLeaf12x6: number;
  maturacaoPadrao: ResumoGrupoMaturacao;
  maturacaoBabyLeaf: ResumoGrupoMaturacao;
  maturacaoTotalColheita: number;
}

/** Inventário e capacidade de colheita em maturação (auditável). */
export function resumoInstalacaoCapacidadeFv(
  torres: TorreCapInput[],
  projetoTipo?: string | null,
): ResumoInstalacaoFv {
  const ativas = torres.filter(torreCapAtiva);
  const torresPorFase: Record<Fase, number> = { mudas: 0, vegetativa: 0, maturacao: 0 };
  for (const t of ativas) torresPorFase[t.fase] += 1;

  const linhasMatPadrao = linhasCapacidadeInstalacao(torres, projetoTipo, 'exceto_baby_leaf', 'colheita').filter(
    (l) => l.fase === 'maturacao',
  );
  const linhasMatBaby = linhasCapacidadeInstalacao(torres, projetoTipo, 'apenas_baby_leaf', 'colheita').filter(
    (l) => l.fase === 'maturacao',
  );

  const grupo = (linhas: LinhaCapacidadeTorre[]): ResumoGrupoMaturacao => ({
    quantidadeTorres: linhas.length,
    totalAndares: linhas.reduce((s, l) => s + l.numAndares, 0),
    capacidadeColheita: linhas.reduce((s, l) => s + l.subtotal, 0),
    linhas,
  });

  const maturacaoPadrao = grupo(linhasMatPadrao);
  const maturacaoBabyLeaf = grupo(linhasMatBaby);

  return {
    torresCadastradas: ativas.length,
    torresPorFase,
    torresBabyLeaf12x6: ativas.filter(torreReservadaGrelhaBabyLeaf).length,
    maturacaoPadrao,
    maturacaoBabyLeaf,
    maturacaoTotalColheita: maturacaoPadrao.capacidadeColheita + maturacaoBabyLeaf.capacidadeColheita,
  };
}

/**
 * Estimativa grosseira: plantas ocupando maturação em regime estável,
 * com novo lote a cada `intervaloDias` e duração da fase de maturação `diasMaturacao`.
 */
export function estimativaPlantasEmMaturacao(
  plantasPorColheita: number,
  diasMaturacao: number,
  intervaloDias: number,
): number {
  if (intervaloDias <= 0 || plantasPorColheita <= 0) return 0;
  const lotes = diasMaturacao / intervaloDias;
  return Math.ceil(plantasPorColheita * lotes);
}

export type VariedadeMixCapacidade = {
  percent: number;
  diasMaturacao: number;
  babyLeaf: boolean;
};

/**
 * Meta máxima de colheita (posições por intervalo) que cabe na maturação
 * instalada, ponderada pelo % de cada variedade no mix.
 *
 * Em regime: ocupação ≈ Σ (meta × %i × diasMat_i / intervalo).
 * Limite separado para torres baby leaf (12×6) e padrão (6×6).
 */
// ---------------------------------------------------------------------------
// Ritmo operacional da fazenda (constantes e helper)
// ---------------------------------------------------------------------------
/** Torres de maturação colhidas por dia. */
export const RITMO_COLHEITA_TORRES_POR_DIA = 2;
/** Dias entre lotes de semeadura (1 = acompanha a saída diária para maturação). */
export const RITMO_INTERVALO_DIAS_LOTE = 1;
/** Torres de maturação alimentadas por 1 torre de vegetativa (esvazia em 2 dias: 2+2). */
export const RITMO_TORRES_MAT_POR_LOTE_VEG = 4; // 1 veg tower → 4 mat
/** Posições de colheita por torre padrão de maturação (9 andares × 36 plantas). */
export const RITMO_PLANTAS_POR_TORRE_MAT_PADRAO = 324; // 9×36

/** Meta de colheita (posições) por lote no ritmo padrão: 2 torres/dia × 324 = 648. */
export function metaColheitaPorLoteRitmo(opts?: {
  torresMatPorLote?: number;
  plantasPorTorreMat?: number;
}): number {
  const torres = opts?.torresMatPorLote ?? RITMO_COLHEITA_TORRES_POR_DIA;
  const plantas = opts?.plantasPorTorreMat ?? RITMO_PLANTAS_POR_TORRE_MAT_PADRAO;
  return torres * plantas; // 648
}

export function metaColheitaMaximaPorCapacidade(input: {
  variedades: VariedadeMixCapacidade[];
  intervaloDias: number;
  capBabyMat: number;
  capPadraoMat: number;
}): number | null {
  const { variedades, intervaloDias, capBabyMat, capPadraoMat } = input;
  const pctSum = variedades.reduce((s, v) => s + Math.max(0, v.percent), 0);
  if (pctSum <= 0 || intervaloDias <= 0) return null;

  const maxGrupo = (
    pred: (v: VariedadeMixCapacidade) => boolean,
    cap: number,
  ): number => {
    const grupo = variedades.filter(pred);
    if (grupo.length === 0) return Number.POSITIVE_INFINITY;
    if (cap <= 0) return 0;
    const peso = grupo.reduce((s, v) => {
      const frac = Math.max(0, v.percent) / pctSum;
      const dias = Math.max(0, v.diasMaturacao);
      return s + frac * (dias / intervaloDias);
    }, 0);
    if (peso <= 0) return Number.POSITIVE_INFINITY;
    return cap / peso;
  };

  const m = Math.min(
    maxGrupo((v) => v.babyLeaf, capBabyMat),
    maxGrupo((v) => !v.babyLeaf, capPadraoMat),
  );
  if (!Number.isFinite(m) || m <= 0) return null;
  return Math.max(0, Math.floor(m));
}
