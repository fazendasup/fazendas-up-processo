import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Droplets,
  FlaskConical,
  History,
  Power,
  PowerOff,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NOME_CORRECAO_PH,
  NOME_PRODUTO,
  type ProdutoQuimico,
} from "@shared/cicloRecorrente14d";

const FUSO = "America/Manaus";

function fmtHora(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" }).format(new Date(d));
}

function fmtDataHora(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(d));
}

function fmtYmd(ymd: string, comAno = true): string {
  const [y, m, d] = ymd.split("-");
  return comAno ? `${d}/${m}/${y}` : `${d}/${m}`;
}

function parseNumero(valor: string): number | null {
  const n = Number(valor.replace(",", "."));
  return valor.trim() && Number.isFinite(n) ? n : null;
}

const COR_PRODUTO: Record<string, string> = {
  infinito: "bg-violet-100 text-violet-800 border-violet-300 dark:bg-violet-950/50 dark:text-violet-200",
  cercobin: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200",
  thyper: "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200",
  h2o2: "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200",
};

const TIPO_EVENTO: Record<string, string> = {
  correcao_ph: NOME_CORRECAO_PH,
  aplicacao: "Aplicação",
  uv_religado: "UV religado",
  ancora_redefinida: "Âncora redefinida",
  volume_alterado: "Volume alterado",
  protocolo_ativado: "Ciclo ativado",
};

export function BadgeCicloRecorrente() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
      <RefreshCw className="h-3 w-3" />
      CICLO RECORRENTE · 14 DIAS
    </span>
  );
}

/** Alerta de UV: vermelho (aguardando 24 h) ou verde (pode ligar). */
export function AlertaUvCiclo({
  nivel,
  mensagem,
  compacto = false,
}: {
  nivel: "vermelho" | "verde" | "nenhum";
  mensagem: string | null;
  compacto?: boolean;
}) {
  if (nivel === "nenhum" || !mensagem) return null;
  const vermelho = nivel === "vermelho";
  return (
    <div
      role="alert"
      className={`flex items-start gap-2 rounded-lg border-2 ${compacto ? "px-3 py-2 text-sm" : "px-4 py-3"} font-semibold ${
        vermelho
          ? "border-red-500 bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200"
          : "border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
      }`}
    >
      {vermelho ? <PowerOff className="mt-0.5 h-4 w-4 shrink-0" /> : <Power className="mt-0.5 h-4 w-4 shrink-0" />}
      <span>{mensagem}</span>
    </div>
  );
}

