// CiclosPage — Migrado para tRPC mutations
// ============================================================

import Header from '@/components/Header';
import { useFazenda } from '@/contexts/FazendaContext';
import { useProjeto } from '@/contexts/ProjetoContext';
import type { CicloAplicacao, Fase } from '@/lib/types';
import { FASES_CONFIG, torreEstaAtivaNoDashboard } from '@/lib/types';

type FrequenciaCiclo = "diaria" | "semanal" | "quinzenal" | "mensal" | "personalizada";
type AlvoCiclo = "ambos" | "caixa" | "andar";

import { cicloPendenteNoProtocolo, formatarDataHora, DIAS_SEMANA } from '@/lib/utils-farm';
import { rotuloAgendaCiclo } from '@/lib/ciclosRotuloAgenda';
import {
  adicionarDiasYmd,
  aplicarFolgaSegurancaYmd,
  dataPrevistaCicloYmd,
  hojeYmdSaoPaulo,
  seguirAgendaAPartirDeHoje,
  ymdCalendario,
} from '@shared/cicloSequencia';
import { programacaoCiclos } from '@/data/cicloFases14d';
import { numeroNoNomeCadastro, rotuloCaixaComoCadastro } from '@/lib/rotuloCaixaCadastro';
import { caixaElegivelProgramacao, idCaixaMudasCompartilhada } from '@shared/mudasBandejas';
import { agruparCaixasMaturacaoParaProgramacao, caixaEfetivaDoCircuito } from '@shared/maturacaoCaixaPrincipal';
import AplicacaoFoliar from '@/components/AplicacaoFoliar';
import AplicacaoSolucao from '@/components/AplicacaoSolucao';
import ProtocoloFases14d from '@/components/ProtocoloFases14d';
import ApontamentoOperadorCiclos from '@/components/ApontamentoOperadorCiclos';
import CiclosTorresPainel from '@/components/CiclosTorresPainel';
import CicloRecorrente14d from '@/components/CicloRecorrente14d';
import {
  caldaFoliar,
  caldasNoMesmoDia,
  cartaoSolucao,
  mensagemRegraSolucao,
  type CaldaFoliarId,
  type ProdutoSolucaoId,
} from '@/data/cicloFases14d';
import { useFazendaMutations } from '@/hooks/useFazendaMutations';
import { useRole } from '@/hooks/useRole';
import { confirmarContextoGravacao, confirmarExclusaoForte } from '@/lib/confirmarProducao';
import { useDbIdResolver } from '@/hooks/useDbIdResolver';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from '@/components/ui/dialog';
import {
  CalendarClock, Plus, Trash2, AlertTriangle, CheckCircle2, Power, Edit, Copy,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { atalhoBpfDoTexto, hrefBpf } from '@shared/bpfDocumento';
import { toast } from 'sonner';
import { motion } from 'framer-motion';

/** Evita bug UTC (dia anterior): "YYYY-MM-DD" vira data local, não meia-noite UTC. */
function parseYmdLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date(NaN);
  return new Date(y, m - 1, d);
}

