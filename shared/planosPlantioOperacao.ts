// ============================================================
// Regras partilhadas: lista "prioridade" do plantio e resumo operacional
// (Planejamento — modo simples + página Hoje + snapshot do assistente)
// ============================================================

/** Interpreta YYYY-MM-DD (ou prefixo) como calendário local — evita UTC meia-noite virar dia anterior. */
function parseCalendarioLocal(d: Date | string): Date | null {
  if (d instanceof Date) {
    if (Number.isNaN(d.getTime())) return null;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
  }
  const s = String(d ?? "").trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  }
  const t = new Date(s);
  if (Number.isNaN(t.getTime())) return null;
  return new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12, 0, 0, 0);
}

export function startOfLocalDayTime(d: Date | string): number {
  const x = parseCalendarioLocal(d);
  if (!x) return Number.NaN;
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

export function ymdLocalKey(d: Date | string): string {
  if (typeof d === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d.trim());
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  const x = parseCalendarioLocal(d);
  if (!x) return "";
  const y = x.getFullYear();
  const mo = String(x.getMonth() + 1).padStart(2, "0");
  const day = String(x.getDate()).padStart(2, "0");
  return `${y}-${mo}-${day}`;
}

export function isPlanoOperacional(p: { status: string }) {
  return p.status !== "colhido" && p.status !== "cancelado";
}

export type MarcoPlanoTipo = "germinacao" | "mudas" | "veg" | "mat" | "colheita";

export type MarcoAtualPlano = {
  tipo: MarcoPlanoTipo;
  ymd: string;
  atrasado: boolean;
};

type PlanoComMarcos = {
  status: string;
  dataInicioGerminacao?: Date | string | null;
  dataTransplantioMudas?: Date | string | null;
  dataTransplantioVeg?: Date | string | null;
  dataTransplantioMat?: Date | string | null;
  dataColheitaPrevista?: Date | string | null;
};

/**
 * O marco que ainda cabe a este lote.
 * Em produção, o marco vencido (veg, mat ou colheita) permanece até a data do seguinte.
 */
export function marcoAtualDoPlano(plano: PlanoComMarcos, hoje: Date = new Date()): MarcoAtualPlano | null {
  if (plano.status === "cancelado" || plano.status === "colhido") return null;
  const hojeYmd = ymdLocalKey(hoje);
  const ymdDe = (data: Date | string | null | undefined) => {
    if (data == null || data === "") return "";
    if (typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.slice(0, 10)) && data.length <= 10) {
      return data.slice(0, 10);
    }
    return ymdLocalKey(data);
  };

  if (plano.status === "planejado") {
    const ymd = ymdDe(plano.dataInicioGerminacao);
    return { tipo: "germinacao", ymd, atrasado: ymd !== "" && ymd < hojeYmd };
  }
  if (plano.status === "em_germinacao") {
    const ymd = ymdDe(plano.dataTransplantioMudas);
    return { tipo: "mudas", ymd, atrasado: ymd !== "" && ymd < hojeYmd };
  }

  const vegYmd = ymdDe(plano.dataTransplantioVeg);
  const matYmd = ymdDe(plano.dataTransplantioMat);
  const colYmd = ymdDe(plano.dataColheitaPrevista);
  const vegIgualMat = vegYmd !== "" && vegYmd === matYmd;
  const etapas: Array<{ tipo: MarcoPlanoTipo; ymd: string }> = [
    ...(vegIgualMat ? [] : [{ tipo: "veg" as const, ymd: vegYmd }]),
    { tipo: "mat", ymd: matYmd },
    { tipo: "colheita", ymd: colYmd },
  ];
  const proxima = etapas.find((etapa) => etapa.ymd >= hojeYmd);
  if (proxima) {
    const vencida = [...etapas].reverse().find((etapa) => etapa.ymd !== "" && etapa.ymd < hojeYmd);
    if (vencida) return { tipo: vencida.tipo, ymd: vencida.ymd, atrasado: true };
    return { tipo: proxima.tipo, ymd: proxima.ymd, atrasado: false };
  }
  const ultima = etapas[etapas.length - 1];
  return { tipo: ultima.tipo, ymd: ultima.ymd, atrasado: ultima.ymd !== "" && ultima.ymd < hojeYmd };
}

