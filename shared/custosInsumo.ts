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

export const CAMPOS_PERDA = ["perdaLavagemPct", "perdaDescasquePct", "perdaSelecaoPct"] as const;
export type CampoPerda = (typeof CAMPOS_PERDA)[number];
export type AjustesSimulacaoInsumo = {
  compra?: { modoCompra: ModoCompraMp; preco: number };
  perdasZeradas?: CampoPerda[];
};

/** Dias sem atualização a partir dos quais o preço é considerado desatualizado. */
export const INSUMO_DIAS_PRECO_DESATUALIZADO = 14;

function positivo(v: number | null | undefined): v is number {
  return v != null && Number.isFinite(v) && v > 0;
}

/** Zero salvo herda o padrão; zero digitado na simulação pode ser explícito. */
export function perdaEfetiva(ficha: number | null | undefined, insumo: number | null, zerar = false): number {
  if (zerar) return 0;
  if (positivo(ficha)) return ficha;
  if (insumo != null && Number.isFinite(insumo) && insumo >= 0) return insumo;
  return ficha ?? 0;
}

/**
 * Preço e modo vêm do insumo; o peso da ficha tem prioridade sobre o peso padrão.
 * Os ajustes temporários são enviados apenas pelo simulador, nunca ao salvar a ficha.
 */
