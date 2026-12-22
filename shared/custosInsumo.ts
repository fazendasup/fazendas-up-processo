import type { FichaCalculoInput, ModoCompraMp } from "./custosProduto";

/** Dados do insumo que influenciam o cálculo de custo de uma ficha. */
export type InsumoCalculoInput = {
  modoCompra: ModoCompraMp;
  /** R$/kg (modo kg) ou R$/unidade de compra (modo unidade). */
  preco: number | null;
  kgPorUnidadeCompra: number | null;
  perdaLavagemPct: number | null;
  perdaDescasquePct: number | null;
  perdaSelecaoPct: number | null;
};

/** Dias sem atualização a partir dos quais o preço é considerado desatualizado. */
export const INSUMO_DIAS_PRECO_DESATUALIZADO = 14;

function positivo(v: number | null | undefined): v is number {
  return v != null && Number.isFinite(v) && v > 0;
}

/** Perda da ficha vale quando > 0; senão usa a padrão do insumo. */
function perdaEfetiva(ficha: number | undefined, insumo: number | null): number {
  if (positivo(ficha)) return ficha;
  if (insumo != null && Number.isFinite(insumo) && insumo >= 0) return insumo;
  return ficha ?? 0;
}

/**
 * Aplica o insumo (dono do preço de compra e das perdas padrão) sobre a entrada de cálculo da ficha.
 * Sem preço no insumo, mantém o preço da própria ficha (fallback) — só as perdas padrão são aplicadas.
 */
export function aplicarInsumoNaFicha(
  input: FichaCalculoInput,
  insumo: InsumoCalculoInput,
): FichaCalculoInput {
  const out: FichaCalculoInput = {
    ...input,
    perdaLavagemPct: perdaEfetiva(input.perdaLavagemPct, insumo.perdaLavagemPct),
    perdaDescasquePct: perdaEfetiva(input.perdaDescasquePct, insumo.perdaDescasquePct),
    perdaSelecaoPct: perdaEfetiva(input.perdaSelecaoPct, insumo.perdaSelecaoPct),
  };
  if (!positivo(insumo.preco)) return out;

  out.modoCompraMp = insumo.modoCompra;
  if (insumo.modoCompra === "unidade") {
    out.custoCompraUn = insumo.preco;
    if (positivo(insumo.kgPorUnidadeCompra)) out.kgPorUnidadeCompra = insumo.kgPorUnidadeCompra;
  } else {
    out.precoCompraKg = insumo.preco;
  }
  return out;
}

/** Variação percentual entre o preço atual e o anterior (null se não houver base). */
export function variacaoPrecoPct(atual: number | null, anterior: number | null): number | null {
  if (!positivo(atual) || !positivo(anterior)) return null;
  return ((atual - anterior) / anterior) * 100;
}

export function diasDesde(data: Date | string | null | undefined, agora = new Date()): number | null {
  if (!data) return null;
  const d = data instanceof Date ? data : new Date(data);
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor((agora.getTime() - d.getTime()) / 86_400_000);
}

function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const TOKEN_PROCESSAMENTO =
  /^(higieniz\w*|descasc\w*|fatiad\w*|cortad\w*|picad\w*|ralad\w*|lavad\w*|processad\w*|inteir\w*|kg|\d+([.,]\d+)?(g|gr|kg|un)|plano|a granel)$/;

/**
 * Nome-base do insumo a partir do nome de uma ficha: remove sufixos de processamento e peso
 * ("Batata Portuguesa - Descascada e higienizada" → "Batata Portuguesa").
 */
export function nomeBaseInsumo(nome: string): string {
  const tokens = nome
    .split(/[\s\-–/,()]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const norm = tokens.map(normalizar);
  const drop = norm.map((t) => TOKEN_PROCESSAMENTO.test(t));
  for (let i = 0; i < tokens.length; i++) {
    if (norm[i] === "com" && norm[i + 1] === "casca") {
      drop[i] = true;
      drop[i + 1] = true;
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    if (norm[i] === "e" && (drop[i - 1] || drop[i + 1])) drop[i] = true;
  }
  const kept = tokens.filter((_, i) => !drop[i]);
  const base = (kept.length > 0 ? kept : tokens).join(" ").trim();
  return base || nome.trim();
}

export function chaveInsumo(nome: string): string {
  return normalizar(nomeBaseInsumo(nome));
}

export type FichaParaSugestaoInsumo = {
  id: number;
  nome: string;
  tipo: string;
  modoCompraMp: string | null;
  /** Preço efetivo R$/kg da ficha (orçamentos/preço). */
  precoKg: number | null;
  insumoId: number | null;
  updatedAt: Date | string | null;
};

export type SugestaoInsumo = {
  chave: string;
  nome: string;
  preco: number;
  precoMin: number;
  precoMax: number;
  /** Preços entre as fichas diferem mais de 1% — vale conferir antes de criar. */
  divergente: boolean;
  fichaIds: number[];
  fichaNomes: string[];
};

/** Agrupa fichas de revenda/manual (compra por kg, sem insumo) em insumos sugeridos. */
export function sugerirInsumosDeFichas(fichas: FichaParaSugestaoInsumo[]): SugestaoInsumo[] {
  const grupos = new Map<string, FichaParaSugestaoInsumo[]>();
  for (const f of fichas) {
    if (f.insumoId != null) continue;
    if (f.tipo !== "revenda_processada" && f.tipo !== "manual") continue;
    if ((f.modoCompraMp ?? "kg") !== "kg") continue;
    if (!positivo(f.precoKg)) continue;
    const chave = chaveInsumo(f.nome);
    if (!chave) continue;
    const arr = grupos.get(chave) ?? [];
    arr.push(f);
    grupos.set(chave, arr);
  }
  const out: SugestaoInsumo[] = [];
  for (const [chave, membros] of Array.from(grupos.entries())) {
    const maisRecente = membros.reduce((a, b) => {
      const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return tb > ta ? b : a;
    });
    const precos = membros.map((m) => m.precoKg as number);
    const precoMin = Math.min(...precos);
    const precoMax = Math.max(...precos);
    const curto = membros.reduce((a, b) => (b.nome.length < a.nome.length ? b : a));
    out.push({
      chave,
      nome: nomeBaseInsumo(curto.nome),
      preco: maisRecente.precoKg as number,
      precoMin,
      precoMax,
      divergente: precoMax > precoMin * 1.01,
      fichaIds: membros.map((m) => m.id),
      fichaNomes: membros.map((m) => m.nome),
    });
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
