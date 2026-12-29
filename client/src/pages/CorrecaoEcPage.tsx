// ============================================================
// Correção EC / pH — calculadoras para operadores
// ============================================================

import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/_core/hooks/useAuth";
import { useRole } from "@/hooks/useRole";
import { useFazenda } from "@/contexts/FazendaContext";
import { useProjeto } from "@/contexts/ProjetoContext";
import { formatDecimalForInput, parseOptDecimal } from "@/lib/decimalInput";
import { FASES_CONFIG, type Fase, type FaseConfig } from "@/lib/types";
import { trpc } from "@/lib/trpc";
import {
  RECEITA_AB_PADRAO,
  calcularCorrecaoEc,
  concentracaoGalaoGL,
  normalizarReceita,
  receitaIgual,
  resumoMudancaReceita,
  type ReceitaConcentradoAb,
  type ReceitaHistoricoAcao,
  type ReceitaHistoricoEntry,
} from "@shared/correcaoEc";
import {
  FATOR_ML_ESTOQUE_ACIDO_POR_L_POR_PH_PADRAO,
  FATOR_ML_ESTOQUE_POR_L_POR_PH_PADRAO,
  H3PO4_ESTOQUE_ML_PRODUTO,
  H3PO4_ESTOQUE_VOLUME_L,
  H3PO4_PRODUTO_NOME,
  H3PO4_TEOR,
  KOH_ESTOQUE_G_PRODUTO_POR_L,
  KOH_ESTOQUE_MASSA_G,
  KOH_ESTOQUE_VOLUME_L,
  KOH_PA_EMBALAGEM_G,
  KOH_PRODUTO_NOME,
  KOH_TEOR_MIN,
  VOLUMES_CAIXA_PH_L,
  calcularCorrecaoPh,
} from "@shared/correcaoPh";
import { AlertTriangle, Beaker, Copy, Droplets, FlaskConical, History, Link2, RotateCcw, ShieldAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";
import { hrefBpf } from "@shared/bpfDocumento";
import { ultimaMedicaoPorData } from "@/lib/utils-farm";
import { caixaSlugParaQuimica } from "@shared/maturacaoCaixaPrincipal";
import {
  applyCalculadoraPublicManifest,
  projetoIdFromSearch,
  recallCalculadoraProjetoId,
  rememberCalculadoraProjetoId,
} from "@/lib/pwa";

const STORAGE_KEY_EC = "fazendas.correcaoEc.receita.v2";
const STORAGE_KEY_EC_HIST = "fazendas.correcaoEc.receita.historico.v1";
const STORAGE_KEY_PH = "fazendas.correcaoPh.fatorMlEstoque";
const STORAGE_KEY_PH_ACIDO = "fazendas.correcaoPh.fatorMlEstoqueAcido";
const HISTORICO_MAX = 40;
const FASES_ORDEM: Fase[] = ["mudas", "vegetativa", "maturacao"];

const SOLUCOES_CONCENTRADAS = [
  {
    id: "A",
    titulo: "Caixa A",
    tom: "border-emerald-500/30 bg-emerald-500/[0.04]",
    tituloClasse: "text-emerald-800 dark:text-emerald-200",
    passos: [
      "Use uma caixa limpa, só do concentrado A, com a marca de 50 L.",
      "Coloque água limpa sem encher os 50 L.",
      "Dissolva um produto de cada vez, na ordem da lista. Mexa até o sólido sumir antes do próximo.",
      "Complete com água até 50 L e misture de novo.",
      "Identifique a caixa como Concentrado A.",
    ],
  },
  {
    id: "B",
    titulo: "Caixa B",
    tom: "border-sky-500/30 bg-sky-500/[0.04]",
    tituloClasse: "text-sky-800 dark:text-sky-200",
    passos: [
      "Use outra caixa limpa, só do concentrado B. Não aproveite a caixa do A.",
      "Coloque água limpa sem encher os 50 L.",
      "Dissolva o Calcinit por completo. Depois dissolva o ferro.",
      "Complete com água até 50 L e misture de novo.",
      "Identifique a caixa como Concentrado B.",
    ],
  },
] as const;
export const CALCULADORA_PUBLIC_PATH = "/calculadora";

function meioFaixa(min: number, max: number): number {
  return (min + max) / 2;
}

function fmtFaixa(min: number, max: number, casas = 2): string {
  return `${formatDecimalForInput(min, casas)}–${formatDecimalForInput(max, casas)}`;
}

function mergeFasesFromRows(
  rows: Array<{ fase: string; label: string; ecMin: number; ecMax: number; phMin: number; phMax: number }> | undefined,
): Record<Fase, FaseConfig> | null {
  if (!rows?.length) return null;
  const next: Record<Fase, FaseConfig> = { ...FASES_CONFIG };
  for (const row of rows) {
    const fase = row.fase as Fase;
    if (!next[fase]) continue;
    next[fase] = {
      ...next[fase],
      label: row.label || next[fase].label,
      ecMin: Number(row.ecMin),
      ecMax: Number(row.ecMax),
      phMin: Number(row.phMin),
      phMax: Number(row.phMax),
    };
  }
  return next;
}

function loadReceita(): ReceitaConcentradoAb {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_EC);
    if (!raw) return RECEITA_AB_PADRAO;
    return normalizarReceita(JSON.parse(raw) as ReceitaConcentradoAb);
  } catch {
    return RECEITA_AB_PADRAO;
  }
}

function loadHistoricoReceita(): ReceitaHistoricoEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_EC_HIST);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ReceitaHistoricoEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e.id === "string" && e.receita)
      .map((e) => ({
        ...e,
        receita: normalizarReceita(e.receita),
      }))
      .slice(0, HISTORICO_MAX);
  } catch {
    return [];
  }
}

function persistHistoricoReceita(entries: ReceitaHistoricoEntry[]) {
  localStorage.setItem(STORAGE_KEY_EC_HIST, JSON.stringify(entries.slice(0, HISTORICO_MAX)));
}

