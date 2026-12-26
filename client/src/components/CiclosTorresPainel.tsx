import { TooltipInfo } from "@/components/ui/TooltipInfo";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Droplets,
  Plus,
} from "lucide-react";
import { useFazenda } from "@/contexts/FazendaContext";
import { useProjeto } from "@/contexts/ProjetoContext";
import { confirmarContextoGravacao } from "@/lib/confirmarProducao";
import { useDbIdResolver } from "@/hooks/useDbIdResolver";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FASES_CONFIG, torreEstaAtivaNoDashboard, type CicloAplicacao, type Torre } from "@/lib/types";
import { cicloPendenteNoProtocolo, formatarDataHora } from "@/lib/utils-farm";
import {
  caixaElegivelProgramacao,
  idCaixaMudasCompartilhada,
  torreEhMicroverdesCultivo,
} from "@shared/mudasBandejas";
import { hojeYmdSaoPaulo } from "@shared/cicloSequencia";
import {
  caixaEfetivaDoCircuito,
  idsDoCircuitoOperacional,
} from "@shared/maturacaoCaixaPrincipal";

const STORAGE_TORRES_MIN = "ciclos.torresMinimizadas";
const STORAGE_PAINEL_MIN = "ciclos.painelTorresMinimizado";

function dateAtLocalNoonFromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

function fmtYmdBr(ymd: string | null | undefined): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return "—";
  return ymd.slice(0, 10).split("-").reverse().join("/");
}

function ultimaAplicacaoYmd(ciclo: CicloAplicacao, caixaSlugs: string[]): string | null {
  if (caixaSlugs.length === 0) return ciclo.ultimaExecucao?.slice(0, 10) ?? null;
  const datas = (ciclo.execucoesCaixa ?? [])
    .filter((e) => caixaSlugs.includes(e.caixaId))
    .map((e) => e.ultimaExecucao?.slice(0, 10))
    .filter((d): d is string => Boolean(d))
    .sort();
  return datas.at(-1) ?? ciclo.ultimaExecucao?.slice(0, 10) ?? null;
}

/**
 * Visão principal da página de ciclos: todas as torres, histórico com datas
 * e registro de aplicação com data escolhida (histórico append-only).
 */
