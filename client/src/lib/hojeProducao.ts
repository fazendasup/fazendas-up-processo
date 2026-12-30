import { projetarEstoque } from "@shared/estoque";
import { caixaSlugParaQuimica } from "@shared/maturacaoCaixaPrincipal";
import { marcoAtualDoPlano, type MarcoPlanoTipo } from "@shared/planosPlantioOperacao";
import {
  cicloPendenteNoProtocolo,
  ecForaRange,
  listarAndaresPerfisProntosParaAcao,
  phForaRange,
  ultimaMedicaoPorData,
} from "./utils-farm";
import type { CicloAplicacao } from "./types";
import {
  torreEstaAtivaNoDashboard,
  type CaixaAgua,
  type FazendaData,
  type Manutencao,
  type Torre,
} from "./types";

export const FUSO_HOJE = "America/Manaus";

export type SecaoHoje =
  | "medicao"
  | "faixa"
  | "aplicacao"
  | "ciclo"
  | "plantio"
  | "transplantio"
  | "colheita"
  | "manutencao"
  | "estoque";

export type ItemHoje = {
  id: string;
  titulo: string;
  detalhe: string;
  href: string;
};

export type GrupoHoje = {
  id: string;
  secao: SecaoHoje;
  causa: string;
  itens: ItemHoje[];
};

export type PlanoHoje = {
  id: number;
  variedadeNome?: string | null;
  receitaNome?: string | null;
  quantidadePlantas?: number | null;
  status: string;
  dataInicioGerminacao?: Date | string | null;
  dataTransplantioMudas?: Date | string | null;
  dataTransplantioVeg?: Date | string | null;
  dataTransplantioMat?: Date | string | null;
  dataColheitaPrevista?: Date | string | null;
  torreDestinoId?: number | null;
  andarDestinoId?: number | null;
};

const ORDEM_SECAO: SecaoHoje[] = [
  "medicao",
  "faixa",
  "aplicacao",
  "ciclo",
  "plantio",
  "transplantio",
  "colheita",
  "manutencao",
  "estoque",
];