function rotuloAcaoHistorico(acao: ReceitaHistoricoAcao): string {
  switch (acao) {
    case "salvar":
      return "Atualização";
    case "restaurar_padrao":
      return "Restaurada ao padrão";
    case "restaurar_historico":
      return "Restaurada do histórico";
  }
}

function formatarQuandoHistorico(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function loadFatorPh(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PH);
    if (!raw) return FATOR_ML_ESTOQUE_POR_L_POR_PH_PADRAO;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : FATOR_ML_ESTOQUE_POR_L_POR_PH_PADRAO;
  } catch {
    return FATOR_ML_ESTOQUE_POR_L_POR_PH_PADRAO;
  }
}

function loadFatorPhAcido(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PH_ACIDO);
    if (!raw) return FATOR_ML_ESTOQUE_ACIDO_POR_L_POR_PH_PADRAO;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : FATOR_ML_ESTOQUE_ACIDO_POR_L_POR_PH_PADRAO;
  } catch {
    return FATOR_ML_ESTOQUE_ACIDO_POR_L_POR_PH_PADRAO;
  }
}

function fmtMl(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return `${formatDecimalForInput(n, 1)} mL`;
}

function fmtG(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1000) return `${formatDecimalForInput(n / 1000, 3)} kg`;
  return `${formatDecimalForInput(n, 2)} g`;
}