/** Tarefas do ciclo recorrente + alerta de UV na lista de tarefas pendentes. */
export function CicloRecorrenteAgendaCard() {
  const painel = trpc.cicloRecorrente.painel.useQuery(undefined, { refetchInterval: 60_000 });
  const d = painel.data;
  if (!d || !d.protocolo) return null;
  const pendentes = d.tarefas.filter((t) => !t.feita);
  if (pendentes.length === 0 && d.uv.nivel === "nenhum") return null;
  return (
    <div className="space-y-2 rounded-xl border-2 border-emerald-300/70 bg-card p-3 dark:border-emerald-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">
            Ciclo da água{d.diaCiclo != null ? ` · dia ${d.diaCiclo}` : ""}
          </span>
          <BadgeCicloRecorrente />
        </div>
        <Link href="/ciclos" className="text-xs font-medium text-primary hover:underline">
          Abrir ciclo
        </Link>
      </div>
      <AlertaUvCiclo nivel={d.uv.nivel} mensagem={d.uv.mensagem} compacto />
      {pendentes.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {pendentes.map((t) => {
            const dose =
              t.produto === "hidroxido_potassio"
                ? `até pH ${d.correcaoPh.referencia.faixa}, esperar 10–15 min`
                : t.produto === "thyper"
                  ? `${d.doses.thyper?.texto ?? "—"} (H₂O₂ 200V: ${d.doses.h2o2?.texto ?? "—"})`
                  : d.doses[t.produto as ProdutoQuimico]?.texto ?? "—";
            return (
              <li key={t.chave} className="flex flex-wrap items-center gap-x-2 rounded-md bg-amber-500/5 px-2 py-1">
                <span className="font-medium">{t.titulo}</span>
                <span className="text-xs text-muted-foreground">· {dose}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export default function CicloRecorrente14d() {
  const utils = trpc.useUtils();
  const painel = trpc.cicloRecorrente.painel.useQuery(undefined, {
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const invalidar = () => utils.cicloRecorrente.painel.invalidate();
  const erro = (e: { message: string }) => toast.error(e.message);

  const registrarPh = trpc.cicloRecorrente.registrarCorrecaoPh.useMutation({
    onSuccess: (r) => {
      toast.success(`${NOME_CORRECAO_PH} registrada. Meça o pH a partir das ${fmtHora(r.liberaConfirmacaoEm)}.`);
      setPhAntes("");
      setDosePh("");
      void invalidar();
    },
    onError: erro,
  });
  const confirmarPh = trpc.cicloRecorrente.confirmarPhEstavel.useMutation({
    onSuccess: () => {
      toast.success("pH estável confirmado. Produtos do dia liberados.");
      setPhFinal("");
      void invalidar();
    },
    onError: (e) => {
      erro(e);
      void invalidar();
    },
  });
  const aplicar = trpc.cicloRecorrente.registrarAplicacao.useMutation({
    onSuccess: (r) => {
      if (r.alertaUv) toast.error(r.alertaUv, { duration: 20_000 });
      else toast.success(`Aplicação registrada${r.dose ? ` · ${r.dose}` : ""}.`);
      for (const aviso of r.avisos) toast.warning(aviso);
      void invalidar();
    },
    onError: erro,
  });
  const religar = trpc.cicloRecorrente.religarUv.useMutation({
    onSuccess: () => {
      toast.success("UV ligado.");
      void invalidar();
    },
    onError: erro,
  });
  const redefinirAncora = trpc.cicloRecorrente.redefinirAncora.useMutation({
    onSuccess: () => {
      toast.success("Âncora redefinida. O padrão de 14 dias segue a partir do novo dia 0.");
      setMostrarAjustes(false);
      void invalidar();
    },
    onError: erro,
  });
  const atualizarVolume = trpc.cicloRecorrente.atualizarVolume.useMutation({
    onSuccess: () => {
      toast.success("Volume atualizado. Doses recalculadas.");
      void invalidar();
    },
    onError: erro,
  });

  const [phAntes, setPhAntes] = useState("");
  const [dosePh, setDosePh] = useState("");
  const [phFinal, setPhFinal] = useState("");
  const [mostrarAjustes, setMostrarAjustes] = useState(false);
  const [mostrarForaCalendario, setMostrarForaCalendario] = useState(false);
  const [novaAncora, setNovaAncora] = useState("");
  const [motivoAncora, setMotivoAncora] = useState("");
  const [volumeInput, setVolumeInput] = useState("");

  if (painel.isLoading) {
    return <section className="mb-8 h-40 animate-pulse rounded-xl border bg-muted/40" />;
  }
  if (painel.error) {
    return (
      <section className="mb-8 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
        Não foi possível carregar o ciclo recorrente: {painel.error.message}
      </section>
    );
  }
  const d = painel.data;
  if (!d || !d.protocolo) return null;

  const protocoloId = d.protocolo.id;
  const ocupado =
    registrarPh.isPending || confirmarPh.isPending || aplicar.isPending || religar.isPending;
  const hojeCal = d.calendarioHoje;
  const produtosDoDia: ProdutoQuimico[] =
    hojeCal?.produto === "thyper" ? ["thyper", "h2o2"] : hojeCal?.produto ? [hojeCal.produto] : [];
  const outrosProdutos = (["infinito", "cercobin", "thyper", "h2o2"] as ProdutoQuimico[]).filter(
    (p) => !produtosDoDia.includes(p),
  );
  const ultima = d.ultimaAplicacao;
  const ultimaNoUvOff =
    ultima?.uvOffInicio && d.uv.uvOffInicio && new Date(ultima.uvOffInicio).getTime() === new Date(d.uv.uvOffInicio).getTime();
  const liberaConfirmacao = d.correcaoPh.liberaConfirmacaoEm ? new Date(d.correcaoPh.liberaConfirmacaoEm) : null;
  const podeMedirPh = !liberaConfirmacao || liberaConfirmacao <= new Date();

  const botaoAplicar = (produto: ProdutoQuimico) => {
    const v = d.validacoes[produto];
    const dose = d.doses[produto];
    return (
      <div key={produto} className="rounded-lg border bg-background p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold">
              {NOME_PRODUTO[produto]}
              {produto === "infinito" || produto === "cercobin" ? (
                <span className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-300">
                  <PowerOff className="h-3 w-3" /> desliga o UV 24 h
                </span>
              ) : null}
            </p>
            <p className="text-sm text-muted-foreground">
              Dose: <strong className="text-foreground">{dose?.texto ?? "—"}</strong>
              {dose ? <span className="ml-1 text-xs">(ref. {dose.referencia})</span> : null}
            </p>
          </div>
          <Button
            size="sm"
            disabled={!v?.ok || ocupado}
            onClick={() => aplicar.mutate({ protocoloId, produto })}
          >
            <FlaskConical className="mr-1 h-4 w-4" />
            Registrar aplicação
          </Button>
        </div>
        {v && !v.ok ? (
          <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <strong>Bloqueado:</strong> {v.motivo}
              {v.proximaJanela ? <> Próxima janela: {v.proximaJanela}.</> : null}
            </span>
          </p>
        ) : null}
        {v?.ok && v.avisos.length > 0 ? (
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{v.avisos.join(" ")}</p>
        ) : null}
      </div>
    );
  };

  return (
    <section className="mb-8 space-y-4 rounded-xl border-2 border-emerald-300/70 bg-card p-4 dark:border-emerald-800">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">Ciclo da água · {d.principal?.nome ?? "Caixa principal"}</h2>
            <BadgeCicloRecorrente />
          </div>
          <p className="text-sm text-muted-foreground">
            {d.diaCiclo != null ? (
              <>
                Hoje é o <strong className="text-foreground">dia {d.diaCiclo}</strong> do ciclo {d.numeroCiclo} (dia 0 em{" "}
                {fmtYmd(d.cicloInicio)}). Depois do dia 13, o dia 0 recomeça sozinho.
              </>
            ) : (
              <>O ciclo começa em {fmtYmd(d.protocolo.ancoraData)} (dia 0).</>
            )}{" "}
            Volume que circula: <strong className="text-foreground">{d.protocolo.volumeLitros.toLocaleString("pt-BR")} L</strong>
            {d.circuito.length > 1 ? ` · ${d.circuito.length - 1} caixas conectadas` : ""}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setMostrarAjustes((v) => !v)}>
          <Settings2 className="mr-1 h-4 w-4" />
          Âncora e volume
        </Button>
      </header>

      <AlertaUvCiclo nivel={d.uv.nivel} mensagem={d.uv.mensagem} />

      {mostrarAjustes ? (
        <div className="grid gap-4 rounded-lg border bg-muted/30 p-3 md:grid-cols-2">
          <div className="space-y-2">
            <Label className="text-sm font-semibold">Redefinir âncora (novo dia 0 = Infinito)</Label>
            <p className="text-xs text-muted-foreground">
              Use quando um novo surto recomeçar o Infinito. Âncora atual: {fmtYmd(d.protocolo.ancoraData)}.
            </p>
            <Input type="date" value={novaAncora} onChange={(e) => setNovaAncora(e.target.value)} />
            <Input
              placeholder="Motivo (ex.: novo surto)"
              value={motivoAncora}
              onChange={(e) => setMotivoAncora(e.target.value)}
            />
            <Button
              size="sm"
              disabled={!novaAncora || redefinirAncora.isPending}
              onClick={() => {
                if (!window.confirm(`Redefinir o dia 0 para ${fmtYmd(novaAncora)}?`)) return;
                redefinirAncora.mutate({ protocoloId, ancoraData: novaAncora, motivo: motivoAncora || null });
              }}
            >
              Redefinir âncora
            </Button>
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-semibold">Volume para cálculo da dose (L)</Label>
            <p className="text-xs text-muted-foreground">
              Cadastro da caixa principal: {d.protocolo.volumeCaixa.toLocaleString("pt-BR")} L.
              {d.protocolo.volumePersonalizado ? " Usando volume personalizado." : ""}
            </p>
            <Input
              inputMode="numeric"
              placeholder={String(d.protocolo.volumeLitros)}
              value={volumeInput}
              onChange={(e) => setVolumeInput(e.target.value)}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={!parseNumero(volumeInput) || atualizarVolume.isPending}
                onClick={() =>
                  atualizarVolume.mutate({ protocoloId, volumeLitros: Math.round(parseNumero(volumeInput)!) })
                }
              >
                Salvar volume
              </Button>
              {d.protocolo.volumePersonalizado ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={atualizarVolume.isPending}
                  onClick={() => atualizarVolume.mutate({ protocoloId, volumeLitros: null })}
                >
                  Usar volume da caixa
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Card do dia */}
        <div className="space-y-3 rounded-lg border p-3 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">
              Aplicação de hoje{hojeCal ? ` · dia ${hojeCal.dia}` : ""}
            </h3>
            <span className="text-xs text-muted-foreground">{fmtYmd(d.hoje)}</span>
          </div>

          {/* Passo 1: correção de pH */}
          <div className="rounded-lg border bg-background p-3">
            <div className="flex items-center gap-2">
              <Droplets className="h-4 w-4 text-blue-600" />
              <p className="font-semibold">1. {NOME_CORRECAO_PH} · hidróxido de potássio</p>
              {d.correcaoPh.estavel ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : null}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Todo dia, sempre antes de qualquer outro produto. Solução estoque {d.correcaoPh.referencia.estoque}. Dosar até
              pH {d.correcaoPh.referencia.faixa}. {d.correcaoPh.referencia.espera} {d.correcaoPh.referencia.aviso}
            </p>

            {d.correcaoPh.estavel && d.correcaoPh.ultima ? (
              <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">
                pH {d.correcaoPh.ultima.phFinal?.toLocaleString("pt-BR")} estável, confirmado às{" "}
                {fmtHora(d.correcaoPh.ultima.phConfirmadoEm)} por {d.correcaoPh.ultima.operadorNome}.
              </p>
            ) : d.correcaoPh.aguardandoConfirmacao && d.correcaoPh.ultima ? (
              <div className="mt-2 space-y-2">
                <p className="flex items-center gap-1 text-sm">
                  <Clock className="h-3.5 w-3.5" />
                  Correção feita às {fmtHora(d.correcaoPh.ultima.dataHora)}.{" "}
                  {podeMedirPh ? "Meça e confirme o pH." : `Meça o pH a partir das ${fmtHora(liberaConfirmacao)}.`}
                  {d.correcaoPh.ultima.phFinal != null ? (
                    <span className="text-amber-700"> Última medição: {d.correcaoPh.ultima.phFinal.toLocaleString("pt-BR")} (fora da faixa).</span>
                  ) : null}
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <Label className="text-xs">pH final</Label>
                    <Input
                      className="w-24"
                      inputMode="decimal"
                      placeholder="6,0"
                      value={phFinal}
                      onChange={(e) => setPhFinal(e.target.value)}
                    />
                  </div>
                  <Button
                    size="sm"
                    disabled={!podeMedirPh || parseNumero(phFinal) == null || ocupado}
                    onClick={() =>
                      confirmarPh.mutate({
                        protocoloId,
                        eventoId: d.correcaoPh.ultima!.id,
                        phFinal: parseNumero(phFinal)!,
                      })
                    }
                  >
                    Confirmar pH estável
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ocupado}
                    onClick={() => registrarPh.mutate({ protocoloId })}
                  >
                    Nova correção de pH
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <div>
                  <Label className="text-xs">pH antes (opcional)</Label>
                  <Input
                    className="w-24"
                    inputMode="decimal"
                    placeholder="5,4"
                    value={phAntes}
                    onChange={(e) => setPhAntes(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">Quantidade de solução (opcional)</Label>
                  <Input className="w-40" placeholder="ex.: 200 ml" value={dosePh} onChange={(e) => setDosePh(e.target.value)} />
                </div>
                <Button
                  size="sm"
                  disabled={ocupado}
                  onClick={() =>
                    registrarPh.mutate({ protocoloId, phAntes: parseNumero(phAntes), dose: dosePh || null })
                  }
                >
                  Registrar correção de pH
                </Button>
              </div>
            )}
          </div>

          {/* Passo 2: produto do calendário */}
          {produtosDoDia.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm font-semibold">
                2. {hojeCal?.produto === "thyper" ? "Thyper (ou H₂O₂ 200V na mesma dose de manutenção)" : NOME_PRODUTO[hojeCal!.produto!]}
              </p>
              {produtosDoDia.map(botaoAplicar)}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
              Hoje é só {NOME_CORRECAO_PH.toLowerCase()}. Nenhum outro produto no calendário.
            </p>
          )}

          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => setMostrarForaCalendario((v) => !v)}
          >
            {mostrarForaCalendario ? "Ocultar" : "Aplicar outro produto (fora do calendário)"}
          </button>
          {mostrarForaCalendario ? <div className="space-y-2">{outrosProdutos.map(botaoAplicar)}</div> : null}
        </div>

        {/* Card UV + última aplicação */}
        <div className="space-y-3">
          <div className="rounded-lg border p-3">
            <h3 className="font-semibold">UV</h3>
            <p
              className={`mt-1 text-2xl font-black ${
                d.uv.estado === "LIGADO" ? "text-emerald-600" : "text-red-600"
              }`}
            >
              {d.uv.estado}
            </p>
            {d.uv.estado === "DESLIGADO" ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Desligado em {fmtDataHora(d.uv.uvOffInicio)}.
                  <br />
                  Pode ligar em{" "}
                  <strong className="text-foreground">
                    {d.uv.podeLigarEmFmt ? `${d.uv.podeLigarEmFmt.data} às ${d.uv.podeLigarEmFmt.hora}` : "—"}
                  </strong>
                  .
                </p>
                <Button
                  className="mt-2 w-full"
                  size="sm"
                  variant={d.uv.podeLigar ? "default" : "outline"}
                  disabled={!d.uv.podeLigar || ocupado}
                  onClick={() => religar.mutate({ protocoloId })}
                >
                  <Power className="mr-1 h-4 w-4" />
                  {d.uv.podeLigar ? "Confirmar: liguei o UV" : "Aguardando 24 h"}
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Ligado por padrão. Só Infinito ou Cercobin desligam o UV.
                {d.uv.uvReligadoEm ? ` Religado em ${fmtDataHora(d.uv.uvReligadoEm)}.` : ""}
              </p>
            )}
            {hojeCal ? <p className="mt-2 text-xs text-muted-foreground">Calendário de hoje: {hojeCal.textoUv}</p> : null}
          </div>

          {ultima ? (
            <div className="space-y-2 rounded-lg border p-3">
              <h3 className="text-sm font-semibold">Última aplicação</h3>
              <p className="text-sm">
                <span className={`mr-1 rounded border px-1.5 py-0.5 text-xs font-semibold ${COR_PRODUTO[ultima.produto ?? ""] ?? ""}`}>
                  {ultima.produtoNome}
                </span>
                {ultima.dose ?? "—"} · {ultima.volumeLitros?.toLocaleString("pt-BR")} L
              </p>
              <p className="text-xs text-muted-foreground">
                {fmtDataHora(ultima.dataHora)} · {ultima.operadorNome}
              </p>
              {ultima.alertaDesligar && ultimaNoUvOff && d.uv.estado === "DESLIGADO" ? (
                <>
                  {d.uv.nivel === "vermelho" ? <AlertaUvCiclo nivel="vermelho" mensagem={ultima.alertaDesligar} compacto /> : null}
                  <AlertaUvCiclo nivel={d.uv.nivel} mensagem={d.uv.mensagem} compacto />
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Timeline dos 14 dias */}
      <div>
        <h3 className="mb-2 text-sm font-semibold">Ciclo atual · dia 0 a 13 (depois recomeça)</h3>
        <div className="grid grid-cols-7 gap-1.5 md:grid-cols-14">
          {d.timeline.map((dia) => (
            <div
              key={dia.dia}
              className={`flex min-h-[86px] flex-col gap-1 rounded-lg border p-1.5 text-[11px] ${
                dia.hoje ? "border-2 border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30" : dia.passado ? "opacity-70" : ""
              }`}
              title={dia.textoUv}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold">D{dia.dia}</span>
                {dia.uv === "desligar" ? <PowerOff className="h-3.5 w-3.5 text-red-600" aria-label="UV desligado 24 h" /> : null}
              </div>
              <span className="text-muted-foreground">{fmtYmd(dia.ymd, false)}</span>
              <span className={`flex items-center gap-0.5 ${dia.correcaoPhFeita ? "text-emerald-700" : "text-muted-foreground"}`}>
                <Droplets className="h-3 w-3" /> pH
                {dia.correcaoPhFeita ? <CheckCircle2 className="h-3 w-3" /> : null}
              </span>
              {dia.produto ? (
                <span className={`flex items-center justify-between rounded border px-1 font-semibold ${COR_PRODUTO[dia.produto]}`}>
                  {NOME_PRODUTO[dia.produto]}
                  {dia.produtoFeito ? <CheckCircle2 className="h-3 w-3" /> : null}
                </span>
              ) : null}
            </div>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          <PowerOff className="mr-1 inline h-3 w-3 text-red-600" />
          UV desligado 24 h após Infinito/Cercobin (dias 0, 3 e 7). Thyper e hidróxido de potássio não desligam o UV.
        </p>
      </div>

      {/* Histórico auditável */}
      <details className="rounded-lg border p-3">
        <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold">
          <History className="h-4 w-4" /> Histórico
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[900px] text-xs">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">Data/hora</th>
                <th className="pr-2">Registro</th>
                <th className="pr-2">Produto</th>
                <th className="pr-2">Dose</th>
                <th className="pr-2">Volume</th>
                <th className="pr-2">pH</th>
                <th className="pr-2">Operador</th>
                <th className="pr-2">UV desligado em</th>
                <th className="pr-2">UV liberado em</th>
                <th className="pr-2">UV religado em</th>
              </tr>
            </thead>
            <tbody>
              {d.historico.map((e) => (
                <tr key={e.id} className="border-t align-top">
                  <td className="py-1 pr-2 whitespace-nowrap">{fmtDataHora(e.dataHora)}</td>
                  <td className="pr-2">
                    {TIPO_EVENTO[e.tipo] ?? e.tipo}
                    {e.diaCiclo != null && (e.tipo === "aplicacao" || e.tipo === "correcao_ph") ? ` · D${e.diaCiclo}` : ""}
                    {e.observacoes ? <div className="text-muted-foreground">{e.observacoes}</div> : null}
                  </td>
                  <td className="pr-2">{e.produtoNome ?? "—"}</td>
                  <td className="pr-2">{e.dose ?? "—"}</td>
                  <td className="pr-2">{e.volumeLitros ? `${e.volumeLitros.toLocaleString("pt-BR")} L` : "—"}</td>
                  <td className="pr-2 whitespace-nowrap">
                    {e.tipo === "correcao_ph"
                      ? `${e.phAntes?.toLocaleString("pt-BR") ?? "—"} → ${e.phFinal?.toLocaleString("pt-BR") ?? "—"}${
                          e.phConfirmadoEm ? " ✓" : ""
                        }`
                      : "—"}
                  </td>
                  <td className="pr-2">{e.operadorNome ?? "—"}</td>
                  <td className="pr-2 whitespace-nowrap">{fmtDataHora(e.uvOffInicio)}</td>
                  <td className="pr-2 whitespace-nowrap">{fmtDataHora(e.uvPodeLigarEm)}</td>
                  <td className="pr-2 whitespace-nowrap">{fmtDataHora(e.uvReligadoEm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
