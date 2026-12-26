/** Lista de Plantio: semana, busca, pendência de planejamento e data distante. */

export const PAGINA_PLANTIO = 20;

export function hojeYmdManaus(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Manaus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

function ymdDe(valor: Date | string | null | undefined): string {
  if (valor == null || valor === "") return "";
  if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}/.test(valor)) return valor.slice(0, 10);
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return "";
  return hojeYmdManaus(d);
}

function addDaysYmd(ymd: string, dias: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + dias, 12));
  return dt.toISOString().slice(0, 10);
}

/** Segunda a domingo da semana de `hojeYmd`. */
export function limitesSemana(hojeYmd: string): { inicio: string; fim: string } {
  const [y, m, d] = hojeYmd.split("-").map(Number);
  const dow = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12)).getUTCDay();
  const desdeSegunda = dow === 0 ? 6 : dow - 1;
  const inicio = addDaysYmd(hojeYmd, -desdeSegunda);
  return { inicio, fim: addDaysYmd(inicio, 6) };
}

type PlanoLista = {
  status?: string | null;
  receitaNome?: string | null;
  variedadeNome?: string | null;
  observacoes?: string | null;
  criadoPorNome?: string | null;
  torreDestinoId?: number | null;
  andarDestinoId?: number | null;
  dataInicioGerminacao?: Date | string | null;
  dataTransplantioMudas?: Date | string | null;
  dataTransplantioVeg?: Date | string | null;
  dataTransplantioMat?: Date | string | null;
  dataColheitaPrevista?: Date | string | null;
};

export function datasDoPlano(plano: PlanoLista): string[] {
  return [
    plano.dataInicioGerminacao,
    plano.dataTransplantioMudas,
    plano.dataTransplantioVeg,
    plano.dataTransplantioMat,
    plano.dataColheitaPrevista,
  ]
    .map(ymdDe)
    .filter(Boolean);
}

export function planoOperacional(plano: PlanoLista): boolean {
  return plano.status !== "colhido" && plano.status !== "cancelado";
}

export function planoNaSemana(plano: PlanoLista, hojeYmd: string): boolean {
  if (!planoOperacional(plano)) return false;
  const { inicio, fim } = limitesSemana(hojeYmd);
  const datas = datasDoPlano(plano);
  if (datas.some((ymd) => ymd >= inicio && ymd <= fim)) return true;
  return datas.some((ymd) => ymd < inicio);
}

export function planoFuturoDistante(plano: PlanoLista, hojeYmd: string): boolean {
  if (!planoOperacional(plano)) return false;
  const { fim } = limitesSemana(hojeYmd);
  const datas = datasDoPlano(plano);
  if (datas.length === 0) return false;
  return datas.every((ymd) => ymd > fim);
}

export function responsavelDoPlano(plano: PlanoLista): string {
  const obs = String(plano.observacoes ?? "");
  const marcado = /Responsável da tarefa:\s*(.+)/i.exec(obs);
  if (marcado?.[1]?.trim()) return marcado[1].trim();
  return String(plano.criadoPorNome ?? "").trim();
}

export function observacaoComResponsavel(observacoes: string | null | undefined, responsavel: string): string {
  const nome = responsavel.trim();
  const base = String(observacoes ?? "")
    .split("\n")
    .filter((linha) => !/^Responsável da tarefa:/i.test(linha.trim()))
    .join("\n")
    .trim();
  const linha = `Responsável da tarefa: ${nome}`;
  return base ? `${base}\n${linha}` : linha;
}

export function pendenciasPlanejamento(plano: PlanoLista): string[] {
  if (!planoOperacional(plano)) return [];
  const faltas: string[] = [];
  if (plano.torreDestinoId == null) faltas.push("sem torre de destino");
  if (plano.andarDestinoId == null) faltas.push("sem andar de destino");
  if (!responsavelDoPlano(plano)) faltas.push("sem responsável");
  if (datasDoPlano(plano).length < 5) faltas.push("sem data executável");
  return faltas;
}

export function planoCombinaBusca(plano: PlanoLista, busca: string, extras: string[] = []): boolean {
  const q = busca.trim().toLocaleLowerCase("pt-BR");
  if (!q) return true;
  const campos = [
    plano.variedadeNome,
    plano.receitaNome,
    plano.status,
    responsavelDoPlano(plano),
    ...datasDoPlano(plano),
    ...datasDoPlano(plano).map((ymd) => ymd.split("-").reverse().join("/")),
    ...extras,
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("pt-BR");
  return campos.includes(q);
}

export function dataMuitoDistante(ymd: string, hojeYmd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !/^\d{4}-\d{2}-\d{2}$/.test(hojeYmd)) return false;
  const ano = Number(ymd.slice(0, 4));
  const anoHoje = Number(hojeYmd.slice(0, 4));
  if (ano !== anoHoje && ano !== anoHoje + 1) return true;
  const a = Date.parse(`${hojeYmd}T12:00:00-04:00`);
  const b = Date.parse(`${ymd}T12:00:00-04:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(b - a) > 180 * 86_400_000;
}
