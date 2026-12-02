/**
 * Heurísticas por nome (só para auto-reparo / atalhos).
 * A liberação de acúmulo no dia a dia é a flag `acumulaPedidos` da regra comercial —
 * qualquer cliente pode ser marcado manualmente.
 *
 * Padoca: paga antecipado na teoria — acumulo só importa se houver várias
 * entregas operacionais ligadas a um orçamento/venda CA; pagamento antecipado
 * em si não muda a conciliação.
 */
const PADROES_ACUMULO_CONHECIDOS: RegExp[] = [
  /\blicco\b/i,
  /\bspoleto\b/i,
  /\bmarinara\b/i,
  /\bnovotel\b/i,
  /\bpadoca\b/i,
];

export function normalizarNomeClienteAcumulo(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * @deprecated Preferir a flag `acumulaPedidos` da regra.
 * Mantido para auto-reparo que reconhece redes já conhecidas pelo nome.
 */
export function clientePodeAcumularPedidos(nome: string | null | undefined): boolean {
  if (!nome?.trim()) return false;
  const n = normalizarNomeClienteAcumulo(nome);
  return PADROES_ACUMULO_CONHECIDOS.some((re) => re.test(n));
}

/** Rótulos das redes usadas no auto-reparo (não limitam mais a marcação manual). */
export const CLIENTES_ACUMULO_ALLOWLIST_LABELS = [
  "Licco",
  "Spoleto",
  "Marinara",
  "Ibis Novotel",
  "Padoca",
] as const;

/**
 * Clientes que faturam o mês antecipado: a venda Conta Azul sai no início do
 * período e as entregas acontecem depois, validadas por orçamentos diários
 * (cautela). Para eles, entregar menos que a venda no meio do mês é o fluxo
 * normal — divergência real é só quando as entregas EXCEDEM a venda.
 */
const PADROES_FATURAMENTO_ANTECIPADO: RegExp[] = [/\bpadoca\b/i];

export function clienteFaturaMesAntecipado(nome: string | null | undefined): boolean {
  if (!nome?.trim()) return false;
  const n = normalizarNomeClienteAcumulo(nome);
  return PADROES_FATURAMENTO_ANTECIPADO.some((re) => re.test(n));
}
