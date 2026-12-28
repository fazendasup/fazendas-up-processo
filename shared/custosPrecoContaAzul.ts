import { precoVendaParaMargemLiquida } from "./custosDeducoesVenda";
import type { ResultadoCustoProduto } from "./custosProduto";

type BasePreco = Pick<ResultadoCustoProduto, "custoPorUnidade" | "deducoesVenda" | "alertas">;
type BaseMargemAtual = Pick<ResultadoCustoProduto, "custoPorUnidade" | "deducoesVenda">;

export function margemDigitada(texto: string): number | null {
  const valor = texto.trim();
  if (!/^\d{1,2}([,.]\d{1,2})?$/.test(valor)) return null;
  return Number(valor.replace(",", "."));
}

/** Arredondar para baixo deixaria a margem efetiva menor que a meta. */
export function centavosParaManterMargem(preco: number): number {
  return Math.ceil(preco * 100 - 1e-8);
}

export function precoPorMetaCentavos(resultado: BasePreco, margemPct: number | null): number | null {
  const { custoPorUnidade, deducoesVenda, alertas } = resultado;
  if (margemPct == null || !Number.isFinite(margemPct) || margemPct < 0 || margemPct >= 100 ||
      custoPorUnidade == null || !deducoesVenda || alertas.length) return null;
  const preco = precoVendaParaMargemLiquida(custoPorUnidade, deducoesVenda, margemPct);
  if (preco == null) return null;
  const centavos = centavosParaManterMargem(preco);
  return Number.isSafeInteger(centavos) && centavos > 0 && centavos < 1e14 ? centavos : null;
}

export function precoComMargemIndividual(resultado: BasePreco, geral: string, individual?: string) {
  const personalizada = !!individual?.trim();
  const margemPct = margemDigitada(personalizada ? individual! : geral);
  return { personalizada, margemPct, centavos: precoPorMetaCentavos(resultado, margemPct) };
}

/** Margem líquida do preço informado, depois de imposto e taxa de cobrança. */
export function margemLiquidaNoPreco(resultado: BaseMargemAtual, preco: number | null | undefined): number | null {
  const { custoPorUnidade, deducoesVenda } = resultado;
  if (preco == null || !(preco > 0) || custoPorUnidade == null || !deducoesVenda) return null;
  const imposto = (preco * deducoesVenda.impostoPct) / 100;
  const margem = preco - custoPorUnidade - imposto - deducoesVenda.taxaPagamentoPorUnidade;
  return (margem / preco) * 100;
}
