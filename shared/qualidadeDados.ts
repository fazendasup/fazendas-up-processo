import { analiseCadastroEstoque, textoFaltasCadastroEstoque } from "./estoque";
import { SLUG_CAIXA_MATURACAO_PRINCIPAL } from "./maturacaoCaixaPrincipal";
import { erroMedicao } from "./medicaoValidacao";

export type CaixaQualidade = {
  id: number;
  nome: string;
  volumeLitros: number | null;
  slug?: string;
  caixaPrincipalId?: number | null;
  /** `false` = caixa antiga sem torre e sem papel de principal. Omitido = em uso (compat). */
  emUso?: boolean;
};

/**
 * Volume só é cobrado de caixa em uso: ligada a alguma torre, ou principal de maturação
 * (sem torre própria, alimenta as satélites). Caixas antigas duplicadas ficam no banco.
 */
export function caixaEmUsoParaPendencia(
  caixa: { id: number; slug?: string | null; caixaPrincipalId?: number | null },
  idsLigadosATorre: ReadonlySet<number>,
  caixas: Array<{ id: number; caixaPrincipalId?: number | null }> = [],
): boolean {
  if (idsLigadosATorre.has(caixa.id)) return true;
  if ((caixa.slug ?? "") === SLUG_CAIXA_MATURACAO_PRINCIPAL) return true;
  return caixas.some(
    (outra) => outra.caixaPrincipalId === caixa.id && idsLigadosATorre.has(outra.id),
  );
}

export type PendenciaQualidade = {
  id: string;
  tipo:
    | "receita_duplicada"
    | "variedade_duplicada"
    | "caixa_sem_volume"
    | "plano_sem_destino"
    | "medicao_invalida"
    | "estoque_incompleto";
  titulo: string;
  detalhe: string;
  href: string;
};

function chaveNome(nome: string): string {
  return nome.trim().toLowerCase().replace(/\s+/g, " ");
}

function duplicados(nomes: Array<{ id: number; nome: string }>): Array<{ nome: string; ids: number[] }> {
  const mapa = new Map<string, { nome: string; ids: number[] }>();
  for (const item of nomes) {
    const chave = chaveNome(item.nome || "");
    if (!chave) continue;
    const atual = mapa.get(chave);
    if (atual) atual.ids.push(item.id);
    else mapa.set(chave, { nome: item.nome.trim(), ids: [item.id] });
  }
  return Array.from(mapa.values()).filter((g) => g.ids.length > 1);
}

export function checarQualidadeDados(input: {
  receitas: Array<{ id: number; nome: string }>;
  variedades: Array<{ id: number; nome: string }>;
  caixas: CaixaQualidade[];
  planos: Array<{
    id: number;
    variedadeNome?: string | null;
    receitaNome?: string | null;
    status?: string | null;
    torreDestinoId?: number | null;
    andarDestinoId?: number | null;
  }>;
  medicoes: Array<{
    id: number;
    caixaNome: string;
    ec: number;
    ph: number;
    temperaturaAgua?: number | null;
  }>;
  estoque: Array<{
    id: number;
    nome: string;
    fornecedor?: string | null;
    precoUnitario?: number | null;
    nivelMinimo?: number | null;
  }>;
}): PendenciaQualidade[] {
  const out: PendenciaQualidade[] = [];

  for (const grupo of duplicados(input.receitas)) {
    out.push({
      id: `receita-${grupo.ids.join("-")}`,
      tipo: "receita_duplicada",
      titulo: `Receita repetida: ${grupo.nome}`,
      detalhe: `${grupo.ids.length} cadastros com o mesmo nome. Nada foi alterado.`,
      href: "/receitas",
    });
  }
  for (const grupo of duplicados(input.variedades)) {
    out.push({
      id: `variedade-${grupo.ids.join("-")}`,
      tipo: "variedade_duplicada",
      titulo: `Variedade repetida: ${grupo.nome}`,
      detalhe: `${grupo.ids.length} cadastros com o mesmo nome. Nada foi alterado.`,
      href: "/cadastros",
    });
  }
  for (const caixa of input.caixas) {
    if (caixa.emUso === false) continue;
    if (caixa.volumeLitros != null && caixa.volumeLitros > 0) continue;
    out.push({
      id: `caixa-${caixa.id}`,
      tipo: "caixa_sem_volume",
      titulo: `${caixa.nome} sem volume`,
      detalhe: "A dose fica bloqueada até o volume da caixa ser informado.",
      href: caixa.slug ? `/correcao-ec` : "/correcao-ec",
    });
  }
  for (const plano of input.planos) {
    const status = plano.status ?? "";
    if (status === "cancelado" || status === "colhido") continue;
    if (plano.torreDestinoId != null && plano.andarDestinoId != null) continue;
    const nome = plano.variedadeNome || plano.receitaNome || `Plano ${plano.id}`;
    const faltas = [
      plano.torreDestinoId == null ? "torre" : null,
      plano.andarDestinoId == null ? "andar" : null,
    ].filter(Boolean);
    out.push({
      id: `plano-${plano.id}`,
      tipo: "plano_sem_destino",
      titulo: `${nome} sem destino`,
      detalhe: `Falta ${faltas.join(" e ")}. Abra o plano para definir torre e andar.`,
      href: `/planejamento?plano=${plano.id}`,
    });
  }
  for (const med of input.medicoes) {
    const erro = erroMedicao({ ec: med.ec, ph: med.ph, temperaturaAgua: med.temperaturaAgua });
    if (!erro) continue;
    out.push({
      id: `med-${med.id}`,
      tipo: "medicao_invalida",
      titulo: `Medição inválida em ${med.caixaNome}`,
      detalhe: erro,
      href: "/medir",
    });
  }
  for (const item of input.estoque) {
    const analise = analiseCadastroEstoque(item);
    if (!analise.incompleto) continue;
    out.push({
      id: `est-${item.id}`,
      tipo: "estoque_incompleto",
      titulo: `${item.nome} com cadastro incompleto`,
      detalhe: `Falta ${textoFaltasCadastroEstoque(analise.faltas)}.`,
      href: `/estoque?item=${item.id}`,
    });
  }
  return out;
}