export function isPlanoAtrasado(p: PlanoComMarcos & { dataColheitaPrevista?: Date | string | null }, hojeStart: number) {
  if (!isPlanoOperacional(p)) return false;
  const marco = marcoAtualDoPlano(p, new Date(hojeStart));
  return marco?.atrasado === true;
}

export function isPlanoMarcoHoje(p: { status: string }, hojeYmd: string) {
  if (!isPlanoOperacional(p)) return false;
  const any = p as Record<string, unknown>;
  const datas = [
    any.dataInicioGerminacao,
    any.dataTransplantioMudas,
    any.dataTransplantioVeg,
    any.dataTransplantioMat,
    any.dataColheitaPrevista,
  ];
  return datas.some((d) => typeof d !== "undefined" && d !== null && ymdLocalKey(d as Date | string) === hojeYmd);
}

/**
 * Contagem da bandeja (taxa de germinação) só em plano já em germinação, no dia do transplantio
 * mudas → vegetativa (`dataTransplantioVeg`), inclusive quando coincide com a maturação no calendário.
 */
export function exibirContagemGerminacaoNoTransplantioVegOuMat(
  plano: {
    status: string;
    dataTransplantioVeg: Date | string;
  },
  hojeYmd: string,
): boolean {
  if (plano.status === "cancelado" || plano.status === "colhido") return false;
  if (plano.status !== "em_germinacao") return false;
  const veg = ymdLocalKey(plano.dataTransplantioVeg);
  if (!veg) return false;
  return hojeYmd === veg;
}

