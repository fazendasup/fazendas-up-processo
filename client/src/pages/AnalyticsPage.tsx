// ============================================================
// Analytics Page — Gráficos e análises operacionais
// ============================================================

import { TooltipInfo } from "@/components/ui/TooltipInfo";
import Header from '@/components/Header';
import { ExportMenu } from '@/components/ui/export-menu';
import { exportTableDocument } from '@/lib/exportTableDocument';
import { useFazenda } from '@/contexts/FazendaContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  type ChartConfig,
} from '@/components/ui/chart';
import {
  Line,
  LineChart,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  ReferenceArea,
  ComposedChart,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ScatterChart,
  Scatter,
  ZAxis,
} from "recharts";
import {
  ChartPlotChrome,
  HorizontalLollipopShape,
  ChartEmptyWell,
  shouldUseRadar,
  ANALYTICS_MARGIN,
} from "@/components/analytics/analyticsChartUi";
import {
  Activity, BarChart3, Sprout, Wrench, TrendingUp, Droplet,
  Scissors, AlertTriangle, Clock, Target, Leaf,
  FileDown, FileText, CheckCircle2, XCircle, Thermometer,
} from 'lucide-react';
import { useMemo, useState, useCallback, useEffect } from "react";
import { trpc } from '@/lib/trpc';
import type { FazendaData, Fase, CaixaAgua, MedicaoCaixa, Torre } from '@/lib/types';
import { FASES_CONFIG, torreEstaAtivaNoDashboard } from '@/lib/types';
import {
  contarPlantasAndar,
  contarColhidasAndar,
  calcularKPIs,
} from '@/lib/utils-farm';
import { compareTorresPorExibicao } from '@/lib/utils';

// ---- Helpers ----

function parseDate(d: string | null | undefined): Date | null {
  if (!d) return null;
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? null : dt;
}

