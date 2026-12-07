/** Perdas de processamento: yield natural vs avaria de processo. */

import {
  categoriaOperacaoDeCadastro,
  categoriaOperacaoDoProduto,
} from "./produtoCategoriaOperacao";

export const PROCESSAMENTO_TIPOS = ["natural", "avaria"] as const;
export type ProcessamentoPerdaTipo = (typeof PROCESSAMENTO_TIPOS)[number];

export const PROCESSAMENTO_ETAPAS = [
  "recepcao",
  "corte_descascamento",
  "lavagem",
  "sanitizacao",
  "centrifugacao",
  "embalagem",
  "armazenamento",
  "outro",
] as const;
export type ProcessamentoEtapa = (typeof PROCESSAMENTO_ETAPAS)[number];

export const PROCESSAMENTO_CAUSAS_AVARIA = [
  "lavagem_errada",
  "agua_quente",
  "acido_errado",
  "sanitizante_errado",
  "armazenamento_errado",
  "tempo_entre_processos",
  "refrigeracao_atrasada",
  "outro",
] as const;
export type ProcessamentoCausaAvaria = (typeof PROCESSAMENTO_CAUSAS_AVARIA)[number];

export const LABEL_TIPO: Record<ProcessamentoPerdaTipo, string> = {
  natural: "Desperdício natural",
  avaria: "Avaria de processo",
};

export const LABEL_ETAPA: Record<ProcessamentoEtapa, string> = {
  recepcao: "Recepção",
  corte_descascamento: "Corte / descascamento",
  lavagem: "Lavagem",
  sanitizacao: "Sanitização",
  centrifugacao: "Centrifugação",
  embalagem: "Embalagem",
  armazenamento: "Armazenamento",
  outro: "Outro",
};

export const LABEL_CAUSA: Record<ProcessamentoCausaAvaria, string> = {
  lavagem_errada: "Lavagem feita errada",
  agua_quente: "Água quente",
  acido_errado: "Ácido colocado errado",
  sanitizante_errado: "Sanitizante errado",
  armazenamento_errado: "Armazenamento errado",
  tempo_entre_processos: "Tempo errado entre processos",
  refrigeracao_atrasada: "Atraso até refrigeração",
  outro: "Outro",
};

export function calcKgPerdaNatural(kgEntrada: number, kgSaidaBoa: number): number {
  const e = Math.max(0, kgEntrada);
  const s = Math.max(0, kgSaidaBoa);
  return Math.max(0, Math.round((e - s) * 1000) / 1000);
}

export function calcPctPerda(kgEntrada: number, kgPerda: number): number | null {
  if (!(kgEntrada > 0)) return null;
  return Math.round((kgPerda / kgEntrada) * 10000) / 100;
}

export function rendimentoPct(kgEntrada: number, kgSaidaBoa: number): number | null {
  if (!(kgEntrada > 0)) return null;
  return Math.round((kgSaidaBoa / kgEntrada) * 10000) / 100;
}

/** Compara % perda natural observada com o padrão do produto. */
export function statusVsPadrao(
  pctObservado: number | null,
  padraoPct: number | null,
  toleranciaPp = 3,
): "sem_padrao" | "ok" | "acima" | "abaixo" {
  if (pctObservado == null || padraoPct == null) return "sem_padrao";
  if (pctObservado > padraoPct + toleranciaPp) return "acima";
  if (pctObservado < padraoPct - toleranciaPp) return "abaixo";
  return "ok";
}

function normalizarTextoProc(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Produtos de linha de processamento (legumes / minimamente processados / in natura).
 * Usa a taxonomia operacional canônica — evita depender só de keywords no nome
 * (ex.: microverde "Beterraba / Broto" não entra; "Cenoura 3A Kg" entra).
 */
export function produtoEhLinhaProcessamento(p: {
  nome: string;
  categoria?: string | null;
  grupoLoja?: string | null;
}): boolean {
  const catCadastro = categoriaOperacaoDeCadastro(p.categoria);
  // Cadastro explícito de outra linha (folhas, microverdes…) não é processamento de legumes.
  if (
    catCadastro &&
    catCadastro !== "Minimamente processados" &&
    catCadastro !== "In natura"
  ) {
    return false;
  }

  const catOp = categoriaOperacaoDoProduto(p.nome, p.categoria);
  if (catOp === "Minimamente processados" || catOp === "In natura") return true;

  const grupo = normalizarTextoProc(p.grupoLoja || "");
  if (
    grupo.includes("legume") ||
    grupo.includes("minimamente") ||
    grupo.includes("in natura") ||
    grupo.includes("verdura") ||
    grupo.includes("hortifruti")
  ) {
    return true;
  }

  // Fallback por nome (cadastro sem categoria/grupo), com acentos normalizados.
  const n = normalizarTextoProc(p.nome);
  const keywords = [
    "cenoura",
    "batata",
    "cebola",
    "beterraba",
    "alho",
    "repolho",
    "tomate",
    "abobrinha",
    "chuchu",
    "mandioca",
    "inhame",
    "pepino",
    "pimentao",
    "vagem",
    "nabo",
    "rabanete",
    "rabano",
  ];
  return keywords.some((k) => n.includes(k));
}
