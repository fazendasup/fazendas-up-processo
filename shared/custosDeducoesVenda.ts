/**
 * Deduções sobre a venda que não são custo de produção:
 * - imposto (Simples Nacional) = % do preço de venda;
 * - taxa de cobrança (boleto) = valor por venda, rateado pelas unidades vendidas na venda.
 */

export const DEDUCOES_VENDA_PADRAO = {
  impostoPct: 6,
  taxaBoletoReais: 2.19,
  /** % das vendas que pagam por boleto (100 = todas). */
  pctVendasBoleto: 100,
  /** Fallback quando não há histórico de vendas para calcular a média. */
  unidadesPorVendaFallback: 30,
  janelaDias: 90,
} as const;

export type ModoUnidadesPorVenda = "auto" | "manual";

export type DeducoesVendaConfig = {
  impostoPct: number;
  taxaBoletoReais: number;
  pctVendasBoleto: number;
  unidadesModo: ModoUnidadesPorVenda;
  unidadesPorVendaManual: number | null;
};

/** Valores já resolvidos, prontos para o cálculo da ficha. */
export type DeducoesVendaCalculo = {
  impostoPct: number;
  /** R$ de taxa de cobrança que cada unidade vendida carrega. */
  taxaPagamentoPorUnidade: number;
};

export function taxaPagamentoPorUnidade(
  taxaBoletoReais: number,
  pctVendasBoleto: number,
  unidadesPorVenda: number,
): number {
  if (!(taxaBoletoReais > 0) || !(unidadesPorVenda > 0)) return 0;
  const pct = Math.min(100, Math.max(0, pctVendasBoleto)) / 100;
  return (taxaBoletoReais * pct) / unidadesPorVenda;
}

/**
 * Preço de venda que entrega a margem líquida desejada:
 * preço × (1 − margem − imposto) = custo + taxa de cobrança.
 */
export function precoVendaParaMargemLiquida(
  custo: number,
  deducoes: DeducoesVendaCalculo | null | undefined,
  margemPct: number,
): number | null {
  const imposto = deducoes?.impostoPct ?? 0;
  const taxa = deducoes?.taxaPagamentoPorUnidade ?? 0;
  const divisor = 1 - (margemPct + imposto) / 100;
  if (!(custo > 0) || divisor <= 0) return null;
  return (custo + taxa) / divisor;
}