export function formatDatePlano(d: Date | string | null): string {
  if (!d) return "-";
  const date = parseCalendarioLocal(d);
  if (!date) return "-";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Uma linha para o operador: o que importa agora. */
export function resumoOperacaoPlano(plano: Record<string, unknown>, hojeYmd: string): string {
  const st = plano.status as string;
  if (st === "colhido" || st === "cancelado") return "";
  if (st === "planejado") {
    const dGerm = formatDatePlano(plano.dataInicioGerminacao as Date | string | null);
    const ymdGerm = ymdLocalKey((plano.dataInicioGerminacao as Date | string) ?? "");
    if (ymdGerm && ymdGerm < hojeYmd) {
      return `Germinação prevista em ${dGerm} (em atraso) — inicie quando a bandeja estiver pronta.`;
    }
    if (ymdGerm && ymdGerm === hojeYmd) {
      return `Germinação prevista hoje (${dGerm}) — inicie quando a bandeja estiver no processo.`;
    }
    return `Germinação prevista em ${dGerm} — inicie quando a bandeja estiver no processo.`;
  }
  if (st === "em_germinacao") {
    const fg = (plano.germinacaoFase as string) || "pendente";
    if (exibirContagemGerminacaoNoTransplantioVegOuMat(plano as any, hojeYmd)) {
      if (fg === "pronto_mudas") {
        return "Bandeja pronta — passe o plano para produção após o transplantio.";
      }
      return "Hoje: registe a taxa de germinação e marque a bandeja como pronta (um único passo).";
    }
    const dVeg = plano.dataTransplantioVeg as Date | string;
    return `Contagem da bandeja no dia ${formatDatePlano(dVeg)} (transplantio mudas → vegetativa).`;
  }
  if (st === "em_producao") {
    return `Em cultivo — colheita prevista ${formatDatePlano(plano.dataColheitaPrevista as Date | string)}.`;
  }
  return "";
}

/**
 * Planos cuja acção operacional é só germinação/início (marco `dataInicioGerminacao`),
 * sem transplantios nem colheita no mesmo dia.
 *
 * Em atraso (`planejado` com germinação passada): no máximo 1 por variedade (o mais antigo),
 * para o dashboard não listar dezenas de ciclos fantasma do planejador contínuo.
 * No dia da germinação: no máximo 1 por variedade+dia (menor id).
 */
export function filtrarPlanosSomenteGerminacaoPlantio(planos: any[], refDate: Date = new Date()): any[] {
  const hojeYmd = ymdLocalKey(refDate);
  const hojeStart = startOfLocalDayTime(refDate);
  const candidatos = planos.filter((p: any) => {
    if (!isPlanoOperacional(p)) return false;
    if (p.status === "em_producao") return false;
    if (ymdLocalKey(p.dataInicioGerminacao) === hojeYmd) return true;
    if (p.status === "planejado" && startOfLocalDayTime(p.dataInicioGerminacao) < hojeStart) return true;
    return false;
  });
  return dedupePlanosGerminacaoPorVariedadeDia(candidatos, hojeYmd);
}

/** Remove duplicatas de germinação: 1 por variedade no atraso; 1 por variedade no dia de hoje. */
export function dedupePlanosGerminacaoPorVariedadeDia(planos: any[], hojeYmd: string): any[] {
  const hoje: any[] = [];
  const atrasados: any[] = [];
  for (const p of planos) {
    if (ymdLocalKey(p.dataInicioGerminacao) === hojeYmd) hoje.push(p);
    else atrasados.push(p);
  }

  const pickUnicoPorVariedade = (lista: any[], preferEarliestGerm: boolean) => {
    const byVar = new Map<number, any>();
    for (const p of lista) {
      const vid = Number(p.variedadeId);
      const cur = byVar.get(vid);
      if (!cur) {
        byVar.set(vid, p);
        continue;
      }
      const germP = startOfLocalDayTime(p.dataInicioGerminacao);
      const germC = startOfLocalDayTime(cur.dataInicioGerminacao);
      if (preferEarliestGerm) {
        if (germP < germC || (germP === germC && Number(p.id) < Number(cur.id))) byVar.set(vid, p);
      } else if (Number(p.id) < Number(cur.id)) {
        byVar.set(vid, p);
      }
    }
    return Array.from(byVar.values());
  };

  return [...pickUnicoPorVariedade(atrasados, true), ...pickUnicoPorVariedade(hoje, false)];
}

/** Mesma ordenação de prioridade, mas só linhas de germinação/plantio inicial. */
export function filtrarPlanosPrioridadeSomenteGerminacaoPlantio(planos: any[], refDate: Date = new Date()): any[] {
  const ids = new Set(filtrarPlanosSomenteGerminacaoPlantio(planos, refDate).map((p: any) => p.id));
  return filtrarPlanosPrioridadeOperacao(planos, refDate).filter((p: any) => ids.has(p.id));
}

export function filtrarPlanosPrioridadeOperacao(planos: any[], refDate: Date = new Date()): any[] {
  const hojeStart = startOfLocalDayTime(refDate);
  const hojeYmd = ymdLocalKey(refDate);
  const list = planos.filter((p: any) => isPlanoAtrasado(p, hojeStart) || isPlanoMarcoHoje(p, hojeYmd));
  return [...list].sort((a: any, b: any) => {
    const aA = isPlanoAtrasado(a, hojeStart);
    const bA = isPlanoAtrasado(b, hojeStart);
    const aH = !aA && isPlanoMarcoHoje(a, hojeYmd);
    const bH = !bA && isPlanoMarcoHoje(b, hojeYmd);
    const ra = aA ? 0 : aH ? 1 : 2;
    const rb = bA ? 0 : bH ? 1 : 2;
    if (ra !== rb) return ra - rb;
    const ca = new Date(a.dataColheitaPrevista).getTime();
    const cb = new Date(b.dataColheitaPrevista).getTime();
    if (ra === 0) return ca - cb;
    return ca - cb;
  });
}