function formatYmdLocal(dt: Date): string {
  const y = dt.getFullYear();
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

function formatYmdPtBr(ymd: string): string {
  const d = parseYmdLocal(ymd);
  return d.toLocaleDateString('pt-BR');
}

function hojeYmdLocal(): string {
  const t = new Date();
  return formatYmdLocal(new Date(t.getFullYear(), t.getMonth(), t.getDate()));
}

/** Converte ISO gravado no servidor para YYYY-MM-DD do calendário local (sem deslocar o dia). */
function isoToYmdLocal(iso: string): string {
  const raw = iso.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return formatYmdLocal(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
}

function dateAtLocalNoonFromYmd(ymd: string): Date {
  const d = parseYmdLocal(ymd);
  if (Number.isNaN(d.getTime())) return new Date(NaN);
  d.setHours(12, 0, 0, 0);
  return d;
}

/** Calendário da fazenda (SP), alinhado à agenda de caixas. */
function referenciaHojeFazenda(): Date {
  const [ano, mes, dia] = hojeYmdSaoPaulo().split('-').map(Number);
  return new Date(ano, (mes || 1) - 1, dia || 1, 12, 0, 0);
}

function caixasNaSequencia<T extends { id: string; nome: string; fase: Fase; circuito?: string | null; caixaPrincipalId?: string | null }>(
  caixas: T[],
  torres: {
    nome: string;
    caixaAguaId?: string;
    fase?: string;
    cultivo?: string | null;
    ativa?: boolean | number | null;
  }[],
  fase: Fase,
): { caixa: T; torres: { nome: string }[] }[] {
  const mudasId = idCaixaMudasCompartilhada(
    torres.map((t) => ({
      caixaAguaId: t.caixaAguaId,
      fase: t.fase ?? fase,
      cultivo: t.cultivo,
    })),
  );
  const lista = caixas
    .filter((c) => c.fase === fase)
    .filter((c) =>
      caixaElegivelProgramacao(
        c,
        torres.map((t) => ({
          caixaAguaId: t.caixaAguaId,
          fase: t.fase ?? c.fase,
          cultivo: t.cultivo,
        })),
        mudasId,
      ),
    )
    .map((caixa) => ({
      caixa,
      torres: torres
        .filter((t) => t.caixaAguaId === caixa.id && torreEstaAtivaNoDashboard(t))
        .sort((a, b) => numeroNoNomeCadastro(a.nome) - numeroNoNomeCadastro(b.nome) || a.nome.localeCompare(b.nome, 'pt-BR')),
    }));
  const agrupada = fase === 'maturacao'
    ? agruparCaixasMaturacaoParaProgramacao(lista, caixas, (caixaId) =>
        torres
          .filter((t) => t.caixaAguaId === caixaId && torreEstaAtivaNoDashboard(t))
          .map((t) => ({ nome: t.nome })),
      )
    : lista;
  return agrupada
    .sort((a, b) => {
      const oa = a.torres[0] ? numeroNoNomeCadastro(a.torres[0].nome) : 10_000 + numeroNoNomeCadastro(a.caixa.nome);
      const ob = b.torres[0] ? numeroNoNomeCadastro(b.torres[0].nome) : 10_000 + numeroNoNomeCadastro(b.caixa.nome);
      if (oa !== ob) return oa - ob;
      return a.caixa.nome.localeCompare(b.caixa.nome, 'pt-BR');
    });
}

export default function CiclosPage() {
  const { data, loading: fazendaLoading } = useFazenda();
  const { activeProjeto } = useProjeto();
  const { isAdmin } = useRole();
  const isHidroponia = data.projetoTipo === 'hidroponia';
  const mutations = useFazendaMutations();
  const resolver = useDbIdResolver();
  const caixasDoCicloNoCircuito = (ids: string[]) => {
    const efetivas: string[] = [];
    for (const id of ids) {
      const caixa = data.caixasAgua.find((c) => c.id === id);
      const efetiva = caixa ? caixaEfetivaDoCircuito(caixa, data.caixasAgua).id : id;
      if (!efetivas.includes(efetiva)) efetivas.push(efetiva);
    }
    return efetivas;
  };
  const [showForm, setShowForm] = useState(false);
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nomeCiclo, setNomeCiclo] = useState('');
  const [produto, setProduto] = useState<string>('');
  const [tipo, setTipo] = useState<string>('');
  /** Intervalo (personalizada) — string para o input number controlado */
  const [intervaloDiasStr, setIntervaloDiasStr] = useState('');

  // Controlled form state
  const [frequencia, setFrequencia] = useState<FrequenciaCiclo | ''>('');
  const [alvo, setAlvo] = useState<AlvoCiclo>('ambos');
  const [diasSelecionados, setDiasSelecionados] = useState<number[]>([]);
  const [fasesSelecionadas, setFasesSelecionadas] = useState<Fase[]>(['mudas', 'vegetativa', 'maturacao']);
  const [dataInicio, setDataInicio] = useState<string>(hojeYmdLocal());
  const [datesEspecificas, setDatesEspecificas] = useState<string[]>([hojeYmdLocal()]);
  const [dosagensEspecificas, setDosagensEspecificas] = useState<string[]>(['']);
  const [dosagem, setDosagem] = useState<string>('');
  const [caixasSelecionadas, setCaixasSelecionadas] = useState<string[]>([]);
  const [modoData, setModoData] = useState<'frequencia' | 'especifica'>('frequencia');
  /** Edição: última aplicação (YYYY-MM-DD); vazio = não alterar o campo no servidor */
  const [ultimaExecucaoYmd, setUltimaExecucaoYmd] = useState('');
  /** Snapshot da carga inicial de edição para detectar mudança de agendamento. */
  const [initialDataInicioYmd, setInitialDataInicioYmd] = useState(hojeYmdLocal());
  const [initialUltimaExecucaoYmd, setInitialUltimaExecucaoYmd] = useState('');
  const [dataInicioTouched, setDataInicioTouched] = useState(false);
  const [ultimaExecucaoTouched, setUltimaExecucaoTouched] = useState(false);
  const [feitoDialogId, setFeitoDialogId] = useState<string | null>(null);
  const [feitoDataYmd, setFeitoDataYmd] = useState(hojeYmdSaoPaulo() || hojeYmdLocal());

  const toggleDia = (dia: number) => {
    setDiasSelecionados((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia]
    );
  };

  const toggleFase = (fase: Fase) => {
    setFasesSelecionadas((prev) =>
      prev.includes(fase) ? prev.filter((f) => f !== fase) : [...prev, fase]
    );
  };

  const toggleCaixa = (caixaId: string) => {
    setCaixasSelecionadas((prev) =>
      prev.includes(caixaId) ? prev.filter((id) => id !== caixaId) : [...prev, caixaId]
    );
  };

  const resetForm = () => {
    setNomeCiclo('');
    setFrequencia('');
    setAlvo('ambos');
    setDiasSelecionados([]);
    setFasesSelecionadas(['mudas', 'vegetativa', 'maturacao']);
    setDataInicio(hojeYmdLocal());
    setDatesEspecificas([hojeYmdLocal()]);
    setDosagensEspecificas(['']);
    setDosagem('');
    setCaixasSelecionadas([]);
    setModoData('frequencia');
    setIntervaloDiasStr('');
    setProduto('');
    setTipo('');
    setEditingId(null);
    setUltimaExecucaoYmd('');
    setInitialDataInicioYmd(hojeYmdLocal());
    setInitialUltimaExecucaoYmd('');
    setDataInicioTouched(false);
    setUltimaExecucaoTouched(false);
  };

  const handleEditCiclo = (id: string) => {
    const ciclo = data.ciclos.find((c) => c.id === id);
    if (!ciclo) return;
    setEditingId(ciclo.id);
    setNomeCiclo(ciclo.nome);
    setProduto(ciclo.produto);
    setTipo(ciclo.tipo || '');
    setDosagem(ciclo.dosagem || '');
    setFrequencia(ciclo.frequencia);
    setAlvo(ciclo.alvo);
    setDiasSelecionados(ciclo.diasSemana || []);
    setFasesSelecionadas([...ciclo.fasesAplicaveis]);
    setCaixasSelecionadas(caixasDoCicloNoCircuito(ciclo.caixaIds ?? []));
    setIntervaloDiasStr(
      ciclo.intervaloDias != null && ciclo.intervaloDias > 0 ? String(ciclo.intervaloDias) : ''
    );
    const ultimaExecucaoEdit = ciclo.ultimaExecucao ? isoToYmdLocal(ciclo.ultimaExecucao) : '';
    setUltimaExecucaoYmd(ultimaExecucaoEdit);
    /* Data de início persistida; fallback última execução / hoje só para prévia */
    const dataInicioEdit = ciclo.dataInicio
      ? isoToYmdLocal(ciclo.dataInicio)
      : ciclo.ultimaExecucao
        ? isoToYmdLocal(ciclo.ultimaExecucao)
        : hojeYmdLocal();
    setDataInicio(dataInicioEdit);
    setInitialDataInicioYmd(dataInicioEdit);
    setInitialUltimaExecucaoYmd(ultimaExecucaoEdit);
    setDataInicioTouched(false);
    setUltimaExecucaoTouched(false);
    setModoData('frequencia');
    setShowForm(true);
  };

  /** Novo ciclo pré-preenchido a partir de um existente (ex.: mudar só o nome). */
  const handleDuplicateCiclo = (id: string) => {
    const ciclo = data.ciclos.find((c) => c.id === id);
    if (!ciclo) return;
    setEditingId(null);
    setNomeCiclo(`${ciclo.nome} (cópia)`);
    setProduto(ciclo.produto);
    setTipo(ciclo.tipo || '');
    setDosagem(ciclo.dosagem || '');
    setFrequencia(ciclo.frequencia);
    setAlvo(ciclo.alvo);
    setDiasSelecionados([...(ciclo.diasSemana || [])]);
    setFasesSelecionadas([...ciclo.fasesAplicaveis]);
    setCaixasSelecionadas(caixasDoCicloNoCircuito(ciclo.caixaIds ?? []));
    setIntervaloDiasStr(
      ciclo.intervaloDias != null && ciclo.intervaloDias > 0 ? String(ciclo.intervaloDias) : ''
    );
    setUltimaExecucaoYmd('');
    setDataInicio(hojeYmdLocal());
    setInitialDataInicioYmd(hojeYmdLocal());
    setInitialUltimaExecucaoYmd('');
    setDataInicioTouched(false);
    setUltimaExecucaoTouched(false);
    setModoData('frequencia');
    setShowForm(true);
    toast.message('Cópia do ciclo', { description: 'Ajuste o nome e salve como novo registro.' });
  };

  // Calcular próximas datas (sempre calendário local — evita 1 dia a menos em pt-BR)
  const calcularProximasDatas = (inicio: string, freq: string, diasSem?: number[], intervalo?: number): string[] => {
    const datas: string[] = [];
    let data = parseYmdLocal(inicio);
    if (Number.isNaN(data.getTime())) return [];

    for (let i = 0; i < 5; i++) {
      datas.push(formatYmdLocal(data));

      if (freq === 'diaria') {
        data.setDate(data.getDate() + 1);
      } else if (freq === 'semanal' && diasSem && diasSem.length > 0) {
        let encontrou = false;
        for (let j = 1; j <= 7; j++) {
          data.setDate(data.getDate() + 1);
          if (diasSem.includes(data.getDay())) {
            encontrou = true;
            break;
          }
        }
        if (!encontrou) data.setDate(data.getDate() - 7);
      } else if (freq === 'quinzenal') {
        data.setDate(data.getDate() + 14);
      } else if (freq === 'mensal') {
        data.setMonth(data.getMonth() + 1);
      } else if (freq === 'personalizada' && intervalo && intervalo > 0) {
        data.setDate(data.getDate() + intervalo);
      }
    }
    return datas;
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const nome = nomeCiclo.trim();
    const intervaloDias = parseInt(intervaloDiasStr, 10) || undefined;

    if (!nome || !produto || fasesSelecionadas.length === 0) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }

    if (modoData === 'frequencia' && !frequencia) {
      toast.error('Selecione uma frequência');
      return;
    }

    if (
      tipo.trim().toLowerCase() === 'foliar' &&
      frequencia === 'semanal' &&
      diasSelecionados.length === 0
    ) {
      toast.error('Escolha o dia da semana da calda foliar.');
      return;
    }

    // Conflito de data só importa se a agenda mudou (ou for ciclo novo).
    // Editar só dosagem/aplicação não deve bloquear por regra já existente.
    const cicloOriginal = editingId
      ? data.ciclos.find((c) => c.id === editingId)
      : undefined;
    const freqDraft =
      modoData === 'frequencia' ? frequencia : ('personalizada' as FrequenciaCiclo | '');
    const diasOrig = [...(cicloOriginal?.diasSemana ?? [])].sort((a, b) => a - b);
    const diasDraft = [...diasSelecionados].sort((a, b) => a - b);
    const fasesOrig = [...(cicloOriginal?.fasesAplicaveis ?? [])].sort();
    const fasesDraft = [...fasesSelecionadas].sort();
    const dataInicioOrig = cicloOriginal?.dataInicio
      ? isoToYmdLocal(cicloOriginal.dataInicio)
      : '';
    const agendaMudou =
      !cicloOriginal ||
      cicloOriginal.nome.trim() !== nome ||
      (cicloOriginal.produto || '') !== produto ||
      cicloOriginal.frequencia !== freqDraft ||
      (cicloOriginal.intervaloDias ?? undefined) !== intervaloDias ||
      dataInicioOrig !== dataInicio ||
      dataInicioTouched ||
      diasOrig.join(',') !== diasDraft.join(',') ||
      fasesOrig.join(',') !== fasesDraft.join(',');

    if (agendaMudou) {
      if (
        caldasNoMesmoDia(data.ciclos, {
          id: editingId,
          nome,
          frequencia: modoData === 'frequencia' ? frequencia : 'personalizada',
          diasSemana: diasSelecionados,
        })
      ) {
        toast.error('Calda A e Calda B ficam em dias diferentes.');
        return;
      }

      const regraSolucao = mensagemRegraSolucao(
        data.ciclos.map((ciclo) => ({
          id: ciclo.id,
          nome: ciclo.nome,
          produto: ciclo.produto,
          ativo: ciclo.ativo,
          frequencia: ciclo.frequencia,
          diasSemana: ciclo.diasSemana,
          intervaloDias: ciclo.intervaloDias,
          dataInicio: ciclo.dataInicio ? isoToYmdLocal(ciclo.dataInicio) : null,
          fasesAplicaveis: ciclo.fasesAplicaveis,
        })),
        {
          id: editingId ?? 'novo',
          nome,
          produto,
          ativo: true,
          frequencia: modoData === 'frequencia' ? frequencia : 'personalizada',
          diasSemana: diasSelecionados,
          intervaloDias,
          dataInicio,
          fasesAplicaveis: fasesSelecionadas,
        },
      );
      if (regraSolucao) {
        toast.error(regraSolucao);
        return;
      }
    }

    if (
      modoData === 'frequencia' &&
      frequencia === 'personalizada' &&
      (!intervaloDias || intervaloDias < 1)
    ) {
      toast.error('Informe o intervalo em dias (mínimo 1)');
      return;
    }

    if (modoData === 'especifica' && datesEspecificas.length === 0) {
      toast.error('Adicione pelo menos uma data');
      return;
    }

    const aplicaEmCaixa = alvo !== 'andar' && data.caixasAgua.length > 0;
    if (aplicaEmCaixa && caixasSelecionadas.length === 0) {
      toast.error('Escolha pelo menos uma caixa');
      return;
    }
    const caixaIds = aplicaEmCaixa
      ? caixasSelecionadas
          .map((slug) => resolver.caixaSlugToId.get(slug))
          .filter((id): id is number => id != null)
      : [];
    if (aplicaEmCaixa && caixaIds.length === 0) {
      toast.error('Não foi possível identificar as caixas. Atualize a página.');
      return;
    }

    if (editingId) {
      const dbId = resolver.cicloFrontIdToDbId.get(editingId);
      if (!dbId) { toast.error('Ciclo não encontrado'); return; }

      const dataInicioDate =
        modoData === 'frequencia' && dataInicio
          ? dateAtLocalNoonFromYmd(dataInicio)
          : undefined;
      if (dataInicioDate && Number.isNaN(dataInicioDate.getTime())) {
        toast.error('Data de início inválida');
        return;
      }

      const dataInicioMudou =
        dataInicioTouched || dataInicio !== initialDataInicioYmd;

      let ultimaExecucao: Date | null | undefined;
      if (dataInicioMudou) {
        // Reancora o agendamento: data de início nova manda; limpa última execução.
        ultimaExecucao = null;
        setUltimaExecucaoYmd('');
      } else if (ultimaExecucaoYmd.trim()) {
        ultimaExecucao = dateAtLocalNoonFromYmd(ultimaExecucaoYmd.trim());
        if (Number.isNaN(ultimaExecucao.getTime())) {
          toast.error('Data da última aplicação inválida');
          return;
        }
      } else if (initialUltimaExecucaoYmd && ultimaExecucaoTouched) {
        ultimaExecucao = null;
      }

      mutations.updateCiclo.mutate(
        {
          id: dbId,
          nome,
          frequencia: (modoData === 'frequencia' ? frequencia : 'personalizada') as FrequenciaCiclo,
          diasSemana: frequencia === 'semanal' ? diasSelecionados : undefined,
          intervaloDias: frequencia === 'personalizada' ? intervaloDias : undefined,
          produto,
          tipo,
          dosagem: dosagem.trim() || null,
          fasesAplicaveis: fasesSelecionadas,
          alvo,
          caixaIds,
          ...(dataInicioDate ? { dataInicio: dataInicioDate } : {}),
          ...(ultimaExecucao !== undefined ? { ultimaExecucao } : {}),
        },
        {
          onSuccess: () => {
            setShowForm(false);
            resetForm();
            toast.success('Ciclo atualizado!');
          },
          onError: (err) => {
            toast.error(err.message || 'Não foi possível salvar o ciclo.');
          },
        },
      );
      return;
    }

    const dataInicioDate =
      modoData === 'frequencia' && dataInicio
        ? dateAtLocalNoonFromYmd(dataInicio)
        : undefined;
    if (dataInicioDate && Number.isNaN(dataInicioDate.getTime())) {
      toast.error('Data de início inválida');
      return;
    }
    mutations.createCiclo.mutate(
      {
        nome,
        frequencia: (modoData === 'frequencia' ? frequencia : 'personalizada') as FrequenciaCiclo,
        diasSemana: frequencia === 'semanal' ? diasSelecionados : undefined,
        intervaloDias: frequencia === 'personalizada' ? intervaloDias : undefined,
        produto,
        tipo,
        dosagem: dosagem.trim() || undefined,
        fasesAplicaveis: fasesSelecionadas,
        alvo,
        caixaIds,
        ...(dataInicioDate ? { dataInicio: dataInicioDate } : {}),
      },
      {
        onSuccess: () => {
          const datas =
            modoData === 'frequencia'
              ? calcularProximasDatas(
                  dataInicio,
                  frequencia,
                  diasSelecionados,
                  intervaloDias,
                ).length
              : datesEspecificas.length;
          setShowForm(false);
          resetForm();
          toast.success(`Ciclo criado com ${datas} aplicação(ões)!`);
        },
        onError: (err) => {
          toast.error(err.message || 'Não foi possível cadastrar o ciclo.');
        },
      },
    );
  };

  const handleDelete = (id: string) => {
    if (!isAdmin) {
      toast.error('Excluir ciclo é ação administrativa. Peça ao Adson. Prefira desativar para manter o histórico.');
      return;
    }
    const ciclo = data.ciclos.find((c) => c.id === id);
    const nome = ciclo?.nome ?? 'este ciclo';
    if (
      !confirmarExclusaoForte({
        tipo: 'ciclo',
        nome,
        data: ciclo?.ultimaExecucao ? new Date(ciclo.ultimaExecucao).toLocaleDateString('pt-BR', { timeZone: 'America/Manaus' }) : null,
        consequencia: 'O cadastro do ciclo some. Prefira desativar para manter o histórico. Esta exclusão não tem aprovação separada do Adson.',
        frase: 'EXCLUIR CICLO',
      })
    ) {
      return;
    }
    const dbId = resolver.cicloFrontIdToDbId.get(id);
    if (!dbId) return;
    mutations.deleteCiclo.mutate({ id: dbId });
    toast.success('Ciclo excluído!');
  };

  const handleToggle = (id: string) => {
    const ciclo = data.ciclos.find((c) => c.id === id);
    if (!ciclo) return;
    const dbId = resolver.cicloFrontIdToDbId.get(id);
    if (!dbId) return;
    const ativar = ciclo.ativo === false;
    mutations.updateCiclo.mutate(
      { id: dbId, ativo: ativar },
      {
        onSuccess: () =>
          toast.success(ativar ? `"${ciclo.nome}" reativado.` : `"${ciclo.nome}" desativado (histórico mantido).`),
        onError: (e) => toast.error(e.message || 'Não foi possível alterar o ciclo'),
      },
    );
  };

  /** Abre diálogo para escolher a data da aplicação (hoje ou retroativa). */
  const abrirMarcarFeito = (id: string) => {
    setFeitoDialogId(id);
    setFeitoDataYmd(hojeYmdSaoPaulo() || hojeYmdLocal());
  };

  const confirmarMarcarFeito = () => {
    if (!feitoDialogId) return;
    const dbId = resolver.cicloFrontIdToDbId.get(feitoDialogId);
    if (!dbId) {
      toast.error('Ciclo não encontrado');
      return;
    }
    const ultimaExecucao = dateAtLocalNoonFromYmd(feitoDataYmd.trim());
    if (Number.isNaN(ultimaExecucao.getTime())) {
      toast.error('Data inválida');
      return;
    }
    const cicloFeito = data.ciclos.find((c) => c.id === feitoDialogId);
    if (
      !confirmarContextoGravacao({
        projeto: activeProjeto?.nome ?? 'Projeto ativo',
        local: cicloFeito?.nome ?? 'Ciclo',
        acao: 'Marcar aplicação como feita',
      })
    ) {
      return;
    }
    mutations.marcarCicloExecutado.mutate(
      { id: dbId, ultimaExecucao },
      {
        onSuccess: (resultado) => {
          setFeitoDialogId(null);
          toast.success(
            resultado.ajustados > 0
              ? `Aplicação em ${formatYmdPtBr(feitoDataYmd)} registrada. A outra calda mudou de data.`
              : `Aplicação em ${formatYmdPtBr(feitoDataYmd)} registrada (histórico preservado).`,
          );
        },
        onError: (e) => toast.error(e.message || 'Não foi possível marcar como feito'),
      },
    );
  };

  const agendarSolucao = (id: ProdutoSolucaoId) => {
    const cartao = cartaoSolucao(id);
    resetForm();
    setNomeCiclo(cartao.nome);
    setProduto(cartao.produto);
    setTipo('Solução');
    setDosagem(cartao.dosagemAgenda);
    setFrequencia(cartao.frequencia);
    setIntervaloDiasStr(cartao.intervaloDias ? String(cartao.intervaloDias) : '');
    setFasesSelecionadas(cartao.fases);
    setAlvo('caixa');
    setModoData('frequencia');
    setShowForm(true);
    toast.message(`${cartao.nome} na agenda`, { description: cartao.aviso });
  };

  const agendarCalda = (id: CaldaFoliarId) => {
    const calda = caldaFoliar(id);
    resetForm();
    setNomeCiclo(calda.nome);
    setProduto(calda.itens.map((item) => item.produto).join(', '));
    setTipo('Foliar');
    setDosagem(calda.dosagemAgenda);
    setFrequencia('semanal');
    setAlvo('andar');
    setModoData('frequencia');
    setShowForm(true);
    toast.message(`${calda.nome} na agenda`, {
      description: 'Escolha um dia diferente da outra calda. Manhã cedo ou fim de tarde.',
    });
  };

  const referenciaHoje = referenciaHojeFazenda();
  const hojeYmdAgenda = hojeYmdSaoPaulo();
  const ciclosPendentes = data.ciclos.filter((c) => {
    if (c.ativo === false) return false;
    const agenda = rotuloAgendaCiclo(proximaYmdCiclo(c, data.ciclos, hojeYmdAgenda), hojeYmdAgenda);
    return agenda.atrasada || agenda.hoje || cicloPendenteNoProtocolo(c, data.ciclos, referenciaHoje);
  });
  const ciclosLista = useMemo(() => {
    const hojeRef = referenciaHojeFazenda();
    return data.ciclos
      .filter((c) => (mostrarInativos ? true : c.ativo !== false))
      .sort((a, b) => {
        const pa = cicloPendenteNoProtocolo(a, data.ciclos, hojeRef) ? 0 : 1;
        const pb = cicloPendenteNoProtocolo(b, data.ciclos, hojeRef) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        const aa = a.ativo === false ? 1 : 0;
        const bb = b.ativo === false ? 1 : 0;
        if (aa !== bb) return aa - bb;
        return String(a.nome).localeCompare(String(b.nome), 'pt-BR');
      });
  }, [data.ciclos, mostrarInativos]);
  const qtdInativos = data.ciclos.filter((c) => c.ativo === false).length;
  const protocoloEsperado = useMemo(
    () => programacaoCiclos(hojeYmdSaoPaulo()),
    [],
  );
  const protocoloStatus = useMemo(() => {
    return protocoloEsperado.map((item) => {
      const ativo = data.ciclos.find((c) => {
        if (c.ativo === false) return false;
        const n = c.nome
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .toLowerCase();
        if (item.chave === 'A') return n.startsWith('calda a');
        if (item.chave === 'B') return n.startsWith('calda b');
        if (item.chave === 'thyper') {
          return n.includes('thyper') || n.includes('peroxido');
        }
        return n.includes(String(item.chave));
      });
      return { chave: item.chave, nome: item.nome, ciclo: ativo ?? null };
    });
  }, [data.ciclos, protocoloEsperado]);


  const cicloFeitoNome = feitoDialogId
    ? data.ciclos.find((c) => c.id === feitoDialogId)?.nome
    : null;

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <main className="container py-6 max-w-6xl pb-24">
        {fazendaLoading ? (
          <p className="mb-4 text-sm text-muted-foreground">Carregando ciclos deste projeto…</p>
        ) : null}
        <section className="mb-6 space-y-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Para fazer agora</h1>
            <p className="text-sm text-muted-foreground">
              Só o que cai hoje. A agenda segue a partir de hoje.
            </p>
          </div>
          {(() => {
            const hojeYmd = hojeYmdSaoPaulo();
            const pendentes = ciclosPendentes
              .map((ciclo) => ({
                ciclo,
                agenda: rotuloAgendaCiclo(proximaYmdCiclo(ciclo, data.ciclos, hojeYmd), hojeYmd),
              }))
              .sort((a, b) => Number(b.agenda.atrasada) - Number(a.agenda.atrasada) || b.agenda.dias - a.agenda.dias);
            if (pendentes.length === 0) {
              return (
                <p className="rounded-xl border bg-card px-3 py-4 text-sm text-muted-foreground">
                  Nenhuma aplicação para hoje.
                </p>
              );
            }
            return (
              <ul className="space-y-2">
                {pendentes.map(({ ciclo, agenda }) => (
                  <li key={ciclo.id} className={`rounded-xl border px-3 py-3 ${agenda.atrasada ? "border-red-300 bg-red-50" : "border-amber-200 bg-amber-50"}`}>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{ciclo.nome}</p>
                        <p className={`text-xs font-medium ${agenda.atrasada ? "text-red-700" : "text-amber-800"}`}>
                          {agenda.texto}
                          {ciclo.produto ? ` · ${ciclo.produto}` : ""}
                        </p>
                        {(() => {
                          const locais = Array.from(new Set((ciclo.caixaIds ?? [])
                            .map((id) => {
                              const caixa = data.caixasAgua.find((c) => c.id === id);
                              if (!caixa) return null;
                              if (caixa.circuito === "conectado" && caixa.caixaPrincipalId) {
                                return data.caixasAgua.find((c) => c.id === caixa.caixaPrincipalId)?.nome ?? caixa.nome;
                              }
                              return caixa.nome;
                            })
                            .filter((nome): nome is string => Boolean(nome))));
                          const local = locais.join(", ") || ciclo.fasesAplicaveis.map((f) => FASES_CONFIG[f].label).join(", ");
                          return local ? <p className="text-xs text-muted-foreground">{local}</p> : null;
                        })()}
                      </div>
                      <Button
                        type="button"
                        className="h-auto min-h-11 w-full whitespace-normal px-3 py-2 text-sm leading-snug sm:w-auto"
                        onClick={() => abrirMarcarFeito(ciclo.id)}
                      >
                        Registrar aplicação de {ciclo.nome}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            );
          })()}
        </section>

        <CiclosTorresPainel />

        <CicloRecorrente14d />

        <ApontamentoOperadorCiclos />

        {/* Lista de ciclos com ativar/desativar visível (histórico preservado ao desativar). */}
        <section className="mb-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold">
                Aplicações do protocolo ({ciclosLista.filter((c) => c.ativo !== false).length} ativas
                {ciclosPendentes.length > 0
                  ? ` · ${ciclosPendentes.length} pendente${ciclosPendentes.length === 1 ? '' : 's'}`
                  : ''}
                {mostrarInativos && qtdInativos > 0 ? ` · ${qtdInativos} desativadas` : ''})
              </h2>
              <p className="text-sm text-muted-foreground">
                Desative o que não usa mais (liga/desliga). O histórico das torres acima permanece.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {qtdInativos > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setMostrarInativos((v) => !v)}
                >
                  {mostrarInativos ? 'Ocultar desativadas' : `Mostrar desativadas (${qtdInativos})`}
                </Button>
              ) : null}
            </div>
          </div>
          {ciclosPendentes.length > 0 ? (
            <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4" />
              {ciclosPendentes.length} pendente(s) — registre a aplicação e escolha a data.
            </p>
          ) : null}
          {ciclosLista.length === 0 ? (
            <div className="rounded-xl border bg-card py-10 text-center">
              <CalendarClock className="mx-auto mb-3 h-10 w-10 text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground">Nenhum ciclo cadastrado ainda.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {ciclosLista.map((ciclo) => (
                <CicloItem
                  key={ciclo.id}
                  ciclo={ciclo}
                  pendente={ciclosPendentes.some((c) => c.id === ciclo.id)}
                  todosCiclos={data.ciclos}
                  caixasLabel={Array.from(new Set((ciclo.caixaIds ?? [])
                    .map((id) => {
                      const caixa = data.caixasAgua.find((c) => c.id === id);
                      if (!caixa) return null;
                      if (caixa.circuito === 'conectado' && caixa.caixaPrincipalId) {
                        return data.caixasAgua.find((c) => c.id === caixa.caixaPrincipalId)?.nome ?? caixa.nome;
                      }
                      return caixa.nome;
                    })
                    .filter((nome): nome is string => Boolean(nome)))).join(', ')}
                  onDelete={isAdmin ? handleDelete : undefined}
                  onToggle={handleToggle}
                  onExecutar={abrirMarcarFeito}
                  onEdit={isAdmin ? handleEditCiclo : undefined}
                  onDuplicate={isAdmin ? handleDuplicateCiclo : undefined}
                />
              ))}
            </div>
          )}
        </section>

        <Dialog
          open={feitoDialogId != null}
          onOpenChange={(open) => {
            if (!open) setFeitoDialogId(null);
          }}
        >
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="font-display text-base">
                Registrar {cicloFeitoNome ?? 'aplicação'}
              </DialogTitle>
            </DialogHeader>
            <div>
              <Label
                className="text-xs"
                help="Pode ser retroativa. Não apaga registros anteriores."
              >
                Data da aplicação
              </Label>
              <Input
                type="date"
                className="mt-1 h-9 text-sm"
                value={feitoDataYmd}
                max={hojeYmdSaoPaulo() || hojeYmdLocal()}
                onChange={(e) => setFeitoDataYmd(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFeitoDialogId(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={mutations.marcarCicloExecutado.isPending}
                onClick={confirmarMarcarFeito}
              >
                {mutations.marcarCicloExecutado.isPending ? 'Salvando…' : `Confirmar aplicação de ${cicloFeitoNome ?? 'ciclo'}`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <details className="mb-8 rounded-xl border bg-card">
          <summary className="cursor-pointer list-none px-4 py-3 font-display text-sm font-bold text-muted-foreground hover:text-foreground">
            Configuração avançada (cadastro, protocolo)
          </summary>
          <div className="space-y-6 border-t px-4 py-4">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h2 className="font-display text-lg font-bold">Cadastro de ciclos</h2>
            <p className="text-sm text-muted-foreground">
              {isHidroponia
                ? 'Para responsável técnico: criar e editar ciclos'
                : "Para responsável técnico: criar e editar ciclos da fazenda"}
            </p>
          </div>
          <Dialog open={showForm} onOpenChange={(open) => { setShowForm(open); if (!open) resetForm(); }}>
            <DialogTrigger asChild>
              <Button size="sm" className="gap-1.5">
                <Plus className="w-4 h-4" />
                Novo Ciclo
              </Button>
            </DialogTrigger>
            <DialogContent
              className="max-w-2xl max-h-[90vh] overflow-y-auto"
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              <DialogHeader>
                <DialogTitle className="font-display">
                  {editingId ? 'Editar Ciclo' : 'Novo Ciclo de Aplicação'}
                </DialogTitle>
              </DialogHeader>
              <form
                key={editingId ?? 'novo'}
                onSubmit={handleSubmit}
                className="space-y-4"
              >
                <div>
                  <Label className="text-xs">Nome do Ciclo *</Label>
                  <Input
                    name="nome"
                    placeholder="Ex: Sanitização Semanal"
                    className="h-9 text-sm"
                    required
                    value={nomeCiclo}
                    onChange={(e) => setNomeCiclo(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Produto *</Label>
                    <Input
                      name="produto"
                      placeholder="Ex: Sanitizante X"
                      className="h-9 text-sm"
                      required
                      value={produto}
                      onChange={(e) => setProduto(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Tipo</Label>
                    <Input
                      name="tipo"
                      placeholder="Ex: Sanitização"
                      className="h-9 text-sm"
                      value={tipo}
                      onChange={(e) => setTipo(e.target.value)}
                    />
                  </div>
                </div>

                {!isHidroponia && (
                  <div>
                    <Label className="text-xs">Aplicar em</Label>
                    <Select value={alvo} onValueChange={(v) => setAlvo(v as AlvoCiclo)}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder="Ambos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ambos">Caixas e Andares</SelectItem>
                        <SelectItem value="caixa">Apenas Caixas d'Água</SelectItem>
                        <SelectItem value="andar">Apenas Andares</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {editingId && (
                  <div>
                    <Label
                      className="text-xs"
                      help="Informe uma data passada se a aplicação já tiver sido feita e você estiver só alinhando o registro."
                    >
                      Última aplicação registrada (opcional)
                    </Label>
                    <Input
                      type="date"
                      value={ultimaExecucaoYmd}
                      onChange={(e) => {
                        setUltimaExecucaoYmd(e.target.value);
                        setUltimaExecucaoTouched(true);
                      }}
                      className="h-9 text-sm mt-1"
                    />
                  </div>
                )}

                <div>
                  <Label className="text-xs mb-2 block">Fases Aplicáveis *</Label>
                  <div className="flex gap-3">
                    {(['mudas', 'vegetativa', 'maturacao'] as Fase[]).map((fase) => (
                      <button
                        key={fase}
                        type="button"
                        onClick={() => toggleFase(fase)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                          fasesSelecionadas.includes(fase)
                            ? fase === 'mudas'
                              ? 'badge-mudas'
                              : fase === 'vegetativa'
                              ? 'badge-vegetativa'
                              : 'badge-maturacao'
                            : 'bg-muted text-muted-foreground border-border'
                        }`}
                      >
                        {FASES_CONFIG[fase].label}
                      </button>
                    ))}
                  </div>
                </div>

                {alvo !== 'andar' && data.caixasAgua.length > 0 && (
                  <div>
                    <Label className="text-xs mb-2 block">Caixas *</Label>
                    <div className="space-y-3">
                      {(['mudas', 'vegetativa', 'maturacao'] as Fase[]).map((fase) => {
                        const lista = caixasNaSequencia(data.caixasAgua, data.torres, fase);
                        if (lista.length === 0) return null;
                        return (
                          <div key={fase}>
                            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {FASES_CONFIG[fase].label}
                            </p>
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                              {lista.map(({ caixa, torres }) => {
                                const ativo = caixasSelecionadas.includes(caixa.id);
                                const rotulo = rotuloCaixaComoCadastro(caixa.nome, torres);
                                return (
                                  <button
                                    key={caixa.id}
                                    type="button"
                                    onClick={() => toggleCaixa(caixa.id)}
                                    className={`rounded-md border px-2 py-1.5 text-center text-xs font-semibold transition-colors ${
                                      ativo
                                        ? 'bg-primary text-primary-foreground border-primary'
                                        : 'bg-muted text-muted-foreground border-border'
                                    }`}
                                  >
                                    <span className="block leading-tight">{rotulo.principal}</span>
                                    {rotulo.detalhe && (
                                      <span className={`block text-[10px] font-medium leading-tight ${ativo ? 'text-primary-foreground/80' : 'opacity-80'}`}>
                                        {rotulo.detalhe}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="border-t pt-4">
                  <Label className="text-xs font-semibold mb-3 block">Modo de Agendamento</Label>
                  <div className="flex gap-3 mb-4">
                    <button
                      type="button"
                      onClick={() => setModoData('frequencia')}
                      className={`flex-1 px-3 py-2 rounded-md text-xs font-medium border transition-colors ${
                        modoData === 'frequencia'
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-muted text-muted-foreground border-border hover:bg-accent'
                      }`}
                    >
                      📅 Frequência + Data Início
                    </button>
                    <button
                      type="button"
                      onClick={() => setModoData('especifica')}
                      className={`flex-1 px-3 py-2 rounded-md text-xs font-medium border transition-colors ${
                        modoData === 'especifica'
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-muted text-muted-foreground border-border hover:bg-accent'
                      }`}
                    >
                      📍 Datas Específicas
                    </button>
                  </div>

                  {modoData === 'frequencia' ? (
                    <>
                      <div>
                        <Label className="text-xs">Frequência *</Label>
                        <Select value={frequencia} onValueChange={(v) => setFrequencia(v as FrequenciaCiclo)}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder="Selecione a frequência..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="diaria">Diária</SelectItem>
                            <SelectItem value="semanal">Semanal</SelectItem>
                            <SelectItem value="quinzenal">Quinzenal</SelectItem>
                            <SelectItem value="mensal">Mensal</SelectItem>
                            <SelectItem value="personalizada">Personalizada</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {tipo.trim().toLowerCase() === 'solução' && (
                        <p className="mt-2 text-[11px] text-muted-foreground">
                          Se o pH estiver baixo, faça a correção de pH com hidróxido de potássio e espere 10–15 min estável. A dose dos outros produtos é a do tanque de 310 L ou 500 L.
                        </p>
                      )}

                      {frequencia === 'semanal' && (
                        <div className="mt-3">
                          <Label className="text-xs mb-2 block">Dias da Semana</Label>
                          {tipo.trim().toLowerCase() === 'foliar' && (
                            <p className="mb-2 text-[11px] text-muted-foreground">
                              Foliar, fora da solução. Calda A e Calda B em dias diferentes.
                            </p>
                          )}
                          <div className="flex gap-2 flex-wrap">
                            {DIAS_SEMANA.map((dia) => (
                              <button
                                key={dia.value}
                                type="button"
                                onClick={() => toggleDia(dia.value)}
                                className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                                  diasSelecionados.includes(dia.value)
                                    ? 'bg-primary text-primary-foreground border-primary'
                                    : 'bg-muted text-muted-foreground border-border hover:bg-accent'
                                }`}
                              >
                                {dia.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {frequencia === 'personalizada' && (
                        <div className="mt-3">
                          <Label className="text-xs">Intervalo em Dias</Label>
                          <Input
                            name="intervaloDias"
                            type="number"
                            min={1}
                            placeholder="Ex: 3"
                            className="h-9 text-sm"
                            value={intervaloDiasStr}
                            onChange={(e) => setIntervaloDiasStr(e.target.value)}
                          />
                        </div>
                      )}

                      <div className="mt-3">
                        <Label className="text-xs">Data de Início *</Label>
                        <Input
                          type="date"
                          value={dataInicio}
                          onChange={(e) => {
                            setDataInicio(e.target.value);
                            setDataInicioTouched(true);
                          }}
                          className="h-9 text-sm"
                        />
                      </div>

                      <div className="mt-3">
                        <Label className="text-xs">Dosagem</Label>
                        <Input
                          type="text"
                          placeholder="Ex: 10ml/L, 5g/100L"
                          value={dosagem}
                          onChange={(e) => setDosagem(e.target.value)}
                          className="h-9 text-sm"
                        />
                      </div>

                      {frequencia && (
                        <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                          <p className="text-xs text-blue-900 font-semibold mb-2">Próximas 5 aplicações:</p>
                          <div className="space-y-1">
                            {calcularProximasDatas(
                              dataInicio,
                              frequencia,
                              diasSelecionados,
                              parseInt(intervaloDiasStr, 10) || undefined
                            ).map((data, idx) => (
                              <div key={idx} className="text-xs text-blue-800">
                                📅 {formatYmdPtBr(data)} {dosagem && `| 💧 ${dosagem}`}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="space-y-2">
                        {datesEspecificas.map((date, idx) => (
                          <div key={idx} className="flex gap-2 items-end">
                            <div className="flex-1">
                              <Label className="text-xs">Data</Label>
                              <Input
                                type="date"
                                value={date}
                                onChange={(e) => {
                                  const updated = [...datesEspecificas];
                                  updated[idx] = e.target.value;
                                  setDatesEspecificas(updated);
                                }}
                                className="h-8 text-xs"
                              />
                            </div>
                            <div className="flex-1">
                              <Label className="text-xs">Dosagem</Label>
                              <Input
                                type="text"
                                placeholder="Ex: 10ml/L"
                                value={dosagensEspecificas[idx] || ''}
                                onChange={(e) => {
                                  const updated = [...dosagensEspecificas];
                                  updated[idx] = e.target.value;
                                  setDosagensEspecificas(updated);
                                }}
                                className="h-8 text-xs"
                              />
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive"
                              onClick={() => {
                                if (datesEspecificas.length > 1) {
                                  setDatesEspecificas(datesEspecificas.filter((_, i) => i !== idx));
                                  setDosagensEspecificas(dosagensEspecificas.filter((_, i) => i !== idx));
                                }
                              }}
                              disabled={datesEspecificas.length === 1}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        ))}
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full mt-2 text-xs"
                        onClick={() => {
                          const lastDate = parseYmdLocal(datesEspecificas[datesEspecificas.length - 1]);
                          lastDate.setDate(lastDate.getDate() + 1);
                          setDatesEspecificas([...datesEspecificas, formatYmdLocal(lastDate)]);
                          setDosagensEspecificas([...dosagensEspecificas, '']);
                        }}
                      >
                        <Plus className="w-3 h-3 mr-1" />
                        Adicionar Data
                      </Button>

                      <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                        <p className="text-xs text-blue-900 font-semibold mb-2">Datas selecionadas:</p>
                        <div className="space-y-1">
                          {datesEspecificas.map((data, idx) => (
                            <div key={idx} className="text-xs text-blue-800">
                              📅 {formatYmdPtBr(data)} {dosagensEspecificas[idx] && `| 💧 ${dosagensEspecificas[idx]}`}
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <DialogFooter>
                  <Button type="submit" className="w-full">
                    {editingId ? 'Salvar Alterações' : 'Cadastrar Ciclo'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <AplicacaoSolucao ciclos={data.ciclos} onAgendar={agendarSolucao} />

        <AplicacaoFoliar ciclos={data.ciclos} onAgendar={agendarCalda} />

        <ProtocoloFases14d />

        {/* Protocolo esperado × o que está ativo nesta fazenda */}
        <section className="mb-6 rounded-xl border bg-card p-4">
          <h2 className="mb-2 font-display text-base font-bold">Protocolo da fazenda</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            Infinito, Cercobin e Thyper entram na <strong>caixa</strong> (solução
            compartilhada) — um “Aplicar” cobre todos os andares daquela caixa, mesmo
            com transplantios em dias diferentes na mesma torre. Cadência base: 10 dias
            por fase (veg/mat); transplantio novo puxa Infinito se a caixa ficou ≥7 dias
            sem dose. Folgas entre produtos continuam valendo. Pendentes no topo.
          </p>
          <div className="flex flex-wrap gap-2">
            {protocoloStatus.map((item) => (
              <span
                key={item.chave}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                  item.ciclo
                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                }`}
              >
                {item.ciclo ? '✓' : '!'} {item.nome}
                {!item.ciclo ? ' — ausente' : ''}
              </span>
            ))}
          </div>
        </section>
          </div>
        </details>
      </main>
    </div>
  );
}

/** Próxima ocorrência: última aplicação + cadência, com folga de segurança. */
function proximaDataAgenda(
  ciclo: CicloAplicacao,
  todos: CicloAplicacao[] = [],
  hojeYmd = hojeYmdSaoPaulo(),
): string | null {
  const ymd = proximaYmdCiclo(ciclo, todos, hojeYmd);
  if (!ymd) return null;
  return ymd.split("-").reverse().join("/");
}

function proximaYmdCiclo(
  ciclo: CicloAplicacao,
  todos: CicloAplicacao[] = [],
  hojeYmd: string,
): string | null {
  if (!ciclo.ativo) return null;

  let candidata: string | null = null;
  const caixas = ciclo.caixaIds ?? [];
  if (ciclo.alvo !== "andar" && caixas.length > 0) {
    const passo = {
      id: Number(ciclo.id) || 0,
      ativo: ciclo.ativo,
      alvo: ciclo.alvo,
      frequencia: ciclo.frequencia,
      diasSemana: ciclo.diasSemana,
      intervaloDias: ciclo.intervaloDias,
      dataInicio: ciclo.dataInicio,
      nome: ciclo.nome,
      produto: ciclo.produto,
      caixaIds: caixas,
      execucoes: (ciclo.execucoesCaixa ?? []).map((e) => ({
        caixaId: e.caixaId,
        ultimaExecucao: e.ultimaExecucao,
        dataAgenda: e.dataAgenda,
      })),
    };
    const previstas = caixas
      .map((caixaId) => dataPrevistaCicloYmd(passo, caixaId, hojeYmd))
      .filter((d): d is string => Boolean(d))
      .sort();
    candidata = previstas[0] ?? null;
  }

  if (!candidata) {
    const agenda = ymdCalendario(ciclo.dataAgenda);
    const ultima = ymdCalendario(ciclo.ultimaExecucao);
    if (agenda && (!ultima || agenda > ultima) && agenda >= hojeYmd) {
      candidata = agenda;
    } else if (
      ciclo.frequencia === "semanal" &&
      ciclo.diasSemana &&
      ciclo.diasSemana.length > 0
    ) {
      if (ultima) {
        candidata = (() => {
          for (let i = 1; i <= 21; i++) {
            const ymd = adicionarDiasYmd(ultima, i);
            if (ciclo.diasSemana!.includes(diaSemanaLocal(ymd))) return ymd;
          }
          return null;
        })();
      } else {
        const inicio = ymdCalendario(ciclo.dataInicio);
        if (
          (!inicio || inicio <= hojeYmd) &&
          ciclo.diasSemana.includes(diaSemanaLocal(hojeYmd))
        ) {
          candidata = hojeYmd;
        } else {
          const aPartirDe =
            inicio && inicio > hojeYmd ? inicio : hojeYmd;
          for (let i = 0; i < 21; i++) {
            const ymd = adicionarDiasYmd(aPartirDe, i);
            if (ciclo.diasSemana.includes(diaSemanaLocal(ymd))) {
              candidata = ymd;
              break;
            }
          }
        }
      }
    } else if (ciclo.frequencia === "diaria") {
      if (ultima === hojeYmd) candidata = adicionarDiasYmd(hojeYmd, 1);
      else {
        const inicio = ymdCalendario(ciclo.dataInicio);
        candidata = inicio && inicio > hojeYmd ? inicio : hojeYmd;
      }
    } else {
      const intervalo =
        ciclo.intervaloDias && ciclo.intervaloDias > 0
          ? ciclo.intervaloDias
          : ciclo.frequencia === "quinzenal"
            ? 14
            : ciclo.frequencia === "mensal"
              ? 30
              : null;
      if (intervalo) {
        candidata = ultima
          ? adicionarDiasYmd(ultima, intervalo)
          : ymdCalendario(ciclo.dataInicio) ?? hojeYmd;
      }
    }
  }

  if (!candidata) return null;
  candidata = seguirAgendaAPartirDeHoje(candidata, ciclo, hojeYmd);
  return aplicarFolgaSegurancaYmd(
    candidata,
    { nome: ciclo.nome, produto: ciclo.produto },
    todos
      .filter((c) => c.id !== ciclo.id && c.ativo !== false)
      .map((c) => ({
        nome: c.nome,
        produto: c.produto,
        ultimaExecucao: c.ultimaExecucao,
        ativo: c.ativo,
      })),
  );
}

function diaSemanaLocal(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function CicloItem({
  ciclo,
  pendente,
  todosCiclos = [],
  onDelete,
  onToggle,
  onExecutar,
  onEdit,
  onDuplicate,
  caixasLabel,
}: {
  ciclo: CicloAplicacao;
  pendente: boolean;
  todosCiclos?: CicloAplicacao[];
  onDelete?: (id: string) => void;
  onToggle: (id: string) => void;
  onExecutar: (id: string) => void;
  onEdit?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  caixasLabel?: string;
}) {
  const frequenciaLabel = () => {
    switch (ciclo.frequencia) {
      case 'diaria': return 'Diária';
      case 'semanal': return `Semanal (${ciclo.diasSemana?.map((d) => DIAS_SEMANA[d].label).join(', ')})`;
      case 'quinzenal': return 'Quinzenal';
      case 'mensal': return 'Mensal';
      case 'personalizada': return `A cada ${ciclo.intervaloDias} dias`;
    }
  };
  const [aberto, setAberto] = useState(false);
  const hojeYmd = hojeYmdSaoPaulo();
  const agenda = rotuloAgendaCiclo(proximaYmdCiclo(ciclo, todosCiclos, hojeYmd), hojeYmd);
  const local = caixasLabel || ciclo.fasesAplicaveis.map((f) => FASES_CONFIG[f].label).join(', ');

  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-xl border p-3 transition-all ${
        agenda.atrasada && ciclo.ativo
          ? 'bg-red-50 border-red-200'
          : pendente && ciclo.ativo
          ? 'bg-amber-50 border-amber-200'
          : !ciclo.ativo
          ? 'bg-muted/50 border-muted opacity-60'
          : 'bg-card'
      }`}
    >
      <div className="flex items-start gap-2">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <h3 className="font-semibold text-sm">{ciclo.nome}</h3>
            {agenda.atrasada && ciclo.ativo && (
              <span className="text-[10px] font-semibold bg-red-200 text-red-800 px-1.5 py-0.5 rounded-full">
                {agenda.texto}
              </span>
            )}
            {pendente && ciclo.ativo && !agenda.atrasada && (
              <span className="text-[10px] font-semibold bg-amber-200 text-amber-800 px-1.5 py-0.5 rounded-full">
                Hoje
              </span>
            )}
            {!ciclo.ativo && (
              <span className="text-[10px] font-semibold bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full">
                INATIVO
              </span>
            )}
          </div>
          <p className={`text-xs ${agenda.atrasada ? "font-semibold text-red-700" : "text-muted-foreground"}`}>
            {agenda.texto}
            {local ? ` · ${local}` : ""}
          </p>
        </button>
        {pendente && ciclo.ativo && (
          <Button size="sm" className="h-auto min-h-10 max-w-[46%] whitespace-normal px-2 py-2 text-xs leading-snug" onClick={() => onExecutar(ciclo.id)}>
            Registrar aplicação de {ciclo.nome}
          </Button>
        )}
      </div>
      {aberto ? (
        <div className="mt-3 space-y-2 border-t pt-3">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>{frequenciaLabel()}</span>
            <span className="font-medium">{ciclo.produto}</span>
            {(() => {
              const fit = atalhoBpfDoTexto(ciclo.produto, ciclo.nome);
              if (!fit) return null;
              return (
                <Link href={hrefBpf(fit.view)} className="font-medium text-primary hover:underline">
                  {fit.codigo}
                </Link>
              );
            })()}
            {ciclo.dosagem && <span>Dosagem: {ciclo.dosagem}</span>}
            {ciclo.dataInicio && (
              <span>Início: {ciclo.dataInicio.split('-').reverse().join('/')}</span>
            )}
            {ciclo.ultimaExecucao && (
              <span>Última: {formatarDataHora(ciclo.ultimaExecucao)}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onEdit && (
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onEdit(ciclo.id)}>
                Editar cadastro
              </Button>
            )}
            {onDuplicate && (
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onDuplicate(ciclo.id)}>
                Copiar cadastro
              </Button>
            )}
            <Button
              variant={ciclo.ativo ? 'outline' : 'default'}
              size="sm"
              className="h-8 gap-1 text-xs"
              onClick={() => onToggle(ciclo.id)}
            >
              {ciclo.ativo ? 'Desativar' : 'Ativar'}
            </Button>
            {onDelete ? (
              <Button variant="ghost" size="sm" className="ml-auto h-8 text-xs text-destructive" onClick={() => onDelete(ciclo.id)}>
                Excluir cadastro
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </motion.div>
  );
}