export function ymdManaus(valor: Date | string = new Date()): string {
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO_HOJE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function dataBrManaus(valor: Date | string | null | undefined): string {
  if (valor == null || valor === "") return "sem data";
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return "sem data";
  return d.toLocaleDateString("pt-BR", { timeZone: FUSO_HOJE });
}

function ymdOntemManaus(hoje: string): string {
  const meioDia = Date.parse(`${hoje}T12:00:00-04:00`);
  if (!Number.isFinite(meioDia)) return "";
  return ymdManaus(new Date(meioDia - 86_400_000));
}

function medicaoDoDiaOuAnterior(dia: string, hoje: string): boolean {
  return Boolean(dia) && (dia === hoje || dia === ymdOntemManaus(hoje));
}

function torresAtivas(data: FazendaData): Torre[] {
  return data.torres.filter(torreEstaAtivaNoDashboard);
}

function caixaQuimica(caixa: CaixaAgua, caixas: CaixaAgua[]): CaixaAgua {
  const slug = caixaSlugParaQuimica(caixa);
  return caixas.find((c) => c.id === slug) ?? caixa;
}

function torreDaCaixa(caixa: CaixaAgua, torres: Torre[], caixas: CaixaAgua[]): Torre | undefined {
  const ids = new Set<string>([caixa.id]);
  for (const outra of caixas) {
    if (outra.caixaPrincipalId === caixa.id) ids.add(outra.id);
  }
  return torres.find(
    (t) => (t.caixaAguaId != null && ids.has(t.caixaAguaId)) || caixa.torreIds.includes(t.id),
  );
}

export function hrefAcaoCaixa(
  data: FazendaData,
  caixa: CaixaAgua,
  acao: "medir" | "aplicar",
): string {
  if (data.projetoTipo === "hidroponia") {
    return acao === "medir" ? "/medir" : "/aplicar";
  }
  const torre = torreDaCaixa(caixa, torresAtivas(data), data.caixasAgua);
  if (torre) return `/torre/${torre.id}?acao=${acao}`;
  return acao === "medir" ? "/medir" : "/aplicar";
}

export function hrefAplicacaoCiclo(data: FazendaData, ciclo: CicloAplicacao): string {
  const caixaId = ciclo.caixaIds?.[0];
  const caixa = caixaId ? data.caixasAgua.find((c) => c.id === caixaId) : undefined;
  if (caixa) {
    const efetiva = caixaQuimica(caixa, data.caixasAgua);
    const base = hrefAcaoCaixa(data, efetiva, "aplicar");
    if (base.startsWith("/torre/")) return `${base}&ciclo=${encodeURIComponent(ciclo.id)}`;
  }
  return `/aplicar?ciclo=${encodeURIComponent(ciclo.id)}`;
}

function agrupar(secao: SecaoHoje, causa: string, itens: ItemHoje[]): GrupoHoje | null {
  if (itens.length === 0) return null;
  return { id: `${secao}:${causa}`, secao, causa, itens };
}

function caixasOperacionais(data: FazendaData): CaixaAgua[] {
  const ativas = new Set(torresAtivas(data).map((t) => t.id));
  const vistas = new Set<string>();
  const out: CaixaAgua[] = [];
  for (const caixa of data.caixasAgua) {
    const ligada = caixa.torreIds.some((id) => ativas.has(id))
      || torresAtivas(data).some((t) => t.caixaAguaId === caixa.id);
    if (!ligada) continue;
    const efetiva = caixaQuimica(caixa, data.caixasAgua);
    if (vistas.has(efetiva.id)) continue;
    vistas.add(efetiva.id);
    out.push(efetiva);
  }
  return out;
}

export function montarGruposHoje(input: {
  data: FazendaData;
  planos: PlanoHoje[];
  agora?: Date;
}): GrupoHoje[] {
  const agora = input.agora ?? new Date();
  const hoje = ymdManaus(agora);
  const data = input.data;
  const grupos: GrupoHoje[] = [];

  const medicaoDoDia: ItemHoje[] = [];
  const ecBaixo: ItemHoje[] = [];
  const ecAlto: ItemHoje[] = [];
  const phBaixo: ItemHoje[] = [];
  const phAlto: ItemHoje[] = [];

  for (const caixa of caixasOperacionais(data)) {
    const ultima = ultimaMedicaoPorData(caixa.medicoes ?? []);
    const hrefMedir = hrefAcaoCaixa(data, caixa, "medir");
    const dia = ultima ? ymdManaus(ultima.dataHora) : "";
    if (!ultima || dia !== hoje) {
      medicaoDoDia.push({
        id: `med-${caixa.id}`,
        titulo: caixa.nome,
        detalhe: "Medir EC e pH",
        href: hrefMedir,
      });
    }
    if (ultima && medicaoDoDiaOuAnterior(dia, hoje)) {
      const ec = Number(ultima.ec);
      const ph = Number(ultima.ph);
      const quando = dia === hoje ? "hoje" : "ontem";
      const hrefFaixa = `/correcao-ec?fase=${caixa.fase}&caixa=${encodeURIComponent(caixa.id)}`;
      if (Number.isFinite(ec)) {
        const faixa = ecForaRange(ec, caixa.fase, data.fasesConfig);
        if (faixa === "baixo") {
          ecBaixo.push({
            id: `ecb-${caixa.id}`,
            titulo: caixa.nome,
            detalhe: `EC ${String(ec).replace(".", ",")} · ${quando}`,
            href: hrefFaixa,
          });
        } else if (faixa === "alto") {
          ecAlto.push({
            id: `eca-${caixa.id}`,
            titulo: caixa.nome,
            detalhe: `EC ${String(ec).replace(".", ",")} · ${quando}`,
            href: hrefFaixa,
          });
        }
      }
      if (Number.isFinite(ph)) {
        const faixa = phForaRange(ph, caixa.fase, data.fasesConfig);
        if (faixa === "baixo") {
          phBaixo.push({
            id: `phb-${caixa.id}`,
            titulo: caixa.nome,
            detalhe: `pH ${String(ph).replace(".", ",")} · ${quando}`,
            href: hrefFaixa,
          });
        } else if (faixa === "alto") {
          phAlto.push({
            id: `pha-${caixa.id}`,
            titulo: caixa.nome,
            detalhe: `pH ${String(ph).replace(".", ",")} · ${quando}`,
            href: hrefFaixa,
          });
        }
      }
    }
  }

  for (const g of [
    agrupar("medicao", "Medir EC e pH", medicaoDoDia),
    agrupar("faixa", "EC abaixo da faixa", ecBaixo),
    agrupar("faixa", "EC acima da faixa", ecAlto),
    agrupar("faixa", "pH abaixo da faixa", phBaixo),
    agrupar("faixa", "pH acima da faixa", phAlto),
  ]) {
    if (g) grupos.push(g);
  }

  const pendentes = data.ciclos.filter((c) => c.ativo !== false && cicloPendenteNoProtocolo(c, data.ciclos, agora));
  const aplicacoes: ItemHoje[] = pendentes.map((c) => ({
    id: `apl-${c.id}`,
    titulo: c.nome,
    detalhe: c.produto ? `${c.produto} · aplicação de hoje` : "Aplicação de hoje",
    href: hrefAplicacaoCiclo(data, c),
  }));
  const grupoAplicacao = agrupar("aplicacao", "Aplicações do dia", aplicacoes);
  if (grupoAplicacao) grupos.push(grupoAplicacao);

  const transplantios: Record<string, ItemHoje[]> = {};
  const colheitasPlano: ItemHoje[] = [];
  const plantios: ItemHoje[] = [];
  for (const plano of input.planos) {
    const marco = marcoAtualDoPlano(plano, agora);
    if (!marco || marco.ymd !== hoje) continue;
    const nome = plano.variedadeNome || plano.receitaNome || `Plano ${plano.id}`;
    const quando = "Previsto para hoje";
    const item: ItemHoje = {
      id: `plano-${plano.id}`,
      titulo: nome,
      detalhe: quando,
      href: `/planejamento?plano=${plano.id}`,
    };
    if (marco.tipo === "germinacao") {
      const qtd = Number(plano.quantidadePlantas);
      plantios.push({
        ...item,
        detalhe: qtd > 0 ? `Germinar ${qtd.toLocaleString("pt-BR")} plantas` : "Germinar hoje",
      });
    } else if (marco.tipo === "colheita") colheitasPlano.push(item);
    else if (marco.tipo === "mudas" || marco.tipo === "veg" || marco.tipo === "mat") {
      const causa = causaTransplantio(marco.tipo, false);
      transplantios[causa] = [...(transplantios[causa] ?? []), item];
    }
  }
  const grupoPlantio = agrupar("plantio", "Plantio de hoje", plantios);
  if (grupoPlantio) grupos.push(grupoPlantio);
  for (const [causa, itens] of Object.entries(transplantios)) {
    const g = agrupar("transplantio", causa, itens);
    if (g) grupos.push(g);
  }

  const prontos = listarAndaresPerfisProntosParaAcao(data).map((a) => ({
    id: `colheita-${a.andarId}`,
    titulo: `${a.torreNome} · andar ${a.andarNumero}`,
    detalhe: "Pronto para colheita ou transplantio",
    href: `/torre/${a.torreId}?andar=${encodeURIComponent(a.andarId)}`,
  }));
  const grupoColheitaAndar = agrupar("colheita", "Andares prontos para ação", prontos);
  if (grupoColheitaAndar) grupos.push(grupoColheitaAndar);
  const grupoColheitaPlano = agrupar("colheita", "Colheitas previstas", colheitasPlano);
  if (grupoColheitaPlano) grupos.push(grupoColheitaPlano);

  const manutencoes = data.manutencoes.filter((m) => m.status !== "concluida");
  const manutAberta: ItemHoje[] = [];
  for (const m of manutencoes) {
    manutAberta.push(itemManutencao(m, data, hoje).item);
  }
  const gMan = agrupar("manutencao", "Manutenção aberta", manutAberta);
  if (gMan) grupos.push(gMan);

  const criticos: ItemHoje[] = [];
  for (const item of data.estoqueItens ?? []) {
    const proj = projetarEstoque({
      quantidadeTotal: Number(item.quantidadeTotal) || 0,
      usoPorEvento: Number(item.usoPorEvento) || 0,
      frequenciaDias: Number(item.frequenciaDias) || 0,
      prazoEntregaDias: Number(item.prazoEntregaDias) || 0,
      diasMargemCompra: Number(item.diasMargemCompra) || 0,
      nivelMinimo: item.nivelMinimo,
    });
    const abaixo = item.nivelMinimo != null && item.nivelMinimo > 0 && item.quantidadeTotal <= item.nivelMinimo;
    if (proj.status !== "critico" && !abaixo) continue;
    const qtd = Number(item.quantidadeTotal);
    const qtdTxt = Number.isFinite(qtd) ? String(qtd).replace(".", ",") : "—";
    criticos.push({
      id: `est-${item.id}`,
      titulo: item.nome,
      detalhe: `${qtdTxt} ${item.unidadeTipo === "l" ? "L" : item.unidadeTipo}`,
      href: `/estoque?item=${item.id}`,
    });
  }
  const grupoEstoque = agrupar("estoque", "Estoque crítico", criticos);
  if (grupoEstoque) grupos.push(grupoEstoque);

  return grupos.sort((a, b) => ORDEM_SECAO.indexOf(a.secao) - ORDEM_SECAO.indexOf(b.secao));
}

function causaTransplantio(tipo: MarcoPlanoTipo, atrasado: boolean): string {
  const nome = tipo === "mudas" ? "Transplantio de mudas" : tipo === "veg" ? "Transplantio para vegetativa" : "Transplantio para maturação";
  return atrasado ? `${nome} atrasado` : `${nome} de hoje`;
}

function itemManutencao(m: Manutencao, data: FazendaData, _hoje: string): { item: ItemHoje } {
  const torre = data.torres.find((t) => t.id === m.torreId);
  const local = torre?.nome || (m.bancadaId != null ? `Bancada ${m.bancadaId}` : "Fazenda");
  const responsavel = m.abertoPorNome?.trim() || "Sem responsável";
  const prazo = m.prazo ? dataBrManaus(m.prazo) : "sem prazo";
  const urgencia = m.status === "em_andamento" ? "Em andamento" : "Aberta";
  return {
    item: {
      id: `man-${m.id}`,
      titulo: `${local} · ${m.descricao}`,
      detalhe: `${urgencia} · ${responsavel} · prazo ${prazo}`,
      href: `/manutencao?id=${encodeURIComponent(m.id)}`,
    },
  };
}

export function rotuloSecaoHoje(secao: SecaoHoje): string {
  switch (secao) {
    case "medicao": return "Medições";
    case "faixa": return "EC e pH fora da faixa";
    case "aplicacao": return "Aplicações do dia";
    case "ciclo": return "Ciclos atrasados";
    case "plantio": return "Plantio do dia";
    case "transplantio": return "Transplantios";
    case "colheita": return "Colheitas";
    case "manutencao": return "Manutenção";
    case "estoque": return "Estoque crítico";
  }
}
