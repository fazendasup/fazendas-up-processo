// ============================================================
// TorreDetail v4 — Migrado para tRPC mutations
// ============================================================

import { useParams, Link } from 'wouter';
import Header from '@/components/Header';
import { useFazenda } from '@/contexts/FazendaContext';
import { useProjeto } from '@/contexts/ProjetoContext';
import {
  faseTorreMicroverdesIluminacao,
  labelFaseTorreMicroverdes,
  labelPosicaoProducao,
  nomeTorreExibicaoMicroverdes,
  termoUnidadeProducao,
} from '@/lib/microverdesPhases';
import { FASES_CONFIG, gerarPerfisIniciais, gerarFurosIniciais } from '@/lib/types';
import { estruturaFaseParaProjeto } from '@shared/types';
import { CELULAS_PADRAO_BANDEJA_MUDAS, torreEhMudasBandeja } from '@shared/mudasBandejas';
import { caixaSlugParaQuimica } from '@shared/maturacaoCaixaPrincipal';
import { erroMedicao, idadeMedicaoTexto } from '@shared/medicaoValidacao';
import type { MedicaoCaixa, AplicacaoCaixa, AplicacaoAndar, FuroStatus, RegistroTransplantio, PerfilData } from '@/lib/types';
import {
  diasDecorridos, diasRestantes, dataPrevista, labelPrevisao,
  cicloPrazoOptsFromFazenda,
  formatarData, formatarDataHora, ecForaRange, phForaRange, ultimaMedicaoPorData,
  gerarId, contarPlantasAndar, contarColhidasAndar, capacidadeAndar,
  andarPrecisaLavagem, variedadePrincipalAndar, andaresDaTorreDeclarados,
  TIPOS_APLICACAO_CAIXA, TIPOS_APLICACAO_ANDAR,
  cultivoBandejaEfetivo,
  resolverDataPlantioCampo,
  valorCampoDataPlantio,
  type ModoDataPlantio,
} from '@/lib/utils-farm';
import type { CultivoBandejaStatus } from '@/lib/utils-farm';
import { PlantioModoDataSelector, labelCampoDataPlantio } from '@/components/PlantioModoDataSelector';
import { useFazendaMutations } from '@/hooks/useFazendaMutations';
import { useRole } from '@/hooks/useRole';
import { wrapReadOnlyMutation } from '@/lib/readOnlyMutation';
import { VISITOR_READONLY_MSG } from '@shared/const';
import { confirmarContextoGravacao, confirmarExclusaoForte } from '@/lib/confirmarProducao';
import { hrefBpf } from '@shared/bpfDocumento';
import { useDbIdResolver } from '@/hooks/useDbIdResolver';
import PerfilFurosGrid from '@/components/PerfilFurosGrid';
import { TransplantioVisualPanel } from '@/components/TransplantioVisualPanel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  ArrowLeft, Droplets, AlertTriangle, Clock, Leaf,
  Trash2, Sprout, Scissors, Droplet, CheckCircle2, Wrench, ArrowRightLeft,
  HelpCircle, Undo2, Copy, CheckSquare, Square, Info, Eye, Pencil,
} from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