export default function CiclosTorresPainel() {
  const { data } = useFazenda();
  const { activeProjeto } = useProjeto();
  const resolver = useDbIdResolver();
  const utils = trpc.useUtils();
  const aplicarCaixa = trpc.ciclos.aplicarNaCaixa.useMutation();
  const marcarFoliar = trpc.ciclos.marcarExecutado.useMutation();

  const hoje = hojeYmdSaoPaulo();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [torreFoco, setTorreFoco] = useState<Torre | null>(null);
  const [cicloIdFront, setCicloIdFront] = useState("");
  const [dataAplicacaoYmd, setDataAplicacaoYmd] = useState(hoje);
  const [painelMinimizado, setPainelMinimizado] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_PAINEL_MIN) === "1";
    } catch {
      return false;
    }
  });
  const [torresMinimizadas, setTorresMinimizadas] = useState<Set<string> | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_TORRES_MIN);
      if (!raw) return null;
      const arr = JSON.parse(raw) as unknown;
      return Array.isArray(arr) ? new Set(arr.map(String)) : null;
    } catch {
      return null;
    }
  });

  const caixaMudasId = useMemo(
    () => idCaixaMudasCompartilhada(data.torres),
    [data.torres],
  );

  const torres = useMemo(() => {
    return [...data.torres]
      .filter((t) => torreEstaAtivaNoDashboard(t))
      .sort((a, b) => {
        const fa = a.fase.localeCompare(b.fase);
        if (fa !== 0) return fa;
        return (a.numeroTorre ?? 0) - (b.numeroTorre ?? 0) || a.nome.localeCompare(b.nome, "pt-BR");
      });
  }, [data.torres]);

  const ciclosAtivos = useMemo(
    () => data.ciclos.filter((c) => c.ativo !== false),
    [data.ciclos],
  );

  function persistPainelMin(v: boolean) {
    setPainelMinimizado(v);
    try {
      localStorage.setItem(STORAGE_PAINEL_MIN, v ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  function idsDosGrupos(): string[] {
    const ids = new Set<string>();
    for (const torre of torres) {
      const { efetiva } = caixaDaTorre(torre);
      ids.add(efetiva?.id ?? `torre:${torre.id}`);
    }
    return Array.from(ids);
  }

  function caixaRecolhida(id: string): boolean {
    if (torresMinimizadas == null) return true;
    return torresMinimizadas.has(id);
  }

  function toggleTorreMin(id: string) {
    setTorresMinimizadas((prev) => {
      const base = prev ?? new Set(idsDosGrupos());
      const next = new Set(base);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(STORAGE_TORRES_MIN, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  function minimizarTodas() {
    const ids = idsDosGrupos();
    const next = new Set(ids);
    setTorresMinimizadas(next);
    try {
      localStorage.setItem(STORAGE_TORRES_MIN, JSON.stringify(ids));
    } catch {
      /* ignore */
    }
  }

  function expandirTodas() {
    setTorresMinimizadas(new Set());
    try {
      localStorage.setItem(STORAGE_TORRES_MIN, "[]");
    } catch {
      /* ignore */
    }
  }

  function caixaDaTorre(torre: Torre) {
    const satelite = data.caixasAgua.find((c) => c.id === torre.caixaAguaId);
    if (!satelite) return { satelite: undefined, efetiva: undefined, ids: [] as string[] };
    const efetiva = caixaEfetivaDoCircuito(satelite, data.caixasAgua);
    const ids = efetiva.id === satelite.id ? [satelite.id] : idsDoCircuitoOperacional(efetiva.id, data.caixasAgua);
    return { satelite, efetiva, ids };
  }

  function cicloCobreCaixa(ciclo: CicloAplicacao, ids: string[]): boolean {
    return (ciclo.caixaIds ?? []).some((id) => ids.includes(id));
  }

  useEffect(() => {
    if (torresMinimizadas == null || torres.length === 0) return;
    const groupIds = new Set(torres.map((t) => caixaDaTorre(t).efetiva?.id ?? `torre:${t.id}`));
    const legado = [...torresMinimizadas].some((id) => torres.some((t) => t.id === id) && !groupIds.has(id));
    if (!legado) return;
    setTorresMinimizadas(null);
    try {
      localStorage.removeItem(STORAGE_TORRES_MIN);
    } catch {
      /* ignore */
    }
  }, [torres, torresMinimizadas, data.caixasAgua]);

  const gruposCaixa = useMemo(() => {
    const mapa = new Map<string, {
      id: string;
      caixa: (typeof data.caixasAgua)[number] | undefined;
      torres: Torre[];
      ids: string[];
      sateliteIsolada: boolean;
    }>();
    for (const torre of torres) {
      const { satelite, efetiva, ids } = caixaDaTorre(torre);
      const id = efetiva?.id ?? `torre:${torre.id}`;
      const atual = mapa.get(id);
      if (atual) {
        atual.torres.push(torre);
        continue;
      }
      mapa.set(id, {
        id,
        caixa: efetiva,
        torres: [torre],
        ids,
        sateliteIsolada: satelite?.circuito === "isolado",
      });
    }
    return Array.from(mapa.values());
  }, [torres, data.caixasAgua]);

  function abrirRegistrar(torre: Torre) {
    setTorreFoco(torre);
    setDataAplicacaoYmd(hoje);
    const { efetiva, ids } = caixaDaTorre(torre);
    const elegiveis = ciclosAtivos.filter((c) => {
      if (c.alvo === "andar") return c.fasesAplicaveis.includes(torre.fase);
      if (!efetiva) return false;
      return cicloCobreCaixa(c, ids);
    });
    setCicloIdFront(elegiveis[0]?.id ?? "");
    setDialogOpen(true);
  }

  async function confirmarRegistro() {
    if (!torreFoco) return;
    if (!cicloIdFront) {
      toast.error("Escolha a aplicação (ciclo).");
      return;
    }
    const ciclo = data.ciclos.find((c) => c.id === cicloIdFront);
    if (!ciclo) {
      toast.error("Ciclo não encontrado.");
      return;
    }
    const cicloDbId = resolver.cicloFrontIdToDbId.get(cicloIdFront);
    if (cicloDbId == null) {
      toast.error("Ciclo inválido.");
      return;
    }
    const dataHora = dateAtLocalNoonFromYmd(dataAplicacaoYmd.trim());
    if (Number.isNaN(dataHora.getTime())) {
      toast.error("Data da aplicação inválida.");
      return;
    }
    const { efetiva } = caixaDaTorre(torreFoco);
    if (
      !confirmarContextoGravacao({
        projeto: activeProjeto?.nome ?? "Projeto ativo",
        local: `${torreFoco.nome}${efetiva ? ` · ${efetiva.nome}` : ""}`,
        acao: `Registrar aplicação ${ciclo.nome}`,
      })
    ) {
      return;
    }

    try {
      if (ciclo.alvo === "andar" || !(ciclo.caixaIds?.length)) {
        await marcarFoliar.mutateAsync({ id: cicloDbId, ultimaExecucao: dataHora });
      } else {
        const { efetiva, ids } = caixaDaTorre(torreFoco);
        if (!efetiva) {
          toast.error("Esta torre não tem caixa d'água ligada.");
          return;
        }
        if (!cicloCobreCaixa(ciclo, ids)) {
          toast.error("Este ciclo não se aplica à caixa desta torre.");
          return;
        }
        const caixaDbId = resolver.caixaSlugToId.get(efetiva.id);
        if (caixaDbId == null) {
          toast.error("Caixa não encontrada.");
          return;
        }
        await aplicarCaixa.mutateAsync({
          cicloId: cicloDbId,
          caixaAguaId: caixaDbId,
          dataHora,
        });
      }
      await utils.fazenda.loadAll.invalidate();
      setDialogOpen(false);
      toast.success(
        `Aplicação de ${ciclo.nome} registrada em ${fmtYmdBr(dataAplicacaoYmd)}.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao registrar aplicação.");
    }
  }

  const pendenteRegistro = aplicarCaixa.isPending || marcarFoliar.isPending;

  const ciclosDialog = useMemo(() => {
    if (!torreFoco) return [];
    const satelite = data.caixasAgua.find((c) => c.id === torreFoco.caixaAguaId);
    const efetiva = satelite ? caixaEfetivaDoCircuito(satelite, data.caixasAgua) : undefined;
    const ids = !satelite || !efetiva
      ? []
      : efetiva.id === satelite.id
        ? [satelite.id]
        : idsDoCircuitoOperacional(efetiva.id, data.caixasAgua);
    return ciclosAtivos.filter((c) => {
      if (c.alvo === "andar") return c.fasesAplicaveis.includes(torreFoco.fase);
      if (!satelite || !efetiva) return false;
      if (!caixaElegivelProgramacao(satelite, data.torres, caixaMudasId)) return false;
      return (c.caixaIds ?? []).some((id) => ids.includes(id));
    });
  }, [torreFoco, ciclosAtivos, data.caixasAgua, data.torres, caixaMudasId]);

  return (
    <section className="mb-8 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold">
            Ciclos e aplicações
            <TooltipInfo label="Ciclos e aplicações" text="Todas as torres, histórico com data e registro (inclusive retroativo) sem apagar o que já foi feito." />
          </h1>
        </div>
        {torres.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {!painelMinimizado ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={minimizarTodas}
                >
                  Minimizar todas
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={expandirTodas}
                >
                  Expandir todas
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 gap-1 text-xs"
              onClick={() => persistPainelMin(!painelMinimizado)}
            >
              {painelMinimizado ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              {painelMinimizado
                ? `Mostrar caixas (${torres.length} torres)`
                : "Ocultar caixas"}
            </Button>
          </div>
        ) : null}
      </div>

      {torres.length === 0 ? (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          Nenhuma torre ativa cadastrada.
        </div>
      ) : painelMinimizado ? (
        <p className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          Torres ocultas. Use &quot;Mostrar torres&quot; para expandir de novo.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {gruposCaixa.map((grupo) => {
            const torre = grupo.torres.find((t) => !torreEhMicroverdesCultivo(t)) ?? grupo.torres[0]!;
            const caixa = grupo.caixa;
            const idsCircuito = grupo.ids;
            const apps = data.caixasAgua
              .filter((c) => idsCircuito.includes(c.id))
              .flatMap((c) => c.aplicacoes ?? [])
              .sort((a, b) => new Date(b.dataHora).getTime() - new Date(a.dataHora).getTime());
            const recentes = apps.slice(0, 5);
            const ciclosTorre = ciclosAtivos.filter((c) => {
              if (c.alvo === "andar") return grupo.torres.some((t) => c.fasesAplicaveis.includes(t.fase));
              if (!caixa) return false;
              return (c.caixaIds ?? []).some((id) => idsCircuito.includes(id));
            });
            const micro = grupo.torres.every((t) => torreEhMicroverdesCultivo(t));
            const minimizada = caixaRecolhida(grupo.id);
            const ultimaHist = recentes[0];
            const nomesTorres = grupo.torres.map((t) => t.nome).join(", ");
            const pendentesGrupo = ciclosTorre.filter((c) => cicloPendenteNoProtocolo(c, data.ciclos));
            const pendente = pendentesGrupo[0];

            return (
              <article
                key={grupo.id}
                className="flex flex-col rounded-xl border bg-card p-3 shadow-sm"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-start gap-1.5 text-left"
                    onClick={() => toggleTorreMin(grupo.id)}
                    title={minimizada ? "Expandir caixa" : "Minimizar caixa"}
                  >
                    {minimizada ? (
                      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0">
                      <h2 className="truncate font-display text-sm font-bold">{caixa?.nome ?? torre.nome}</h2>
                      <p className="text-[11px] text-muted-foreground">
                        {grupo.torres.length > 1 ? `Torres: ${nomesTorres}` : nomesTorres}
                        {micro ? " · Microverdes (só manual)" : null}
                        {grupo.sateliteIsolada ? " · isolada" : null}
                        {pendente
                          ? ` · ${pendentesGrupo.length} pendente${pendentesGrupo.length === 1 ? "" : "s"}: ${pendente.nome}`
                          : " · Sem pendência"}
                        {minimizada && ultimaHist
                          ? ` · Última: ${formatarDataHora(ultimaHist.dataHora)}`
                          : null}
                      </p>
                    </div>
                  </button>
                  {!micro ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-10 w-full whitespace-normal gap-1 px-3 py-2 text-xs leading-snug sm:w-auto"
                      onClick={() => abrirRegistrar(torre)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Registrar aplicação na {caixa?.nome ?? torre.nome}
                    </Button>
                  ) : null}
                </div>

                {!minimizada ? (
                  <>
                    <div className="mb-2 mt-2 space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Ciclos nesta caixa
                      </p>
                      {ciclosTorre.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Nenhum ciclo ativo ligado.</p>
                      ) : (
                        <ul className="space-y-1">
                          {ciclosTorre.map((c) => {
                            const ult = ultimaAplicacaoYmd(c, idsCircuito);
                            return (
                              <li
                                key={c.id}
                                className="flex items-baseline justify-between gap-2 text-xs"
                              >
                                <span className="min-w-0 truncate font-medium">{c.nome}</span>
                                <span className="shrink-0 tabular-nums text-muted-foreground">
                                  {ult ? `Última ${fmtYmdBr(ult)}` : "Sem registro"}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    <div className="mt-auto border-t pt-2">
                      <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        <Droplets className="h-3 w-3" />
                        Histórico da caixa
                        {grupo.torres.length > 1 ? ` · compartilhado por ${nomesTorres}` : ""}
                      </p>
                      {recentes.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          {caixa
                            ? "Nenhuma aplicação registrada ainda."
                            : "Sem caixa — histórico aparece ao registrar em outra torre da mesma caixa."}
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {recentes.map((a) => (
                            <li key={a.id} className="text-xs leading-snug">
                              <span className="font-semibold tabular-nums text-foreground">
                                {formatarDataHora(a.dataHora)}
                              </span>
                              <span className="text-muted-foreground"> · </span>
                              <span className="font-medium">{a.produto}</span>
                              {a.quantidade ? (
                                <span className="text-muted-foreground"> ({a.quantidade})</span>
                              ) : null}
                              {a.executadoPorNome ? (
                                <span className="text-muted-foreground"> — {a.executadoPorNome}</span>
                              ) : null}
                            </li>
                          ))}
                          {apps.length > recentes.length ? (
                            <li className="text-[10px] text-muted-foreground">
                              +{apps.length - recentes.length} registro(s) anteriores
                            </li>
                          ) : null}
                        </ul>
                      )}
                    </div>
                  </>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-base">
              Registrar aplicação
              {torreFoco ? ` na ${caixaDaTorre(torreFoco).efetiva?.nome ?? torreFoco.nome}` : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Aplicação (ciclo) *</Label>
              <select
                className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={cicloIdFront}
                onChange={(e) => setCicloIdFront(e.target.value)}
              >
                <option value="" disabled>
                  Selecione…
                </option>
                {ciclosDialog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome} ({c.produto})
                  </option>
                ))}
              </select>
              {ciclosDialog.length === 0 ? (
                <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-200">
                  Nenhum ciclo ativo para esta torre. Ative um ciclo na lista abaixo ou
                  cadastre um novo.
                </p>
              ) : null}
            </div>
            <div>
              <Label className="text-xs">Data da aplicação *</Label>
              <Input
                type="date"
                className="mt-1 h-9 text-sm"
                value={dataAplicacaoYmd}
                max={hoje}
                onChange={(e) => setDataAplicacaoYmd(e.target.value)}
              />
              <p className="mt-1 flex items-start gap-1 text-[11px] text-muted-foreground">
                <CalendarClock className="mt-0.5 h-3 w-3 shrink-0" />
                Pode ser hoje ou uma data passada. O histórico anterior não é apagado.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={pendenteRegistro || !cicloIdFront}
              className="gap-1.5"
              onClick={() => void confirmarRegistro()}
            >
              <CheckCircle2 className="h-4 w-4" />
              {pendenteRegistro
                ? "Salvando…"
                : `Registrar aplicação${cicloIdFront ? ` de ${data.ciclos.find((c) => c.id === cicloIdFront)?.nome ?? ""}` : ""}${torreFoco ? ` na ${caixaDaTorre(torreFoco).efetiva?.nome ?? torreFoco.nome}` : ""}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