export function aplicarInsumoNaFicha(
  input: FichaCalculoInput,
  insumo: InsumoCalculoInput,
  simulacao?: AjustesSimulacaoInsumo,
): FichaCalculoInput {
  const out = { ...input };
  for (const campo of CAMPOS_PERDA) {
    out[campo] = perdaEfetiva(input[campo], insumo[campo], simulacao?.perdasZeradas?.includes(campo));
  }
  const compra = simulacao?.compra ?? insumo;
  if (positivo(compra.preco)) {
    out.modoCompraMp = compra.modoCompra;
    if (compra.modoCompra === "unidade") out.custoCompraUn = compra.preco;
    else out.precoCompraKg = compra.preco;
  }
  if (out.modoCompraMp === "unidade" && insumo.modoCompra === "unidade" &&
      !positivo(input.kgPorUnidadeCompra) && positivo(insumo.kgPorUnidadeCompra)) {
    out.kgPorUnidadeCompra = insumo.kgPorUnidadeCompra;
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
  /^(higieniz\w*|descasc\w*|fatiad\w*|cortad\w*|picad\w*|ralad\w*|lavad\w*|processad\w*|inteir\w*|kg|\d+([.,]\d+)?(g|gr|kg|un)|a granel|restaurantes?|microverdes?)$/;

const SUFIXO_MICROVERDE = " (microverde)";

/** Ficha de microverde (canal «/ Restaurante» ou «/ Microverdes», ou categoria microverde). */
function ehMicroverde(nome: string, categoria?: string | null): boolean {
  const n = normalizar(nome);
  if (/flor|baby/.test(n)) return false;
  if (categoria === "microverde") return true;
  return /\bmicroverdes?\b/.test(n) || /\/\s*restaurantes?\s*$/.test(n);
}

/**
 * Nome-base do insumo a partir do nome de uma ficha: remove processamento, peso, plano e canal
 * ("Batata Portuguesa - Descascada e higienizada" → "Batata Portuguesa";
 * "Rúcula / Restaurante" → "Rúcula (microverde)").
 */
export function nomeBaseInsumo(nome: string, categoria?: string | null): string {
  const micro = ehMicroverde(nome, categoria);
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
    if (norm[i] === "plano") {
      drop[i] = true;
      if (/^\d+$/.test(norm[i + 1] ?? "")) drop[i + 1] = true;
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    if (norm[i] === "e" && (drop[i - 1] || drop[i + 1])) drop[i] = true;
  }
  const kept = tokens.filter((_, i) => !drop[i]);
  if (kept.length === 0) return tokens.join(" ").trim() || nome.trim();
  return kept.join(" ").trim() + (micro ? SUFIXO_MICROVERDE : "");
}

export function chaveInsumo(nome: string, categoria?: string | null): string {
  return normalizar(nomeBaseInsumo(nome, categoria)).replace(/\bleafs\b/g, "leaf");
}

export type FichaParaSugestaoInsumo = {
  id: number;
  nome: string;
  tipo: string;
  categoria?: string | null;
  modoCompraMp: string | null;
  /** Preço efetivo R$/kg da ficha (orçamentos/preço). */
  precoKg: number | null;
  /** Preço por unidade de compra (modo unidade). */
  custoCompraUn?: number | null;
  kgPorUnidadeCompra?: number | null;
  insumoId: number | null;
  updatedAt: Date | string | null;
};

export type SugestaoInsumo = {
  chave: string;
  nome: string;
  modoCompra: ModoCompraMp;
  /** Null quando nenhuma ficha do grupo tem preço — o insumo nasce «sem preço». */
  preco: number | null;
  kgPorUnidadeCompra: number | null;
  precoMin: number | null;
  precoMax: number | null;
  /** Preços entre as fichas diferem mais de 1% — vale conferir antes de criar. */
  divergente: boolean;
  /** Já existe insumo com este nome e modo — as fichas só serão ligadas a ele. */
  existente: boolean;
  fichaIds: number[];
  fichaNomes: string[];
};

/** Mix com mais de um insumo: custo vem da receita, não de um insumo único. */
export function ehMixReceita(f: { nome: string; categoria?: string | null; tipo?: string }): boolean {
  if (f.tipo === "mix") return true;
  const n = normalizar(f.nome);
  if (f.categoria === "flores" || /flor/.test(n)) return false;
  return f.categoria === "mix" || /\bmix\b/.test(n);
}

function precoDaFicha(f: FichaParaSugestaoInsumo, modo: ModoCompraMp): number | null {
  if (modo === "unidade") return positivo(f.custoCompraUn) ? f.custoCompraUn : null;
  return positivo(f.precoKg) ? f.precoKg : null;
}

/**
 * Agrupa fichas de revenda/manual sem insumo em insumos sugeridos (por nome-base + modo de compra).
 * Mixes ficam de fora — o custo deles vem da receita. `existentes` evita colidir com insumos já criados.
 */
export function sugerirInsumosDeFichas(
  fichas: FichaParaSugestaoInsumo[],
  existentes: Array<{ nome: string; modoCompra: ModoCompraMp }> = [],
): SugestaoInsumo[] {
  const grupos = new Map<string, { chave: string; modo: ModoCompraMp; membros: FichaParaSugestaoInsumo[] }>();
  for (const f of fichas) {
    if (f.insumoId != null) continue;
    if (f.tipo !== "revenda_processada" && f.tipo !== "manual") continue;
    if (ehMixReceita(f)) continue;
    const modo: ModoCompraMp = f.modoCompraMp === "unidade" ? "unidade" : "kg";
    const chave = chaveInsumo(f.nome, f.categoria);
    if (!chave) continue;
    const k = `${chave}|${modo}`;
    const g = grupos.get(k) ?? { chave, modo, membros: [] };
    g.membros.push(f);
    grupos.set(k, g);
  }

  const modosPorChave = new Map<string, Set<ModoCompraMp>>();
  const registrar = (chave: string, modo: ModoCompraMp) => {
    const s = modosPorChave.get(chave) ?? new Set<ModoCompraMp>();
    s.add(modo);
    modosPorChave.set(chave, s);
  };
  for (const e of existentes) registrar(chaveInsumo(e.nome), e.modoCompra);
  for (const g of Array.from(grupos.values())) registrar(g.chave, g.modo);

  const out: SugestaoInsumo[] = [];
  for (const [k, g] of Array.from(grupos.entries())) {
    const { modo, membros } = g;
    const comPreco = membros.filter((m) => precoDaFicha(m, modo) != null);
    const maisRecente = (comPreco.length > 0 ? comPreco : membros).reduce((a, b) => {
      const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return tb > ta ? b : a;
    });
    const precos = comPreco.map((m) => precoDaFicha(m, modo) as number);
    const precoMin = precos.length > 0 ? Math.min(...precos) : null;
    const precoMax = precos.length > 0 ? Math.max(...precos) : null;
    const curto = membros.reduce((a, b) => (b.nome.length < a.nome.length ? b : a));
    let nome = nomeBaseInsumo(curto.nome, curto.categoria);
    if (modo === "unidade" && (modosPorChave.get(g.chave)?.size ?? 0) > 1) nome += " (un)";
    const chaveFinal = chaveInsumo(nome);
    const existente = existentes.find((e) => chaveInsumo(e.nome) === chaveFinal);
    out.push({
      chave: k,
      nome,
      modoCompra: modo,
      preco: precoDaFicha(maisRecente, modo),
      kgPorUnidadeCompra:
        modo === "unidade" && positivo(maisRecente.kgPorUnidadeCompra) ? maisRecente.kgPorUnidadeCompra : null,
      precoMin,
      precoMax,
      divergente: precoMin != null && precoMax != null && precoMax > precoMin * 1.01,
      existente: existente != null,
      fichaIds: membros.map((m) => m.id),
      fichaNomes: membros.map((m) => m.nome),
    });
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
