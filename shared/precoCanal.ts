/**
 * Preço de venda por canal. O preço de tabela (precoBase) vem SEMPRE do Conta Azul
 * e é o preço da compra recorrente. Compra avulsa pelo site paga um acréscimo %.
 *
 * Ordem: preço especial do cliente (regra comercial) → cliente recorrente paga
 * a tabela do Conta Azul → avulso no site paga tabela × (1 + acréscimo%).
 */

export const ACRESCIMO_AVULSO_PADRAO_PCT = 30;

export type CanalVenda = "sistema" | "site";
export type OrigemPreco = "especial" | "conta_azul" | "avulso_site";

const TIPOS_RECORRENTES = new Set(["RECORRENTE_SEMANAL", "PLANO"]);

function arred2(n: number): number {
  return Math.round(n * 100) / 100;
}

function positivo(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? arred2(n) : null;
}

/** `override` null/undefined = padrão da loja; 0 = sem acréscimo. */
export function acrescimoAvulsoPct(override: unknown): number {
  if (override == null || override === "") return ACRESCIMO_AVULSO_PADRAO_PCT;
  const n = Number(override);
  return Number.isFinite(n) ? n : ACRESCIMO_AVULSO_PADRAO_PCT;
}

export function precoAvulsoSite(precoBase: unknown, override: unknown): number | null {
  const base = positivo(precoBase);
  if (base == null) return null;
  const pct = acrescimoAvulsoPct(override);
  const preco = arred2(base * (1 + pct / 100));
  return preco > 0 ? preco : null;
}

/** Cliente com regra recorrente/plano ou com preço negociado não é "avulso". */
export function clienteRecorrente(
  regra: { tipoVendaPadrao?: string | null; temPrecosEspeciais?: boolean } | null | undefined,
): boolean {
  if (!regra) return false;
  if (regra.tipoVendaPadrao && TIPOS_RECORRENTES.has(regra.tipoVendaPadrao)) return true;
  return Boolean(regra.temPrecosEspeciais);
}

export function precoUnitarioVenda(input: {
  canal: CanalVenda;
  precoBase: unknown;
  /** margemSite do produto, interpretado como acréscimo % sobre a tabela. */
  acrescimoAvulsoOverride?: unknown;
  precoEspecial?: unknown;
  recorrente?: boolean;
}): { preco: number | null; origem: OrigemPreco } {
  const especial = positivo(input.precoEspecial);
  if (especial != null) return { preco: especial, origem: "especial" };
  if (input.canal === "site" && !input.recorrente) {
    return {
      preco: precoAvulsoSite(input.precoBase, input.acrescimoAvulsoOverride),
      origem: "avulso_site",
    };
  }
  return { preco: positivo(input.precoBase), origem: "conta_azul" };
}