function formatDateShort(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatDateFull(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/** “Torre Maturação 1” → “Torre 1” (a fase já aparece no rótulo). */
function compactTorreNomeAnalise(nome: string): string {
  return nome
    .replace(/^Torre\s+Matura[cç][aã]o\s+/i, 'Torre ')
    .replace(/^Torre\s+Vegetativa\s+/i, 'Torre ')
    .replace(/^Torre\s+Mudas\s+/i, 'Torre ');
}

const FASE_ORDEM_ANALISE: Fase[] = ['mudas', 'vegetativa', 'maturacao'];

type CaixaAnaliseOption = {
  id: string;
  label: string;
  fase: Fase;
  /** Caixa(s) usadas no gráfico — em dupla virtual pode agregar medições de 2 caixas. */
  caixas: CaixaAgua[];
  torreCount: number;
};

function numeroTorreParaPareamento(t: Torre): number {
  if (typeof t.numeroTorre === "number" && t.numeroTorre > 0) return t.numeroTorre;
  const m = t.nome.match(/(\d+)/);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

function labelDupla(fase: Fase, torres: Torre[]): string {
  const faseLabel = FASES_CONFIG[fase]?.label ?? fase;
  const nomes = torres.map((t) => compactTorreNomeAnalise(t.nome));
  return `Dupla ${faseLabel} · ${nomes.join(" + ")}`;
}

function caixaAgregada(id: string, fase: Fase, nome: string, partes: CaixaAgua[]): CaixaAgua {
  const medicoes = partes
    .flatMap((c) => c.medicoes)
    .slice()
    .sort((a, b) => new Date(a.dataHora).getTime() - new Date(b.dataHora).getTime());
  const aplicacoes = partes
    .flatMap((c) => c.aplicacoes)
    .slice()
    .sort((a, b) => new Date(a.dataHora).getTime() - new Date(b.dataHora).getTime());
  return {
    id,
    nome,
    fase,
    torreIds: partes.flatMap((c) => c.torreIds),
    medicoes,
    aplicacoes,
  };
}

/**
 * Uma opção por caixa física ligada a torres ativas.
 * - Já compartilhada (2+ torres na mesma caixa) → uma linha “Dupla …”.
 * - Maturação ainda 1:1 no cadastro → pareia torres consecutivas (1–2, 3–4…) e agrega medições.
 * - Caixas órfãs ficam de fora.
 */
function caixasUnicasPorTorresAtivas(data: FazendaData): CaixaAnaliseOption[] {
  const byId = new Map<string, { caixa: CaixaAgua; torres: Torre[] }>();

  for (const torre of data.torres) {
    if (!torreEstaAtivaNoDashboard(torre)) continue;
    if (!torre.caixaAguaId) continue;
    const caixa = data.caixasAgua.find((c) => c.id === torre.caixaAguaId);
    if (!caixa) continue;
    const cur = byId.get(caixa.id);
    if (cur) {
      if (!cur.torres.some((t) => t.id === torre.id)) cur.torres.push(torre);
    } else {
      byId.set(caixa.id, { caixa, torres: [torre] });
    }
  }

  const shared: CaixaAnaliseOption[] = [];
  const singles: Array<{ caixa: CaixaAgua; torres: Torre[] }> = [];

  for (const { caixa, torres } of byId.values()) {
    const sorted = [...torres].sort(compareTorresPorExibicao);
    if (sorted.length >= 2) {
      shared.push({
        id: caixa.id,
        label: labelDupla(caixa.fase, sorted),
        fase: caixa.fase,
        caixas: [caixa],
        torreCount: sorted.length,
      });
    } else {
      singles.push({ caixa, torres: sorted });
    }
  }

  const result: CaixaAnaliseOption[] = [...shared];
  const singlesUsados = new Set<string>();

  const singlesMat = singles
    .filter((s) => s.caixa.fase === "maturacao" && s.torres.length === 1)
    .sort(
      (a, b) =>
        numeroTorreParaPareamento(a.torres[0]!) - numeroTorreParaPareamento(b.torres[0]!),
    );

  for (let i = 0; i < singlesMat.length; i++) {
    const a = singlesMat[i]!;
    if (singlesUsados.has(a.caixa.id)) continue;
    const na = numeroTorreParaPareamento(a.torres[0]!);
    const b = singlesMat[i + 1];
    if (b && !singlesUsados.has(b.caixa.id)) {
      const nb = numeroTorreParaPareamento(b.torres[0]!);
      const mesmoPar = Math.ceil(na / 2) === Math.ceil(nb / 2) && Math.abs(na - nb) === 1;
      if (mesmoPar) {
        const torres = [...a.torres, ...b.torres].sort(compareTorresPorExibicao);
        const virtualId = `dupla:${a.caixa.id}+${b.caixa.id}`;
        result.push({
          id: virtualId,
          label: labelDupla("maturacao", torres),
          fase: "maturacao",
          caixas: [
            caixaAgregada(virtualId, "maturacao", labelDupla("maturacao", torres), [
              a.caixa,
              b.caixa,
            ]),
          ],
          torreCount: 2,
        });
        singlesUsados.add(a.caixa.id);
        singlesUsados.add(b.caixa.id);
        continue;
      }
    }
  }

  for (const s of singles) {
    if (singlesUsados.has(s.caixa.id)) continue;
    const faseLabel = FASES_CONFIG[s.caixa.fase]?.label ?? s.caixa.fase;
    const nomeTorre = s.torres[0] ? compactTorreNomeAnalise(s.torres[0].nome) : s.caixa.nome;
    result.push({
      id: s.caixa.id,
      label: `${nomeTorre} (${faseLabel})`,
      fase: s.caixa.fase,
      caixas: [s.caixa],
      torreCount: s.torres.length,
    });
  }

  return result.sort((a, b) => {
    const fr = FASE_ORDEM_ANALISE.indexOf(a.fase) - FASE_ORDEM_ANALISE.indexOf(b.fase);
    if (fr !== 0) return fr;
    return a.label.localeCompare(b.label, "pt-BR", { numeric: true, sensitivity: "base" });
  });
}

function daysAgo(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(0, 0, 0, 0);
  return d;
}

function dateToYmdLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function ymdToDateStart(ymd: string): Date {
  const [y, m, day] = ymd.split('-').map(Number);
  const dt = new Date(y!, m! - 1, day!);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function ymdToDateEnd(ymd: string): Date {
  const dt = ymdToDateStart(ymd);
  dt.setHours(23, 59, 59, 999);
  return dt;
}

function periodToYmdRange(period: PeriodFilter): { inicio: string; fim: string } {
  const fimYmd = dateToYmdLocal(new Date());
  if (period === 'all') return { inicio: '2000-01-01', fim: fimYmd };
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  return { inicio: dateToYmdLocal(daysAgo(days)), fim: fimYmd };
}

function formatDateHour(d: Date): string {
  return `${formatDateShort(d)} ${String(d.getHours()).padStart(2, '0')}h`;
}

type PeriodFilter = '7d' | '30d' | '90d' | 'all';
type ChartGranularity = 'day' | 'hour';

function filterByDateRange<T>(
  items: T[],
  getDate: (item: T) => string | null | undefined,
  inicioYmd: string,
  fimYmd: string,
): T[] {
  const inicio = ymdToDateStart(inicioYmd);
  const fim = ymdToDateEnd(fimYmd);
  return items.filter((item) => {
    const d = parseDate(getDate(item));
    return d && d >= inicio && d <= fim;
  });
}

function filterByPeriod<T>(items: T[], getDate: (item: T) => string | null | undefined, period: PeriodFilter): T[] {
  if (period === 'all') return items;
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  const cutoff = daysAgo(days);
  return items.filter((item) => {
    const d = parseDate(getDate(item));
    return d && d >= cutoff;
  });
}

// ---- Chart colors ----
const COLORS = {
  ec: '#16a34a',       // green-600
  ph: '#2563eb',       // blue-600
  temp: '#ea580c',     // orange-600
  ecRange: '#dcfce7',  // green-100
  phRange: '#dbeafe',  // blue-100
  tempRange: '#ffedd5', // orange-100
  mudas: '#22c55e',
  vegetativa: '#16a34a',
  maturacao: '#15803d',
  success: '#22c55e',
  warning: '#f59e0b',
  danger: '#ef4444',
  info: '#3b82f6',
  purple: '#8b5cf6',
  pink: '#ec4899',
  orange: '#f97316',
  teal: '#14b8a6',
};

/** Faixa típica de temperatura da água (°C) para referência visual nos gráficos. */
const TEMP_AGUA_FAIXA = { min: 18, max: 24 };

const PIE_COLORS = [COLORS.mudas, COLORS.vegetativa, COLORS.maturacao, COLORS.purple, COLORS.pink, COLORS.orange, COLORS.teal, COLORS.info];

// ============================================================
// Main Component
// ============================================================

export default function AnalyticsPage() {
  const { data, loading } = useFazenda();
  const isHidroponia = data.projetoTipo === 'hidroponia';
  const [period, setPeriod] = useState<PeriodFilter>('30d');

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <div className="container py-12 flex items-center justify-center">
          <div className="animate-pulse text-muted-foreground">Carregando dados...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <main className="container py-6 space-y-6">
        {/* Page header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-primary" />
              Analytics
              <TooltipInfo label="Analytics" text="Acompanhe a evolução dos indicadores da fazenda" />
            </h1>
          </div>
          <Select value={period} onValueChange={(v) => setPeriod(v as PeriodFilter)}>
            <SelectTrigger className="w-[160px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7d">Últimos 7 dias</SelectItem>
              <SelectItem value="30d">Últimos 30 dias</SelectItem>
              <SelectItem value="90d">Últimos 90 dias</SelectItem>
              <SelectItem value="all">Todo período</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Tabs */}
        <Tabs defaultValue="ecph" className="space-y-4">
          <TabsList
            className={
              isHidroponia
                ? 'grid w-full grid-cols-3 sm:grid-cols-5 h-auto'
                : 'grid w-full grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 h-auto'
            }
          >
            <TabsTrigger value="ecph" className="text-xs gap-1.5">
              <Droplet className="w-3.5 h-3.5" /> EC/pH/Temp
            </TabsTrigger>
            {!isHidroponia && (
              <TabsTrigger value="producao" className="text-xs gap-1.5">
                <Scissors className="w-3.5 h-3.5" /> Produção
              </TabsTrigger>
            )}
            <TabsTrigger value="germinacao" className="text-xs gap-1.5">
              <Sprout className="w-3.5 h-3.5" /> Germinação
            </TabsTrigger>
            <TabsTrigger value="manutencao" className="text-xs gap-1.5">
              <Wrench className="w-3.5 h-3.5" /> Manutenção
            </TabsTrigger>
            {!isHidroponia && (
              <>
                <TabsTrigger value="ocupacao" className="text-xs gap-1.5">
                  <Target className="w-3.5 h-3.5" /> Ocupação
                </TabsTrigger>
                <TabsTrigger value="desperdicio" className="text-xs gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" /> Desperdício
                </TabsTrigger>
              </>
            )}
            <TabsTrigger value="yield" className="text-xs gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" /> Yield
            </TabsTrigger>
            {!isHidroponia && (
              <TabsTrigger value="planejado" className="text-xs gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Plan. vs Real
              </TabsTrigger>
            )}
            <TabsTrigger value="relatorios" className="text-xs gap-1.5">
              <FileText className="w-3.5 h-3.5" /> Relatórios
            </TabsTrigger>
          </TabsList>

          <TabsContent value="ecph">
            {isHidroponia ? <ECpHSectionHidroponia /> : <ECpHSection data={data} period={period} />}
          </TabsContent>
          {!isHidroponia && (
            <TabsContent value="producao">
              <ProducaoSection data={data} period={period} />
            </TabsContent>
          )}
          <TabsContent value="germinacao">
            <GerminacaoSection data={data} period={period} />
          </TabsContent>
          <TabsContent value="manutencao">
            <ManutencaoSection data={data} period={period} />
          </TabsContent>
          {!isHidroponia && (
            <>
              <TabsContent value="ocupacao">
                <OcupacaoSection data={data} />
              </TabsContent>
              <TabsContent value="desperdicio">
                <DesperdicioSection data={data} period={period} />
              </TabsContent>
            </>
          )}
          <TabsContent value="yield">
            <YieldSection data={data} period={period} />
          </TabsContent>
          {!isHidroponia && (
            <TabsContent value="planejado">
              <PlanejadoVsRealizadoSection data={data} period={period} />
            </TabsContent>
          )}
          <TabsContent value="relatorios">
            <RelatoriosSection data={data} period={period} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

// ============================================================
// 1. EC/pH Evolution
// ============================================================

function ECpHSectionHidroponia() {
  const bancadasQuery = trpc.bancadas.list.useQuery(undefined, { staleTime: 30_000 });
  const medicoesQuery = trpc.medicoesBancada.ultimasPorProjeto.useQuery(undefined, { staleTime: 30_000 });

  const bancadas = (bancadasQuery.data ?? []).filter((b) => b.ativa && b.status === 'ativa');
  const medMap = useMemo(() => {
    const m = new Map<number, { ec: number | null; ph: number | null; temp: number | null; createdAt: string }>();
    for (const med of medicoesQuery.data ?? []) {
      m.set(med.bancadaId, {
        ec: med.ec != null ? Number(med.ec) : null,
        ph: med.ph != null ? Number(med.ph) : null,
        temp: med.temperaturaAgua != null ? Number(med.temperaturaAgua) : null,
        createdAt: String(med.createdAt),
      });
    }
    return m;
  }, [medicoesQuery.data]);

  const linhas = bancadas.map((b) => {
    const cfg = FASES_CONFIG[b.fase as Fase] ?? FASES_CONFIG.vegetativa;
    const med = medMap.get(b.id);
    const ecOk = med?.ec != null && med.ec >= cfg.ecMin && med.ec <= cfg.ecMax;
    const phOk = med?.ph != null && med.ph >= cfg.phMin && med.ph <= cfg.phMax;
    return { bancada: b, cfg, med, ecOk, phOk };
  });

  const comLeitura = linhas.filter((l) => l.med);
  const naFaixa = comLeitura.filter((l) => l.ecOk && l.phOk).length;
  const temps = comLeitura.map((l) => l.med?.temp).filter((t): t is number => t != null);
  const tempMedia = temps.length
    ? +(temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(1)
    : null;

  if (bancadasQuery.isLoading || medicoesQuery.isLoading) {
    return <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Carregando medições…</CardContent></Card>;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card><CardContent className="p-3.5"><p className="text-[10px] text-muted-foreground font-medium">Bancadas ativas</p><p className="font-display font-bold text-xl">{bancadas.length}</p></CardContent></Card>
        <Card><CardContent className="p-3.5"><p className="text-[10px] text-muted-foreground font-medium">Com leitura</p><p className="font-display font-bold text-xl">{comLeitura.length}</p></CardContent></Card>
        <Card><CardContent className="p-3.5"><p className="text-[10px] text-muted-foreground font-medium">EC/pH na faixa</p><p className="font-display font-bold text-xl">{naFaixa}/{comLeitura.length}</p></CardContent></Card>
        <Card><CardContent className="p-3.5"><p className="text-[10px] text-muted-foreground font-medium">Temp. média</p><p className="font-display font-bold text-xl">{tempMedia != null ? `${tempMedia}°` : '—'}</p></CardContent></Card>
        <Card><CardContent className="p-3.5"><p className="text-[10px] text-muted-foreground font-medium">Sem leitura</p><p className="font-display font-bold text-xl">{bancadas.length - comLeitura.length}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Droplet className="w-4 h-4 text-sky-600" /> EC / pH por bancada
            <TooltipInfo label="EC / pH por bancada" text="Última leitura registrada de cada bancada, comparada à faixa ideal da fase." />
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {bancadas.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">Nenhuma bancada ativa.</p>
          ) : (
            <table className="min-w-[640px] w-full text-sm">
              <thead className="bg-muted/30 text-xs">
                <tr>
                  <th className="text-left p-2">Bancada</th>
                  <th className="text-left p-2">Fase</th>
                  <th className="text-right p-2">EC</th>
                  <th className="text-right p-2">pH</th>
                  <th className="text-right p-2">Temp. água</th>
                  <th className="text-left p-2">Última leitura</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {linhas.map(({ bancada, cfg, med, ecOk, phOk }) => (
                  <tr key={bancada.id} className="hover:bg-muted/10">
                    <td className="p-2 font-medium">{bancada.nome}</td>
                    <td className="p-2 text-muted-foreground">{cfg.label}</td>
                    <td className={`p-2 text-right tabular-nums font-semibold ${med?.ec == null ? 'text-muted-foreground' : ecOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {med?.ec != null ? med.ec.toFixed(2) : '—'}
                      <span className="block text-[9px] font-normal text-muted-foreground">{cfg.ecMin}-{cfg.ecMax}</span>
                    </td>
                    <td className={`p-2 text-right tabular-nums font-semibold ${med?.ph == null ? 'text-muted-foreground' : phOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {med?.ph != null ? med.ph.toFixed(1) : '—'}
                      <span className="block text-[9px] font-normal text-muted-foreground">{cfg.phMin}-{cfg.phMax}</span>
                    </td>
                    <td className="p-2 text-right tabular-nums">{med?.temp != null ? `${med.temp.toFixed(1)}°` : '—'}</td>
                    <td className="p-2 text-xs text-muted-foreground">{med ? formatDateFull(new Date(med.createdAt)) : 'Sem leitura'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ECpHSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const [selectedCaixa, setSelectedCaixa] = useState<string>('all');
  const [granularity, setGranularity] = useState<ChartGranularity>('day');
  const [dateInicio, setDateInicio] = useState(() => periodToYmdRange(period).inicio);
  const [dateFim, setDateFim] = useState(() => periodToYmdRange(period).fim);

  useEffect(() => {
    const { inicio, fim } = periodToYmdRange(period);
    setDateInicio(inicio);
    setDateFim(fim);
  }, [period]);

  const caixaOpcoes = useMemo(() => caixasUnicasPorTorresAtivas(data), [data]);
  const caixas = useMemo(() => caixaOpcoes.flatMap((o) => o.caixas), [caixaOpcoes]);

  useEffect(() => {
    if (selectedCaixa === 'all') return;
    if (!caixaOpcoes.some((o) => o.id === selectedCaixa)) {
      setSelectedCaixa('all');
    }
  }, [caixaOpcoes, selectedCaixa]);

  const periodoInvalido = dateInicio > dateFim;

  const { chartData, rawMedicoes } = useMemo(() => {
    const targetCaixas =
      selectedCaixa === 'all'
        ? caixas
        : (caixaOpcoes.find((o) => o.id === selectedCaixa)?.caixas ?? []);

    const allMedicoes: { date: Date; ec: number; ph: number; temp: number | null; caixa: string }[] = [];
    if (!periodoInvalido) {
      targetCaixas.forEach((caixa) => {
        const filtered = filterByDateRange(caixa.medicoes, (m) => m.dataHora, dateInicio, dateFim);
        filtered.forEach((m) => {
          const d = parseDate(m.dataHora);
          if (d) {
            allMedicoes.push({
              date: d,
              ec: m.ec,
              ph: m.ph,
              temp: m.temperaturaAgua != null && Number.isFinite(m.temperaturaAgua) ? m.temperaturaAgua : null,
              caixa: caixa.nome,
            });
          }
        });
      });
    }

    allMedicoes.sort((a, b) => a.date.getTime() - b.date.getTime());

    const bucketKey = (date: Date) =>
      granularity === 'hour' ? formatDateHour(date) : formatDateShort(date);

    const byBucket = new Map<string, { ec: number[]; ph: number[]; temp: number[]; sortKey: number }>();
    allMedicoes.forEach(({ date, ec, ph, temp }) => {
      const key = bucketKey(date);
      if (!byBucket.has(key)) {
        byBucket.set(key, {
          ec: [],
          ph: [],
          temp: [],
          sortKey: granularity === 'hour'
            ? date.getTime() - (date.getMinutes() * 60_000 + date.getSeconds() * 1000 + date.getMilliseconds())
            : ymdToDateStart(dateToYmdLocal(date)).getTime(),
        });
      }
      const entry = byBucket.get(key)!;
      entry.ec.push(ec);
      entry.ph.push(ph);
      if (temp != null) entry.temp.push(temp);
    });

    const chart = Array.from(byBucket.entries())
      .map(([label, { ec, ph, temp, sortKey }]) => ({
        label,
        sortKey,
        ec: +(ec.reduce((a, b) => a + b, 0) / ec.length).toFixed(2),
        ph: +(ph.reduce((a, b) => a + b, 0) / ph.length).toFixed(2),
        temp: temp.length
          ? +(temp.reduce((a, b) => a + b, 0) / temp.length).toFixed(1)
          : null,
      }))
      .sort((a, b) => a.sortKey - b.sortKey);

    return { chartData: chart, rawMedicoes: allMedicoes };
  }, [caixas, caixaOpcoes, selectedCaixa, dateInicio, dateFim, granularity, periodoInvalido]);

  // Get ideal ranges for selected caixa
  const idealRange = useMemo(() => {
    if (selectedCaixa === 'all') {
      return { ecMin: 1.0, ecMax: 2.5, phMin: 5.5, phMax: 6.5 };
    }
    const opt = caixaOpcoes.find((o) => o.id === selectedCaixa);
    const caixa = opt?.caixas[0];
    if (!caixa) return { ecMin: 1.0, ecMax: 2.5, phMin: 5.5, phMax: 6.5 };
    const faseConfig = data.fasesConfig[caixa.fase];
    return {
      ecMin: faseConfig.ecMin,
      ecMax: faseConfig.ecMax,
      phMin: faseConfig.phMin,
      phMax: faseConfig.phMax,
    };
  }, [selectedCaixa, caixaOpcoes, data.fasesConfig]);

  const stats = useMemo(() => {
    if (rawMedicoes.length === 0) return null;
    const ecValues = rawMedicoes.map((d) => d.ec);
    const phValues = rawMedicoes.map((d) => d.ph);
    const tempValues = rawMedicoes.map((d) => d.temp).filter((t): t is number => t != null);
    return {
      ecAvg: +(ecValues.reduce((a, b) => a + b, 0) / ecValues.length).toFixed(2),
      ecMin: Math.min(...ecValues),
      ecMax: Math.max(...ecValues),
      phAvg: +(phValues.reduce((a, b) => a + b, 0) / phValues.length).toFixed(2),
      phMin: Math.min(...phValues),
      phMax: Math.max(...phValues),
      tempAvg: tempValues.length
        ? +(tempValues.reduce((a, b) => a + b, 0) / tempValues.length).toFixed(1)
        : null,
      tempMin: tempValues.length ? Math.min(...tempValues) : null,
      tempMax: tempValues.length ? Math.max(...tempValues) : null,
      totalMedicoes: rawMedicoes.length,
    };
  }, [rawMedicoes]);

  const ecChartConfig: ChartConfig = {
    ec: { label: 'EC (mS/cm)', color: COLORS.ec },
  };
  const phChartConfig: ChartConfig = {
    ph: { label: 'pH', color: COLORS.ph },
  };
  const tempChartConfig: ChartConfig = {
    temp: { label: 'Temp. água (°C)', color: COLORS.temp },
  };

  const hasTemp = stats?.tempAvg != null;
  const xAxisAngle = granularity === 'hour' && chartData.length > 8 ? -35 : 0;
  const duplasCount = caixaOpcoes.filter((o) => o.torreCount >= 2).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="space-y-1">
          <Label
            className="text-xs text-muted-foreground"
            help="Uma opção por caixa física. Duplas (2 torres na mesma caixa) aparecem juntas."
          >
            Caixa d&apos;água
          </Label>
          <Select value={selectedCaixa} onValueChange={setSelectedCaixa}>
            <SelectTrigger className="w-[min(100%,320px)] sm:w-[320px]">
              <SelectValue placeholder="Selecionar caixa d'água" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                Todas as caixas ({caixaOpcoes.length}
                {duplasCount > 0 ? ` · ${duplasCount} dupla${duplasCount > 1 ? 's' : ''}` : ''})
              </SelectItem>
              {caixaOpcoes.map((o) => (
                <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Agrupamento</Label>
          <Select value={granularity} onValueChange={(v) => setGranularity(v as ChartGranularity)}>
            <SelectTrigger className="w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="day">Por dia</SelectItem>
              <SelectItem value="hour">Por hora</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">De</Label>
          <Input
            type="date"
            className="w-[150px]"
            value={dateInicio}
            onChange={(e) => setDateInicio(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Até</Label>
          <Input
            type="date"
            className="w-[150px]"
            value={dateFim}
            onChange={(e) => setDateFim(e.target.value)}
          />
        </div>
      </div>
      {periodoInvalido ? (
        <p className="text-xs text-destructive">A data inicial não pode ser posterior à data final.</p>
      ) : null}

      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-10 gap-3">
          <MiniStat label="EC Média" value={stats.ecAvg} unit="mS/cm" color="emerald" />
          <MiniStat label="EC Mín" value={stats.ecMin} unit="mS/cm" color="emerald" />
          <MiniStat label="EC Máx" value={stats.ecMax} unit="mS/cm" color="emerald" />
          <MiniStat label="pH Médio" value={stats.phAvg} color="blue" />
          <MiniStat label="pH Mín" value={stats.phMin} color="blue" />
          <MiniStat label="pH Máx" value={stats.phMax} color="blue" />
          <MiniStat label="Temp. Média" value={stats.tempAvg ?? '—'} unit={stats.tempAvg != null ? '°C' : undefined} color="orange" />
          <MiniStat label="Temp. Mín" value={stats.tempMin ?? '—'} unit={stats.tempMin != null ? '°C' : undefined} color="orange" />
          <MiniStat label="Temp. Máx" value={stats.tempMax ?? '—'} unit={stats.tempMax != null ? '°C' : undefined} color="orange" />
          <MiniStat label="Medições" value={stats.totalMedicoes} color="gray" />
        </div>
      )}

      {periodoInvalido ? (
        <EmptyState icon={Droplet} message="Ajuste o intervalo de datas para visualizar as medições" />
      ) : chartData.length === 0 ? (
        <EmptyState icon={Droplet} message="Nenhuma medição registrada no período selecionado" />
      ) : (
        <div className={`grid grid-cols-1 gap-4 ${hasTemp ? 'xl:grid-cols-3 lg:grid-cols-2' : 'lg:grid-cols-2'}`}>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <div className="w-3 h-3 rounded-full" style={{ background: COLORS.ec }} />
                Evolução EC (mS/cm)
              </CardTitle>
              <CardDescription className="text-xs">
                {granularity === 'hour' ? 'Média por hora' : 'Média por dia'} · faixa ideal sombreada · série em degrau
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome>
              <ChartContainer config={ecChartConfig} className="h-[280px] w-full">
                <ComposedChart data={chartData} margin={{ ...ANALYTICS_MARGIN, left: 2, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} angle={xAxisAngle} textAnchor={xAxisAngle ? 'end' : 'middle'} height={xAxisAngle ? 52 : 30} />
                  <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
                  <ReferenceArea
                    y1={idealRange.ecMin}
                    y2={idealRange.ecMax}
                    fill={COLORS.ecRange}
                    fillOpacity={0.65}
                    strokeOpacity={0}
                    ifOverflow="extendDomain"
                  />
                  <ReferenceLine y={idealRange.ecMin} stroke={COLORS.ec} strokeDasharray="4 4" strokeOpacity={0.45} />
                  <ReferenceLine y={idealRange.ecMax} stroke={COLORS.ec} strokeDasharray="4 4" strokeOpacity={0.45} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Line
                    type="stepAfter"
                    dataKey="ec"
                    stroke={COLORS.ec}
                    strokeWidth={2.5}
                    strokeLinecap="square"
                    dot={{ r: 4, fill: COLORS.ec, stroke: "hsl(var(--background))", strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                    connectNulls
                  />
                </ComposedChart>
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>

          {/* pH Chart */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <div className="w-3 h-3 rounded-full" style={{ background: COLORS.ph }} />
                Evolução pH
              </CardTitle>
              <CardDescription className="text-xs">
                {granularity === 'hour' ? 'Média por hora' : 'Média por dia'} · faixa ideal sombreada · série em degrau
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome>
              <ChartContainer config={phChartConfig} className="h-[280px] w-full">
                <ComposedChart data={chartData} margin={{ ...ANALYTICS_MARGIN, left: 2, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} angle={xAxisAngle} textAnchor={xAxisAngle ? 'end' : 'middle'} height={xAxisAngle ? 52 : 30} />
                  <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
                  <ReferenceArea
                    y1={idealRange.phMin}
                    y2={idealRange.phMax}
                    fill={COLORS.phRange}
                    fillOpacity={0.55}
                    strokeOpacity={0}
                    ifOverflow="extendDomain"
                  />
                  <ReferenceLine y={idealRange.phMin} stroke={COLORS.ph} strokeDasharray="4 4" strokeOpacity={0.45} />
                  <ReferenceLine y={idealRange.phMax} stroke={COLORS.ph} strokeDasharray="4 4" strokeOpacity={0.45} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Line
                    type="stepAfter"
                    dataKey="ph"
                    stroke={COLORS.ph}
                    strokeWidth={2.5}
                    strokeLinecap="square"
                    dot={{ r: 4, fill: COLORS.ph, stroke: "hsl(var(--background))", strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                    connectNulls
                  />
                </ComposedChart>
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>

          {hasTemp && (
            <Card className="lg:col-span-2 xl:col-span-1">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{ background: COLORS.temp }} />
                  Evolução Temp. água (°C)
                </CardTitle>
                <CardDescription className="text-xs">
                  {granularity === 'hour' ? 'Média por hora' : 'Média por dia'} · faixa típica {TEMP_AGUA_FAIXA.min}–{TEMP_AGUA_FAIXA.max}°C · série em degrau
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ChartPlotChrome>
                <ChartContainer config={tempChartConfig} className="h-[280px] w-full">
                  <ComposedChart data={chartData} margin={{ ...ANALYTICS_MARGIN, left: 2, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} angle={xAxisAngle} textAnchor={xAxisAngle ? 'end' : 'middle'} height={xAxisAngle ? 52 : 30} />
                    <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
                    <ReferenceArea
                      y1={TEMP_AGUA_FAIXA.min}
                      y2={TEMP_AGUA_FAIXA.max}
                      fill={COLORS.tempRange}
                      fillOpacity={0.65}
                      strokeOpacity={0}
                      ifOverflow="extendDomain"
                    />
                    <ReferenceLine y={TEMP_AGUA_FAIXA.min} stroke={COLORS.temp} strokeDasharray="4 4" strokeOpacity={0.45} />
                    <ReferenceLine y={TEMP_AGUA_FAIXA.max} stroke={COLORS.temp} strokeDasharray="4 4" strokeOpacity={0.45} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Line
                      type="stepAfter"
                      dataKey="temp"
                      stroke={COLORS.temp}
                      strokeWidth={2.5}
                      strokeLinecap="square"
                      dot={{ r: 4, fill: COLORS.temp, stroke: "hsl(var(--background))", strokeWidth: 2 }}
                      activeDot={{ r: 6 }}
                      connectNulls
                    />
                  </ComposedChart>
                </ChartContainer>
                </ChartPlotChrome>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
// 2. Produção (Transplantios + Colheitas)
// ============================================================

function ProducaoSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const transplantios = filterByPeriod(data.transplantios, (t) => t.dataHora, period);

  // Transplantios por variedade
  const porVariedade = useMemo(() => {
    const map = new Map<string, { transplantadas: number; desperdicio: number }>();
    transplantios.forEach((t) => {
      const key = t.variedadeNome;
      const entry = map.get(key) || { transplantadas: 0, desperdicio: 0 };
      entry.transplantadas += t.quantidadeTransplantada;
      entry.desperdicio += t.quantidadeDesperdicio;
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([nome, vals]) => ({ nome, ...vals }))
      .sort((a, b) => b.transplantadas - a.transplantadas);
  }, [transplantios]);

  // Transplantios por dia
  const porDia = useMemo(() => {
    const map = new Map<string, number>();
    transplantios.forEach((t) => {
      const d = parseDate(t.dataHora);
      if (d) {
        const key = formatDateShort(d);
        map.set(key, (map.get(key) || 0) + t.quantidadeTransplantada);
      }
    });
    return Array.from(map.entries())
      .map(([dia, quantidade]) => ({ dia, quantidade }))
      .sort((a, b) => a.dia.localeCompare(b.dia));
  }, [transplantios]);

  // Colheitas (andares com dataColheitaTotal)
  const colheitas = useMemo(() => {
    const filtered = filterByPeriod(
      data.andares.filter((a) => a.dataColheitaTotal),
      (a) => a.dataColheitaTotal,
      period
    );
    return filtered.length;
  }, [data.andares, period]);

  // Total transplantadas
  const totalTransplantadas = transplantios.reduce((s, t) => s + t.quantidadeTransplantada, 0);
  const totalDesperdicio = transplantios.reduce((s, t) => s + t.quantidadeDesperdicio, 0);

  const usarBarrasPorDia = porDia.length > 0 && porDia.length <= 5;

  const barConfig: ChartConfig = {
    quantidade: { label: 'Transplantadas', color: COLORS.mudas },
  };

  const barVarConfig: ChartConfig = {
    transplantadas: { label: 'Transplantadas', color: COLORS.mudas },
    desperdicio: { label: 'Desperdício', color: COLORS.danger },
  };

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <MiniStat label="Transplantadas" value={totalTransplantadas} color="emerald" icon={<Sprout className="w-4 h-4" />} />
        <MiniStat label="Desperdício" value={totalDesperdicio} color="red" icon={<AlertTriangle className="w-4 h-4" />} />
        <MiniStat label="Taxa Aproveit." value={totalTransplantadas > 0 ? `${Math.round((totalTransplantadas / (totalTransplantadas + totalDesperdicio)) * 100)}%` : '-'} color="blue" icon={<TrendingUp className="w-4 h-4" />} />
        <MiniStat label="Andares Colhidos" value={colheitas} color="amber" icon={<Scissors className="w-4 h-4" />} />
      </div>

      {transplantios.length === 0 ? (
        <EmptyState icon={Scissors} message="Nenhum transplantio registrado no período selecionado" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.mudas }} />
                Transplantios por dia
              </CardTitle>
              <CardDescription className="text-xs">
                {usarBarrasPorDia
                  ? "Barras por dia — leitura mais clara com poucos dias no período"
                  : "Histograma em degrau — volume acumulado por dia"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome>
              <ChartContainer config={barConfig} className="h-[280px] w-full">
                {usarBarrasPorDia ? (
                  <BarChart data={porDia} margin={{ ...ANALYTICS_MARGIN, left: 2, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                    <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} domain={[0, "auto"]} allowDecimals={false} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar
                      dataKey="quantidade"
                      fill={COLORS.mudas}
                      radius={[8, 8, 0, 0]}
                      maxBarSize={56}
                    />
                  </BarChart>
                ) : (
                  <LineChart data={porDia} margin={{ ...ANALYTICS_MARGIN, left: 2, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                    <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} domain={[0, "auto"]} allowDecimals={false} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Line
                      type="stepAfter"
                      dataKey="quantidade"
                      stroke={COLORS.mudas}
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: COLORS.mudas }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                )}
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2 flex-wrap">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.mudas }} />
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.danger }} />
                Por variedade
              </CardTitle>
              <CardDescription className="text-xs">Barras empilhadas 100% operacional (cores chapadas)</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome>
              <ChartContainer config={barVarConfig} className="h-[280px] w-full">
                <BarChart
                  data={porVariedade}
                  layout="vertical"
                  margin={{ ...ANALYTICS_MARGIN, left: 60, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="nome" tick={{ fontSize: 10 }} width={55} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Bar dataKey="transplantadas" stackId="a" fill={COLORS.mudas} radius={[0, 0, 0, 0]} />
                  <Bar dataKey="desperdicio" stackId="a" fill={COLORS.danger} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 3. Germinação
// ============================================================

function GerminacaoSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const lotes = filterByPeriod(data.germinacao, (g) => g.dataPlantio, period);

  // Taxa de germinação por variedade
  const porVariedade = useMemo(() => {
    const map = new Map<string, { total: number; germinadas: number; naoGerminadas: number }>();
    lotes.forEach((l) => {
      const key = l.variedadeNome;
      const entry = map.get(key) || { total: 0, germinadas: 0, naoGerminadas: 0 };
      entry.total += l.quantidade;
      entry.germinadas += l.germinadas;
      entry.naoGerminadas += l.naoGerminadas;
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([nome, vals]) => ({
        nome,
        ...vals,
        taxa: vals.total > 0 ? Math.round((vals.germinadas / vals.total) * 100) : 0,
      }))
      .sort((a, b) => b.taxa - a.taxa);
  }, [lotes]);

  // Status distribution
  const statusDist = useMemo(() => {
    const map = new Map<string, number>();
    lotes.forEach((l) => {
      map.set(l.status, (map.get(l.status) || 0) + 1);
    });
    return Array.from(map.entries()).map(([status, count]) => ({ status, count }));
  }, [lotes]);

  const totalLotes = lotes.length;
  const totalSementes = lotes.reduce((s, l) => s + l.quantidade, 0);
  const totalGerminadas = lotes.reduce((s, l) => s + l.germinadas, 0);
  const taxaGeral = totalSementes > 0 ? Math.round((totalGerminadas / totalSementes) * 100) : 0;

  const barConfig: ChartConfig = {
    taxa: { label: "Taxa germinação (%)", color: COLORS.mudas },
  };

  const statusLabels: Record<string, string> = {
    germinando: "Germinando",
    pronto: "Pronto",
    transplantado: "Transplantado",
    cancelado: "Cancelado",
  };

  const radarStatusConfig: ChartConfig = {
    lotes: { label: "Lotes", color: COLORS.mudas },
  };

  const radarStatusData = useMemo(
    () =>
      statusDist.map((s) => ({
        subject: statusLabels[s.status] ?? s.status,
        lotes: s.count,
      })),
    [statusDist]
  );

  const showStatusRadar = useMemo(
    () => shouldUseRadar(radarStatusData.map((r) => ({ value: r.lotes }))),
    [radarStatusData]
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <MiniStat label="Total Lotes" value={totalLotes} color="emerald" icon={<Sprout className="w-4 h-4" />} />
        <MiniStat label="Total Sementes" value={totalSementes} color="blue" />
        <MiniStat label="Germinadas" value={totalGerminadas} color="emerald" />
        <MiniStat label="Taxa Geral" value={`${taxaGeral}%`} color={taxaGeral >= 80 ? 'emerald' : taxaGeral >= 60 ? 'amber' : 'red'} icon={<TrendingUp className="w-4 h-4" />} />
      </div>

      {lotes.length === 0 ? (
        <EmptyState icon={Sprout} message="Nenhum lote de germinação registrado no período selecionado" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Taxa por variedade */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.success }} />
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.warning }} />
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.danger }} />
                Taxa por variedade (lollipop horizontal)
              </CardTitle>
              <CardDescription className="text-xs">Verde ≥80% · Âmbar 60–79% · Vermelho &lt;60%</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome>
              <ChartContainer config={barConfig} className="h-[280px] w-full">
                <BarChart
                  data={porVariedade}
                  layout="vertical"
                  margin={{ ...ANALYTICS_MARGIN, left: 60, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="nome" tick={{ fontSize: 10 }} width={55} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar
                    dataKey="taxa"
                    fill="transparent"
                    barSize={14}
                    shape={HorizontalLollipopShape}
                  />
                </BarChart>
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Perfil de status
                <TooltipInfo label="Perfil de status">
                  {showStatusRadar
                    ? "Comparativo angular entre etapas"
                    : "Barras horizontais — melhor leitura com poucas categorias"}
                </TooltipInfo>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome className="mx-auto max-w-md">
              <ChartContainer
                config={radarStatusConfig}
                className={showStatusRadar ? "mx-auto h-[280px] w-full max-w-md aspect-square" : "h-[280px] w-full"}
              >
                {showStatusRadar ? (
                  <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarStatusData} margin={ANALYTICS_MARGIN}>
                    <PolarGrid gridType="polygon" className="stroke-muted" />
                    <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10 }} />
                    <PolarRadiusAxis angle={30} domain={[0, "auto"]} tick={{ fontSize: 9 }} />
                    <Radar
                      name="Lotes"
                      dataKey="lotes"
                      stroke={COLORS.mudas}
                      fill={COLORS.mudas}
                      fillOpacity={0.22}
                      strokeWidth={2}
                      dot={{ r: 4, fill: COLORS.mudas }}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                  </RadarChart>
                ) : (
                  <BarChart
                    data={radarStatusData}
                    layout="vertical"
                    margin={{ ...ANALYTICS_MARGIN, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis type="number" tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="subject" tick={{ fontSize: 10 }} width={100} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar
                      dataKey="lotes"
                      fill={COLORS.mudas}
                      radius={[0, 6, 6, 0]}
                      maxBarSize={18}
                    />
                  </BarChart>
                )}
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 4. Manutenção
// ============================================================

function ManutencaoSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const manutencoes = filterByPeriod(data.manutencoes, (m) => m.dataAbertura, period);

  // Por tipo
  const porTipo = useMemo(() => {
    const map = new Map<string, number>();
    manutencoes.forEach((m) => {
      map.set(m.tipo, (map.get(m.tipo) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([tipo, count]) => ({ tipo, count }))
      .sort((a, b) => b.count - a.count);
  }, [manutencoes]);

  // Por status
  const porStatus = useMemo(() => {
    const map = new Map<string, number>();
    manutencoes.forEach((m) => {
      map.set(m.status, (map.get(m.status) || 0) + 1);
    });
    return Array.from(map.entries()).map(([status, count]) => ({ status, count }));
  }, [manutencoes]);

  // Tempo médio de resolução (em dias)
  const tempoMedioResolucao = useMemo(() => {
    const concluidas = manutencoes.filter((m) => m.status === 'concluida' && m.dataConclusao);
    if (concluidas.length === 0) return null;
    const tempos = concluidas.map((m) => {
      const abertura = parseDate(m.dataAbertura);
      const conclusao = parseDate(m.dataConclusao);
      if (!abertura || !conclusao) return 0;
      return (conclusao.getTime() - abertura.getTime()) / (1000 * 60 * 60 * 24);
    });
    return +(tempos.reduce((a, b) => a + b, 0) / tempos.length).toFixed(1);
  }, [manutencoes]);

  // Timeline por dia
  const porDia = useMemo(() => {
    const map = new Map<string, { abertas: number; concluidas: number }>();
    manutencoes.forEach((m) => {
      const d = parseDate(m.dataAbertura);
      if (d) {
        const key = formatDateShort(d);
        const entry = map.get(key) || { abertas: 0, concluidas: 0 };
        entry.abertas++;
        map.set(key, entry);
      }
      if (m.dataConclusao) {
        const d2 = parseDate(m.dataConclusao);
        if (d2) {
          const key = formatDateShort(d2);
          const entry = map.get(key) || { abertas: 0, concluidas: 0 };
          entry.concluidas++;
          map.set(key, entry);
        }
      }
    });
    return Array.from(map.entries())
      .map(([dia, vals]) => ({ dia, ...vals }))
      .sort((a, b) => a.dia.localeCompare(b.dia));
  }, [manutencoes]);

  const abertas = manutencoes.filter((m) => m.status === 'aberta').length;
  const emAndamento = manutencoes.filter((m) => m.status === 'em_andamento').length;
  const concluidas = manutencoes.filter((m) => m.status === 'concluida').length;
  const vencidas = manutencoes.filter((m) => {
    if (m.status === 'concluida') return false;
    if (!m.prazo) return false;
    const prazo = parseDate(m.prazo);
    return prazo && prazo < new Date();
  }).length;

  const barConfig: ChartConfig = {
    abertas: { label: 'Abertas', color: COLORS.warning },
    concluidas: { label: 'Concluídas', color: COLORS.success },
  };

  const tipoConfig: ChartConfig = {
    count: { label: 'Quantidade', color: COLORS.info },
  };

  const statusLabels: Record<string, string> = {
    aberta: 'Aberta',
    em_andamento: 'Em Andamento',
    concluida: 'Concluída',
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <MiniStat label="Abertas" value={abertas} color="amber" icon={<Clock className="w-4 h-4" />} />
        <MiniStat label="Em Andamento" value={emAndamento} color="blue" icon={<Wrench className="w-4 h-4" />} />
        <MiniStat label="Concluídas" value={concluidas} color="emerald" icon={<Target className="w-4 h-4" />} />
        <MiniStat label="Vencidas" value={vencidas} color="red" icon={<AlertTriangle className="w-4 h-4" />} />
        <MiniStat label="Tempo Médio" value={tempoMedioResolucao !== null ? `${tempoMedioResolucao}d` : '-'} color="purple" icon={<Clock className="w-4 h-4" />} />
      </div>

      {manutencoes.length === 0 ? (
        <EmptyState icon={Wrench} message="Nenhuma manutenção registrada no período selecionado" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Timeline */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2 flex-wrap">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.warning }} />
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLORS.success }} />
                Abertas vs concluídas por dia
              </CardTitle>
              <CardDescription className="text-xs">Barras agrupadas por dia (abertas vs concluídas)</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome>
              <ChartContainer config={barConfig} className="h-[280px] w-full">
                <BarChart data={porDia} margin={{ ...ANALYTICS_MARGIN, left: 2, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                  <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} domain={[0, "auto"]} allowDecimals={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Bar dataKey="abertas" fill={COLORS.warning} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="concluidas" fill={COLORS.success} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Frequência por tipo
                <TooltipInfo label="Frequência por tipo" text="Barras ranqueadas (cor sólida por linha)" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome>
              <ChartContainer config={tipoConfig} className="h-[280px] w-full">
                <BarChart
                  data={porTipo}
                  layout="vertical"
                  margin={{ ...ANALYTICS_MARGIN, left: 80, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="tipo" tick={{ fontSize: 10 }} width={75} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                    {porTipo.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 5. Ocupação
// ============================================================

function OcupacaoSection({ data }: { data: FazendaData }) {
  const kpis = calcularKPIs(data);

  // Ocupação por fase
  const porFase = useMemo(() => {
    const fases: Fase[] = ['mudas', 'vegetativa', 'maturacao'];
    return fases.map((fase) => {
      const torresFase = data.torres.filter((t) => t.fase === fase);
      const andaresFase = data.andares.filter((a) => torresFase.some((t) => t.id === a.torreId));
      const totalSlots = andaresFase.reduce((sum, a) => {
        const perfisAndar = a.perfis || [];
        return sum + perfisAndar.length;
      }, 0);
      const ocupados = andaresFase.reduce((sum, a) => {
        const perfisAndar = a.perfis || [];
        return sum + perfisAndar.filter((p) => p.ativo).length;
      }, 0);
      const plantas = andaresFase.reduce((sum, a) => sum + contarPlantasAndar(a, fase, data.projetoTipo), 0);
      const colhidas =
        fase === 'maturacao' || (data.projetoTipo === 'microverdes' && fase === 'vegetativa')
          ? andaresFase.reduce((sum, a) => sum + contarColhidasAndar(a, fase, data.projetoTipo), 0)
          : 0;
      const cfg = data.fasesConfig[fase] || FASES_CONFIG[fase];
      return {
        fase: cfg.label,
        torres: torresFase.length,
        andares: andaresFase.length,
        totalSlots,
        ocupados,
        taxa: totalSlots > 0 ? Math.round((ocupados / totalSlots) * 100) : 0,
        plantas,
        colhidas,
      };
    });
  }, [data]);

  // Variedades mais plantadas
  const variedadesPlantadas = useMemo(() => {
    const map = new Map<string, number>();
    data.andares.forEach((a) => {
      (a.variedades || []).forEach((v) => {
        map.set(v, (map.get(v) || 0) + 1);
      });
    });
    return Array.from(map.entries())
      .map(([nome, count]) => ({ nome, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [data.andares]);

  const radarFaseConfig: ChartConfig = {
    taxa: { label: "Ocupação (%)", color: COLORS.info },
  };

  const varConfig: ChartConfig = {
    count: { label: 'Andares', color: COLORS.mudas },
  };

  const ocupacaoRadarData = useMemo(
    () => porFase.map((f) => ({ subject: f.fase, taxa: f.taxa })),
    [porFase]
  );
  const showOcupacaoRadar = useMemo(
    () => shouldUseRadar(porFase.map((f) => ({ value: f.taxa }))),
    [porFase]
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <MiniStat label="Ocupação Geral" value={`${kpis.taxaOcupacao}%`} color="blue" icon={<Target className="w-4 h-4" />} />
        <MiniStat label="Plantas Ativas" value={kpis.totalPlantas} color="emerald" icon={<Sprout className="w-4 h-4" />} />
        <MiniStat label="Prontas Colheita" value={kpis.plantasProntasColheita} color="amber" icon={<Scissors className="w-4 h-4" />} />
        <MiniStat label="Lavagem Pendente" value={kpis.andaresLavagemPendente} color="red" icon={<Droplet className="w-4 h-4" />} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">
              Ocupação por fase
              <TooltipInfo label="Ocupação por fase">
                {showOcupacaoRadar
                  ? "Triângulo operacional: as três fases no mesmo gráfico polar"
                  : "Barras horizontais — leitura mais estável quando há pouca variação entre fases"}
              </TooltipInfo>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <ChartPlotChrome className="mx-auto max-w-sm">
            <ChartContainer
              config={radarFaseConfig}
              className={
                showOcupacaoRadar
                  ? "mx-auto h-[240px] w-full max-w-sm aspect-square"
                  : "h-[240px] w-full"
              }
            >
              {showOcupacaoRadar ? (
                <RadarChart cx="50%" cy="50%" outerRadius="75%" data={ocupacaoRadarData} margin={ANALYTICS_MARGIN}>
                  <PolarGrid gridType="polygon" className="stroke-muted" />
                  <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10 }} />
                  <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 9 }} />
                  <Radar
                    name="Ocupação"
                    dataKey="taxa"
                    stroke={COLORS.info}
                    fill={COLORS.info}
                    fillOpacity={0.2}
                    strokeWidth={2}
                    dot={{ r: 4, fill: COLORS.info }}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                </RadarChart>
              ) : (
                <BarChart
                  data={ocupacaoRadarData}
                  layout="vertical"
                  margin={{ ...ANALYTICS_MARGIN, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="subject" tick={{ fontSize: 10 }} width={72} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="taxa" fill={COLORS.info} radius={[0, 6, 6, 0]} maxBarSize={18} />
                </BarChart>
              )}
            </ChartContainer>
            </ChartPlotChrome>
            <ul className="text-[11px] text-muted-foreground space-y-1 border-t border-border pt-3">
              {porFase.map((f) => (
                <li key={f.fase} className="flex justify-between gap-2">
                  <span className="font-medium text-foreground">{f.fase}</span>
                  <span>
                    {f.ocupados}/{f.totalSlots} perfis · {f.torres} torres · {f.plantas} plantas
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        {/* Variedades mais plantadas */}
        <Card>
            <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">
              Variedades mais plantadas
              <TooltipInfo label="Variedades mais plantadas" text="Ranking em barras horizontais (cores sólidas)" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            {variedadesPlantadas.length === 0 ? (
              <ChartEmptyWell
                icon={Leaf}
                title="Nenhuma variedade plantada"
                hint="Associe variedades aos andares para ver o ranking aqui."
              />
            ) : (
              <ChartPlotChrome>
              <ChartContainer config={varConfig} className="h-[280px] w-full">
                <BarChart
                  data={variedadesPlantadas}
                  layout="vertical"
                  margin={{ ...ANALYTICS_MARGIN, left: 60, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="nome" tick={{ fontSize: 10 }} width={55} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                    {variedadesPlantadas.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
              </ChartPlotChrome>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ============================================================
// 6. Desperdício
// ============================================================

function DesperdicioSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const transplantios = filterByPeriod(data.transplantios, (t) => t.dataHora, period);

  // Desperdício por variedade
  const porVariedade = useMemo(() => {
    const map = new Map<string, { total: number; desperdicio: number }>();
    transplantios.forEach((t) => {
      const key = t.variedadeNome;
      const entry = map.get(key) || { total: 0, desperdicio: 0 };
      entry.total += t.quantidadeTransplantada + t.quantidadeDesperdicio;
      entry.desperdicio += t.quantidadeDesperdicio;
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([nome, vals]) => ({
        nome,
        taxa: vals.total > 0 ? Math.round((vals.desperdicio / vals.total) * 100) : 0,
        desperdicio: vals.desperdicio,
        total: vals.total,
        lollipopInvert: true as const,
      }))
      .filter((v) => v.total > 0)
      .sort((a, b) => b.taxa - a.taxa);
  }, [transplantios]);

  // Desperdício por motivo
  const porMotivo = useMemo(() => {
    const map = new Map<string, number>();
    transplantios.forEach((t) => {
      if (t.quantidadeDesperdicio > 0) {
        const motivo = t.motivoDesperdicio || 'Não informado';
        map.set(motivo, (map.get(motivo) || 0) + t.quantidadeDesperdicio);
      }
    });
    return Array.from(map.entries())
      .map(([motivo, quantidade]) => ({ motivo, quantidade }))
      .sort((a, b) => b.quantidade - a.quantidade);
  }, [transplantios]);

  // Germinação não germinadas
  const germinacaoLotes = filterByPeriod(data.germinacao, (g) => g.dataPlantio, period);
  const totalNaoGerminadas = germinacaoLotes.reduce((s, l) => s + l.naoGerminadas, 0);
  const totalDesperdicioTransp = transplantios.reduce((s, t) => s + t.quantidadeDesperdicio, 0);
  const totalGeral = totalNaoGerminadas + totalDesperdicioTransp;

  const barConfig: ChartConfig = {
    taxa: { label: 'Taxa Desperdício (%)', color: COLORS.danger },
  };

  const motivoBarConfig: ChartConfig = Object.fromEntries(
    porMotivo.map((m, i) => [
      m.motivo,
      {
        label: m.motivo.length > 28 ? `${m.motivo.slice(0, 26)}…` : m.motivo,
        color: PIE_COLORS[i % PIE_COLORS.length],
      },
    ])
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <MiniStat label="Desp. Transplantio" value={totalDesperdicioTransp} color="red" icon={<AlertTriangle className="w-4 h-4" />} />
        <MiniStat label="Não Germinadas" value={totalNaoGerminadas} color="amber" icon={<Sprout className="w-4 h-4" />} />
        <MiniStat label="Total Perdas" value={totalGeral} color="red" icon={<TrendingUp className="w-4 h-4" />} />
        <MiniStat label="Motivos Distintos" value={porMotivo.length} color="purple" />
      </div>

      {transplantios.length === 0 && germinacaoLotes.length === 0 ? (
        <EmptyState icon={AlertTriangle} message="Nenhum dado de desperdício no período selecionado" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Taxa por variedade */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Taxa de Desperdício por Variedade
                <TooltipInfo label="Taxa de Desperdício por Variedade" text="Percentual de plantas perdidas no transplantio" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              {porVariedade.length === 0 ? (
                <ChartEmptyWell
                  icon={Sprout}
                  title="Sem dados de transplantio"
                  hint="Registre transplantios com variedade no período para ver a taxa por linha."
                />
              ) : (
                <ChartPlotChrome>
                <ChartContainer config={barConfig} className="h-[280px] w-full">
                  <BarChart
                    data={porVariedade}
                    layout="vertical"
                    margin={{ ...ANALYTICS_MARGIN, left: 60, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="nome" tick={{ fontSize: 10 }} width={55} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar
                      dataKey="taxa"
                      fill="transparent"
                      barSize={14}
                      shape={HorizontalLollipopShape}
                    />
                  </BarChart>
                </ChartContainer>
                </ChartPlotChrome>
              )}
            </CardContent>
          </Card>

          {/* Por motivo */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Pareto de motivos (barras ranqueadas)
                <TooltipInfo label="Pareto de motivos (barras ranqueadas)" text="Ordenação por volume — formato clássico de análise de causa (sem pizza)" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              {porMotivo.length === 0 ? (
                <ChartEmptyWell
                  icon={AlertTriangle}
                  title="Nenhum desperdício registrado"
                  hint="Quando houver perdas com motivo informado, elas aparecem ranqueadas aqui."
                />
              ) : (
                <ChartPlotChrome>
                <ChartContainer config={motivoBarConfig} className="h-[280px] w-full">
                  <BarChart
                    data={porMotivo}
                    layout="vertical"
                    margin={{ ...ANALYTICS_MARGIN, left: 8, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis type="number" tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="motivo" tick={{ fontSize: 9 }} width={100} />
                    <ChartTooltip content={<ChartTooltipContent nameKey="motivo" />} />
                    <Bar dataKey="quantidade" barSize={14} radius={[0, 6, 6, 0]}>
                      {porMotivo.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartContainer>
                </ChartPlotChrome>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 7. Yield (g/planta por variedade)
// ============================================================

function YieldSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const colheitasQuery = trpc.registrosColheita.list.useQuery();
  const receitasQuery = trpc.receitas.list.useQuery();
  const colheitas = colheitasQuery.data || [];
  const receitas = receitasQuery.data || [];

  // Build receita yield map
  const receitaYieldMap = useMemo(() => {
    const m = new Map<number, { nome: string; yieldEsperado: number | null; variedadeNome: string }>(); 
    receitas.forEach((r: any) => m.set(r.id, { nome: r.nome, yieldEsperado: r.yieldEsperadoGramas, variedadeNome: r.variedadeNome || '' }));
    return m;
  }, [receitas]);

  // Yield por variedade
  const yieldPorVariedade = useMemo(() => {
    const map = new Map<string, { totalPeso: number; totalPlantas: number; esperado: number | null }>(); 
    colheitas.forEach((c: any) => {
      const nome = c.variedadeNome || 'Desconhecida';
      const entry = map.get(nome) || { totalPeso: 0, totalPlantas: 0, esperado: null };
      entry.totalPeso += c.pesoTotalGramas || 0;
      entry.totalPlantas += c.quantidadePlantas || 0;
      // Try to get expected yield from receita
      if (c.receitaId && receitaYieldMap.has(c.receitaId)) {
        entry.esperado = receitaYieldMap.get(c.receitaId)!.yieldEsperado;
      }
      map.set(nome, entry);
    });
    return Array.from(map.entries())
      .map(([nome, vals]) => ({
        nome,
        gPorPlanta: vals.totalPlantas > 0 ? Math.round((vals.totalPeso / vals.totalPlantas) * 10) / 10 : 0,
        esperado: vals.esperado || 0,
        totalPeso: Math.round(vals.totalPeso),
        totalPlantas: vals.totalPlantas,
      }))
      .filter((v) => v.totalPlantas > 0)
      .sort((a, b) => b.gPorPlanta - a.gPorPlanta);
  }, [colheitas, receitaYieldMap]);

  // Qualidade distribution
  const qualidadeData = useMemo(() => {
    const map = { A: 0, B: 0, C: 0 };
    colheitas.forEach((c: any) => {
      const q = (c.qualidade || 'B') as keyof typeof map;
      if (map[q] !== undefined) map[q]++;
    });
    return [
      { qualidade: 'A (Excelente)', count: map.A },
      { qualidade: 'B (Boa)', count: map.B },
      { qualidade: 'C (Abaixo)', count: map.C },
    ].filter((d) => d.count > 0);
  }, [colheitas]);

  const totalColheitas = colheitas.length;
  const totalPeso = colheitas.reduce((s: number, c: any) => s + (c.pesoTotalGramas || 0), 0);
  const totalPlantas = colheitas.reduce((s: number, c: any) => s + (c.quantidadePlantas || 0), 0);
  const avgYield = totalPlantas > 0 ? Math.round((totalPeso / totalPlantas) * 10) / 10 : 0;

  const yieldConfig: ChartConfig = {
    gPorPlanta: { label: "g/planta (real)", color: COLORS.success },
    esperado: { label: "g/planta (esperado)", color: COLORS.info },
  };

  const qualRadarConfig: ChartConfig = {
    colheitas: { label: "Colheitas", color: COLORS.success },
  };

  const scatterYield = useMemo(
    () =>
      yieldPorVariedade
        .filter((d) => d.esperado > 0)
        .map((d) => ({
          esperado: d.esperado,
          real: d.gPorPlanta,
          nome: d.nome,
        })),
    [yieldPorVariedade]
  );
  const useScatter = scatterYield.length >= 2;

  const qualRadarData = useMemo(
    () =>
      qualidadeData.map((d) => ({
        subject: d.qualidade.split(" ")[0] ?? d.qualidade,
        colheitas: d.count,
      })),
    [qualidadeData]
  );

  const showQualRadar = useMemo(
    () => shouldUseRadar(qualidadeData.map((d) => ({ value: d.count }))),
    [qualidadeData]
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <MiniStat label="Total Colheitas" value={totalColheitas} color="emerald" icon={<Scissors className="w-4 h-4" />} />
        <MiniStat label="Peso Total" value={`${Math.round(totalPeso / 1000 * 10) / 10}kg`} color="blue" icon={<TrendingUp className="w-4 h-4" />} />
        <MiniStat label="Plantas Colhidas" value={totalPlantas} color="amber" icon={<Leaf className="w-4 h-4" />} />
        <MiniStat label="Yield Médio" value={`${avgYield}g/pl`} color="emerald" icon={<Target className="w-4 h-4" />} />
      </div>

      {yieldPorVariedade.length === 0 ? (
        <EmptyState icon={TrendingUp} message="Nenhum registro de colheita encontrado" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Yield por Variedade (g/planta)
                <TooltipInfo label="Yield por Variedade (g/planta)" text="Real vs Esperado (da receita)" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              {useScatter ? (
                <ChartPlotChrome>
                <ChartContainer
                  config={{
                    esperado: { label: "Esperado (g/pl)", color: COLORS.info },
                    real: { label: "Real (g/pl)", color: COLORS.success },
                  }}
                  className="h-[300px] w-full"
                >
                  <ScatterChart margin={{ ...ANALYTICS_MARGIN, left: 10, bottom: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis type="number" dataKey="esperado" name="Esperado" tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="real" name="Real" tick={{ fontSize: 11 }} />
                    <ZAxis range={[80, 80]} />
                    <ChartTooltip
                      cursor={{ strokeDasharray: "4 4" }}
                      content={({ active, payload }) =>
                        active && payload?.[0]?.payload ? (
                          <div className="rounded-md border border-border bg-card px-2 py-1.5 text-xs shadow-sm">
                            <p className="font-medium">
                              {(payload[0].payload as { nome: string }).nome}
                            </p>
                            <p className="text-muted-foreground">
                              Real: {(payload[0].payload as { real: number }).real} g/pl · Esperado:{" "}
                              {(payload[0].payload as { esperado: number }).esperado} g/pl
                            </p>
                          </div>
                        ) : null
                      }
                    />
                    <Scatter name="Variedades" data={scatterYield} fill={COLORS.success} />
                  </ScatterChart>
                </ChartContainer>
                </ChartPlotChrome>
              ) : (
                <ChartPlotChrome>
                <ChartContainer config={yieldConfig} className="h-[300px] w-full">
                  <BarChart
                    data={yieldPorVariedade}
                    layout="vertical"
                    margin={{ ...ANALYTICS_MARGIN, left: 4, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis type="number" tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="nome" tick={{ fontSize: 10 }} width={88} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <ChartLegend content={<ChartLegendContent />} />
                    <Bar dataKey="gPorPlanta" fill={COLORS.success} radius={[0, 4, 4, 0]} maxBarSize={16} />
                    <Bar dataKey="esperado" fill={COLORS.info} radius={[0, 4, 4, 0]} maxBarSize={16} opacity={0.85} />
                  </BarChart>
                </ChartContainer>
                </ChartPlotChrome>
              )}
              {!useScatter && (
                <p className="text-[11px] text-muted-foreground mt-2">
                  Dispersão real×esperado aparece quando há pelo menos duas variedades com meta de receita.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Qualidade da colheita
                <TooltipInfo label="Qualidade da colheita">
                  {showQualRadar
                    ? "Forma do polígono mostra o mix A/B/C"
                    : "Barras — radar fica frágil com poucos pontos ou uma nota dominante"}
                </TooltipInfo>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {qualidadeData.length === 0 ? (
                <ChartEmptyWell
                  icon={Target}
                  title="Sem dados de qualidade"
                  hint="Classifique as colheitas (A/B/C) para ver a distribuição."
                />
              ) : (
                <ChartPlotChrome className="mx-auto max-w-sm">
                <ChartContainer
                  config={qualRadarConfig}
                  className={
                    showQualRadar
                      ? "mx-auto h-[280px] w-full max-w-sm aspect-square"
                      : "h-[280px] w-full"
                  }
                >
                  {showQualRadar ? (
                    <RadarChart cx="50%" cy="50%" outerRadius="72%" data={qualRadarData} margin={ANALYTICS_MARGIN}>
                      <PolarGrid gridType="polygon" className="stroke-muted" />
                      <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11 }} />
                      <PolarRadiusAxis angle={30} domain={[0, "auto"]} tick={{ fontSize: 9 }} />
                      <Radar
                        name="Colheitas"
                        dataKey="colheitas"
                        stroke={COLORS.success}
                        fill={COLORS.success}
                        fillOpacity={0.22}
                        strokeWidth={2}
                        dot={{ r: 4, fill: COLORS.success }}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                    </RadarChart>
                  ) : (
                    <BarChart
                      data={qualRadarData}
                      layout="vertical"
                      margin={{ ...ANALYTICS_MARGIN, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                      <XAxis type="number" tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="subject" tick={{ fontSize: 11 }} width={36} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar
                        dataKey="colheitas"
                        fill={COLORS.success}
                        radius={[0, 6, 6, 0]}
                        maxBarSize={18}
                      />
                    </BarChart>
                  )}
                </ChartContainer>
                </ChartPlotChrome>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 8. Planejado vs Realizado
// ============================================================

function PlanejadoVsRealizadoSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const planosQuery = trpc.planosPlantio.list.useQuery();
  const colheitasQuery = trpc.registrosColheita.list.useQuery();
  const tarefasQuery = trpc.tarefas.list.useQuery();
  const planos = planosQuery.data || [];
  const colheitas = colheitasQuery.data || [];
  const tarefas = tarefasQuery.data || [];

  // KPIs
  const stats = useMemo(() => {
    const totalPlanos = planos.length;
    const colhidos = planos.filter((p: any) => p.status === 'colhido').length;
    const cancelados = planos.filter((p: any) => p.status === 'cancelado').length;
    const emAndamento = planos.filter((p: any) => p.status === 'em_germinacao' || p.status === 'em_producao').length;
    const taxaConclusao = totalPlanos > 0 ? Math.round((colhidos / totalPlanos) * 100) : 0;

    // Atraso médio (dias entre colheita prevista e real)
    const atrasos: number[] = [];
    planos.filter((p: any) => p.status === 'colhido').forEach((p: any) => {
      // Find matching colheita
      const match = colheitas.find((c: any) => c.variedadeNome === p.variedadeNome);
      if (match) {
        const prevista = new Date(p.dataColheitaPrevista);
        const real = new Date((match as any).dataColheita);
        const diff = Math.round((real.getTime() - prevista.getTime()) / (1000 * 60 * 60 * 24));
        atrasos.push(diff);
      }
    });
    const atrasoMedio = atrasos.length > 0 ? Math.round(atrasos.reduce((a, b) => a + b, 0) / atrasos.length) : null;

    // Tarefas stats
    const tarefasConcluidas = tarefas.filter((t: any) => t.status === 'concluida').length;
    const tarefasTotal = tarefas.length;
    const taxaTarefas = tarefasTotal > 0 ? Math.round((tarefasConcluidas / tarefasTotal) * 100) : 0;

    // Desvio de quantidade (plantas planejadas vs colhidas)
    let plantasPlanejadas = 0;
    let plantasColhidas = 0;
    planos.filter((p: any) => p.status === 'colhido').forEach((p: any) => {
      plantasPlanejadas += p.quantidadePlantas;
      const matches = colheitas.filter((c: any) => c.variedadeNome === p.variedadeNome);
      plantasColhidas += matches.reduce((s: number, c: any) => s + (c.quantidadePlantas || 0), 0);
    });
    const desvioQtd = plantasPlanejadas > 0 ? Math.round(((plantasColhidas - plantasPlanejadas) / plantasPlanejadas) * 100) : null;

    return { totalPlanos, colhidos, cancelados, emAndamento, taxaConclusao, atrasoMedio, taxaTarefas, tarefasConcluidas, tarefasTotal, desvioQtd };
  }, [planos, colheitas, tarefas]);

  // Status distribution for chart
  const statusData = useMemo(() => [
    { status: 'Planejado', count: planos.filter((p: any) => p.status === 'planejado').length },
    { status: 'Em Germinação', count: planos.filter((p: any) => p.status === 'em_germinacao').length },
    { status: 'Em Produção', count: planos.filter((p: any) => p.status === 'em_producao').length },
    { status: 'Colhido', count: planos.filter((p: any) => p.status === 'colhido').length },
    { status: 'Cancelado', count: planos.filter((p: any) => p.status === 'cancelado').length },
  ].filter((d) => d.count > 0), [planos]);

  const planoStatusConfig: ChartConfig = {
    Planejado: { label: "Planejado", color: PIE_COLORS[0] },
    "Em Germinação": { label: "Em germinação", color: PIE_COLORS[1] },
    "Em Produção": { label: "Em produção", color: PIE_COLORS[2] },
    Colhido: { label: "Colhido", color: PIE_COLORS[3] },
    Cancelado: { label: "Cancelado", color: PIE_COLORS[4] },
  };

  const radarPlanoConfig: ChartConfig = {
    planos: { label: "Planos", color: COLORS.teal },
  };

  const radarPlanoData = useMemo(
    () => statusData.map((s) => ({ subject: s.status, planos: s.count })),
    [statusData]
  );

  const showPlanoRadar = useMemo(
    () => shouldUseRadar(statusData.map((s) => ({ value: s.count }))),
    [statusData]
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <MiniStat label="Total Planos" value={stats.totalPlanos} color="blue" icon={<Target className="w-4 h-4" />} />
        <MiniStat label="Taxa Conclusão" value={`${stats.taxaConclusao}%`} color="emerald" icon={<CheckCircle2 className="w-4 h-4" />} />
        <MiniStat label="Atraso Médio" value={stats.atrasoMedio !== null ? `${stats.atrasoMedio}d` : '-'} color={stats.atrasoMedio && stats.atrasoMedio > 3 ? 'red' : 'blue'} icon={<Clock className="w-4 h-4" />} />
        <MiniStat label="Tarefas Concluídas" value={`${stats.tarefasConcluidas}/${stats.tarefasTotal}`} color="amber" icon={<CheckCircle2 className="w-4 h-4" />} />
        <MiniStat label="Desvio Qtd" value={stats.desvioQtd !== null ? `${stats.desvioQtd > 0 ? '+' : ''}${stats.desvioQtd}%` : '-'} color={stats.desvioQtd && Math.abs(stats.desvioQtd) > 10 ? 'red' : 'emerald'} icon={<TrendingUp className="w-4 h-4" />} />
      </div>

      {planos.length === 0 ? (
        <EmptyState icon={CheckCircle2} message="Nenhum plano de plantio encontrado. Crie planos em Plantio (menu superior)." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Pipeline de planos
                <TooltipInfo label="Pipeline de planos">
                  {showPlanoRadar
                    ? "Forma do polígono = mix de etapas (substitui o donut)"
                    : "Barras horizontais — melhor com poucos status ou concentração em uma etapa"}
                </TooltipInfo>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ChartPlotChrome className="mx-auto max-w-md">
              <ChartContainer
                config={{ ...planoStatusConfig, ...radarPlanoConfig }}
                className={
                  showPlanoRadar
                    ? "mx-auto h-[280px] w-full max-w-md aspect-square"
                    : "h-[280px] w-full"
                }
              >
                {showPlanoRadar ? (
                  <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarPlanoData} margin={ANALYTICS_MARGIN}>
                    <PolarGrid gridType="polygon" className="stroke-muted" />
                    <PolarAngleAxis dataKey="subject" tick={{ fontSize: 9 }} />
                    <PolarRadiusAxis angle={30} domain={[0, "auto"]} tick={{ fontSize: 9 }} />
                    <Radar
                      name="Planos"
                      dataKey="planos"
                      stroke={COLORS.teal}
                      fill={COLORS.teal}
                      fillOpacity={0.2}
                      strokeWidth={2}
                      dot={{ r: 4, fill: COLORS.teal }}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                  </RadarChart>
                ) : (
                  <BarChart
                    data={radarPlanoData}
                    layout="vertical"
                    margin={{ ...ANALYTICS_MARGIN, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis type="number" tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="subject" tick={{ fontSize: 9 }} width={100} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="planos" fill={COLORS.teal} radius={[0, 6, 6, 0]} maxBarSize={18} />
                  </BarChart>
                )}
              </ChartContainer>
              </ChartPlotChrome>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Resumo Operacional</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span>Planos concluídos</span>
                  <span className="font-semibold">{stats.colhidos}/{stats.totalPlanos}</span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${stats.taxaConclusao}%` }} />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span>Tarefas concluídas</span>
                  <span className="font-semibold">{stats.tarefasConcluidas}/{stats.tarefasTotal}</span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full" style={{ width: `${stats.taxaTarefas}%` }} />
                </div>
              </div>
              {stats.atrasoMedio !== null && (
                <div className="p-2 rounded-lg bg-muted/50 text-xs">
                  <span className="text-muted-foreground">Atraso médio na colheita: </span>
                  <span className={`font-semibold ${stats.atrasoMedio > 3 ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {stats.atrasoMedio > 0 ? `+${stats.atrasoMedio}` : stats.atrasoMedio} dias
                  </span>
                </div>
              )}
              {stats.desvioQtd !== null && (
                <div className="p-2 rounded-lg bg-muted/50 text-xs">
                  <span className="text-muted-foreground">Desvio de quantidade: </span>
                  <span className={`font-semibold ${Math.abs(stats.desvioQtd) > 10 ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {stats.desvioQtd > 0 ? '+' : ''}{stats.desvioQtd}%
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 9. Relatórios Exportáveis
// ============================================================

function RelatoriosSection({ data, period }: { data: FazendaData; period: PeriodFilter }) {
  const isHidroponia = data.projetoTipo === 'hidroponia';
  const colheitasQuery = trpc.registrosColheita.list.useQuery();
  const planosQuery = trpc.planosPlantio.list.useQuery();
  const tarefasQuery = trpc.tarefas.list.useQuery();
  const bancadasQuery = trpc.bancadas.list.useQuery(undefined, { enabled: isHidroponia, staleTime: 30_000 });
  const colheitas = colheitasQuery.data || [];
  const planos = planosQuery.data || [];
  const tarefas = tarefasQuery.data || [];
  const bancadaNome = useMemo(() => {
    const m = new Map<number, string>();
    for (const b of bancadasQuery.data ?? []) m.set(b.id, b.nome);
    return m;
  }, [bancadasQuery.data]);

  const exportReport = useCallback(
    (
      title: string,
      filename: string,
      headers: string[],
      rows: string[][],
      format: 'csv' | 'pdf',
    ) => {
      exportTableDocument(
        {
          title,
          filename: `${filename}-${new Date().toISOString().slice(0, 10)}`,
          headers,
          rows,
          orientation: headers.length > 6 ? 'landscape' : 'portrait',
        },
        format,
      );
    },
    [],
  );

  const exportProducao = useCallback(
    (format: 'csv' | 'pdf') => {
      if (isHidroponia) {
        const headers = ['Data', 'Variedade', 'Bancada', 'Unidades', 'Peso (g)', 'Qualidade', 'Destino', 'Observações'];
        const rows = colheitas.map((c: any) => [
          c.dataColheita ? new Date(c.dataColheita).toLocaleDateString('pt-BR') : '',
          c.variedadeNome || '',
          c.bancadaId ? (bancadaNome.get(c.bancadaId) || c.bancadaId) : '',
          String(c.quantidadePlantas || 0),
          String(c.pesoTotalGramas || 0),
          c.qualidade || '',
          c.destino || '',
          c.observacoes || '',
        ]);
        exportReport('Resumo de Produção', 'relatorio-producao', headers, rows, format);
        return;
      }
      const headers = ['Data', 'Variedade', 'Torre', 'Andar', 'Plantas', 'Peso (g)', 'Qualidade', 'Destino', 'Observações'];
      const rows = colheitas.map((c: any) => [
        c.dataColheita ? new Date(c.dataColheita).toLocaleDateString('pt-BR') : '',
        c.variedadeNome || '',
        String(c.torreId || ''),
        String(c.andarId || ''),
        String(c.quantidadePlantas || 0),
        String(c.pesoTotalGramas || 0),
        c.qualidade || '',
        c.destino || '',
        c.observacoes || '',
      ]);
      exportReport('Resumo de Produção', 'relatorio-producao', headers, rows, format);
    },
    [colheitas, exportReport, isHidroponia, bancadaNome],
  );

  const exportOperacional = useCallback(
    (format: 'csv' | 'pdf') => {
      const headers = ['Título', 'Tipo', 'Prioridade', 'Status', 'Vencimento', 'Concluído Em', 'Concluído Por'];
      const rows = tarefas.map((t: any) => [
        t.titulo || '',
        t.tipo || '',
        t.prioridade || '',
        t.status || '',
        t.dataVencimento ? new Date(t.dataVencimento).toLocaleDateString('pt-BR') : '',
        t.concluidoEm ? new Date(t.concluidoEm).toLocaleDateString('pt-BR') : '',
        t.concluidoPorNome || '',
      ]);
      exportReport('Performance Operacional', 'relatorio-operacional', headers, rows, format);
    },
    [tarefas, exportReport],
  );

  const exportCapacidade = useCallback(
    (format: 'csv' | 'pdf') => {
      const headers = ['Receita', 'Variedade', 'Plantas', 'Status', 'Início Germinação', 'Colheita Prevista', 'Criado Por'];
      const rows = planos.map((p: any) => [
        p.receitaNome || '',
        p.variedadeNome || '',
        String(p.quantidadePlantas || 0),
        p.status || '',
        p.dataInicioGerminacao ? new Date(p.dataInicioGerminacao).toLocaleDateString('pt-BR') : '',
        p.dataColheitaPrevista ? new Date(p.dataColheitaPrevista).toLocaleDateString('pt-BR') : '',
        p.criadoPorNome || '',
      ]);
      exportReport('Eficiência de Capacidade', 'relatorio-capacidade', headers, rows, format);
    },
    [planos, exportReport],
  );

  const medicoesRows = useMemo(() => {
    const rows: string[][] = [];
    for (const caixa of data.caixasAgua) {
      const filtered = filterByPeriod(caixa.medicoes, (m) => m.dataHora, period);
      for (const m of filtered) {
        const d = parseDate(m.dataHora);
        rows.push([
          d ? formatDateFull(d) : '',
          caixa.nome,
          caixa.fase,
          m.ec != null ? String(m.ec) : '',
          m.ph != null ? String(m.ph) : '',
          m.temperaturaAgua != null ? String(m.temperaturaAgua) : '',
        ]);
      }
    }
    rows.sort((a, b) => a[0].localeCompare(b[0]));
    return rows;
  }, [data.caixasAgua, period]);

  const exportMedicoes = useCallback(
    (format: 'csv' | 'pdf') => {
      exportReport(
        'Medições EC / pH / Temperatura',
        'relatorio-medicoes-ecph-temp',
        ['Data', 'Caixa', 'Fase', 'EC (mS/cm)', 'pH', 'Temp. água (°C)'],
        medicoesRows,
        format,
      );
    },
    [exportReport, medicoesRows],
  );

  const reports = [
    {
      title: 'Medições EC / pH / Temp.',
      description: 'Leituras de EC, pH e temperatura da água no período selecionado',
      icon: <Thermometer className="w-5 h-5 text-orange-600 dark:text-orange-400" />,
      count: medicoesRows.length,
      onExportCsv: () => exportMedicoes('csv'),
      onExportPdf: () => exportMedicoes('pdf'),
      color: 'orange',
    },
    {
      title: 'Resumo de Produção',
      description: 'Todas as colheitas com peso, qualidade, destino e observações',
      icon: <Scissors className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
      count: colheitas.length,
      onExportCsv: () => exportProducao('csv'),
      onExportPdf: () => exportProducao('pdf'),
      color: 'emerald',
    },
    {
      title: 'Performance Operacional',
      description: 'Tarefas com tipo, prioridade, status e datas de conclusão',
      icon: <CheckCircle2 className="w-5 h-5 text-blue-600" />,
      count: tarefas.length,
      onExportCsv: () => exportOperacional('csv'),
      onExportPdf: () => exportOperacional('pdf'),
      color: 'blue',
    },
    {
      title: 'Eficiência de Capacidade',
      description: 'Planos de plantio com datas, status e variedades',
      icon: <Target className="w-5 h-5 text-amber-600 dark:text-amber-400" />,
      count: planos.length,
      onExportCsv: () => exportCapacidade('csv'),
      onExportPdf: () => exportCapacidade('pdf'),
      color: 'amber',
    },
  ];

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Exporte relatórios em CSV ou PDF para análise externa ou compartilhamento.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {reports.map((report) => (
          <Card key={report.title} className="hover:shadow-md transition-shadow">
            <CardContent className="p-5">
              <div className="flex items-start gap-3 mb-4">
                {report.icon}
                <div>
                  <h3 className="font-display font-bold text-sm">{report.title}</h3>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{report.description}</p>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{report.count} registro(s)</span>
                <ExportMenu
                  disabled={report.count === 0}
                  size="sm"
                  variant={report.count > 0 ? 'default' : 'outline'}
                  className={report.count === 0 ? 'opacity-50' : undefined}
                  onExportCsv={report.onExportCsv}
                  onExportPdf={report.onExportPdf}
                />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// Shared Components
// ============================================================

function MiniStat({
  label,
  value,
  unit,
  color,
  icon,
}: {
  label: string;
  value: string | number;
  unit?: string;
  color: string;
  icon?: React.ReactNode;
}) {
  const bgMap: Record<string, string> = {
    emerald: 'bg-emerald-50 border-emerald-100',
    blue: 'bg-blue-50 border-blue-100',
    amber: 'bg-amber-50 border-amber-100',
    red: 'bg-red-50 border-red-100',
    purple: 'bg-purple-50 border-purple-100',
    gray: 'bg-muted border-border',
    orange: 'bg-orange-50 border-orange-100',
  };
  const textMap: Record<string, string> = {
    emerald: 'text-emerald-700 dark:text-emerald-300',
    blue: 'text-blue-700',
    amber: 'text-amber-700',
    red: 'text-red-700',
    purple: 'text-purple-700',
    gray: 'text-foreground',
    orange: 'text-orange-700',
  };

  return (
    <div className={`p-3 rounded-xl border ${bgMap[color] || bgMap.gray}`}>
      <div className="flex items-center gap-1.5 mb-1">
        {icon && <span className={textMap[color]}>{icon}</span>}
        <span className="text-[10px] text-muted-foreground font-medium truncate">{label}</span>
      </div>
      <p className={`font-display font-bold text-lg ${textMap[color]}`}>
        {value}
        {unit && <span className="text-xs font-normal ml-0.5">{unit}</span>}
      </p>
    </div>
  );
}

function EmptyState({ icon: Icon, message }: { icon: React.ComponentType<{ className?: string }>; message: string }) {
  return (
    <Card>
      <CardContent className="pt-6 pb-6">
        <ChartEmptyWell icon={Icon} title={message} />
      </CardContent>
    </Card>
  );
}
