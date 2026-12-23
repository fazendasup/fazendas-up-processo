/**
 * Preço de venda por canal. O preço de tabela (precoBase) vem SEMPRE do Conta Azul
 * e é o preço da compra recorrente. Compra avulsa pelo site aplica margem sobre o
 * preço final: `preçoSite = precoBase ÷ (1 − margem/100)` (ex.: 30% → ÷ 0,7).
 *
 * Ordem: preço especial do cliente (regra comercial) → cliente recorrente paga
 * a tabela do Conta Azul → avulso no site paga tabela ÷ (1 − margem%).
 */

export const MARGEM_AVULSO_PADRAO_PCT = 30;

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

/** `override` null/undefined = margem padrão da loja (30%); 0 = sem margem (tabela). */
export function margemAvulsoPct(override: unknown): number {
  if (override == null || override === "") return MARGEM_AVULSO_PADRAO_PCT;
  const n = Number(override);
  if (!Number.isFinite(n) || n >= 100) return MARGEM_AVULSO_PADRAO_PCT;
  return n;
}

export function precoAvulsoSite(precoBase: unknown, margemOverride: unknown): number | null {
  const base = positivo(precoBase);
  if (base == null) return null;
  const m = margemAvulsoPct(margemOverride);
  if (m === 0) return base;
  const denominador = 1 - m / 100;
  if (denominador <= 1e-9) return null;
  const preco = arred2(base / denominador);
  return preco > 0 ? preco : null;
}

/**
 * Canal que precifica um pedido do ERP. Pedido do portal (marcador nas observações) é sempre
 * "site"; pedido lançado à mão pode ser marcado como site (cliente fechou pelo WhatsApp).
 * Sem escolha na edição, mantém o canal já gravado.
 */
export function canalDoPedido(input: {
  marcadoPeloPortal: boolean;
  escolhido?: "SISTEMA" | "SITE" | null;
  gravado?: "SISTEMA" | "SITE" | null;
}): CanalVenda {
  if (input.marcadoPeloPortal) return "site";
  return (input.escolhido ?? input.gravado ?? "SISTEMA") === "SITE" ? "site" : "sistema";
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
  /** `margemSite` do produto (null = margem padrão de 30%, fórmula base ÷ (1 − m/100)). */
  margemSite?: unknown;
  precoEspecial?: unknown;
  recorrente?: boolean;
}): { preco: number | null; origem: OrigemPreco } {
  const especial = positivo(input.precoEspecial);
  if (especial != null) return { preco: especial, origem: "especial" };
  if (input.canal === "site" && !input.recorrente) {
    return {
      preco: precoAvulsoSite(input.precoBase, input.margemSite),
      origem: "avulso_site",
    };
  }
  return { preco: positivo(input.precoBase), origem: "conta_azul" };
}
