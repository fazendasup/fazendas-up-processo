import { analiseCadastroEstoque, textoFaltasCadastroEstoque } from "./estoque";
import { erroMedicao } from "./medicaoValidacao";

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
  caixas: Array<{ id: number; nome: string; volumeLitros: number | null; slug?: string }>;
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