export default function CorrecaoEcPage({ publicMode = false }: { publicMode?: boolean }) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { data: fazendaData } = useFazenda();
  const { activeProjetoId, activeProjeto } = useProjeto();
  const [location] = useLocation();
  const projetoIdUrl = useMemo(() => {
    const q = location.includes("?")
      ? location.slice(location.indexOf("?"))
      : window.location.search;
    return projetoIdFromSearch(q);
  }, [location]);

  const projetoIdPersistido = useMemo(
    () => (publicMode ? recallCalculadoraProjetoId() : null),
    // projetoIdUrl: recolhe de novo se o link mudar
    [publicMode, projetoIdUrl],
  );

  /** Página pública: projeto do link, memória local, ou ativo da sessão. */
  const publicProjetoId =
    projetoIdUrl ??
    projetoIdPersistido ??
    (publicMode ? activeProjetoId ?? undefined : undefined);

  const authFaixas = trpc.fasesConfig.list.useQuery(undefined, {
    enabled: Boolean(!publicMode && user && activeProjetoId),
    staleTime: 30_000,
  });

  const publicFaixas = trpc.fasesConfig.publicFaixas.useQuery(
    { projetoId: publicProjetoId ?? undefined },
    {
      enabled: Boolean(publicMode || !user || !activeProjetoId),
      staleTime: publicMode ? 0 : 60_000,
      refetchOnMount: publicMode ? "always" : true,
      refetchOnWindowFocus: publicMode,
    },
  );

  useEffect(() => {
    if (!publicMode) return;
    const resolved =
      projetoIdUrl ?? publicFaixas.data?.projetoId ?? null;
    if (resolved != null) rememberCalculadoraProjetoId(resolved);
  }, [publicMode, projetoIdUrl, publicFaixas.data?.projetoId]);

  useEffect(() => {
    if (!publicMode) return;
    applyCalculadoraPublicManifest(
      publicProjetoId ?? publicFaixas.data?.projetoId ?? null,
    );
  }, [publicMode, publicProjetoId, publicFaixas.data?.projetoId]);

  const [faseAlvo, setFaseAlvo] = useState<Fase | null>(null);
  const [caixaCalcId, setCaixaCalcId] = useState("");
  const [volumeEc, setVolumeEc] = useState("");
  const [ecAtual, setEcAtual] = useState("");
  const [ecAlvo, setEcAlvo] = useState("");
  const [receita, setReceita] = useState<ReceitaConcentradoAb>(() => loadReceita());
  const [receitaSalva, setReceitaSalva] = useState<ReceitaConcentradoAb>(() => loadReceita());
  const [historicoReceita, setHistoricoReceita] = useState<ReceitaHistoricoEntry[]>(() =>
    loadHistoricoReceita(),
  );
  const [notaHistorico, setNotaHistorico] = useState("");
  const [mostrarReceita, setMostrarReceita] = useState(false);

  const [volumePh, setVolumePh] = useState("");
  const [phAtual, setPhAtual] = useState("");
  const [phAlvo, setPhAlvo] = useState("");
  const [fatorPh, setFatorPh] = useState(() => loadFatorPh());
  const [fatorPhAcido, setFatorPhAcido] = useState(() => loadFatorPhAcido());
  const [mostrarFatorPh, setMostrarFatorPh] = useState(false);

  const fasesConfig = useMemo(() => {
    // Pública: só `publicFaixas` — evita sessão logada / loadAll com valores antigos.
    if (publicMode) {
      if (publicFaixas.data?.fases?.length) {
        return mergeFasesFromRows(publicFaixas.data.fases) ?? FASES_CONFIG;
      }
      return FASES_CONFIG;
    }
    const fromAuth = mergeFasesFromRows(authFaixas.data);
    if (fromAuth) return fromAuth;
    if (publicFaixas.data?.fases?.length) {
      return mergeFasesFromRows(publicFaixas.data.fases) ?? FASES_CONFIG;
    }
    return fazendaData.fasesConfig ?? FASES_CONFIG;
  }, [publicMode, authFaixas.data, publicFaixas.data, fazendaData.fasesConfig]);

  const faixaOrigem = useMemo(() => {
    if (publicMode) {
      if (publicFaixas.isLoading) {
        return { texto: "Carregando faixas cadastradas…", cadastrado: false };
      }
      if (publicFaixas.data?.origem === "cadastrado" && publicFaixas.data.projetoNome) {
        return {
          texto: `Faixas cadastradas de «${publicFaixas.data.projetoNome}». Ao escolher a fase, o alvo usa o meio da faixa.`,
          cadastrado: true,
        };
      }
      if (publicFaixas.data?.origem === "cadastrado") {
        return {
          texto: "Faixas cadastradas do projeto. Ao escolher a fase, o alvo usa o meio da faixa.",
          cadastrado: true,
        };
      }
      return {
        texto:
          "Faixas padrão — gere o link em Correção EC/pH (com login) para incluir o projeto, ou mantenha um único projeto ativo.",
        cadastrado: false,
      };
    }
    if (authFaixas.isLoading || publicFaixas.isLoading) {
      return { texto: "Carregando faixas cadastradas…", cadastrado: false };
    }
    if (authFaixas.data && authFaixas.data.length > 0) {
      return {
        texto: activeProjeto?.nome
          ? `Faixas cadastradas do projeto «${activeProjeto.nome}» (Configurações).`
          : "Faixas cadastradas do projeto ativo (Configurações).",
        cadastrado: true,
      };
    }
    if (publicFaixas.data?.origem === "cadastrado" && publicFaixas.data.projetoNome) {
      return {
        texto: `Faixas cadastradas de «${publicFaixas.data.projetoNome}». Ao escolher a fase, o alvo usa o meio da faixa.`,
        cadastrado: true,
      };
    }
    if (publicFaixas.data?.origem === "cadastrado") {
      return {
        texto: "Faixas cadastradas do projeto. Ao escolher a fase, o alvo usa o meio da faixa.",
        cadastrado: true,
      };
    }
    return {
      texto:
        "Nenhuma faixa salva neste projeto ainda — mostrando padrão. Salve em Configurações → Fases.",
      cadastrado: false,
    };
  }, [
    publicMode,
    authFaixas.data,
    authFaixas.isLoading,
    publicFaixas.data,
    publicFaixas.isLoading,
    activeProjeto?.nome,
  ]);


  const configFase: FaseConfig | null = faseAlvo ? fasesConfig[faseAlvo] ?? FASES_CONFIG[faseAlvo] : null;

  const aplicarCaixa = (caixaId: string) => {
    setCaixaCalcId(caixaId);
    const caixa = fazendaData.caixasAgua.find((c) => c.id === caixaId);
    if (!caixa) return;
    const efetivaId = caixaSlugParaQuimica(caixa);
    const efetiva = fazendaData.caixasAgua.find((c) => c.id === efetivaId) ?? caixa;
    aplicarFase(efetiva.fase);
    if (efetiva.volumeLitros != null && efetiva.volumeLitros > 0) {
      const volume = formatDecimalForInput(efetiva.volumeLitros, 0);
      setVolumeEc(volume);
      setVolumePh(volume);
    } else {
      setVolumeEc("");
      setVolumePh("");
    }
    const ultima = ultimaMedicaoPorData(efetiva.medicoes ?? []);
    if (ultima) {
      setEcAtual(formatDecimalForInput(ultima.ec, 2));
      setPhAtual(formatDecimalForInput(ultima.ph, 2));
    }
  };

  const aplicarFase = (fase: Fase, ponto: "min" | "meio" | "max" = "meio") => {
    const cfg = fasesConfig[fase] ?? FASES_CONFIG[fase];
    setFaseAlvo(fase);
    const ec =
      ponto === "min" ? cfg.ecMin : ponto === "max" ? cfg.ecMax : meioFaixa(cfg.ecMin, cfg.ecMax);
    const ph =
      ponto === "min" ? cfg.phMin : ponto === "max" ? cfg.phMax : meioFaixa(cfg.phMin, cfg.phMax);
    setEcAlvo(formatDecimalForInput(ec, 2));
    setPhAlvo(formatDecimalForInput(ph, 2));
  };

  useEffect(() => {
    if (publicMode) return;
    const params = new URLSearchParams(window.location.search);
    const fase = params.get("fase");
    const caixaId = params.get("caixa");
    if (fase === "mudas" || fase === "vegetativa" || fase === "maturacao") {
      aplicarFase(fase);
    }
    if (!caixaId) return;
    setCaixaCalcId(caixaId);
    const caixa = fazendaData.caixasAgua.find((c) => c.id === caixaId);
    if (!caixa) return;
    const efetivaId = caixaSlugParaQuimica(caixa);
    const efetiva = fazendaData.caixasAgua.find((c) => c.id === efetivaId) ?? caixa;
    if (fase !== "mudas" && fase !== "vegetativa" && fase !== "maturacao") {
      aplicarFase(efetiva.fase);
    }
    if (efetiva.volumeLitros != null && efetiva.volumeLitros > 0) {
      const volume = formatDecimalForInput(efetiva.volumeLitros, 0);
      setVolumeEc(volume);
      setVolumePh(volume);
    }
    const ultima = ultimaMedicaoPorData(efetiva.medicoes ?? []);
    if (ultima) {
      setEcAtual(formatDecimalForInput(ultima.ec, 2));
      setPhAtual(formatDecimalForInput(ultima.ph, 2));
    }
  }, [publicMode, fazendaData.caixasAgua]);

  const resultadoEc = useMemo(() => {
    const v = parseOptDecimal(volumeEc);
    const a = parseOptDecimal(ecAtual);
    const t = parseOptDecimal(ecAlvo);
    if (v == null || a == null || t == null) return null;
    return calcularCorrecaoEc({
      volumeCaixaL: v,
      ecAtual: a,
      ecAlvo: t,
      receita,
    });
  }, [volumeEc, ecAtual, ecAlvo, receita]);

  const resultadoPh = useMemo(() => {
    const v = parseOptDecimal(volumePh);
    const a = parseOptDecimal(phAtual);
    const t = parseOptDecimal(phAlvo);
    if (v == null || a == null || t == null) return null;
    return calcularCorrecaoPh({
      volumeCaixaL: v,
      phAtual: a,
      phAlvo: t,
      fatorKoh: fatorPh,
      fatorAcido: fatorPhAcido,
    });
  }, [volumePh, phAtual, phAlvo, fatorPh, fatorPhAcido]);

  const registrarHistorico = (
    acao: ReceitaHistoricoAcao,
    anterior: ReceitaConcentradoAb,
    nova: ReceitaConcentradoAb,
    nota?: string,
  ) => {
    const entry: ReceitaHistoricoEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      em: new Date().toISOString(),
      acao,
      receita: nova,
      resumo: resumoMudancaReceita(anterior, nova),
      autor: user?.name ?? user?.email ?? null,
      nota: nota?.trim() || null,
    };
    setHistoricoReceita((prev) => {
      const next = [entry, ...prev].slice(0, HISTORICO_MAX);
      persistHistoricoReceita(next);
      return next;
    });
  };

  const salvarReceita = () => {
    if (receitaIgual(receita, receitaSalva)) {
      toast.message("Nenhuma alteração nos concentrados para salvar");
      return;
    }
    localStorage.setItem(STORAGE_KEY_EC, JSON.stringify(receita));
    registrarHistorico("salvar", receitaSalva, receita, notaHistorico);
    setReceitaSalva(receita);
    setNotaHistorico("");
    toast.success("Receita dos concentrados salva — histórico atualizado");
  };

  const restaurarReceita = () => {
    if (receitaIgual(receitaSalva, RECEITA_AB_PADRAO) && receitaIgual(receita, RECEITA_AB_PADRAO)) {
      toast.message("A receita já está no padrão");
      return;
    }
    const anterior = receitaSalva;
    setReceita(RECEITA_AB_PADRAO);
    localStorage.removeItem(STORAGE_KEY_EC);
    registrarHistorico("restaurar_padrao", anterior, RECEITA_AB_PADRAO, notaHistorico);
    setReceitaSalva(RECEITA_AB_PADRAO);
    setNotaHistorico("");
    toast.success("Receita restaurada ao padrão — registrado no histórico");
  };

  const restaurarDoHistorico = (entry: ReceitaHistoricoEntry) => {
    const nova = normalizarReceita(entry.receita);
    if (receitaIgual(nova, receitaSalva)) {
      setReceita(nova);
      toast.message("Essa versão já é a receita atual");
      return;
    }
    const anterior = receitaSalva;
    setReceita(nova);
    localStorage.setItem(STORAGE_KEY_EC, JSON.stringify(nova));
    registrarHistorico(
      "restaurar_historico",
      anterior,
      nova,
      `Versão de ${formatarQuandoHistorico(entry.em)}`,
    );
    setReceitaSalva(nova);
    toast.success("Receita restaurada do histórico");
  };

  const salvarFatorPh = () => {
    localStorage.setItem(STORAGE_KEY_PH, String(fatorPh));
    toast.success("Fator de hidróxido de potássio salvo neste navegador");
  };

  const restaurarFatorPh = () => {
    setFatorPh(FATOR_ML_ESTOQUE_POR_L_POR_PH_PADRAO);
    localStorage.removeItem(STORAGE_KEY_PH);
    toast.success("Fator de hidróxido de potássio restaurado ao padrão");
  };

  const salvarFatorPhAcido = () => {
    localStorage.setItem(STORAGE_KEY_PH_ACIDO, String(fatorPhAcido));
    toast.success("Fator ácido (baixar pH) salvo neste navegador");
  };

  const restaurarFatorPhAcido = () => {
    setFatorPhAcido(FATOR_ML_ESTOQUE_ACIDO_POR_L_POR_PH_PADRAO);
    localStorage.removeItem(STORAGE_KEY_PH_ACIDO);
    toast.success("Fator ácido restaurado ao padrão");
  };

  const copiarLinkPublico = async () => {
    const projetoId =
      activeProjetoId ?? publicFaixas.data?.projetoId ?? projetoIdUrl ?? null;
    const qs = projetoId != null ? `?projeto=${projetoId}` : "";
    const url = `${window.location.origin}${CALCULADORA_PUBLIC_PATH}${qs}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link público copiado");
    } catch {
      toast.message(url);
    }
  };

  const updateSal = (galao: "A" | "B", id: string, massaKg: number) => {
    setReceita((prev) => ({
      ...prev,
      [galao === "A" ? "galaoA" : "galaoB"]: (galao === "A" ? prev.galaoA : prev.galaoB).map((s) =>
        s.id === id ? { ...s, massaKg } : s,
      ),
    }));
  };

  return (
    <div className="min-h-screen bg-background">
      {publicMode ? (
        <header className="border-b border-border/60 bg-card/80">
          <div className="container py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Beaker className="w-5 h-5 text-cyan-600 shrink-0" />
              <div className="min-w-0">
                <p className="font-display font-bold text-sm truncate">Fazendas Up</p>
                <p className="text-[11px] text-muted-foreground">Calculadora pública · EC / pH</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={copiarLinkPublico}>
                <Copy className="w-3.5 h-3.5" />
                Copiar link
              </Button>
              <Button type="button" variant="ghost" size="sm" asChild>
                <Link href="/login">Entrar no sistema</Link>
              </Button>
            </div>
          </div>
        </header>
      ) : (
        <Header />
      )}
      <main className="container py-6 max-w-3xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold flex items-center gap-2">
              <Beaker className="w-6 h-6 text-cyan-600" />
              Correção EC / pH
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {publicMode
                ? "Ferramenta aberta — sem login. Escolha EC, pH ou o preparo das soluções A e B."
                : "Ferramenta liberada para operadores. Escolha EC, pH ou o preparo das soluções A e B."}
            </p>
            <p className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
              Simulação: o cálculo aparece na tela e não grava medição nem aplicação.
            </p>
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
              <Link href={hrefBpf("tr-fit1")} className="font-medium text-primary hover:underline">
                FIT-TR-002 Correção EC
              </Link>
              <Link href={hrefBpf("tr-fit2")} className="font-medium text-primary hover:underline">
                FIT-TR-003 Correção pH
              </Link>
              <Link href={hrefBpf("tr-fit3")} className="font-medium text-primary hover:underline">
                FIT-TR-004 H₂O₂
              </Link>
            </p>
          </div>
          {!publicMode && isAdmin ? (
            <Button type="button" variant="outline" size="sm" className="gap-1.5 shrink-0" onClick={copiarLinkPublico}>
              <Link2 className="w-3.5 h-3.5" />
              Link público
            </Button>
          ) : null}
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Fase (faixa alvo cadastrada)</CardTitle>
            <CardDescription>{faixaOrigem.texto}</CardDescription>
          </CardHeader>
          {!publicMode && fazendaData.caixasAgua.length > 0 ? (
            <CardContent className="pb-0">
              <Label className="text-xs">Caixa</Label>
              <select
                className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={caixaCalcId}
                onChange={(e) => aplicarCaixa(e.target.value)}
              >
                <option value="">Escolha a caixa para preencher a meta</option>
                {fazendaData.caixasAgua.map((caixa) => (
                  <option key={caixa.id} value={caixa.id}>{caixa.nome}</option>
                ))}
              </select>
              {caixaCalcId && !volumeEc ? (
                <p className="mt-2 text-sm font-medium text-amber-800">
                  Esta caixa está sem volume cadastrado. Informe o volume em litros antes de calcular a dose.
                </p>
              ) : null}
            </CardContent>
          ) : null}
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {FASES_ORDEM.map((fase) => {
                const cfg = fasesConfig[fase] ?? FASES_CONFIG[fase];
                const selected = faseAlvo === fase;
                return (
                  <button
                    key={fase}
                    type="button"
                    onClick={() => aplicarFase(fase)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? "border-cyan-500/50 bg-cyan-500/10 ring-1 ring-cyan-500/30"
                        : "border-border bg-card hover:bg-muted/40"
                    }`}
                  >
                    <p className="text-sm font-semibold">{cfg.label}</p>
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 rounded-md bg-emerald-500/10 px-2 py-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-200">
                          EC
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-emerald-950 dark:text-emerald-50">
                          {fmtFaixa(cfg.ecMin, cfg.ecMax)}
                          <span className="ml-1 text-[10px] font-normal text-emerald-800/80 dark:text-emerald-200/80">
                            mS/cm
                          </span>
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 rounded-md bg-violet-500/10 px-2 py-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-violet-800 dark:text-violet-200">
                          pH
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-violet-950 dark:text-violet-50">
                          {fmtFaixa(cfg.phMin, cfg.phMax)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {configFase && faseAlvo ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">Preencher alvo com:</span>
                <Button type="button" variant="outline" size="sm" className="h-7 px-2" onClick={() => aplicarFase(faseAlvo, "min")}>
                  Mínimo
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-7 px-2" onClick={() => aplicarFase(faseAlvo, "meio")}>
                  Meio
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-7 px-2" onClick={() => aplicarFase(faseAlvo, "max")}>
                  Máximo
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Tabs defaultValue="ec" className="space-y-4">
          <TabsList className="grid w-full grid-cols-1 sm:grid-cols-3 h-auto">
            <TabsTrigger value="ec" className="gap-1.5 text-xs sm:text-sm">
              <Droplets className="w-3.5 h-3.5" /> Correção EC
            </TabsTrigger>
            <TabsTrigger value="ph" className="gap-1.5 text-xs sm:text-sm">
              <FlaskConical className="w-3.5 h-3.5" /> Correção pH
            </TabsTrigger>
            <TabsTrigger value="solucoes" className="gap-1.5 text-xs sm:text-sm">
              <Beaker className="w-3.5 h-3.5" /> Soluções A e B
            </TabsTrigger>
          </TabsList>

          <TabsContent value="ec" className="space-y-4 mt-0">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Dados da caixa</CardTitle>
                <CardDescription>
                  Informe volume, EC atual e alvo. A dose de A e B é 1:1. Use vírgula ou ponto (ex.: 1,35).
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">Volume da caixa (L)</Label>
                  <Input
                    inputMode="decimal"
                    placeholder="Ex: 500"
                    value={volumeEc}
                    onChange={(e) => setVolumeEc(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">EC atual (mS/cm)</Label>
                  <Input
                    inputMode="decimal"
                    placeholder="Ex: 1,20"
                    value={ecAtual}
                    onChange={(e) => setEcAtual(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">EC alvo (mS/cm)</Label>
                  <Input
                    inputMode="decimal"
                    placeholder={configFase ? fmtFaixa(configFase.ecMin, configFase.ecMax) : "Ex: 1,50"}
                    value={ecAlvo}
                    onChange={(e) => setEcAlvo(e.target.value)}
                  />
                  {configFase ? (
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      Faixa {configFase.label}: {fmtFaixa(configFase.ecMin, configFase.ecMax)} mS/cm
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">Escolha a fase acima para ver a faixa cadastrada.</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {!parseOptDecimal(volumeEc) && (ecAtual || ecAlvo) ? (
              <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950">
                Sem volume da caixa a dose não é calculada. Informe os litros.
              </p>
            ) : null}
            {resultadoEc ? (
              <Card className="border-cyan-500/30 bg-cyan-500/[0.04]">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Droplets className="w-4 h-4 text-cyan-600" />
                    Dose recomendada
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Volume usado: {volumeEc || "—"} L. Aplique o galão A, misture, depois o galão B. Não misture A e B concentrados.
                  </p>
                  <CardDescription>
                    ΔEC {formatDecimalForInput(resultadoEc.deltaEc, 2)} mS/cm · potência ≈{" "}
                    {formatDecimalForInput(resultadoEc.potenciaMlPorL, 3)} mS por mL/L de cada concentrado
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {resultadoEc.aviso ? (
                    <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-50">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <p>{resultadoEc.aviso}</p>
                    </div>
                  ) : null}

                  {resultadoEc.diluirComAguaL != null ? (
                    <div className="rounded-xl border bg-card p-4 text-center">
                      <p className="text-xs text-muted-foreground uppercase tracking-wide">
                        Água limpa a adicionar
                      </p>
                      <p className="font-display text-3xl font-bold tabular-nums mt-1">
                        {formatDecimalForInput(resultadoEc.diluirComAguaL, 1)} L
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
                        <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">Galão A</p>
                        <p className="font-display text-3xl font-bold tabular-nums mt-1 text-emerald-900 dark:text-emerald-100">
                          {fmtMl(resultadoEc.mlA)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-center">
                        <p className="text-xs font-semibold text-sky-800 dark:text-sky-200">Galão B</p>
                        <p className="font-display text-3xl font-bold tabular-nums mt-1 text-sky-900 dark:text-sky-100">
                          {fmtMl(resultadoEc.mlB)}
                        </p>
                      </div>
                    </div>
                  )}

                  {resultadoEc.sais.length > 0 ? (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">
                        Equivalente em sais (já dissolvidos nos concentrados)
                      </p>
                      <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full text-sm">
                          <thead className="bg-muted/40 text-xs">
                            <tr>
                              <th className="text-left p-2">Galão</th>
                              <th className="text-left p-2">Sal</th>
                              <th className="text-right p-2">Massa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {resultadoEc.sais.map((s) => (
                              <tr key={`${s.galao}-${s.id}`}>
                                <td className="p-2 font-medium">{s.galao}</td>
                                <td className="p-2 text-muted-foreground">{s.nome}</td>
                                <td className="p-2 text-right tabular-nums">{fmtG(s.gramas)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}

                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Adicione A e B em volumes iguais, misture bem e meça o EC de novo após estabilizar. A dose usa o
                    EC de cada sal desta receita, ajustado pela leitura em que o alvo 1,30 chegou a 0,90.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  Preencha volume, EC atual e EC alvo para ver a dose.
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Concentrados A / B</CardTitle>
                  <CardDescription>
                    Estoque padrão: 2×{receita.volumeGalaoL} L · A{" "}
                    {formatDecimalForInput(
                      resultadoEc?.concA_gL ?? concentracaoGalaoGL(receita.galaoA, receita.volumeGalaoL),
                      1,
                    )}{" "}
                    g/L · B{" "}
                    {formatDecimalForInput(
                      resultadoEc?.concB_gL ?? concentracaoGalaoGL(receita.galaoB, receita.volumeGalaoL),
                      1,
                    )}{" "}
                    g/L
                  </CardDescription>
                </div>
                {isAdmin ? (
                <Button variant="outline" size="sm" onClick={() => setMostrarReceita((v) => !v)}>
                  {mostrarReceita ? "Ocultar receita" : "Editar receita"}
                </Button>
                ) : null}
              </CardHeader>
              {isAdmin && mostrarReceita ? (
                <CardContent className="space-y-4">
                  <div className="max-w-xs space-y-1">
                    <Label className="text-xs">Volume de cada galão (L)</Label>
                    <Input
                      inputMode="decimal"
                      value={String(receita.volumeGalaoL)}
                      onChange={(e) => {
                        const n = parseOptDecimal(e.target.value);
                        if (n != null && n > 0) setReceita((r) => ({ ...r, volumeGalaoL: n }));
                      }}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Calcinit entra com 1,2 mS por g/L e o MKP com cerca de 0,8. O conjunto foi ajustado para a
                      leitura das caixas: a conta anterior pedia 1,30 e o EC ficou em 0,90.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Galão A</p>
                      {receita.galaoA.map((s) => (
                        <div key={s.id} className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{s.nome} (kg)</Label>
                          <Input
                            inputMode="decimal"
                            value={formatDecimalForInput(s.massaKg, 3)}
                            onChange={(e) => {
                              const n = parseOptDecimal(e.target.value);
                              if (n != null && n >= 0) updateSal("A", s.id, n);
                            }}
                          />
                        </div>
                      ))}
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-sky-700 dark:text-sky-300">Galão B</p>
                      {receita.galaoB.map((s) => (
                        <div key={s.id} className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{s.nome} (kg)</Label>
                          <Input
                            inputMode="decimal"
                            value={formatDecimalForInput(s.massaKg, 3)}
                            onChange={(e) => {
                              const n = parseOptDecimal(e.target.value);
                              if (n != null && n >= 0) updateSal("B", s.id, n);
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1 max-w-lg">
                    <Label className="text-xs">Nota (opcional, fica no histórico)</Label>
                    <Input
                      value={notaHistorico}
                      onChange={(e) => setNotaHistorico(e.target.value)}
                      placeholder="Ex.: nova remessa de MKP, ajuste após leitura das caixas"
                      className="h-9 text-sm"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={salvarReceita}>
                      Salvar receita
                    </Button>
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={restaurarReceita}>
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restaurar padrão
                    </Button>
                  </div>

                </CardContent>
              ) : null}
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <History className="w-4 h-4 text-muted-foreground" />
                  Histórico dos concentrados
                </CardTitle>
                <CardDescription>
                  Cada salvamento ou restauração fica registrado com o que mudou (neste navegador).
                </CardDescription>
              </CardHeader>
              <CardContent>
                {historicoReceita.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {isAdmin
                      ? "Ainda não há registros. Abra “Editar receita”, altere as massas e salve para começar o histórico."
                      : "Ainda não há alterações de receita registradas."}
                  </p>
                ) : (
                  <ul className="space-y-2 max-h-72 overflow-y-auto">
                    {historicoReceita.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-md border bg-muted/20 px-2.5 py-2 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-medium">
                            {rotuloAcaoHistorico(entry.acao)} · {formatarQuandoHistorico(entry.em)}
                          </span>
                          {isAdmin ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => {
                              setMostrarReceita(true);
                              restaurarDoHistorico(entry);
                            }}
                          >
                            Usar esta versão
                          </Button>
                          ) : null}
                        </div>
                        <p className="text-muted-foreground leading-snug">{entry.resumo}</p>
                        {entry.autor ? (
                          <p className="text-[11px] text-muted-foreground">Por {entry.autor}</p>
                        ) : null}
                        {entry.nota ? (
                          <p className="text-[11px] italic text-foreground/80">“{entry.nota}”</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="ph" className="space-y-4 mt-0">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Dados da caixa</CardTitle>
                <CardDescription>
                  Subir pH: <strong>{KOH_PRODUTO_NOME}</strong> (estoque {KOH_ESTOQUE_MASSA_G} g /{" "}
                  {KOH_ESTOQUE_VOLUME_L} L). Baixar pH: <strong>{H3PO4_PRODUTO_NOME}</strong> (estoque{" "}
                  {H3PO4_ESTOQUE_ML_PRODUTO} mL / {H3PO4_ESTOQUE_VOLUME_L} L). A calculadora escolhe o produto
                  pelo ΔpH e indica os <strong>mL do estoque</strong> na caixa.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">Volume da caixa (L)</Label>
                  <Input
                    inputMode="decimal"
                    placeholder="Ex: 500"
                    value={volumePh}
                    onChange={(e) => setVolumePh(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {VOLUMES_CAIXA_PH_L.map((vol) => (
                      <Button
                        key={vol}
                        type="button"
                        size="sm"
                        variant={volumePh === String(vol) ? "default" : "outline"}
                        className="h-7 px-2.5 text-xs"
                        onClick={() => setVolumePh(String(vol))}
                      >
                        {vol} L
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">pH atual</Label>
                  <Input
                    inputMode="decimal"
                    placeholder="Ex: 5,50"
                    value={phAtual}
                    onChange={(e) => setPhAtual(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">pH alvo</Label>
                  <Input
                    inputMode="decimal"
                    placeholder={configFase ? fmtFaixa(configFase.phMin, configFase.phMax) : "Ex: 6,00"}
                    value={phAlvo}
                    onChange={(e) => setPhAlvo(e.target.value)}
                  />
                  {configFase ? (
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      Faixa {configFase.label}: {fmtFaixa(configFase.phMin, configFase.phMax)}
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">Escolha a fase acima para ver a faixa cadastrada.</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {!parseOptDecimal(volumePh) && (phAtual || phAlvo) ? (
              <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950">
                Sem volume da caixa a dose de pH não é calculada. Informe os litros.
              </p>
            ) : null}
            {resultadoPh ? (
              resultadoPh.direcao === "subir" && resultadoPh.koh && resultadoPh.koh.mlEstoque > 0 ? (
                <Card className="border-violet-500/30 bg-violet-500/[0.04]">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-violet-600" />
                      Subir pH — dose hidróxido de potássio
                    </CardTitle>
                    <CardDescription>
                      ΔpH {formatDecimalForInput(resultadoPh.koh.deltaPh, 2)} · fator{" "}
                      {formatDecimalForInput(fatorPh, 3)} mL estoque / L / unidade de pH ·{" "}
                      {KOH_PRODUTO_NOME}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {resultadoPh.aviso ? (
                      <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-50">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>{resultadoPh.aviso}</p>
                      </div>
                    ) : null}

                    <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 text-center">
                      <p className="text-xs font-semibold text-violet-800 dark:text-violet-200">
                        Solução estoque de hidróxido de potássio a adicionar na caixa
                      </p>
                      <p className="font-display text-4xl font-bold tabular-nums mt-1 text-violet-900 dark:text-violet-100">
                        {fmtMl(resultadoPh.koh.mlEstoque)}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-1">
                        ≈ {fmtG(resultadoPh.koh.produtoGramas)} de produto (
                        {fmtG(resultadoPh.koh.kohPuroGramas)} puro a{" "}
                        {Math.round(resultadoPh.koh.teor * 100)}%) · estoque {KOH_ESTOQUE_G_PRODUTO_POR_L}{" "}
                        g/L
                        {resultadoPh.koh.dosesPorLitroEstoque != null
                          ? ` · ~${formatDecimalForInput(resultadoPh.koh.dosesPorLitroEstoque, 0)} doses desse tamanho por litro de estoque`
                          : ""}
                      </p>
                    </div>

                    <div className="rounded-lg border bg-card p-3 text-sm space-y-2">
                      <p className="font-semibold flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-600" />
                        Como preparar e aplicar
                      </p>
                      <ol className="list-decimal pl-4 space-y-1 text-muted-foreground text-xs sm:text-sm">
                        <li>
                          Prepare o estoque (se ainda não tiver): dissolva{" "}
                          <strong className="text-foreground">{KOH_ESTOQUE_MASSA_G} g</strong> de{" "}
                          {KOH_PRODUTO_NOME} (teor mín. {Math.round(KOH_TEOR_MIN * 100)}%, embalagem{" "}
                          {KOH_PA_EMBALAGEM_G} g) em{" "}
                          <strong className="text-foreground">{KOH_ESTOQUE_VOLUME_L} L</strong> de água fria —
                          água primeiro, produto depois, com EPI.
                        </li>
                        <li>
                          Com seringa ou proveta, meça{" "}
                          <strong className="text-foreground">{fmtMl(resultadoPh.koh.mlEstoque)}</strong>{" "}
                          dessa solução estoque.
                        </li>
                        <li>
                          Adicione na caixa, misture bem e meça o pH após estabilizar. Se precisar, corrija de
                          novo em pequenas doses.
                        </li>
                      </ol>
                    </div>

                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Se na prática você usa bem menos ou mais mL, ajuste o fator do hidróxido de potássio
                      abaixo até bater com o histórico de correção.
                    </p>
                  </CardContent>
                </Card>
              ) : resultadoPh.direcao === "baixar" &&
                resultadoPh.acido &&
                resultadoPh.acido.mlEstoque > 0 ? (
                <Card className="border-amber-500/30 bg-amber-500/[0.04]">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-amber-700" />
                      Baixar pH — dose {H3PO4_PRODUTO_NOME}
                    </CardTitle>
                    <CardDescription>
                      Queda {formatDecimalForInput(resultadoPh.acido.quedaPh, 2)} · fator{" "}
                      {formatDecimalForInput(fatorPhAcido, 3)} mL estoque / L / unidade de pH · caixa{" "}
                      {volumePh} L
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {resultadoPh.aviso ? (
                      <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-50">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>{resultadoPh.aviso}</p>
                      </div>
                    ) : null}

                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-center">
                      <p className="text-xs font-semibold text-amber-900 dark:text-amber-100">
                        Solução estoque de ácido a adicionar na caixa
                      </p>
                      <p className="font-display text-4xl font-bold tabular-nums mt-1 text-amber-950 dark:text-amber-50">
                        {fmtMl(resultadoPh.acido.mlEstoque)}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-1">
                        ≈ {fmtMl(resultadoPh.acido.mlConcentrado)} de concentrado 85% (
                        {fmtG(resultadoPh.acido.produtoGramas)}) · estoque {H3PO4_ESTOQUE_ML_PRODUTO} mL /{" "}
                        {H3PO4_ESTOQUE_VOLUME_L} L · teor {Math.round(H3PO4_TEOR * 100)}%
                        {resultadoPh.acido.dosesPorLitroEstoque != null
                          ? ` · ~${formatDecimalForInput(resultadoPh.acido.dosesPorLitroEstoque, 0)} doses desse tamanho por litro de estoque`
                          : ""}
                      </p>
                    </div>

                    <div className="rounded-lg border bg-card p-3 text-sm space-y-2">
                      <p className="font-semibold flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-600" />
                        Como preparar e aplicar
                      </p>
                      <ol className="list-decimal pl-4 space-y-1 text-muted-foreground text-xs sm:text-sm">
                        <li>
                          Prepare o estoque (se ainda não tiver): em{" "}
                          <strong className="text-foreground">{H3PO4_ESTOQUE_VOLUME_L} L</strong> de água,
                          adicione aos poucos{" "}
                          <strong className="text-foreground">{H3PO4_ESTOQUE_ML_PRODUTO} mL</strong> de{" "}
                          {H3PO4_PRODUTO_NOME} — <em>sempre ácido na água</em>, nunca o contrário, com EPI.
                        </li>
                        <li>
                          Com seringa ou proveta, meça{" "}
                          <strong className="text-foreground">{fmtMl(resultadoPh.acido.mlEstoque)}</strong>{" "}
                          dessa solução estoque.
                        </li>
                        <li>
                          Adicione na caixa ({volumePh || "—"} L), misture bem e meça o pH após estabilizar.
                          Corrija de novo em pequenas doses se necessário.
                        </li>
                      </ol>
                    </div>

                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Se na prática a queda for maior ou menor, ajuste o fator do ácido abaixo até bater com o
                      histórico (caixas 310, 500 e 3000 L usam o mesmo fator por litro).
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="py-6 space-y-3">
                    {resultadoPh.aviso ? (
                      <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-50">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>{resultadoPh.aviso}</p>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground text-center">
                        Nenhuma dose necessária com os valores informados.
                      </p>
                    )}
                  </CardContent>
                </Card>
              )
            ) : (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  Preencha volume (310, 500 ou 3000 L), pH atual e pH alvo. Se o alvo for maior → hidróxido de
                  potássio; se for menor → ácido fosfórico.
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Calibração dos fatores</CardTitle>
                  <CardDescription>
                    Hidróxido de potássio:{" "}
                    {formatDecimalForInput(FATOR_ML_ESTOQUE_POR_L_POR_PH_PADRAO, 3)} mL estoque / L / pH ·
                    Ácido: {formatDecimalForInput(FATOR_ML_ESTOQUE_ACIDO_POR_L_POR_PH_PADRAO, 3)} mL estoque / L
                    / pH
                  </CardDescription>
                </div>
                {isAdmin ? (
                <Button variant="outline" size="sm" onClick={() => setMostrarFatorPh((v) => !v)}>
                  {mostrarFatorPh ? "Ocultar" : "Ajustar fatores"}
                </Button>
                ) : null}
              </CardHeader>
              {isAdmin && mostrarFatorPh ? (
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2 rounded-lg border p-3">
                      <p className="text-xs font-semibold">Subir pH — hidróxido de potássio</p>
                      <div className="space-y-1">
                        <Label className="text-xs">mL estoque / L caixa / unidade de pH</Label>
                        <Input
                          inputMode="decimal"
                          value={formatDecimalForInput(fatorPh, 3)}
                          onChange={(e) => {
                            const n = parseOptDecimal(e.target.value);
                            if (n != null && n > 0) setFatorPh(n);
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={salvarFatorPh}>
                          Salvar fator
                        </Button>
                        <Button size="sm" variant="outline" className="gap-1.5" onClick={restaurarFatorPh}>
                          <RotateCcw className="w-3.5 h-3.5" />
                          Padrão
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-2 rounded-lg border p-3">
                      <p className="text-xs font-semibold">Baixar pH — {H3PO4_PRODUTO_NOME}</p>
                      <div className="space-y-1">
                        <Label className="text-xs">mL estoque / L caixa / unidade de pH</Label>
                        <Input
                          inputMode="decimal"
                          value={formatDecimalForInput(fatorPhAcido, 3)}
                          onChange={(e) => {
                            const n = parseOptDecimal(e.target.value);
                            if (n != null && n > 0) setFatorPhAcido(n);
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={salvarFatorPhAcido}>
                          Salvar ácido
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          onClick={restaurarFatorPhAcido}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Padrão
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              ) : null}
            </Card>
          </TabsContent>

          <TabsContent value="solucoes" className="space-y-4 mt-0">
            <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-50">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                Prepare A e B em caixas separadas. Nunca misture os dois concentrados no mesmo recipiente: o cálcio do B
                precipita com o fosfato e o sulfato do A.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {SOLUCOES_CONCENTRADAS.map((caixa) => {
                const sais = caixa.id === "A" ? receita.galaoA : receita.galaoB;
                const volumeTxt = formatDecimalForInput(receita.volumeGalaoL, 0);
                return (
                  <Card key={caixa.id} className={caixa.tom}>
                    <CardHeader className="pb-2">
                      <CardTitle className={`text-base ${caixa.tituloClasse}`}>{caixa.titulo}</CardTitle>
                      <CardDescription>Complete {volumeTxt} L</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <ul className="space-y-1.5 text-sm">
                        {sais.map((item) => (
                          <li key={item.id} className="flex items-baseline justify-between gap-3">
                            <span>{item.nome}</span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(
                                Math.round(item.massaKg * 1000),
                              )}{" "}
                              g
                            </span>
                          </li>
                        ))}
                      </ul>
                      <ol className="list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
                        {caixa.passos.map((passo) => (
                          <li key={passo}>
                            {passo.replace(/\b50 L\b/g, `${volumeTxt} L`)}
                          </li>
                        ))}
                      </ol>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {isAdmin
                ? "Quantidades da receita atual (aba Correção EC → Editar receita). Na caixa de cultivo, A e B entram separados e em volumes iguais."
                : "Quantidades da receita atual. Na caixa de cultivo, A e B entram separados e em volumes iguais."}
            </p>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