function datetimeLocalValue(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function TorreDetail() {
  const { id } = useParams<{ id: string }>();
  const { data } = useFazenda();
  const { activeProjeto } = useProjeto();
  const torreCultivoMv = data.torres.find((t) => t.id === id)?.cultivo === 'microverdes';
  const isMicroverdes = activeProjeto?.tipo === 'microverdes' || torreCultivoMv;
  const projetoTipo = data.projetoTipo ?? activeProjeto?.tipo ?? null;
  const unidOperacao = termoUnidadeProducao(isMicroverdes ? 'microverdes' : projetoTipo);
  const { isVisitante, isOperador, isAdmin, loading: roleLoading } = useRole();
  const podeCorrigirMedicao = !roleLoading && !isVisitante && (isOperador || isAdmin);
  const mutations = useFazendaMutations();
  const isReadOnly = roleLoading || isVisitante || mutations.isReadOnly;
  const resolver = useDbIdResolver();
  const [selectedAndar, setSelectedAndar] = useState<string | null>(null);
  const acaoQuery = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("acao") : null;
  const [abaCaixa, setAbaCaixa] = useState(acaoQuery === "aplicar" ? "aplicar" : "medir");
  const [tipoCaixa, setTipoCaixa] = useState<string>('');
  const [tipoAndar, setTipoAndar] = useState<string>('');
  const [modoFuros, setModoFuros] = useState<'visualizacao' | 'transplantio' | 'colheita'>('visualizacao');
  const [showTransplantioSmart, setShowTransplantioSmart] = useState(false);
  const [showColheita, setShowColheita] = useState(false);
  const [editMedicao, setEditMedicao] = useState<MedicaoCaixa | null>(null);
  const [editMedicaoEc, setEditMedicaoEc] = useState('');
  const [editMedicaoPh, setEditMedicaoPh] = useState('');
  const [editMedicaoTemp, setEditMedicaoTemp] = useState('');
  const [editMedicaoDataHora, setEditMedicaoDataHora] = useState('');
  const [editMedicaoMotivo, setEditMedicaoMotivo] = useState('');
  const [perfilHistoricoIndex, setPerfilHistoricoIndex] = useState<number | null>(null);
  const [colheitaPeso, setColheitaPeso] = useState<string>('');
  const [colheitaQualidade, setColheitaQualidade] = useState<string>('A');
  const [colheitaDestino, setColheitaDestino] = useState<string>('');
  const [colheitaObs, setColheitaObs] = useState<string>('');
  const [showMover, setShowMover] = useState(false);
  const [moverTipo, setMoverTipo] = useState<'perfil' | 'andar'>('andar');
  const [moverPerfilIndex, setMoverPerfilIndex] = useState<number>(0);
  const [moverDestinoTorre, setMoverDestinoTorre] = useState<string>('');
  const [moverDestinoAndar, setMoverDestinoAndar] = useState<string>('');
  const [moverDestinoPerfilIndex, setMoverDestinoPerfilIndex] = useState<string>('');
  const [eventoDataEdicao, setEventoDataEdicao] = useState<{ eventoId: number; value: string } | null>(null);

  // ---- Bulk edit (seleção múltipla) ----
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedPerfis, setSelectedPerfis] = useState<Set<number>>(new Set());
  const [lastClickedPerfil, setLastClickedPerfil] = useState<number | null>(null);
  const [bulkVariedade, setBulkVariedade] = useState<string>('');
  const [bulkDataEntrada, setBulkDataEntrada] = useState<string>('');
  const [modoDataPlantio, setModoDataPlantio] = useState<ModoDataPlantio>('plantio');
  const [undoPayload, setUndoPayload] = useState<null | {
    andarDbId: number;
    perfis: Array<{
      perfilIndex: number;
      ativo?: boolean;
      variedadeId?: number | null;
      dataEntrada?: Date | null;
      quantidadePlantas?: number | null;
    }>;
    furos: Array<{ perfilIndex: number; furoIndex: number; status?: string; variedadeId?: number | null }>;
    label: string;
  }>(null);

  const blockReadOnlyAction = () => {
    toast.error(VISITOR_READONLY_MSG);
    return true;
  };

  // ---- Colheita: query + mutation (must be before early return to respect React hooks rules) ----
  const colheitaAndarDbId = (() => {
    const torreObj = data.torres.find((t) => t.id === id);
    if (!torreObj) return undefined;
    const andaresAll = andaresDaTorreDeclarados(data.andares, torreObj);
    const selAndar = andaresAll.find((a) => a.id === selectedAndar);
    return selAndar ? resolver.andarFrontIdToDbId.get(selAndar.id) : undefined;
  })();
  const { data: registrosColheita, refetch: refetchColheita } = trpc.registrosColheita.listByAndar.useQuery(
    { andarId: colheitaAndarDbId! },
    { enabled: !!colheitaAndarDbId }
  );
  const historicoPerfil = trpc.lotes.perfilHistorico.useQuery(
    { andarId: colheitaAndarDbId!, perfilIndex: perfilHistoricoIndex ?? 0 },
    { enabled: !!colheitaAndarDbId && perfilHistoricoIndex != null },
  );
  const updateEventoDataHora = wrapReadOnlyMutation(
    trpc.lotes.updateEventoDataHora.useMutation({
      onSuccess: async () => {
        setEventoDataEdicao(null);
        await historicoPerfil.refetch();
        toast.success('Data do transplantio atualizada no histórico.');
      },
      onError: (err: any) => toast.error(err?.message || 'Não foi possível atualizar a data do transplantio.'),
    }),
    isReadOnly,
  );
  const createColheita = wrapReadOnlyMutation(
    trpc.registrosColheita.create.useMutation({
      onSuccess: () => { refetchColheita(); toast.success('Colheita registrada!'); },
      onError: (err: any) => { toast.error(`Erro: ${err.message}`); },
    }),
    isReadOnly,
  );
  const utils = trpc.useUtils();
  const setCircuitoMut = trpc.caixasAgua.setCircuito.useMutation({
    onSuccess: (res) => { toast.success(res.message); utils.fazenda.loadAll.invalidate(); },
    onError: () => toast.error('Erro ao alterar circuito'),
  });
  const planosPlantioQuery = trpc.planosPlantio.list.useQuery();

  const torre = data.torres.find((t) => t.id === id);

  useEffect(() => {
    if (isReadOnly) {
      setModoFuros('visualizacao');
      setSelectionMode(false);
      setSelectedPerfis(new Set());
    }
  }, [isReadOnly]);

  /** Deep-link desde alertas do dashboard: `/torre/:id?andar=:andarId` */
  useEffect(() => {
    if (!torre || torre.ativa === false) return;
    const andaresList = andaresDaTorreDeclarados(data.andares, torre);
    const params = new URLSearchParams(window.location.search);
    const aid = params.get('andar');
    if (!aid) return;
    if (andaresList.some((a) => a.id === aid)) setSelectedAndar(aid);
  }, [torre?.id, torre?.ativa, id, data.andares]);

  useEffect(() => {
    if (!torre || torre.ativa === false) return;
    const params = new URLSearchParams(window.location.search);
    const acao = params.get("acao");
    if (acao !== "medir" && acao !== "aplicar") return;
    setAbaCaixa(acao);
    const alvo = document.getElementById("caixa-agua");
    alvo?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [torre?.id, torre?.ativa, id]);
  if (!torre) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <div className="container py-12 text-center">
          <p className="text-muted-foreground">Torre não encontrada.</p>
          <Link href="/"><Button variant="outline" className="mt-4">Voltar ao Dashboard</Button></Link>
        </div>
      </div>
    );
  }
  if (torre.ativa === false) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <div className="container py-12 text-center">
          <p className="text-muted-foreground">Esta torre está desativada e não aceita operações.</p>
          <Link href="/"><Button variant="outline" className="mt-4">Voltar ao Dashboard</Button></Link>
        </div>
      </div>
    );
  }

  const fConfig = data.fasesConfig?.[torre.fase] || FASES_CONFIG[torre.fase];
  const faseLabelExibicao = isMicroverdes ? labelFaseTorreMicroverdes(torre.fase) : fConfig.label;
  const caixa = data.caixasAgua.find((c) => c.id === torre.caixaAguaId);
  const caixaPrincipal = caixa?.caixaPrincipalId
    ? data.caixasAgua.find((c) => c.id === caixa.caixaPrincipalId)
    : undefined;
  // When connected, show principal medicoes; when isolado, show own
  const caixaMedicoesExibir = caixa?.circuito === 'conectado' && caixaPrincipal
    ? caixaPrincipal
    : caixa;
  // Conectada: o histórico soma a caixa da torre e a principal, onde entram as aplicações do circuito.
  const caixasHistorico = caixa
    ? caixa.circuito === 'conectado' && caixaPrincipal ? [caixa, caixaPrincipal] : [caixa]
    : [];
  const historicoCaixa = caixasHistorico
    .flatMap((c) => [
      ...c.medicoes.map((m) => ({ ...m, _type: 'medicao' as const, caixaNome: c.nome })),
      ...c.aplicacoes.map((a) => ({ ...a, _type: 'aplicacao' as const, caixaNome: c.nome })),
    ])
    .sort((a, b) => new Date(b.dataHora).getTime() - new Date(a.dataHora).getTime());
  const andares = andaresDaTorreDeclarados(data.andares, torre).sort((a, b) => b.numero - a.numero);
  const andaresPendentesLavagem = andares.filter((a) => andarPrecisaLavagem(a));
  const qtdPendentesLavagem = andaresPendentesLavagem.length;
  const andarSelecionado = andares.find((a) => a.id === selectedAndar);
  const variedadesAtivasNoAndar = new Set(
    (andarSelecionado?.perfis || [])
      .filter((p) => p.ativo && !!p.variedadeId)
      .map((p) => p.variedadeId as string)
  );
  const usandoVariedadeIndividual = variedadesAtivasNoAndar.size > 1;

  const cicloOpts = cicloPrazoOptsFromFazenda(data);

  const resolverDataPlantio = (valorCampo: string, variedadeSlug?: string | null): Date | null => {
    if (!valorCampo.trim()) return null;
    const dateVal = resolverDataPlantioCampo(
      modoDataPlantio,
      valorCampo,
      torre.fase,
      variedadeSlug ?? undefined,
      data.variedades,
      cicloOpts,
    );
    if (!dateVal && modoDataPlantio === "colheita_alvo") {
      toast.error(
        variedadeSlug
          ? "Não foi possível calcular o plantio a partir da data alvo. Verifique o ciclo da variedade."
          : "Selecione a variedade para usar a data alvo.",
      );
    }
    return dateVal;
  };

  const isMudas = torre.fase === 'mudas';
  const isMaturacao = torre.fase === 'maturacao';

  const quantidadePlanejadaMudasPorVariedade = (variedadeSlug?: string | null): number | null => {
    if (!variedadeSlug) return null;
    const variedadeDbId = resolver.varSlugToId.get(variedadeSlug);
    if (!variedadeDbId) return null;
    const planos = ((planosPlantioQuery.data || []) as any[])
      .filter((p) => {
        const status = String(p.status || '');
        return (
          Number(p.variedadeId) === variedadeDbId &&
          status !== 'colhido' &&
          status !== 'cancelado'
        );
      })
      .sort((a, b) => {
        const aPronto = a.germinacaoFase === 'pronto_mudas' ? 0 : 1;
        const bPronto = b.germinacaoFase === 'pronto_mudas' ? 0 : 1;
        const ad = new Date(a.dataTransplantioMudas || a.dataInicioGerminacao || 0).getTime();
        const bd = new Date(b.dataTransplantioMudas || b.dataInicioGerminacao || 0).getTime();
        return aPronto - bPronto || ad - bd || Number(a.id) - Number(b.id);
      });
    const plano = planos[0];
    if (!plano) return null;
    const base = Number(plano.germinadas) > 0 ? Number(plano.germinadas) : Number(plano.quantidadePlantas);
    const restante = Math.max(0, Math.floor(base - Number(plano.transplantadasGerminacao || 0)));
    return restante > 0 ? restante : null;
  };

  const quantidadeInicialPerfilMudas = (variedadeSlug?: string | null, atual?: number | null): number => {
    const atualNum = Number(atual);
    if (Number.isFinite(atualNum) && atualNum > 0) return Math.floor(atualNum);
    return quantidadePlanejadaMudasPorVariedade(variedadeSlug) ?? CELULAS_PADRAO_BANDEJA_MUDAS;
  };

  const distribuirQuantidadeMudas = (total: number, n: number): number[] => {
    const qtd = Math.max(0, Math.floor(total));
    const count = Math.max(1, n);
    const base = Math.floor(qtd / count);
    const resto = qtd % count;
    return Array.from({ length: count }, (_, i) => base + (i < resto ? 1 : 0));
  };
  /** Microverdes: colheita na iluminação. FV: maturação e vegetativa (colheita antecipada). */
  const torreComModoColheita = isMicroverdes
    ? faseTorreMicroverdesIluminacao(torre.fase)
    : torre.fase === 'vegetativa' || isMaturacao;

  const badgeClass =
    torre.fase === 'mudas'
      ? 'badge-mudas'
      : torre.fase === 'vegetativa' || (isMicroverdes && torre.fase === 'maturacao')
        ? 'badge-vegetativa'
        : 'badge-maturacao';
  const nomeTorreUi = isMicroverdes ? nomeTorreExibicaoMicroverdes(torre) : torre.nome;

  const ultimaMedicao = caixaMedicoesExibir?.medicoes?.length ? ultimaMedicaoPorData(caixaMedicoesExibir.medicoes) : null;

  const torresMesmaCaixa =
    caixa && caixa.torreIds.length > 1
      ? (caixa.torreIds
          .filter((tid) => tid !== torre.id)
          .map((tid) => data.torres.find((t) => t.id === tid))
          .filter(Boolean) as { id: string; nome: string }[])
      : [];

  const now = new Date();
  const localDatetime = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const tipoContagem = isMicroverdes ? 'microverdes' : projetoTipo;
  const celulasMudas = torreEhMudasBandeja(torre) ? CELULAS_PADRAO_BANDEJA_MUDAS : undefined;
  const totalPlantasTorre = andares.reduce(
    (sum, a) => sum + contarPlantasAndar(a, torre.fase, tipoContagem, celulasMudas),
    0,
  );
  const totalColhidasTorre = torreComModoColheita
    ? andares.reduce((sum, a) => sum + contarColhidasAndar(a, torre.fase, projetoTipo), 0)
    : 0;

  const manutencoesTorre = data.manutencoes.filter((m) => m.torreId === torre.id && m.status !== 'concluida');

  // ---- Handlers (tRPC mutations) ----

  const handleAddMedicao = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isReadOnly) return blockReadOnlyAction();
    const fd = new FormData(e.currentTarget);
    const ec = parseFloat(fd.get('ec') as string);
    const ph = parseFloat(fd.get('ph') as string);
    const temperaturaAgua = parseFloat(
      String(fd.get('temperaturaAgua') ?? '').replace(',', '.')
    );
    const dataHora = fd.get('dataHora') as string;
    if (isNaN(ec) || isNaN(ph) || isNaN(temperaturaAgua) || !dataHora) {
      toast.error('Preencha EC, pH e temperatura da água');
      return;
    }
    const erroLeitura = erroMedicao({ ec, ph, temperaturaAgua });
    if (erroLeitura) {
      toast.error(erroLeitura);
      return;
    }

    // Maturação conectada: medição vai para a principal
    const caixaAlvo = caixa ? caixaSlugParaQuimica(caixa) : undefined;
    const caixaDbId = caixaAlvo ? resolver.caixaSlugToId.get(caixaAlvo) : undefined;
    if (!caixaDbId) { toast.error('Caixa d\'água não encontrada'); return; }
    if (
      !confirmarContextoGravacao({
        projeto: activeProjeto?.nome ?? 'Projeto ativo',
        local: `${torre.nome} · ${caixaAlvo ?? caixa?.nome ?? 'caixa'}`,
        acao: 'Registrar medição de EC, pH e temperatura',
      })
    ) {
      return;
    }

    mutations.addMedicaoCaixa.mutate({
      caixaAguaId: caixaDbId,
      ec,
      ph,
      temperaturaAgua,
      dataHora: new Date(dataHora),
    });
    e.currentTarget.reset();
    const redirecionou = caixaAlvo !== caixa?.id;
    toast.success(redirecionou ? 'Medição registrada na caixa principal!' : 'Medição registrada!');
    if (ecForaRange(ec, torre.fase, data.fasesConfig) !== 'ok') toast.warning(`EC fora do ideal (${fConfig.ecMin}-${fConfig.ecMax})`);
    if (phForaRange(ph, torre.fase, data.fasesConfig) !== 'ok') toast.warning(`pH fora do ideal (${fConfig.phMin}-${fConfig.phMax})`);
  };

  const handleAddAplicacaoCaixa = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isReadOnly) return blockReadOnlyAction();
    const fd = new FormData(e.currentTarget);
    const produto = fd.get('produto') as string;
    const quantidade = fd.get('quantidade') as string;
    const dataHora = fd.get('dataHora') as string;
    if (!tipoCaixa || !produto || !dataHora) { toast.error('Preencha todos os campos'); return; }

    // Maturação conectada: aplicações de rotina vão para a principal; isolada fica na satélite
    const caixaAlvo = caixa ? caixaSlugParaQuimica(caixa) : undefined;
    const caixaDbId = caixaAlvo ? resolver.caixaSlugToId.get(caixaAlvo) : undefined;
    if (!caixaDbId) { toast.error('Caixa d\'água não encontrada'); return; }
    if (
      !confirmarContextoGravacao({
        projeto: activeProjeto?.nome ?? 'Projeto ativo',
        local: `${torre.nome} · ${caixaAlvo ?? caixa?.nome ?? 'caixa'}`,
        acao: `Registrar aplicação de ${produto}`,
      })
    ) {
      return;
    }

    mutations.addAplicacaoCaixa.mutate({
      caixaAguaId: caixaDbId,
      tipo: tipoCaixa,
      produto,
      quantidade,
      dataHora: new Date(dataHora),
    });
    e.currentTarget.reset();
    setTipoCaixa('');
    const redirecionou = caixaAlvo !== caixa?.id;
    toast.success(redirecionou ? 'Aplicação registrada na caixa principal!' : 'Aplicação registrada na caixa d\'água!');
  };

  const handleUpdateAndar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const fd = new FormData(e.currentTarget);
    const dataEntrada = fd.get('dataEntrada') as string;

    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    const varSlug = variedadePrincipalAndar(andarSelecionado);
    const dateVal = dataEntrada ? resolverDataPlantio(dataEntrada, varSlug) : null;
    if (dataEntrada && !dateVal) return;

    // Atualizar data do andar (legacy)
    mutations.updateAndar.mutate({
      id: andarDbId,
      dataEntrada: dateVal,
    });

    // Propagar data para todos os perfis ativos que não têm data própria diferente
    mutations.setAllPerfis.mutate({
      andarId: andarDbId,
      dataEntrada: dateVal,
    });

    toast.success(
      isMicroverdes
        ? `Data de entrada do andar ${andarSelecionado.numero} aplicada a todas as ${unidOperacao.plural}.`
        : `Data de entrada do Andar ${andarSelecionado.numero} atualizada para todos os perfis!`,
    );
  };

  // Handler para atualizar data de um perfil individual
  const handleUpdatePerfilData = (perfilIndex: number, dataEntrada: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    const perfil = (andarSelecionado.perfis || []).find((p) => p.perfilIndex === perfilIndex);
    const varSlug = perfil?.variedadeId ?? variedadePrincipalAndar(andarSelecionado);
    const dateVal = dataEntrada ? resolverDataPlantio(dataEntrada, varSlug) : null;
    if (dataEntrada && !dateVal) return;

    mutations.updatePerfil.mutate({
      andarId: andarDbId,
      perfilIndex,
      dataEntrada: dateVal,
    });
    toast.success(
      isMicroverdes
        ? `Data da posição ${labelPosicaoProducao(isMicroverdes ? 'microverdes' : projetoTipo, perfilIndex)} atualizada!`
        : `Data do Perfil ${perfilIndex + 1} atualizada!`,
    );
  };

  const handleUpdatePerfilQuantidadeMudas = (perfilIndex: number, quantidadeRaw: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado || !isMudas || isMicroverdes) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;
    const quantidade = Math.max(0, Math.floor(Number(quantidadeRaw || 0)));
    if (!Number.isFinite(quantidade)) {
      toast.error('Quantidade inválida.');
      return;
    }
    mutations.updatePerfil.mutate({
      andarId: andarDbId,
      perfilIndex,
      quantidadePlantas: quantidade > 0 ? quantidade : null,
    });
    toast.success(`Quantidade do Perfil ${perfilIndex + 1} atualizada!`);
  };

  // ---- Furos handlers ----

  const handleFuroToggle = (perfilIndex: number, furoIndex: number, variedadeId?: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    const newStatus: FuroStatus = modoFuros === 'transplantio' ? 'plantado' : 'colhido';
    const currentFuro = (andarSelecionado.furos || []).find(
      (f) => f.perfilIndex === perfilIndex && f.furoIndex === furoIndex
    );

    const varDbId = variedadeId ? (resolver.varSlugToId.get(variedadeId) || null) : null;

    if (currentFuro?.status === newStatus) {
      mutations.updateFuro.mutate({
        andarId: andarDbId,
        perfilIndex,
        furoIndex,
        status: 'vazio',
        variedadeId: null,
      });
    } else {
      mutations.updateFuro.mutate({
        andarId: andarDbId,
        perfilIndex,
        furoIndex,
        status: newStatus,
        variedadeId: varDbId || (currentFuro?.variedadeId ? (resolver.varSlugToId.get(currentFuro.variedadeId) || null) : null),
      });
    }
  };

  const handlePerfilToggle = (perfilIndex: number, variedadeId?: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    if (isMudas) {
      const currentPerfil = (andarSelecionado.perfis || []).find((p) => p.perfilIndex === perfilIndex);
      const nextAtivo = !(currentPerfil?.ativo ?? false);
      mutations.updatePerfil.mutate({
        andarId: andarDbId,
        perfilIndex,
        ativo: nextAtivo,
        ...(projetoTipo !== 'microverdes'
          ? {
              quantidadePlantas: nextAtivo
                ? quantidadeInicialPerfilMudas(currentPerfil?.variedadeId ?? variedadeId, currentPerfil?.quantidadePlantas)
                : null,
              loteId: nextAtivo ? undefined : null,
            }
          : {}),
      });
      return;
    }

    if (isMicroverdes && !isMudas) {
      const currentPerfil = (andarSelecionado.perfis || []).find((p) => p.perfilIndex === perfilIndex);
      const furosPerfil = (andarSelecionado.furos || []).filter((f) => f.perfilIndex === perfilIndex);
      const cur = cultivoBandejaEfetivo(currentPerfil, furosPerfil, 'microverdes', torre.fase);
      const varDbIdFromClick = variedadeId ? (resolver.varSlugToId.get(variedadeId) || null) : null;
      const varDbIdFromPerfil = currentPerfil?.variedadeId
        ? (resolver.varSlugToId.get(currentPerfil.variedadeId) || null)
        : null;

      let next: CultivoBandejaStatus;
      if (modoFuros === 'transplantio') {
        if (cur === 'vazio' || cur === 'colhido') {
          if (!varDbIdFromClick && !varDbIdFromPerfil) {
            toast.error('Selecione uma variedade (bandeja ou campo acima) para plantar.');
            return;
          }
          next = 'plantado';
        } else {
          next = 'vazio';
        }
      } else {
        if (cur === 'plantado') next = 'colhido';
        else if (cur === 'colhido') next = 'vazio';
        else return;
      }

      const vId = next === 'vazio' ? null : (varDbIdFromClick ?? varDbIdFromPerfil);
      const dataPl =
        next === 'vazio'
          ? null
          : next === 'colhido'
            ? currentPerfil?.dataEntrada
              ? new Date(currentPerfil.dataEntrada)
              : null
            : currentPerfil?.dataEntrada
              ? new Date(currentPerfil.dataEntrada)
              : new Date();

      mutations.updatePerfil.mutate({
        andarId: andarDbId,
        perfilIndex,
        cultivoStatus: next,
        ativo: next !== 'vazio',
        variedadeId: vId,
        dataEntrada: dataPl,
        loteId: next === 'vazio' ? null : undefined,
      } as any);
      return;
    }

    // Vegetativa/Maturação: batch toggle all furos of this perfil
    const newStatus: FuroStatus = modoFuros === 'transplantio' ? 'plantado' : 'colhido';
    const perfilFuros = (andarSelecionado.furos || []).filter((f) => f.perfilIndex === perfilIndex);
    const allTarget = perfilFuros.every((f) => f.status === newStatus);

    const varDbId = variedadeId ? (resolver.varSlugToId.get(variedadeId) || null) : null;

    const updates = perfilFuros.map((f) => ({
      perfilIndex,
      furoIndex: f.furoIndex,
      status: allTarget ? 'vazio' : newStatus,
      variedadeId: allTarget ? null : (varDbId || (f.variedadeId ? (resolver.varSlugToId.get(f.variedadeId) || null) : null)),
      loteId: allTarget ? null : undefined,
    }));

    mutations.batchUpdateFuros.mutate({ andarId: andarDbId, updates });
  };

  // Corrige quantos furos ficam plantados em um perfil (vegetativa/maturação):
  // preenche os primeiros `preenchidos` furos e esvazia o restante.
  const handlePerfilSetPreenchidos = (perfilIndex: number, preenchidos: number) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    const perfilFuros = (andarSelecionado.furos || [])
      .filter((f) => f.perfilIndex === perfilIndex)
      .sort((a, b) => a.furoIndex - b.furoIndex);
    if (perfilFuros.length === 0) return;

    const alvo = Math.max(0, Math.min(perfilFuros.length, Math.floor(preenchidos)));

    const perfil = (andarSelecionado.perfis || []).find((p) => p.perfilIndex === perfilIndex);
    const varSlug =
      perfil?.variedadeId ||
      perfilFuros.find((f) => f.status === 'plantado' && f.variedadeId)?.variedadeId ||
      null;
    const varDbId = varSlug ? (resolver.varSlugToId.get(varSlug) || null) : null;

    if (alvo > 0 && !varDbId) {
      toast.error('Defina a variedade do perfil antes de corrigir os furos preenchidos.');
      return;
    }

    const updates = perfilFuros.map((f, i) => {
      const preencher = i < alvo;
      const furoVarDbId = f.variedadeId ? (resolver.varSlugToId.get(f.variedadeId) || null) : null;
      return {
        perfilIndex,
        furoIndex: f.furoIndex,
        status: preencher ? 'plantado' : 'vazio',
        variedadeId: preencher ? (furoVarDbId ?? varDbId) : null,
        loteId: preencher ? undefined : null,
      };
    });

    mutations.batchUpdateFuros.mutate({ andarId: andarDbId, updates });
    toast.success(`Perfil ${perfilIndex + 1}: ${alvo}/${perfilFuros.length} furos preenchidos.`);
  };

  const handlePerfilVariedadeChange = (perfilIndex: number, variedadeId: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    const varDbId = resolver.varSlugToId.get(variedadeId) || null;

    // Update perfil variedade (em mudas, ativar automaticamente ao atribuir variedade)
    if (isMicroverdes && !isMudas) {
      mutations.updatePerfil.mutate({
        andarId: andarDbId,
        perfilIndex,
        variedadeId: varDbId,
        ativo: true,
        cultivoStatus: 'plantado',
        dataEntrada: new Date(),
      } as any);
      toast.success(
        `Variedade na posição ${labelPosicaoProducao(isMicroverdes ? 'microverdes' : projetoTipo, perfilIndex)} atualizada!`,
      );
      return;
    }

    mutations.updatePerfil.mutate({
      andarId: andarDbId,
      perfilIndex,
      variedadeId: varDbId,
      ...(varDbId ? { ativo: true } : {}),
      ...(isMudas && varDbId ? { quantidadePlantas: quantidadeInicialPerfilMudas(variedadeId) } : {}),
    });

    // Em vegetativa/maturação: definir variedade individual planta automaticamente todos os furos do perfil.
    const perfilFuros = (andarSelecionado.furos || []).filter((f) => f.perfilIndex === perfilIndex);
    if (perfilFuros.length > 0) {
      mutations.batchUpdateFuros.mutate({
        andarId: andarDbId,
        updates: perfilFuros.map((f) => ({
          perfilIndex,
          furoIndex: f.furoIndex,
          status: 'plantado',
          variedadeId: varDbId,
        })),
      });
    }

    toast.success(
      isMicroverdes
        ? `Variedade na posição ${labelPosicaoProducao(isMicroverdes ? 'microverdes' : projetoTipo, perfilIndex)} atualizada!`
        : `Variedade do Perfil ${perfilIndex + 1} atualizada!`,
    );
  };

  const handleAndarVariedadeTodos = (variedadeId: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    const varDbId = resolver.varSlugToId.get(variedadeId) || null;

    if (isMicroverdes && !isMudas) {
      mutations.setAllPerfis.mutate({
        andarId: andarDbId,
        variedadeId: varDbId,
        ativo: true,
        cultivoStatus: 'plantado',
        dataEntrada: new Date(),
      } as any);
      const variedade = data.variedades.find((v) => v.id === variedadeId);
      toast.success(`Todas as ${unidOperacao.plural} com ${variedade?.nome || variedadeId} (em cultivo).`);
      return;
    }

    if (isMudas && !isMicroverdes && varDbId) {
      const perfis = [...(andarSelecionado.perfis || [])].sort((a, b) => a.perfilIndex - b.perfilIndex);
      const totalPlanejado = quantidadePlanejadaMudasPorVariedade(variedadeId);
      const quantidades = totalPlanejado != null
        ? distribuirQuantidadeMudas(totalPlanejado, perfis.length)
        : perfis.map(() => quantidadeInicialPerfilMudas(variedadeId));
      mutations.batchUpdatePerfis.mutate({
        andarId: andarDbId,
        updates: perfis.map((p, i) => ({
          perfilIndex: p.perfilIndex,
          variedadeId: varDbId,
          ativo: true,
          quantidadePlantas: quantidades[i] ?? quantidadeInicialPerfilMudas(variedadeId),
        })),
      } as any);
      const variedade = data.variedades.find((v) => v.id === variedadeId);
      toast.success(`Todos os perfis definidos como ${variedade?.nome || variedadeId} com quantidade do planejamento.`);
      return;
    }

    // Batch: set all perfis variedade (em mudas, ativar automaticamente ao atribuir variedade)
    mutations.setAllPerfis.mutate({ andarId: andarDbId, variedadeId: varDbId, ...(isMudas && varDbId ? { ativo: true } : {}) });

    // Batch: set all non-vazio furos variedade
    const nonVazioFuros = (andarSelecionado.furos || []).filter((f) => f.status !== 'vazio');
    if (nonVazioFuros.length > 0) {
      mutations.batchUpdateFuros.mutate({
        andarId: andarDbId,
        updates: nonVazioFuros.map((f) => ({
          perfilIndex: f.perfilIndex,
          furoIndex: f.furoIndex,
          variedadeId: varDbId,
        })),
      });
    }

    const variedade = data.variedades.find((v) => v.id === variedadeId);
    toast.success(
      isMicroverdes
        ? `Todas as ${unidOperacao.plural} definidas como ${variedade?.nome || variedadeId}!`
        : `Todos os perfis definidos como ${variedade?.nome || variedadeId}!`,
    );
  };

  const handleAndarTodo = () => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    if (isMudas) {
      const perfis = andarSelecionado.perfis || gerarPerfisIniciais(torre.fase, projetoTipo);
      const allAtivo = perfis.every((p) => p.ativo);
      // Batch: set all perfis ativo/inativo in one request
      mutations.setAllPerfis.mutate({ andarId: andarDbId, ativo: !allAtivo });
      return;
    }

    if (isMicroverdes && !isMudas) {
      const perfisL = andarSelecionado.perfis || gerarPerfisIniciais(torre.fase, projetoTipo);
      const furosA = andarSelecionado.furos || [];
      if (modoFuros === 'transplantio') {
        const allPlantado = perfisL.every(
          (p) => cultivoBandejaEfetivo(p, furosA.filter((f) => f.perfilIndex === p.perfilIndex), 'microverdes', torre.fase) === 'plantado',
        );
        if (allPlantado) {
          mutations.batchUpdatePerfis.mutate({
            andarId: andarDbId,
            updates: perfisL.map((p) => ({
              perfilIndex: p.perfilIndex,
              cultivoStatus: 'vazio',
              ativo: false,
              variedadeId: null,
              dataEntrada: null,
            })),
          } as any);
        } else {
          const semVar = perfisL.filter((p) => !p.variedadeId);
          if (semVar.length > 0) {
            toast.error('Defina variedade em todas as bandejas para plantar o andar todo.');
            return;
          }
          mutations.batchUpdatePerfis.mutate({
            andarId: andarDbId,
            updates: perfisL.map((p) => {
              const vid = p.variedadeId ? (resolver.varSlugToId.get(p.variedadeId) || null) : null;
              return {
                perfilIndex: p.perfilIndex,
                cultivoStatus: 'plantado' as const,
                ativo: true,
                variedadeId: vid,
                dataEntrada: new Date(),
              };
            }),
          } as any);
        }
      } else {
        const allColhido = perfisL.every(
          (p) => cultivoBandejaEfetivo(p, furosA.filter((f) => f.perfilIndex === p.perfilIndex), 'microverdes', torre.fase) === 'colhido',
        );
        if (allColhido) {
          mutations.batchUpdatePerfis.mutate({
            andarId: andarDbId,
            updates: perfisL.map((p) => ({
              perfilIndex: p.perfilIndex,
              cultivoStatus: 'vazio',
              ativo: false,
              variedadeId: null,
              dataEntrada: null,
            })),
          } as any);
        } else {
          const emCultivo = perfisL.filter(
            (p) => cultivoBandejaEfetivo(p, furosA.filter((f) => f.perfilIndex === p.perfilIndex), 'microverdes', torre.fase) === 'plantado',
          );
          if (emCultivo.length === 0) {
            toast.error('Não há bandejas em cultivo para colher.');
            return;
          }
          mutations.batchUpdatePerfis.mutate({
            andarId: andarDbId,
            updates: emCultivo.map((p) => {
              const vid = p.variedadeId ? (resolver.varSlugToId.get(p.variedadeId) || null) : null;
              return {
                perfilIndex: p.perfilIndex,
                cultivoStatus: 'colhido' as const,
                ativo: true,
                variedadeId: vid,
              };
            }),
          } as any);
          mutations.updateAndar.mutate({
            id: andarDbId,
            dataColheitaTotal: new Date(),
            lavado: false,
          });
        }
      }
      toast.success(modoFuros === 'transplantio' ? 'Andar todo plantado!' : 'Andar todo colhido!');
      return;
    }

    // Vegetativa/Maturação — batch all furos in one request
    const newStatus: FuroStatus = modoFuros === 'transplantio' ? 'plantado' : 'colhido';
    const allFuros = andarSelecionado.furos || [];
    const allTarget = allFuros.every((f) => f.status === newStatus);

    if (allTarget) {
      // Reset all to vazio
      mutations.setAllFuros.mutate({ andarId: andarDbId, status: 'vazio', variedadeId: null, loteId: null });
    } else {
      // Set all to target status, preserving variedade from perfil
      const updates = allFuros.map((f) => {
        const perfil = (andarSelecionado.perfis || []).find((p) => p.perfilIndex === f.perfilIndex);
        const varDbId = perfil?.variedadeId ? (resolver.varSlugToId.get(perfil.variedadeId) || null) : (f.variedadeId ? (resolver.varSlugToId.get(f.variedadeId) || null) : null);
        return {
          perfilIndex: f.perfilIndex,
          furoIndex: f.furoIndex,
          status: newStatus,
          variedadeId: varDbId,
        };
      });
      mutations.batchUpdateFuros.mutate({ andarId: andarDbId, updates });
    }

    // If colheita total
    if (!allTarget && modoFuros === 'colheita') {
      mutations.updateAndar.mutate({
        id: andarDbId,
        dataColheitaTotal: new Date(),
        lavado: false,
      });
    }

    toast.success(modoFuros === 'transplantio' ? 'Andar todo plantado!' : 'Andar todo colhido!');
  };

  // ============================================================
  // Bulk actions helpers (seleção múltipla)
  // ============================================================

  const getSelectedIndices = (): number[] => Array.from(selectedPerfis).sort((a, b) => a - b);

  const handleSelectPerfil = (perfilIndex: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isReadOnly) return blockReadOnlyAction();
    setSelectedPerfis((prev) => {
      const next = new Set(prev);
      const isShift = (e as any).shiftKey && lastClickedPerfil !== null;
      const isToggle = (e as any).metaKey || (e as any).ctrlKey;
      if (isShift && lastClickedPerfil !== null) {
        const a = Math.min(lastClickedPerfil, perfilIndex);
        const b = Math.max(lastClickedPerfil, perfilIndex);
        for (let i = a; i <= b; i++) next.add(i);
      } else if (isToggle) {
        if (next.has(perfilIndex)) next.delete(perfilIndex);
        else next.add(perfilIndex);
      } else {
        next.clear();
        next.add(perfilIndex);
      }
      return next;
    });
    setLastClickedPerfil(perfilIndex);
  };

  const snapshotUndoForPerfis = (andarFront: any, indices: number[], label: string) => {
    const andarDbId = resolver.andarFrontIdToDbId.get(andarFront.id);
    if (!andarDbId) return;
    const prevPerfis = (andarFront.perfis || [])
      .filter((p: any) => indices.includes(p.perfilIndex))
      .map((p: any) => ({
        perfilIndex: p.perfilIndex,
        ativo: p.ativo,
        variedadeId: p.variedadeId ? (resolver.varSlugToId.get(p.variedadeId) ?? null) : null,
        dataEntrada: p.dataEntrada ? new Date(p.dataEntrada) : null,
        quantidadePlantas: p.quantidadePlantas ?? null,
        cultivoStatus: p.cultivoStatus ?? null,
      }));
    const prevFuros = (andarFront.furos || [])
      .filter((f: any) => indices.includes(f.perfilIndex))
      .map((f: any) => ({
        perfilIndex: f.perfilIndex,
        furoIndex: f.furoIndex,
        status: f.status,
        variedadeId: f.variedadeId ? (resolver.varSlugToId.get(f.variedadeId) ?? null) : null,
      }));
    setUndoPayload({ andarDbId, perfis: prevPerfis, furos: prevFuros, label });
  };

  const handleUndo = async () => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!undoPayload) return;
    await mutations.batchUpdatePerfis.mutateAsync({ andarId: undoPayload.andarDbId, updates: undoPayload.perfis as any });
    if (undoPayload.furos.length > 0) {
      await mutations.batchUpdateFuros.mutateAsync({ andarId: undoPayload.andarDbId, updates: undoPayload.furos as any });
    }
    toast.success(`Desfeito: ${undoPayload.label}`);
    setUndoPayload(null);
  };

  const validarBulkAntes = (opts: { vaiAtivar?: boolean; variedadeIdDb?: number | null; dataEntrada?: Date | null }) => {
    if (!andarSelecionado) return { ok: false as const, reason: 'Selecione um andar' };

    if (andarPrecisaLavagem(andarSelecionado) && (opts.vaiAtivar || opts.variedadeIdDb)) {
      const ok = window.confirm(
        isMicroverdes
          ? 'Este andar está com lavagem pendente. Deseja preencher/ativar bandejas mesmo assim?'
          : 'Este andar está com lavagem pendente. Tem certeza que deseja preencher/ativar perfis mesmo assim?',
      );
      if (!ok) return { ok: false as const, reason: 'Lavagem pendente' };
    }

    if (opts.vaiAtivar && !opts.variedadeIdDb) {
      return {
        ok: false as const,
        reason: isMicroverdes ? 'Não é possível ativar bandejas sem variedade.' : 'Não é possível ativar perfis sem variedade.',
      };
    }

    const andarHasDate = !!andarSelecionado.dataEntrada;
    if (opts.vaiAtivar && !opts.dataEntrada && !andarHasDate) {
      const ok = window.confirm(
        isMicroverdes
          ? 'Você está ativando bandejas sem data de entrada. Isso pode bagunçar previsões/alertas. Continuar mesmo assim?'
          : 'Você está ativando perfis sem data de entrada. Isso pode bagunçar previsões/alertas. Continuar mesmo assim?',
      );
      if (!ok) return { ok: false as const, reason: 'Sem data' };
    }

    if (opts.dataEntrada) {
      const d = new Date(opts.dataEntrada);
      const hoje = new Date();
      hoje.setHours(0, 0, 0, 0);
      d.setHours(0, 0, 0, 0);
      if (d.getTime() > hoje.getTime()) return { ok: false as const, reason: 'Data de entrada no futuro.' };
    }

    return { ok: true as const };
  };

  const applyBulkToSelection = async (
    patch: { ativo?: boolean; variedadeId?: number | null; dataEntrada?: Date | null; quantidadePlantas?: number | null },
    label: string
  ) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;
    const indices = getSelectedIndices();
    if (indices.length === 0) {
      toast.error(isMicroverdes ? 'Selecione bandejas primeiro' : 'Selecione perfis primeiro');
      return;
    }

    const valid = validarBulkAntes({
      vaiAtivar: patch.ativo === true,
      variedadeIdDb: patch.variedadeId ?? null,
      dataEntrada: patch.dataEntrada ?? null,
    });
    if (!valid.ok) { toast.error(valid.reason); return; }

    snapshotUndoForPerfis(andarSelecionado, indices, label);
    await mutations.batchUpdatePerfis.mutateAsync({
      andarId: andarDbId,
      updates: indices.map((perfilIndex) => ({ perfilIndex, ...patch })),
    } as any);
    toast.success(label);
  };

  const clearSelectedPerfis = async () => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;
    const indices = getSelectedIndices();
    if (indices.length === 0) {
      toast.error(isMicroverdes ? 'Selecione bandejas primeiro' : 'Selecione perfis primeiro');
      return;
    }

    snapshotUndoForPerfis(andarSelecionado, indices, isMicroverdes ? 'Esvaziar bandejas' : 'Esvaziar perfis');
    await mutations.batchUpdatePerfis.mutateAsync({
      andarId: andarDbId,
      updates: indices.map((perfilIndex) =>
        isMicroverdes && !isMudas
          ? { perfilIndex, ativo: false, variedadeId: null, dataEntrada: null, cultivoStatus: 'vazio' as const, loteId: null }
          : { perfilIndex, ativo: false, variedadeId: null, dataEntrada: null, quantidadePlantas: null, loteId: null },
      ),
    } as any);

    if ((andarSelecionado.furos || []).length > 0) {
      const updates: any[] = [];
      for (const f of andarSelecionado.furos || []) {
        if (!indices.includes(f.perfilIndex)) continue;
        updates.push({ perfilIndex: f.perfilIndex, furoIndex: f.furoIndex, status: 'vazio', variedadeId: null, loteId: null });
      }
      if (updates.length > 0) await mutations.batchUpdateFuros.mutateAsync({ andarId: andarDbId, updates } as any);
    }
    toast.success(isMicroverdes ? 'Bandejas esvaziadas' : 'Perfis esvaziados');
  };

  const copyFromAndar = async (sourceFrontAndarId: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const src = data.andares.find((a) => a.id === sourceFrontAndarId);
    if (!src) return;
    const destDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!destDbId) return;

    const ok = window.confirm(
      isMicroverdes
        ? `Copiar bandejas (e lotes) do andar ${src.numero} para o andar ${andarSelecionado.numero}? Isso sobrescreve o andar atual.`
        : `Copiar perfis/furos do Andar ${src.numero} para o Andar ${andarSelecionado.numero}? Isso sobrescreve o andar atual.`,
    );
    if (!ok) return;

    const estrutura = estruturaFaseParaProjeto(projetoTipo, torre.fase, torre.estruturaOverride ?? null);
    const indices = Array.from({ length: estrutura.perfis }, (_, i) => i);
    snapshotUndoForPerfis(andarSelecionado, indices, `Copiar do andar ${src.numero}`);

    const perfisUpdates = (src.perfis || []).map((p: any) => ({
      perfilIndex: p.perfilIndex,
      ativo: p.ativo,
      variedadeId: p.variedadeId ? (resolver.varSlugToId.get(p.variedadeId) ?? null) : null,
      dataEntrada: p.dataEntrada ? new Date(p.dataEntrada) : null,
      quantidadePlantas: p.quantidadePlantas ?? null,
      ...(isMicroverdes && !isMudas && p.cultivoStatus
        ? { cultivoStatus: p.cultivoStatus as 'vazio' | 'plantado' | 'colhido' }
        : {}),
    }));
    await mutations.batchUpdatePerfis.mutateAsync({ andarId: destDbId, updates: perfisUpdates } as any);

    const furosUpdates = (src.furos || []).map((f: any) => ({
      perfilIndex: f.perfilIndex,
      furoIndex: f.furoIndex,
      status: f.status,
      variedadeId: f.variedadeId ? (resolver.varSlugToId.get(f.variedadeId) ?? null) : null,
    }));
    if (furosUpdates.length > 0) {
      await mutations.batchUpdateFuros.mutateAsync({ andarId: destDbId, updates: furosUpdates } as any);
    }

    toast.success(`Copiado do andar ${src.numero}`);
  };

  const handleMarcarLavado = () => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    mutations.updateAndar.mutate({ id: andarDbId, lavado: true });
    toast.success(isMicroverdes ? 'Bandejas marcadas como lavadas!' : 'Perfis marcados como lavados!');
  };

  /** Marca lavagem em todos os andares da torre que ainda estão pendentes. */
  const handleMarcarLavadoTorreToda = async () => {
    if (isReadOnly) return blockReadOnlyAction();
    const pendentes = andaresPendentesLavagem;
    if (pendentes.length === 0) {
      toast.message('Nenhum andar aguardando lavagem nesta torre.');
      return;
    }
    const ok = window.confirm(
      isMicroverdes
        ? `Marcar lavagem em toda a torre (${pendentes.length} andar(es) com bandejas pendentes)?`
        : `Marcar lavagem em toda a torre (${pendentes.length} andar(es) com perfis pendentes)?`,
    );
    if (!ok) return;

    let feitos = 0;
    for (const andar of pendentes) {
      const andarDbId = resolver.andarFrontIdToDbId.get(andar.id);
      if (!andarDbId) continue;
      await mutations.updateAndar.mutateAsync({ id: andarDbId, lavado: true });
      feitos += 1;
    }
    toast.success(
      isMicroverdes
        ? `Torre toda: ${feitos} andar(es) com bandejas marcadas como lavadas.`
        : `Torre toda: ${feitos} andar(es) com perfis marcados como lavados.`,
    );
  };

  const handleAddAplicacaoAndar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const fd = new FormData(e.currentTarget);
    const produto = fd.get('produto') as string;
    const quantidade = fd.get('quantidade') as string;
    const dataHora = fd.get('dataHora') as string;
    if (!tipoAndar || !produto || !dataHora) { toast.error('Preencha todos os campos'); return; }

    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;
    if (
      !confirmarContextoGravacao({
        projeto: activeProjeto?.nome ?? 'Projeto ativo',
        local: `${torre.nome} · andar ${andarSelecionado.numero}`,
        acao: `Registrar aplicação de ${produto}`,
      })
    ) {
      return;
    }

    mutations.addAplicacaoAndar.mutate({
      andarId: andarDbId,
      tipo: tipoAndar,
      produto,
      quantidade,
      dataHora: new Date(dataHora),
    });
    e.currentTarget.reset();
    setTipoAndar('');
    toast.success('Aplicação registrada no andar!');
  };

  const handleClearAndar = () => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    if (!isAdmin) {
      toast.error('Limpar andar é ação administrativa. Peça ao Adson.');
      return;
    }
    if (
      !confirmarExclusaoForte({
        tipo: 'andar',
        nome: `${torre.nome} · andar ${andarSelecionado.numero}`,
        data: andarSelecionado.dataEntrada
          ? new Date(andarSelecionado.dataEntrada).toLocaleDateString('pt-BR', { timeZone: 'America/Manaus' })
          : null,
        consequencia: 'Variedades, data de entrada, furos ou perfis e aplicações deste andar somem.',
        frase: 'LIMPAR ANDAR',
      })
    ) {
      return;
    }

    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    if (!andarDbId) return;

    mutations.clearAndar.mutate({ id: andarDbId });
    toast.success('Andar limpo!');
  };

  const openEditMedicao = (m: MedicaoCaixa) => {
    setEditMedicao(m);
    setEditMedicaoEc(String(m.ec));
    setEditMedicaoPh(String(m.ph));
    setEditMedicaoTemp(m.temperaturaAgua != null ? String(m.temperaturaAgua) : '');
    const d = m.dataHora ? new Date(m.dataHora) : new Date();
    setEditMedicaoDataHora(Number.isNaN(d.getTime()) ? datetimeLocalValue(new Date()) : datetimeLocalValue(d));
    setEditMedicaoMotivo('');
  };

  const handleSaveEditMedicao = () => {
    if (!editMedicao || !podeCorrigirMedicao) return;
    const dbId = resolver.medicaoFrontIdToDbId.get(editMedicao.id);
    if (!dbId) {
      toast.error('Medição não encontrada');
      return;
    }
    const ec = parseFloat(editMedicaoEc.replace(',', '.'));
    const ph = parseFloat(editMedicaoPh.replace(',', '.'));
    const temperaturaAgua = parseFloat(editMedicaoTemp.replace(',', '.'));
    if (Number.isNaN(ec) || Number.isNaN(ph) || Number.isNaN(temperaturaAgua)) {
      toast.error('Informe EC, pH e temperatura válidos');
      return;
    }
    const erroLeitura = erroMedicao({ ec, ph, temperaturaAgua });
    if (erroLeitura) {
      toast.error(erroLeitura);
      return;
    }
    const dataHora = editMedicaoDataHora ? new Date(editMedicaoDataHora) : undefined;
    mutations.updateMedicaoCaixa.mutate(
      {
        id: dbId,
        ec,
        ph,
        temperaturaAgua,
        ...(dataHora && !Number.isNaN(dataHora.getTime()) ? { dataHora } : {}),
        motivo: editMedicaoMotivo.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success('Medição corrigida (histórico preservado)');
          setEditMedicao(null);
        },
        onError: (e) => toast.error(e.message || 'Erro ao corrigir medição'),
      },
    );
  };

  const handleDeleteMedicao = (medicaoId: string) => {
    if (!isAdmin) {
      toast.error('Apenas administradores podem remover medições');
      return;
    }
    const dbId = resolver.medicaoFrontIdToDbId.get(medicaoId);
    if (!dbId) return;
    mutations.deleteMedicaoCaixa.mutate({ id: dbId });
    toast.success('Medição removida!');
  };

  const handleDeleteAplicacaoCaixa = (aplicacaoId: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    const dbId = resolver.aplicacaoCaixaFrontIdToDbId.get(aplicacaoId);
    if (!dbId) return;
    mutations.deleteAplicacaoCaixa.mutate({ id: dbId });
    toast.success('Aplicação removida!');
  };

  const handleDeleteAplicacaoAndar = (aplicacaoId: string) => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const dbId = resolver.aplicacaoAndarFrontIdToDbId.get(aplicacaoId);
    if (!dbId) return;
    mutations.deleteAplicacaoAndar.mutate({ id: dbId });
    toast.success('Aplicação removida!');
  };

  const handleRegistrarColheita = () => {
    if (isReadOnly) return blockReadOnlyAction();
    if (!andarSelecionado) return;
    const andarDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
    const torreDbId = resolver.torreSlugToId.get(torre.id);
    if (!andarDbId || !torreDbId) { toast.error('Erro ao resolver IDs'); return; }
    const colhidas = contarColhidasAndar(andarSelecionado, torre.fase, projetoTipo);
    if (colhidas === 0) { toast.error('Nenhuma planta marcada como colhida neste andar'); return; }
    const varId = variedadePrincipalAndar(andarSelecionado);
    const varDbId = varId ? (resolver.varSlugToId.get(varId) || null) : null;
    const varNome = varId ? (data.variedades.find(v => v.id === varId)?.nome || null) : null;
    createColheita.mutate({
      torreId: torreDbId,
      andarId: andarDbId,
      variedadeId: varDbId,
      variedadeNome: varNome,
      dataColheita: new Date(),
      quantidadePlantas: colhidas,
      pesoTotalGramas: colheitaPeso ? Number(colheitaPeso) : null,
      qualidade: colheitaQualidade || undefined,
      destino: colheitaDestino || null,
      observacoes: colheitaObs || null,
    }, {
      onSuccess: () => {
        setShowColheita(false);
        setColheitaPeso('');
        setColheitaQualidade('A');
        setColheitaDestino('');
        setColheitaObs('');
      },
    });
  };

  // Modos disponíveis conforme a fase
  const modosDisponiveis = isMudas
    ? ['visualizacao', 'transplantio'] as const
    : torreComModoColheita
    ? ['visualizacao', 'transplantio', 'colheita'] as const
    : ['visualizacao', 'transplantio'] as const;

  const modoLabels: Record<string, string> = {
    visualizacao: 'Visualizar',
    transplantio: 'Plantar',
    colheita: 'Colher',
  };

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <main className="container py-6">
        {isReadOnly && (
          <Alert className="mb-4 border-amber-200 bg-amber-50/90 dark:border-amber-900 dark:bg-amber-950/40">
            <Eye className="h-4 w-4 text-amber-700 dark:text-amber-300" />
            <AlertTitle className="text-amber-900 dark:text-amber-100">Modo visitante</AlertTitle>
            <AlertDescription className="text-amber-900/90 dark:text-amber-100/90">
              {VISITOR_READONLY_MSG} Você pode consultar torres, perfis e histórico; exporte relatórios pelas páginas do menu.
            </AlertDescription>
          </Alert>
        )}
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 mb-6">
                      <Link href="/"><Button variant="ghost" className="gap-1.5 text-muted-foreground h-10 text-sm"><ArrowLeft className="w-4 h-4" />Dashboard</Button></Link>
          <span className="text-muted-foreground">/</span>
          <span className={`text-sm font-semibold px-2 py-0.5 rounded-full ${badgeClass}`}>{nomeTorreUi}</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Tower + Andares */}
          <div className="lg:col-span-1 space-y-4">
            {/* Torre info */}
            <div className="bg-card rounded-xl shadow-sm border p-4">
              <h2 className="font-display font-bold text-lg">{nomeTorreUi}</h2>
              <p className="text-xs text-muted-foreground mb-3">
                N.º {typeof torre.numeroTorre === 'number' ? torre.numeroTorre : '—'} &middot; {torre.andares} andares &middot; {faseLabelExibicao}
                {isMicroverdes
                  ? ` · ${estruturaFaseParaProjeto(projetoTipo, torre.fase, torre.estruturaOverride ?? null).perfis} bandejas/andar`
                  : isMudas
                    ? ` · ${estruturaFaseParaProjeto(projetoTipo, 'mudas', torre.estruturaOverride ?? null).perfis} bandejas · ${CELULAS_PADRAO_BANDEJA_MUDAS} células`
                    : ` · ${estruturaFaseParaProjeto(projetoTipo, torre.fase, torre.estruturaOverride ?? null).perfis}×${estruturaFaseParaProjeto(projetoTipo, torre.fase, torre.estruturaOverride ?? null).furosPorPerfil} furos`}
              </p>
              <div className={`grid ${torreComModoColheita ? 'grid-cols-2' : 'grid-cols-1'} gap-2 text-center`}>
                <div className="p-2 bg-emerald-50 rounded-lg">
                  <p className="font-display font-bold text-lg text-emerald-700 dark:text-emerald-300">{totalPlantasTorre}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {isMudas ? (isMicroverdes ? 'Bandejas ativas' : torreEhMudasBandeja(torre) ? 'Células' : 'Perfis ativos') : 'Plantas ativas'}
                  </p>
                </div>
                {torreComModoColheita && (
                  <div className="p-2 bg-amber-50 rounded-lg">
                    <p className="font-display font-bold text-lg text-amber-700">{totalColhidasTorre}</p>
                    <p className="text-[10px] text-muted-foreground">Colhidas</p>
                  </div>
                )}
              </div>
              {manutencoesTorre.length > 0 && (
                <div className="mt-3 p-2 bg-red-50 rounded-lg flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-red-600" />
                  <span className="text-xs text-red-700 font-semibold">{manutencoesTorre.length} manutenção(ões) pendente(s)</span>
                </div>
              )}
            </div>

            {/* Andares list */}
            <div className="bg-card rounded-xl shadow-sm border overflow-hidden">
              <div className="p-3 border-b space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-semibold text-sm">Andares</h3>
                  {qtdPendentesLavagem > 0 && !isReadOnly ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1.5 text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:text-emerald-300 dark:border-emerald-700 dark:hover:bg-emerald-950/40"
                      disabled={mutations.updateAndar.isPending}
                      onClick={() => void handleMarcarLavadoTorreToda()}
                      title="Marca lavagem em todos os andares pendentes desta torre"
                    >
                      <Droplet className="w-3.5 h-3.5" />
                      Lavar torre toda
                      <span className="tabular-nums text-muted-foreground">
                        ({qtdPendentesLavagem})
                      </span>
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="max-h-[500px] overflow-y-auto">
                {andares.map((andar) => {
                  const plantadas = contarPlantasAndar(andar, torre.fase, tipoContagem, celulasMudas);
                  const precisaLavar = andarPrecisaLavagem(andar);
                  const isSelected = andar.id === selectedAndar;
                  const maxSlots = capacidadeAndar(torre.fase, projetoTipo, torre.estruturaOverride ?? null);

                  const perfisAtivos = (andar.perfis || []).filter((p) => p.ativo && p.variedadeId);
                  const varNomesSet = new Set<string>();
                  perfisAtivos.forEach((p) => {
                    const v = data.variedades.find((vr) => vr.id === p.variedadeId);
                    if (v?.nome) varNomesSet.add(v.nome);
                  });
                  const varNomes = Array.from(varNomesSet);

                  // Calcular status por perfil
                  const perfisAtivosAll = (andar.perfis || []).filter((p) => p.ativo);
                  let perfisProntos = 0;
                  let perfisQuase = 0;
                  let perfisComData = 0;
                  perfisAtivosAll.forEach((p) => {
                    const dateStr = p.dataEntrada || andar.dataEntrada;
                    if (!dateStr) return;
                    perfisComData++;
                    const r = diasRestantes(
                      dateStr,
                      torre.fase,
                      p.variedadeId || undefined,
                      data.variedades,
                      cicloPrazoOptsFromFazenda(data),
                    );
                    if (r !== null && r <= 0) perfisProntos++;
                    else if (r !== null && r <= 3) perfisQuase++;
                  });

                  // Dot color baseado no status por perfil
                  let dotColor = 'bg-gray-300';
                  if (precisaLavar) dotColor = 'bg-red-500 animate-pulse';
                  else if (perfisProntos > 0 && perfisProntos === perfisAtivosAll.length) dotColor = 'bg-red-500';
                  else if (perfisProntos > 0) dotColor = 'bg-orange-500'; // parcial
                  else if (perfisQuase > 0) dotColor = 'bg-amber-500';
                  else if (perfisComData > 0) dotColor = 'bg-emerald-500';

                  return (
                      <button
                      key={andar.id}
                      type="button"
                      onClick={() => setSelectedAndar(andar.id === selectedAndar ? null : andar.id)}
                      className={`w-full text-left px-3 py-3 sm:py-2.5 border-b last:border-b-0 transition-all text-xs min-h-[44px] ${
                        isSelected ? 'bg-primary/10' : 'hover:bg-muted/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                          <span className="font-semibold">A{andar.numero}</span>
                          {perfisProntos > 0 && perfisAtivosAll.length > 0 && (
                            <span className="text-[10px] text-red-600 font-semibold">
                              {perfisProntos}/{perfisAtivosAll.length}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {plantadas > 0 && (
                            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">{plantadas}/{maxSlots}</span>
                          )}
                          {precisaLavar && (
                            <span className="text-[10px] bg-red-100 text-red-700 px-1 py-0.5 rounded font-semibold">LAVAR</span>
                          )}
                          {varNomes.length > 0 && (
                            <span className="text-[10px] text-muted-foreground truncate max-w-[80px]">
                              {varNomes.join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Detail panels */}
          <div className="lg:col-span-2 space-y-6">
            {/* Caixa d'água */}
            {caixa && (
              <motion.div id="caixa-agua" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card rounded-xl shadow-sm border overflow-hidden scroll-mt-20">
                <div className="p-4 border-b flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Droplets className="w-5 h-5 text-blue-500" />
                    <div>
                      <h3 className="font-display font-bold text-sm">{caixa.nome}</h3>
                      <p className="text-[10px] text-muted-foreground">EC ideal: {fConfig.ecMin}-{fConfig.ecMax} | pH ideal: {fConfig.phMin}-{fConfig.phMax}</p>
                    </div>
                  </div>
                  {ultimaMedicao && (
                    <div className="text-right">
                      <div className="flex items-center gap-2">
                        <span className={`text-sm font-bold ${ecForaRange(ultimaMedicao.ec, torre.fase, data.fasesConfig) !== 'ok' ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          EC {ultimaMedicao.ec}
                        </span>
                        <span className={`text-sm font-bold ${phForaRange(ultimaMedicao.ph, torre.fase, data.fasesConfig) !== 'ok' ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          pH {ultimaMedicao.ph}
                        </span>
                      </div>
                      <p className={`text-[10px] ${idadeMedicaoTexto(ultimaMedicao.dataHora).recente ? 'text-muted-foreground' : 'font-semibold text-red-700'}`}>
                        {idadeMedicaoTexto(ultimaMedicao.dataHora).texto} · {formatarDataHora(ultimaMedicao.dataHora)}
                      </p>
                    </div>
                  )}
                </div>

                <div className="p-4">
                  {torresMesmaCaixa.length > 0 && (
                    <Alert className="mb-3 border-blue-200 bg-blue-50/80 text-blue-950 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-50">
                      <Info className="text-blue-600 dark:text-blue-300" />
                      <AlertTitle>Caixa compartilhada</AlertTitle>
                      <AlertDescription className="text-blue-900/90 dark:text-blue-100/90">
                        <p>
                          Esta caixa abastece também{' '}
                          {torresMesmaCaixa.map((t, i) => (
                            <span key={t.id}>
                              {i > 0 && (i < torresMesmaCaixa.length - 1 ? ', ' : ' e ')}
                              <Link href={`/torre/${t.id}`} className="font-semibold underline underline-offset-2 hover:no-underline">
                                {t.nome}
                              </Link>
                            </span>
                          ))}
                          . Uma medição ou aplicação aqui vale para todas — não é necessário repetir em cada torre.
                        </p>
                      </AlertDescription>
                    </Alert>
                  )}
                  {/* Circuito vasos comunicantes (maturação) */}
                  {isMaturacao && caixa.circuito && caixa.circuito !== 'normal' && (
                    <Alert className={`mb-3 ${
                      caixa.circuito === 'isolado'
                        ? 'border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-50'
                        : 'border-teal-300 bg-teal-50/80 text-teal-950 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-50'
                    }`}>
                      <Droplets className={caixa.circuito === 'isolado' ? 'text-amber-600 dark:text-amber-300' : 'text-teal-600 dark:text-teal-300'} />
                      <AlertTitle>
                        {caixa.circuito === 'conectado'
                          ? `Circuito conectado — principal ${caixa.caixaPrincipalId ? data.caixasAgua.find(c => c.id === caixa.caixaPrincipalId)?.nome ?? 'Maturação Principal' : 'Maturação Principal'} (${
                              data.caixasAgua.find(c => c.id === caixa.caixaPrincipalId)?.volumeLitros ?? 3000
                            } L)`
                          : `Isolada — aplicações individuais nesta caixa (${caixa.volumeLitros ?? 500} L)`}
                      </AlertTitle>
                      <AlertDescription>
                        {caixa.circuito === 'conectado'
                          ? 'EC/pH medem na caixa principal. Aplicações de rotina vão para a principal.'
                          : 'Caixa desconectada do circuito. Medição e aplicação ficam nesta caixa (isolada).'}
                        {!isReadOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="ml-2 h-7 text-xs"
                            onClick={() => {
                              const dbId = resolver.caixaSlugToId.get(caixa.id);
                              if (!dbId) { toast.error('Caixa não encontrada'); return; }
                              const novoCircuito = caixa.circuito === 'conectado' ? 'isolado' : 'conectado';
                              setCircuitoMut.mutate({ caixaAguaId: dbId, circuito: novoCircuito as 'conectado' | 'isolado' });
                            }}
                          >
                            {caixa.circuito === 'conectado' ? '🔒 Isolar' : '🔗 Religar'}
                          </Button>
                        )}
                      </AlertDescription>
                    </Alert>
                  )}

                  <Tabs value={abaCaixa} onValueChange={setAbaCaixa}>
                    <TabsList className="w-full mb-3">
                      <TabsTrigger value="medir" className="flex-1 text-xs">Medição</TabsTrigger>
                      <TabsTrigger value="aplicar" className="flex-1 text-xs">Aplicação</TabsTrigger>
                      <TabsTrigger value="historico" className="flex-1 text-xs">Histórico</TabsTrigger>
                    </TabsList>

                    <TabsContent value="medir">
                      <form onSubmit={handleAddMedicao} className="space-y-3" style={isReadOnly ? { pointerEvents: 'none', opacity: 0.55 } : undefined}>
                        <div className="grid grid-cols-3 gap-3">
                          <div><Label className="text-xs">EC *</Label><Input name="ec" type="number" step="0.01" placeholder="Ex: 1.1" className="h-9 text-sm" required /></div>
                          <div><Label className="text-xs">pH *</Label><Input name="ph" type="number" step="0.01" placeholder="Ex: 5.9" className="h-9 text-sm" required /></div>
                          <div><Label className="text-xs">Temp. água (°C) *</Label><Input name="temperaturaAgua" type="number" step="0.1" placeholder="Ex: 22" className="h-9 text-sm" required /></div>
                        </div>
                        <div><Label className="text-xs">Data/Hora</Label><Input name="dataHora" type="datetime-local" defaultValue={localDatetime} className="h-9 text-sm" required /></div>
                        <Button type="submit" size="sm" className="w-full">Registrar Medição</Button>
                      </form>
                    </TabsContent>

                    <TabsContent value="aplicar">
                      <form onSubmit={handleAddAplicacaoCaixa} className="space-y-3" style={isReadOnly ? { pointerEvents: 'none', opacity: 0.55 } : undefined}>
                        <div><Label className="text-xs">Tipo</Label>
                          <Select value={tipoCaixa} onValueChange={setTipoCaixa}><SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Selecione..." /></SelectTrigger><SelectContent>{TIPOS_APLICACAO_CAIXA.map((t) => (<SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>))}</SelectContent></Select>
                        </div>
                        <div><Label className="text-xs">Produto</Label><Input name="produto" placeholder="Ex: Ácido fosfórico" className="h-9 text-sm" required /></div>
                        <div><Label className="text-xs">Quantidade</Label><Input name="quantidade" placeholder="Ex: 5ml" className="h-9 text-sm" /></div>
                        <div><Label className="text-xs">Data/Hora</Label><Input name="dataHora" type="datetime-local" defaultValue={localDatetime} className="h-9 text-sm" required /></div>
                        <Button type="submit" size="sm" className="w-full">Registrar Aplicação</Button>
                      </form>
                    </TabsContent>

                    <TabsContent value="historico">
                      <div className="max-h-64 overflow-y-auto space-y-2">
                        {historicoCaixa.length === 0 && (
                          <p className="text-xs text-muted-foreground text-center py-4">Nenhum registro ainda.</p>
                        )}
                        {historicoCaixa
                          .slice(0, 20)
                          .map((item) => (
                            <div key={item.id} className="flex items-center justify-between p-2 rounded-lg bg-muted/50 text-xs">
                              {item._type === 'medicao' ? (
                                <div>
                                  <p className="font-medium">
                                    EC <span className={ecForaRange((item as MedicaoCaixa).ec, torre.fase, data.fasesConfig) !== 'ok' ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}>{(item as MedicaoCaixa).ec}</span>
                                    {' · '}
                                    pH <span className={phForaRange((item as MedicaoCaixa).ph, torre.fase, data.fasesConfig) !== 'ok' ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}>{(item as MedicaoCaixa).ph}</span>
                                    {(item as MedicaoCaixa).temperaturaAgua != null ? (
                                      <>
                                        {' · '}
                                        Temp. {(item as MedicaoCaixa).temperaturaAgua}°C
                                      </>
                                    ) : null}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground">
                                    Medição · {formatarDataHora(item.dataHora)}
                                    {caixasHistorico.length > 1 ? ` · ${item.caixaNome}` : ''}
                                  </p>
                                </div>
                              ) : (
                                <div>
                                  <p className="font-medium">{(item as AplicacaoCaixa).produto} ({(item as AplicacaoCaixa).quantidade})</p>
                                  <p className="text-[10px] text-muted-foreground">
                                    {TIPOS_APLICACAO_CAIXA.find((t) => t.value === (item as AplicacaoCaixa).tipo)?.label ?? (item as AplicacaoCaixa).tipo} · {formatarDataHora(item.dataHora)}
                                    {caixasHistorico.length > 1 ? ` · ${item.caixaNome}` : ''}
                                  </p>
                                </div>
                              )}
                              <div className="flex items-center gap-0.5 shrink-0">
                                {item._type === 'medicao' && podeCorrigirMedicao && (
                                  <button
                                    type="button"
                                    title="Corrigir medição"
                                    onClick={() => openEditMedicao(item as MedicaoCaixa)}
                                    className="text-muted-foreground hover:text-foreground p-2 min-w-[36px] min-h-[36px] flex items-center justify-center"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                )}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    title="Remover"
                                    onClick={() => item._type === 'medicao' ? handleDeleteMedicao(item.id) : handleDeleteAplicacaoCaixa(item.id)}
                                    className="text-muted-foreground hover:text-destructive p-2 min-w-[36px] min-h-[36px] flex items-center justify-center"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    </TabsContent>
                  </Tabs>
                </div>
              </motion.div>
            )}

            <Dialog open={!!editMedicao} onOpenChange={(open) => { if (!open) setEditMedicao(null); }}>
              <DialogContent className="max-w-sm">
                <DialogHeader>
                  <DialogTitle className="font-display">Corrigir medição</DialogTitle>
                </DialogHeader>
                <p className="text-xs text-muted-foreground">
                  Os valores anteriores ficam salvos na auditoria. Use para corrigir lançamentos invertidos (EC/pH).
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label className="text-xs">EC *</Label>
                    <Input value={editMedicaoEc} onChange={(e) => setEditMedicaoEc(e.target.value)} type="number" step="0.01" className="h-9 text-sm" />
                  </div>
                  <div>
                    <Label className="text-xs">pH *</Label>
                    <Input value={editMedicaoPh} onChange={(e) => setEditMedicaoPh(e.target.value)} type="number" step="0.01" className="h-9 text-sm" />
                  </div>
                  <div>
                    <Label className="text-xs">Temp. °C *</Label>
                    <Input value={editMedicaoTemp} onChange={(e) => setEditMedicaoTemp(e.target.value)} type="number" step="0.1" className="h-9 text-sm" />
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Data/Hora</Label>
                  <Input value={editMedicaoDataHora} onChange={(e) => setEditMedicaoDataHora(e.target.value)} type="datetime-local" className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">Motivo da correção</Label>
                  <Input
                    value={editMedicaoMotivo}
                    onChange={(e) => setEditMedicaoMotivo(e.target.value)}
                    placeholder="Ex: EC e pH lançados invertidos"
                    className="h-9 text-sm"
                    maxLength={255}
                  />
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setEditMedicao(null)}>Cancelar</Button>
                  <Button type="button" onClick={handleSaveEditMedicao} disabled={mutations.updateMedicaoCaixa.isPending}>
                    {mutations.updateMedicaoCaixa.isPending ? 'Salvando…' : 'Salvar correção'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* Andar selecionado — Painel UNIFICADO (oculto no modo transplantio) */}
            {andarSelecionado && !showTransplantioSmart && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card rounded-xl shadow-sm border overflow-hidden">
                <div className="p-4 border-b flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <Leaf className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <h3 className="font-display font-bold text-sm">Andar {andarSelecionado.numero}</h3>
                    </div>
                    {andarSelecionado.dataEntrada && (
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {diasDecorridos(andarSelecionado.dataEntrada, cicloPrazoOptsFromFazenda(data))}d decorridos
                        {(() => {
                          const varId = variedadePrincipalAndar(andarSelecionado);
                          const prev = dataPrevista(
                            andarSelecionado.dataEntrada,
                            torre.fase,
                            varId,
                            data.variedades,
                            cicloPrazoOptsFromFazenda(data),
                          );
                          return prev ? ` · ${labelPrevisao(torre.fase, projetoTipo)}: ${formatarData(prev)}` : '';
                        })()}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                  {torre.fase !== 'maturacao' && (
                    <Button
                      className="text-xs gap-1.5 h-9 px-3 bg-emerald-600 hover:bg-emerald-700"
                      disabled={isReadOnly}
                      onClick={() => setShowTransplantioSmart(true)}
                    >
                      <Sprout className="w-4 h-4" /> Transplantar
                    </Button>
                  )}
                    <Button variant="outline" className="text-xs gap-1.5 h-9 px-3" disabled={isReadOnly} onClick={() => { setShowMover(true); setMoverTipo('andar'); setMoverDestinoTorre(''); setMoverDestinoAndar(''); setMoverDestinoPerfilIndex(''); }}>
                      <ArrowRightLeft className="w-4 h-4" /> Mover
                    </Button>
                    {isAdmin ? (
                    <Button variant="ghost" className="text-xs text-destructive h-9 px-3" disabled={isReadOnly} onClick={handleClearAndar}>
                      <Trash2 className="w-4 h-4 mr-1" /> Limpar
                    </Button>
                    ) : null}
                  </div>
                </div>

                {/* Alerta lavagem */}
                {andarPrecisaLavagem(andarSelecionado) && (
                  <div className="mx-4 mt-3 p-3 bg-red-50 border border-red-200 rounded-lg flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      <Droplet className="w-4 h-4 text-red-600 animate-pulse shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-red-700">
                          {isMicroverdes ? 'Lavagem de bandejas pendente!' : 'Lavagem de Perfis Pendente!'}
                        </p>
                        <p className="text-[10px] text-red-600">
                          Colheita total em {formatarData(andarSelecionado.dataColheitaTotal || null)}
                          {qtdPendentesLavagem > 1
                            ? ` · ${qtdPendentesLavagem} andares pendentes na torre`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button
                        variant="outline"
                        className="text-sm gap-1.5 h-9 px-3 text-emerald-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                        disabled={isReadOnly || mutations.updateAndar.isPending}
                        onClick={handleMarcarLavado}
                      >
                        <CheckCircle2 className="w-3 h-3" /> Marcar Lavado
                      </Button>
                      {qtdPendentesLavagem > 1 ? (
                        <Button
                          variant="default"
                          className="text-sm gap-1.5 h-9 px-3 bg-emerald-600 hover:bg-emerald-700"
                          disabled={isReadOnly || mutations.updateAndar.isPending}
                          onClick={() => void handleMarcarLavadoTorreToda()}
                        >
                          <Droplet className="w-3 h-3" /> Torre toda
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}

                {/* Banner de alerta: perfis prontos para ação */}
                {(() => {
                  const perfisAtivos = (andarSelecionado.perfis || []).filter((p) => p.ativo);
                  const prontos = perfisAtivos.filter((p) => {
                    const dateStr = p.dataEntrada || andarSelecionado.dataEntrada;
                    if (!dateStr) return false;
                    const rest = diasRestantes(
                      dateStr,
                      torre.fase,
                      p.variedadeId || undefined,
                      data.variedades,
                      cicloPrazoOptsFromFazenda(data),
                    );
                    return rest !== null && rest <= 0;
                  });
                  if (prontos.length === 0) return null;
                  const acao =
                    isMicroverdes && torre.fase !== 'mudas' ? 'colheita' : torre.fase === 'maturacao' ? 'colheita' : 'transplantar';
                  const nomes = prontos.map((p) => labelPosicaoProducao(isMicroverdes ? 'microverdes' : projetoTipo, p.perfilIndex)).join(', ');
                  return (
                    <div className="mx-4 mt-3 p-3 bg-red-50 border-2 border-red-300 rounded-lg animate-pulse">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                        <div>
                          <p className="text-sm font-bold text-red-700">
                            {isMicroverdes
                              ? `${prontos.length} bandeja(s) pronta(s) para ${acao}!`
                              : `${prontos.length} perfil(is) pronto(s) para ${acao}!`}
                          </p>
                          <p className="text-xs text-red-600 mt-0.5">
                            {isMicroverdes ? 'Posições: ' : 'Perfis: '}{nomes}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="p-4">
                  {/* Data de entrada (aplica a todos os perfis) */}
                  <form onSubmit={handleUpdateAndar} className="mb-4 p-3 bg-muted/30 rounded-lg border border-dashed space-y-3" style={isReadOnly ? { pointerEvents: 'none', opacity: 0.55 } : undefined}>
                    {modoFuros === 'transplantio' && (
                      <PlantioModoDataSelector
                        value={modoDataPlantio}
                        onChange={setModoDataPlantio}
                        fase={torre.fase}
                        projetoTipo={projetoTipo}
                      />
                    )}
                    {/* Data em massa só quando faz sentido; em mudas FV a edição fica no grid único abaixo */}
                    {!usandoVariedadeIndividual && (
                      <div className="flex items-end gap-3">
                        <div className="flex-1">
                          <Label className="text-xs">
                            {modoFuros === 'transplantio'
                              ? `${labelCampoDataPlantio(modoDataPlantio, torre.fase, projetoTipo)}${
                                  isMicroverdes ? ' (todas as bandejas)' : ' (todos os perfis)'
                                }`
                              : isMicroverdes
                                ? 'Data de entrada (todas as bandejas)'
                                : 'Data de Entrada (todos os perfis)'}
                          </Label>
                          <Input
                            name="dataEntrada"
                            type="date"
                            defaultValue={valorCampoDataPlantio(
                              modoFuros === 'transplantio' ? modoDataPlantio : 'plantio',
                              andarSelecionado.dataEntrada,
                              torre.fase,
                              variedadePrincipalAndar(andarSelecionado) ?? undefined,
                              data.variedades,
                              cicloOpts,
                            )}
                            className="h-10 text-sm"
                            key={`${andarSelecionado.id}-date-${modoDataPlantio}-${andarSelecionado.dataEntrada || 'empty'}`}
                          />
                        </div>
                        <Button type="submit" className="h-10 text-sm px-4">Salvar Data</Button>
                      </div>
                    )}
                    {usandoVariedadeIndividual && (
                      <p className="text-xs text-muted-foreground">
                        {isMicroverdes
                          ? 'Variedade distinta por bandeja — ajuste data em cada posição no grid abaixo.'
                          : 'Variedade distinta por perfil — ajuste data em cada posição no grid abaixo.'}
                      </p>
                    )}

                    {/* Só resumo; edição de data/qtd fica no grid único (todas as fases) */}
                    {(() => {
                      const perfisAtivos = (andarSelecionado.perfis || []).filter((p) => p.ativo);
                      if (perfisAtivos.length === 0) return null;

                      const perfilStatuses = perfisAtivos.map((p) => {
                        const dateStr = p.dataEntrada || andarSelecionado.dataEntrada;
                        if (!dateStr) return { rest: null as number | null };
                        const rest = diasRestantes(
                          dateStr,
                          torre.fase,
                          p.variedadeId || undefined,
                          data.variedades,
                          cicloPrazoOptsFromFazenda(data),
                        );
                        return { rest };
                      });

                      const prontos = perfilStatuses.filter((s) => s.rest !== null && s.rest <= 0).length;
                      const quaseProntos = perfilStatuses.filter((s) => s.rest !== null && s.rest > 0 && s.rest <= 3).length;
                      const emProcesso = perfilStatuses.filter((s) => s.rest !== null && s.rest > 3).length;
                      const semData = perfilStatuses.filter((s) => s.rest === null).length;
                      const total = perfilStatuses.length;
                      if (prontos + quaseProntos + emProcesso + semData === 0) return null;

                      return (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {prontos > 0 && (
                            <div className="p-1.5 rounded bg-red-50 border border-red-200 text-center">
                              <p className="text-[10px] text-red-600 font-medium">{labelPrevisao(torre.fase, projetoTipo)}</p>
                              <p className="font-display font-bold text-base text-red-700">{prontos}/{total}</p>
                            </div>
                          )}
                          {quaseProntos > 0 && (
                            <div className="p-1.5 rounded bg-amber-50 border border-amber-200 text-center">
                              <p className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">Quase Prontos</p>
                              <p className="font-display font-bold text-base text-amber-700">{quaseProntos}/{total}</p>
                            </div>
                          )}
                          {emProcesso > 0 && (
                            <div className="p-1.5 rounded bg-emerald-50 border border-emerald-200 text-center">
                              <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">Em Processo</p>
                              <p className="font-display font-bold text-base text-emerald-700 dark:text-emerald-300">{emProcesso}/{total}</p>
                            </div>
                          )}
                          {semData > 0 && (
                            <div className="p-1.5 rounded bg-background text-center">
                              <p className="text-[10px] text-muted-foreground">Sem Data</p>
                              <p className="font-display font-bold text-base text-muted-foreground">{semData}/{total}</p>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </form>

                  {/* Barra de ações em massa (seleção múltipla) */}
                  {andarSelecionado && !isReadOnly && (
                    <div className="mb-4 p-3 bg-muted/30 rounded-lg border border-dashed space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Button
                            type="button"
                            variant={selectionMode ? 'default' : 'outline'}
                            className="h-9 text-xs gap-2"
                            onClick={() => {
                              setSelectionMode((v) => !v);
                              setSelectedPerfis(new Set());
                              setLastClickedPerfil(null);
                            }}
                          >
                            {selectionMode ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                            Seleção em massa
                          </Button>
                          {selectionMode && (
                            <Button
                              type="button"
                              variant="outline"
                              className="h-9 text-xs"
                              onClick={() => {
                                const estrutura = estruturaFaseParaProjeto(projetoTipo, torre.fase, torre.estruturaOverride ?? null);
                                setSelectedPerfis(new Set(Array.from({ length: estrutura.perfis }, (_, i) => i)));
                              }}
                            >
                              {isMicroverdes ? 'Selecionar todas' : 'Selecionar todos'}
                            </Button>
                          )}
                          {undoPayload && (
                            <Button
                              type="button"
                              variant="outline"
                              className="h-9 text-xs gap-2"
                              onClick={handleUndo}
                            >
                              <Undo2 className="w-4 h-4" />
                              Desfazer
                            </Button>
                          )}
                        </div>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button type="button" className="text-muted-foreground hover:text-foreground">
                              <HelpCircle className="w-4 h-4" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs text-xs">
                            <p className="font-semibold">Como selecionar</p>
                            <p className="mt-1">
                              {isMicroverdes
                                ? <>Clique para 1 bandeja, <b>Shift</b> para intervalo, <b>Ctrl</b> para múltiplas.</>
                                : <>Clique para 1 perfil, <b>Shift</b> para intervalo, <b>Ctrl</b> para múltiplos.</>}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </div>

                      {selectionMode && (
                        <>
                          {modoFuros === 'transplantio' && (
                            <PlantioModoDataSelector
                              value={modoDataPlantio}
                              onChange={setModoDataPlantio}
                              fase={torre.fase}
                              projetoTipo={projetoTipo}
                              className="mb-2"
                            />
                          )}
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            <div className="space-y-1">
                              <Label className="text-xs">Variedade</Label>
                              <Select value={bulkVariedade} onValueChange={setBulkVariedade}>
                                <SelectTrigger className="h-9 text-xs">
                                  <SelectValue placeholder="Escolher variedade..." />
                                </SelectTrigger>
                                <SelectContent>
                                  {data.variedades.map((v) => (
                                    <SelectItem key={v.id} value={v.id} className="text-sm py-2">
                                      {v.nome}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">
                                {modoFuros === 'transplantio'
                                  ? labelCampoDataPlantio(modoDataPlantio, torre.fase, projetoTipo)
                                  : 'Data de entrada'}
                              </Label>
                              <Input
                                type="date"
                                value={bulkDataEntrada}
                                onChange={(e) => setBulkDataEntrada(e.target.value)}
                                className="h-9 text-xs"
                              />
                            </div>
                            <div className="flex flex-wrap gap-2 items-end">
                              <Button
                                type="button"
                                className="h-9 text-xs bg-emerald-600 hover:bg-emerald-700"
                                onClick={async () => {
                                  const varDbId = bulkVariedade ? (resolver.varSlugToId.get(bulkVariedade) ?? null) : null;
                                  const dt = bulkDataEntrada
                                    ? resolverDataPlantio(
                                        bulkDataEntrada,
                                        bulkVariedade || variedadePrincipalAndar(andarSelecionado!),
                                      )
                                    : null;
                                  if (bulkDataEntrada && !dt) return;
                                  if (isMudas && !isMicroverdes && bulkVariedade && varDbId != null) {
                                    const indices = getSelectedIndices();
                                    if (indices.length === 0) {
                                      toast.error('Selecione perfis primeiro');
                                      return;
                                    }
                                    const valid = validarBulkAntes({
                                      vaiAtivar: true,
                                      variedadeIdDb: varDbId,
                                      dataEntrada: dt,
                                    });
                                    if (!valid.ok) { toast.error(valid.reason); return; }
                                    const totalPlanejado = quantidadePlanejadaMudasPorVariedade(bulkVariedade);
                                    const quantidades = totalPlanejado != null
                                      ? distribuirQuantidadeMudas(totalPlanejado, indices.length)
                                      : indices.map(() => quantidadeInicialPerfilMudas(bulkVariedade));
                                    snapshotUndoForPerfis(andarSelecionado!, indices, 'Perfis ativados');
                                    await mutations.batchUpdatePerfis.mutateAsync({
                                      andarId: resolver.andarFrontIdToDbId.get(andarSelecionado!.id)!,
                                      updates: indices.map((perfilIndex, i) => ({
                                        perfilIndex,
                                        ativo: true,
                                        variedadeId: varDbId,
                                        dataEntrada: dt,
                                        quantidadePlantas: quantidades[i] ?? quantidadeInicialPerfilMudas(bulkVariedade),
                                      })),
                                    } as any);
                                    toast.success('Perfis ativados com quantidade do planejamento');
                                    return;
                                  }
                                  await applyBulkToSelection({ ativo: true, variedadeId: varDbId, dataEntrada: dt }, 'Perfis ativados');
                                }}
                              >
                                Ativar
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                className="h-9 text-xs"
                                onClick={async () => {
                                  const varDbId = bulkVariedade ? (resolver.varSlugToId.get(bulkVariedade) ?? null) : null;
                                  const dt = bulkDataEntrada
                                    ? resolverDataPlantio(
                                        bulkDataEntrada,
                                        bulkVariedade || variedadePrincipalAndar(andarSelecionado!),
                                      )
                                    : null;
                                  if (bulkDataEntrada && !dt) return;
                                  await applyBulkToSelection(
                                    {
                                      ...(varDbId !== null ? { variedadeId: varDbId } : {}),
                                      ...(bulkDataEntrada ? { dataEntrada: dt } : {}),
                                    },
                                    'Perfis atualizados'
                                  );
                                }}
                              >
                                Trocar/Definir
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                className="h-9 text-xs text-destructive"
                                onClick={clearSelectedPerfis}
                              >
                                Esvaziar
                              </Button>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            <Button
                              type="button"
                              variant="outline"
                              className="h-9 text-xs gap-2"
                              onClick={() => {
                                const idx = andares.findIndex((a) => a.id === andarSelecionado.id);
                                const prev = andares[idx + 1]; // lista desc
                                if (!prev) { toast.error('Não há andar anterior para copiar'); return; }
                                copyFromAndar(prev.id);
                              }}
                            >
                              <Copy className="w-4 h-4" />
                              Copiar do andar anterior
                            </Button>
                            <Select onValueChange={(val) => copyFromAndar(val)}>
                              <SelectTrigger className="h-9 text-xs w-[220px]">
                                <SelectValue placeholder="Copiar de outro andar..." />
                              </SelectTrigger>
                              <SelectContent>
                                {andares.map((a) => (
                                  <SelectItem key={a.id} value={a.id}>
                                    Andar {a.numero}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Modo selector */}
                  <div className="flex gap-2 mb-3">
                    {(isReadOnly ? (['visualizacao'] as const) : modosDisponiveis).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={isReadOnly && m !== 'visualizacao'}
                        onClick={() => !isReadOnly && setModoFuros(m)}
                        className={`flex-1 py-2.5 sm:py-2 rounded-lg text-sm sm:text-xs font-semibold border transition-colors min-h-[40px] ${
                          modoFuros === m
                            ? m === 'transplantio' ? 'bg-emerald-100 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:bg-emerald-950/55 dark:border-emerald-700'
                            : m === 'colheita' ? 'bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-950/55 dark:text-amber-300 dark:border-amber-700'
                            : 'bg-primary/10 text-primary border-primary/30'
                            : 'bg-muted text-muted-foreground border-border hover:bg-accent'
                        }`}
                      >
                        {modoLabels[m]}
                      </button>
                    ))}
                  </div>
                  {modoFuros === 'colheita' ? (
                    <p className="mb-3 text-xs">
                      <Link href={hrefBpf('tr-fit6')} className="font-medium text-primary hover:underline">
                        FIT-TR-007 Colheita
                      </Link>
                    </p>
                  ) : modoFuros === 'transplantio' ? (
                    <p className="mb-3 text-xs">
                      <Link href={hrefBpf('tr-fit5')} className="font-medium text-primary hover:underline">
                        FIT-TR-006 Transplantios
                      </Link>
                    </p>
                  ) : null}

                  {/* Botão de Registrar Colheita (quando modo colheita) */}
                  {modoFuros === 'colheita' && torreComModoColheita && andarSelecionado && contarColhidasAndar(andarSelecionado, torre.fase, projetoTipo) > 0 && (
                    <div className="mb-3">
                      <Button
                        className="w-full bg-amber-600 hover:bg-amber-700 gap-1.5"
                        disabled={isReadOnly}
                        onClick={() => setShowColheita(true)}
                      >
                        <Scissors className="w-4 h-4" />
                        Registrar Colheita ({contarColhidasAndar(andarSelecionado, torre.fase, projetoTipo)} bandejas)
                      </Button>
                    </div>
                  )}

                  {/* Grid de perfis/furos */}
                  <PerfilFurosGrid
                    furos={andarSelecionado.furos || []}
                    perfis={andarSelecionado.perfis || gerarPerfisIniciais(torre.fase, projetoTipo)}
                    fase={torre.fase}
                    projetoTipo={projetoTipo}
                    estruturaOverride={torre.estruturaOverride ?? null}
                    readOnly={isReadOnly}
                    modo={modoFuros}
                    variedades={data.variedades}
                    cicloOpts={cicloPrazoOptsFromFazenda(data)}
                    andarDataEntrada={andarSelecionado.dataEntrada}
                    selectionMode={selectionMode}
                    selectedPerfis={selectedPerfis}
                    onSelectPerfil={handleSelectPerfil}
                    onFuroToggle={handleFuroToggle}
                    onPerfilToggle={handlePerfilToggle}
                    onPerfilInspect={(perfilIndex) => setPerfilHistoricoIndex(perfilIndex)}
                    onPerfilVariedadeChange={handlePerfilVariedadeChange}
                    onPerfilDataChange={handleUpdatePerfilData}
                    onPerfilQuantidadeChange={
                      isMudas && !isMicroverdes
                        ? handleUpdatePerfilQuantidadeMudas
                        : undefined
                    }
                    onPerfilSetPreenchidos={handlePerfilSetPreenchidos}
                    onAndarTodo={handleAndarTodo}
                    onAndarVariedadeTodos={handleAndarVariedadeTodos}
                    modoDataPlantio={modoFuros === 'transplantio' ? modoDataPlantio : 'plantio'}
                  />


                </div>
              </motion.div>
            )}

            {/* Colheita dialog */}
            <Dialog
              open={perfilHistoricoIndex != null}
              onOpenChange={(open) => {
                if (!open) {
                  setEventoDataEdicao(null);
                  setPerfilHistoricoIndex(null);
                }
              }}
            >
              <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="font-display">
                    Histórico do {termoUnidadeProducao(projetoTipo).singular} {perfilHistoricoIndex != null ? perfilHistoricoIndex + 1 : ''}
                  </DialogTitle>
                </DialogHeader>
                {historicoPerfil.isLoading ? (
                  <p className="text-sm text-muted-foreground">Carregando histórico do lote...</p>
                ) : (historicoPerfil.data?.length ?? 0) === 0 ? (
                  <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    Esta posição está vazia ou ainda não possui lote rastreável.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {historicoPerfil.data?.map((entry, idx) => {
                      const { lote, eventos, timeline } = entry as {
                        lote: { id: number; codigo: string; variedadeNome: string; status: string; quantidadeAtual: number; quantidadeInicial: number } | null;
                        eventos: Array<{
                          id: number;
                          tipo: string;
                          dataHora: string | Date;
                          quantidade: number;
                          faseOrigem?: string | null;
                          faseDestino?: string | null;
                          origem?: string | null;
                          destino?: string | null;
                          observacoes?: string | null;
                        }>;
                        timeline?: Array<{
                          fase: string;
                          label: string;
                          dataHora: string | null;
                          detalhe?: string | null;
                          fonte: string;
                        }>;
                      };
                      return (
                      <div key={lote?.id ?? `timeline-${idx}`} className="rounded-xl border bg-card p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold">{lote?.codigo ?? 'Sem lote vinculado'}</p>
                            <p className="text-xs text-muted-foreground">
                              {lote
                                ? `${lote.variedadeNome} · ${lote.status} · saldo ${lote.quantidadeAtual}/${lote.quantidadeInicial}`
                                : 'Datas reconstruídas a partir de transplantios e entrada no perfil'}
                            </p>
                          </div>
                          <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">
                            {lote ? 'Lote de produção' : 'Linha do tempo'}
                          </span>
                        </div>

                        {timeline && timeline.length > 0 && (
                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            {timeline.map((fase) => (
                              <div
                                key={fase.fase}
                                className={`rounded-lg border p-2.5 ${
                                  fase.dataHora ? 'bg-emerald-50/60 border-emerald-200' : 'bg-muted/30 border-dashed'
                                }`}
                              >
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {fase.label}
                                </p>
                                <p className="text-sm font-bold tabular-nums">
                                  {fase.dataHora
                                    ? new Date(fase.dataHora).toLocaleString('pt-BR')
                                    : '— sem registro'}
                                </p>
                                {fase.detalhe && (
                                  <p className="mt-0.5 text-[10px] text-muted-foreground line-clamp-2">{fase.detalhe}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {eventos.length > 0 && (
                        <div className="mt-3 space-y-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Eventos do lote
                          </p>
                          {eventos.map((ev) => {
                            const editando = eventoDataEdicao?.eventoId === ev.id;
                            return (
                              <div key={ev.id} className="rounded-lg bg-muted/40 p-2 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold capitalize">{ev.tipo}</span>
                                  <div className="flex flex-wrap items-center justify-end gap-2">
                                    <span className="text-muted-foreground">{new Date(ev.dataHora).toLocaleString('pt-BR')}</span>
                                    {ev.tipo === 'transplantio' && (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        className="h-6 px-2 text-[10px]"
                                        onClick={() =>
                                          setEventoDataEdicao({
                                            eventoId: ev.id,
                                            value: datetimeLocalValue(new Date(ev.dataHora)),
                                          })
                                        }
                                      >
                                        Editar data
                                      </Button>
                                    )}
                                  </div>
                                </div>
                                {editando && (
                                  <div className="mt-2 flex flex-wrap items-end gap-2 rounded-md border bg-background p-2">
                                    <div className="min-w-[190px] flex-1">
                                      <Label className="text-[10px]">Nova data/hora real</Label>
                                      <Input
                                        type="datetime-local"
                                        className="h-8 text-xs"
                                        value={eventoDataEdicao.value}
                                        onChange={(e) =>
                                          setEventoDataEdicao({ eventoId: ev.id, value: e.target.value })
                                        }
                                      />
                                    </div>
                                    <Button
                                      type="button"
                                      size="sm"
                                      className="h-8"
                                      disabled={updateEventoDataHora.isPending}
                                      onClick={() => {
                                        const novaData = new Date(eventoDataEdicao.value);
                                        if (Number.isNaN(novaData.getTime())) {
                                          toast.error('Data inválida.');
                                          return;
                                        }
                                        updateEventoDataHora.mutate({ eventoId: ev.id, dataHora: novaData });
                                      }}
                                    >
                                      Salvar
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="h-8"
                                      onClick={() => setEventoDataEdicao(null)}
                                    >
                                      Cancelar
                                    </Button>
                                  </div>
                                )}
                                <p className="mt-0.5 text-muted-foreground">
                                  qtd. {ev.quantidade}
                                  {ev.faseOrigem || ev.faseDestino ? ` · ${ev.faseOrigem ?? 'início'} → ${ev.faseDestino ?? 'fim'}` : ''}
                                </p>
                                {(ev.origem || ev.destino) && (
                                  <p className="text-muted-foreground">{ev.origem ?? 'Origem'} → {ev.destino ?? 'Destino'}</p>
                                )}
                                {ev.observacoes && <p className="mt-1">{ev.observacoes}</p>}
                              </div>
                            );
                          })}
                        </div>
                        )}
                      </div>
                    );
                    })}
                  </div>
                )}
              </DialogContent>
            </Dialog>

            {/* Colheita dialog */}
            <Dialog open={showColheita} onOpenChange={setShowColheita}>
              <DialogContent className="max-w-sm">
                <DialogHeader>
                  <DialogTitle className="font-display">Registrar Colheita</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  {andarSelecionado && (
                    <div className="p-3 bg-emerald-50 rounded-lg text-center">
                      <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                        {contarColhidasAndar(andarSelecionado, torre.fase, projetoTipo)} bandeja(s) colhida(s)
                      </p>
                      <p className="text-xs text-muted-foreground">Andar {andarSelecionado.numero}</p>
                    </div>
                  )}
                  <div>
                    <Label className="text-xs">Peso Total (gramas)</Label>
                    <Input type="number" step="0.1" placeholder="Ex: 250" value={colheitaPeso} onChange={(e) => setColheitaPeso(e.target.value)} className="h-9 text-sm" />
                  </div>
                  <div>
                    <Label className="text-xs">Qualidade</Label>
                    <Select value={colheitaQualidade} onValueChange={setColheitaQualidade}>
                      <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="A">A - Excelente</SelectItem>
                        <SelectItem value="B">B - Boa</SelectItem>
                        <SelectItem value="C">C - Regular</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">Destino</Label>
                    <Select value={colheitaDestino} onValueChange={setColheitaDestino}>
                      <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="venda_direta">Venda Direta</SelectItem>
                        <SelectItem value="restaurante">Restaurante</SelectItem>
                        <SelectItem value="mercado">Mercado</SelectItem>
                        <SelectItem value="consumo_interno">Consumo Interno</SelectItem>
                        <SelectItem value="doacao">Doação</SelectItem>
                        <SelectItem value="descarte">Descarte</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">Observações</Label>
                    <Input placeholder="Notas sobre esta colheita..." value={colheitaObs} onChange={(e) => setColheitaObs(e.target.value)} className="h-9 text-sm" />
                  </div>
                  <DialogFooter>
                    <Button onClick={handleRegistrarColheita} disabled={createColheita.isPending} className="w-full bg-amber-600 hover:bg-amber-700">
                      {createColheita.isPending ? 'Registrando...' : 'Registrar Colheita'}
                    </Button>
                  </DialogFooter>
                </div>
              </DialogContent>
            </Dialog>

            {/* Histórico de colheitas do andar */}
            {andarSelecionado && !showTransplantioSmart && torreComModoColheita && registrosColheita && registrosColheita.length > 0 && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card rounded-xl shadow-sm border overflow-hidden">
                <div className="p-3 border-b">
                  <h3 className="font-display font-semibold text-sm flex items-center gap-2">
                    <Scissors className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    Histórico de Colheitas — A{andarSelecionado.numero}
                  </h3>
                </div>
                <div className="p-3 space-y-2 max-h-48 overflow-y-auto">
                  {registrosColheita.map((reg: any) => (
                    <div key={reg.id} className="flex items-center justify-between p-2 rounded-lg bg-amber-50/50 text-xs">
                      <div>
                        <p className="font-medium">
                          {reg.quantidadePlantas} plantas
                          {reg.pesoTotalGramas ? ` · ${reg.pesoTotalGramas}g` : ''}
                          {reg.qualidade ? ` · Qualidade ${reg.qualidade}` : ''}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {new Date(reg.dataColheita).toLocaleDateString('pt-BR')}
                          {reg.destino ? ` · ${reg.destino.replace('_', ' ')}` : ''}
                          {reg.executadoPorNome ? ` · por ${reg.executadoPorNome}` : ''}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* Movimentação dialog */}
            <Dialog open={showMover} onOpenChange={setShowMover}>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle className="font-display flex items-center gap-2">
                    <ArrowRightLeft className="w-5 h-5" />
                    Mover {moverTipo === 'andar' ? 'Andar Inteiro' : isMicroverdes ? 'Uma bandeja' : 'Perfil Individual'}
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  {/* Tipo de movimentação */}
                  <div>
                    <Label className="text-xs">Tipo de Movimentação</Label>
                    <div className="flex gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => { setMoverTipo('andar'); setMoverDestinoPerfilIndex(''); }}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                          moverTipo === 'andar' ? 'bg-primary/10 text-primary border-primary/30' : 'bg-muted text-muted-foreground border-border'
                        }`}
                      >
                        Andar Inteiro
                      </button>
                      <button
                        type="button"
                        onClick={() => setMoverTipo('perfil')}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                          moverTipo === 'perfil' ? 'bg-primary/10 text-primary border-primary/30' : 'bg-muted text-muted-foreground border-border'
                        }`}
                      >
                        {isMicroverdes ? 'Uma bandeja' : 'Perfil Individual'}
                      </button>
                    </div>
                  </div>

                  {/* Origem */}
                  {andarSelecionado && (
                    <div className="p-3 bg-muted/50 rounded-lg">
                      <p className="text-xs text-muted-foreground">Origem</p>
                      <p className="text-sm font-semibold">{nomeTorreUi} — Andar {andarSelecionado.numero}</p>
                    </div>
                  )}

                  {/* Perfil de origem (se mover perfil individual) */}
                  {moverTipo === 'perfil' && andarSelecionado && (() => {
                    const perfisAtivos = (andarSelecionado.perfis || []).filter(p => p.ativo || (andarSelecionado.furos || []).some(f => f.perfilIndex === p.perfilIndex && f.status !== 'vazio'));
                    return perfisAtivos.length > 0 ? (
                      <div>
                        <Label className="text-xs">{isMicroverdes ? 'Bandeja de origem' : 'Perfil de Origem'}</Label>
                        <Select value={String(moverPerfilIndex)} onValueChange={(v) => setMoverPerfilIndex(Number(v))}>
                          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                          <SelectContent>
                            {perfisAtivos.map(p => {
                              const varNome = p.variedadeId ? data.variedades.find(v => v.id === p.variedadeId)?.nome : null;
                              return (
                                <SelectItem key={p.perfilIndex} value={String(p.perfilIndex)}>
                                  {labelPosicaoProducao(isMicroverdes ? 'microverdes' : projetoTipo, p.perfilIndex)}{varNome ? ` (${varNome})` : ''}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      <div className="p-3 bg-amber-50 rounded-lg text-xs text-amber-700">
                        {isMicroverdes
                          ? 'Nenhuma bandeja ativa neste andar para mover.'
                          : 'Nenhum perfil ativo neste andar para mover.'}
                      </div>
                    );
                  })()}

                  {/* Torre de destino (mesma fase) */}
                  <div>
                    <Label className="text-xs">Torre de Destino ({faseLabelExibicao})</Label>
                    <Select value={moverDestinoTorre} onValueChange={(v) => { setMoverDestinoTorre(v); setMoverDestinoAndar(''); setMoverDestinoPerfilIndex(''); }}>
                      <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Selecione a torre..." /></SelectTrigger>
                      <SelectContent>
                        {data.torres.filter(t => t.fase === torre.fase).map(t => (
                          <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Andar de destino */}
                  {moverDestinoTorre && (() => {
                    const torreDestino = data.torres.find(t => t.id === moverDestinoTorre);
                    if (!torreDestino) return null;
                    const andaresDestino = andaresDaTorreDeclarados(data.andares, torreDestino)
                      .filter(a => !(a.torreId === torre.id && a.id === andarSelecionado?.id))
                      .sort((a, b) => b.numero - a.numero);
                    return (
                      <div>
                        <Label className="text-xs">Andar de Destino</Label>
                        <Select value={moverDestinoAndar} onValueChange={(v) => { setMoverDestinoAndar(v); setMoverDestinoPerfilIndex(''); }}>
                          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Selecione o andar..." /></SelectTrigger>
                          <SelectContent>
                            {andaresDestino.map(a => {
                              const plantadas = contarPlantasAndar(a, torre.fase, tipoContagem, celulasMudas);
                              const maxSlots = capacidadeAndar(torre.fase, projetoTipo, torre.estruturaOverride ?? null);
                              return (
                                <SelectItem key={a.id} value={a.id}>
                                  Andar {a.numero} ({plantadas}/{maxSlots} ocupados)
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>
                    );
                  })()}

                  {/* Perfil de destino (se mover perfil individual) */}
                  {moverTipo === 'perfil' && moverDestinoAndar && (() => {
                    const andarDest = data.andares.find(a => a.id === moverDestinoAndar);
                    if (!andarDest) return null;
                    const estrutura = estruturaFaseParaProjeto(projetoTipo, torre.fase, torre.estruturaOverride ?? null);
                    const perfisDestino = Array.from({ length: estrutura.perfis }, (_, i) => {
                      const p = (andarDest.perfis || []).find(pp => pp.perfilIndex === i);
                      const ocupado = p?.ativo || (andarDest.furos || []).some(f => f.perfilIndex === i && f.status !== 'vazio');
                      return { index: i, ocupado };
                    });
                    return (
                      <div>
                        <Label className="text-xs">{isMicroverdes ? 'Bandeja de destino' : 'Perfil de Destino'}</Label>
                        <Select value={moverDestinoPerfilIndex} onValueChange={setMoverDestinoPerfilIndex}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder={isMicroverdes ? 'Selecione a bandeja…' : 'Selecione o perfil...'} />
                          </SelectTrigger>
                          <SelectContent>
                            {perfisDestino.map(p => (
                              <SelectItem key={p.index} value={String(p.index)}>
                                {labelPosicaoProducao(isMicroverdes ? 'microverdes' : projetoTipo, p.index)} {p.ocupado ? '(ocupada)' : '(livre)'}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    );
                  })()}

                  <DialogFooter>
                    <Button
                      className="w-full gap-1.5"
                      disabled={
                        !moverDestinoAndar ||
                        (moverTipo === 'perfil' && moverDestinoPerfilIndex === '') ||
                        mutations.moverPerfil.isPending ||
                        mutations.moverAndar.isPending
                      }
                      onClick={() => {
                        if (!andarSelecionado || !moverDestinoAndar) return;
                        const origemDbId = resolver.andarFrontIdToDbId.get(andarSelecionado.id);
                        const destinoDbId = resolver.andarFrontIdToDbId.get(moverDestinoAndar);
                        if (!origemDbId || !destinoDbId) { toast.error('Erro ao resolver IDs dos andares'); return; }

                        if (moverTipo === 'andar') {
                          mutations.moverAndar.mutate(
                            { origemAndarId: origemDbId, destinoAndarId: destinoDbId },
                            {
                              onSuccess: () => {
                                setShowMover(false);
                                toast.success('Andar movido com sucesso!');
                              },
                              onError: (err: any) => toast.error(`Erro: ${err.message}`),
                            }
                          );
                        } else {
                          mutations.moverPerfil.mutate(
                            {
                              origemAndarId: origemDbId,
                              perfilIndex: moverPerfilIndex,
                              destinoAndarId: destinoDbId,
                              destinoPerfilIndex: Number(moverDestinoPerfilIndex),
                            },
                            {
                              onSuccess: () => {
                                setShowMover(false);
                                toast.success(isMicroverdes ? 'Bandeja movida com sucesso!' : 'Perfil movido com sucesso!');
                              },
                              onError: (err: any) => toast.error(`Erro: ${err.message}`),
                            }
                          );
                        }
                      }}
                    >
                      <ArrowRightLeft className="w-4 h-4" />
                      {mutations.moverPerfil.isPending || mutations.moverAndar.isPending
                        ? 'Movendo...'
                        : `Mover ${moverTipo === 'andar' ? 'Andar' : isMicroverdes ? 'bandeja' : 'Perfil'}`}
                    </Button>
                  </DialogFooter>
                </div>
              </DialogContent>
            </Dialog>

            {/* Transplantio visual (na página, sem popup) */}
            {showTransplantioSmart && andarSelecionado && torre && (
              <TransplantioVisualPanel
                origemAndar={andarSelecionado}
                origemTorre={torre}
                torres={data.torres}
                andares={data.andares}
                origemAndarDbId={
                  resolver.andarFrontIdToDbId.get(andarSelecionado.id) ?? null
                }
                resolver={resolver as { andarFrontIdToDbId: Map<string, number> }}
                projetoTipo={projetoTipo}
                initialPerfilIndices={
                  selectedPerfis.size > 0 ? getSelectedIndices() : undefined
                }
                variedades={data.variedades}
                onCancel={() => setShowTransplantioSmart(false)}
                onDone={() => setShowTransplantioSmart(false)}
              />
            )}

            {/* No andar selected */}
            {!andarSelecionado && !showTransplantioSmart && (
              <div className="bg-muted/30 rounded-xl border border-dashed p-6 text-center">
                <Leaf className="w-8 h-8 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-xs text-muted-foreground">Selecione um andar na lista à esquerda para ver detalhes e registrar dados.</p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
