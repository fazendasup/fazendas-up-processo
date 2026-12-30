import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { projectProcedure, projetoIdFromCtx, router } from "../_core/trpc";
import {
  CAIXAS_ORIENTACAO_L,
  doseDaCaixa,
  ESPERA_CORRECAO_PH_MIN,
  NOME_PRODUTO,
  PH_MAX,
  PH_MIN,
  REFERENCIA_CORRECAO_PH,
  alertaUv,
  calendarioDoDia,
  correcaoPhEstavelHoje,
  diaDoCiclo,
  diasEntreYmd,
  doseProdutoPorVolume,
  fmtDataHoraManaus,
  inicioDoCicloYmd,
  mensagemDesligueUv,
  numeroDoCiclo,
  phNaFaixa,
  produtoDesligaUv,
  tarefasDoDia,
  timelineDoCiclo,
  uvAposAplicacao,
  validarAplicacao,
  validarReligarUv,
  ymdManaus,
  type EstadoUv,
  type EventoCiclo,
  type ProdutoQuimico,
} from "../../shared/cicloRecorrente14d";
import { VOLUME_CAIXA_MATURACAO_PRINCIPAL_L } from "../../shared/maturacaoCaixaPrincipal";
import type { CicloRecorrenteEvento, CicloRecorrenteProtocolo } from "../../drizzle/schema";
import * as repo from "../cicloRecorrenteDb";

const produtoQuimicoSchema = z.enum(["infinito", "cercobin", "thyper", "h2o2"]);
const PRODUTOS_QUIMICOS: ProdutoQuimico[] = ["infinito", "cercobin", "thyper", "h2o2"];
const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (AAAA-MM-DD)");

function operador(ctx: { user: { id: number; name?: string | null } }) {
  return { operadorId: ctx.user.id, operadorNome: ctx.user.name || "Usuário" };
}

function estadoUv(p: CicloRecorrenteProtocolo): EstadoUv {
  return {
    uvEstado: p.uvEstado === "desligado" ? "desligado" : "ligado",
    uvOffInicio: p.uvOffInicio ?? null,
    uvPodeLigarEm: p.uvPodeLigarEm ?? null,
    uvReligadoEm: p.uvReligadoEm ?? null,
  };
}

function paraMotor(eventos: CicloRecorrenteEvento[]): EventoCiclo[] {
  return eventos.map((e) => ({
    tipo: e.tipo,
    produto: e.produto,
    dataHora: e.dataHora,
    phFinal: e.phFinal,
    phConfirmadoEm: e.phConfirmadoEm,
  }));
}

async function protocoloAtivo(projetoId: number, protocoloId: number): Promise<CicloRecorrenteProtocolo> {
  const p = await repo.getProtocolo(projetoId, protocoloId);
  if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "Ciclo recorrente não encontrado nesta fazenda." });
  if (!p.ativo) throw new TRPCError({ code: "BAD_REQUEST", message: "Ciclo recorrente inativo." });
  return p;
}

async function volumeEfetivo(p: CicloRecorrenteProtocolo) {
  const circuito = await repo.caixasDoCircuito(p.projetoId, p.caixaAguaId);
  const principal = circuito.find((c) => c.id === p.caixaAguaId) ?? null;
  const volumeCaixa = principal?.volumeLitros ?? VOLUME_CAIXA_MATURACAO_PRINCIPAL_L;
  return { circuito, principal, volumeLitros: p.volumeLitros ?? volumeCaixa, volumeCaixa };
}

function bloqueio(motivo: string, proximaJanela: string | null): never {
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: proximaJanela ? `${motivo} Próxima janela: ${proximaJanela}.` : motivo,
  });
}

export const cicloRecorrenteRouter = router({
  painel: projectProcedure.query(async ({ ctx }) => {
    const projetoId = projetoIdFromCtx(ctx);
    const p = await repo.getProtocoloDoProjeto(projetoId);
    if (!p) return { protocolo: null as null };

    const agora = new Date();
    const hoje = ymdManaus(agora);
    const eventos = await repo.listarEventos(p.id, 400);
    const motor = paraMotor(eventos);
    const { circuito, principal, volumeLitros, volumeCaixa } = await volumeEfetivo(p);

    const doses = Object.fromEntries(
      PRODUTOS_QUIMICOS.map((produto) => [produto, doseProdutoPorVolume(produto, volumeLitros)]),
    ) as Record<ProdutoQuimico, ReturnType<typeof doseProdutoPorVolume>>;

    const dosesPorCaixa = Object.fromEntries(
      CAIXAS_ORIENTACAO_L.map((litros) => [
        String(litros),
        Object.fromEntries(
          PRODUTOS_QUIMICOS.map((produto) => [produto, doseDaCaixa(produto, volumeLitros, litros)?.texto ?? null]),
        ) as Record<ProdutoQuimico, string | null>,
      ]),
    ) as Record<string, Record<ProdutoQuimico, string | null>>;

    const feitosPorDia = new Map<string, Set<string>>();
    for (const e of eventos) {
      const chave = e.tipo === "correcao_ph" ? (e.phConfirmadoEm ? "correcao_ph" : null) : e.tipo === "aplicacao" ? e.produto : null;
      if (!chave) continue;
      const ymd = ymdManaus(e.dataHora);
      const set = feitosPorDia.get(ymd) ?? new Set<string>();
      set.add(chave);
      feitosPorDia.set(ymd, set);
    }
    const timeline = timelineDoCiclo(p.ancoraData, hoje).map((d) => {
      const feitos = feitosPorDia.get(d.ymd) ?? new Set<string>();
      return {
        ...d,
        hoje: d.ymd === hoje,
        passado: d.ymd < hoje,
        correcaoPhFeita: feitos.has("correcao_ph"),
        produtoFeito: d.produto
          ? feitos.has(d.produto) || (d.produto === "thyper" && feitos.has("h2o2"))
          : null,
        produtosAplicados: Array.from(feitos).filter((f) => f !== "correcao_ph"),
      };
    });

    const ph = correcaoPhEstavelHoje(motor, agora);
    const ultimaCorrecao = ph.ultima ? eventos.find((e) => e.tipo === "correcao_ph" && e.dataHora.getTime() === ph.ultima!.dataHora.getTime()) ?? null : null;
    const validacoes = Object.fromEntries(
      PRODUTOS_QUIMICOS.map((produto) => [produto, validarAplicacao({ produto, agora, ancoraYmd: p.ancoraData, eventos: motor })]),
    );
    const ultimaAplicacao = eventos.find((e) => e.tipo === "aplicacao") ?? null;
    const uv = alertaUv(estadoUv(p), agora);
    const fmt = (d: Date | null | undefined) => (d ? fmtDataHoraManaus(d) : null);

    return {
      protocolo: {
        id: p.id,
        nome: p.nome,
        ancoraData: p.ancoraData,
        ativo: p.ativo,
        volumeLitros,
        volumeCaixa,
        volumePersonalizado: p.volumeLitros != null,
      },
      principal,
      circuito,
      hoje,
      diaCiclo: diaDoCiclo(p.ancoraData, hoje),
      numeroCiclo: numeroDoCiclo(p.ancoraData, hoje),
      cicloInicio: inicioDoCicloYmd(p.ancoraData, hoje),
      calendarioHoje: calendarioDoDia(p.ancoraData, hoje),
      timeline,
      doses,
      dosesPorCaixa,
      correcaoPh: {
        referencia: REFERENCIA_CORRECAO_PH,
        estavel: ph.estavel,
        ultima: ultimaCorrecao,
        liberaConfirmacaoEm: ph.liberaEm,
        aguardandoConfirmacao: Boolean(ultimaCorrecao && !ultimaCorrecao.phConfirmadoEm),
      },
      validacoes,
      tarefas: tarefasDoDia({ ancoraYmd: p.ancoraData, agora, eventos: motor }),
      uv: {
        ...uv,
        uvOffInicio: p.uvOffInicio,
        uvPodeLigarEm: p.uvPodeLigarEm,
        uvReligadoEm: p.uvReligadoEm,
        podeLigarEmFmt: fmt(p.uvPodeLigarEm),
      },
      ultimaAplicacao: ultimaAplicacao
        ? {
            ...ultimaAplicacao,
            alertaDesligar:
              ultimaAplicacao.produto === "infinito" || ultimaAplicacao.produto === "cercobin"
                ? mensagemDesligueUv(ultimaAplicacao.produto)
                : null,
          }
        : null,
      historico: eventos.slice(0, 80),
    };
  }),

  /** Passo 1 da correção de pH: dosou hidróxido de potássio. */
  registrarCorrecaoPh: projectProcedure
    .input(
      z.object({
        protocoloId: z.number().int().positive(),
        phAntes: z.number().min(0).max(14).nullable().optional(),
        dose: z.string().trim().max(64).nullable().optional(),
        observacoes: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const projetoId = projetoIdFromCtx(ctx);
      const p = await protocoloAtivo(projetoId, input.protocoloId);
      const agora = new Date();
      const hoje = ymdManaus(agora);
      const { volumeLitros } = await volumeEfetivo(p);
      const id = await repo.registrarEvento({
        protocoloId: p.id,
        projetoId,
        tipo: "correcao_ph",
        produto: "hidroxido_potassio",
        produtoNome: NOME_PRODUTO.hidroxido_potassio,
        dose: input.dose || null,
        volumeLitros,
        phAntes: input.phAntes ?? null,
        dataHora: agora,
        diaCiclo: diaDoCiclo(p.ancoraData, hoje),
        cicloInicio: inicioDoCicloYmd(p.ancoraData, hoje),
        observacoes: input.observacoes || null,
        ...operador(ctx),
      });
      const liberaEm = new Date(agora.getTime() + ESPERA_CORRECAO_PH_MIN * 60_000);
      return { id, liberaConfirmacaoEm: liberaEm };
    }),

  /** Passo 2: após 10–15 min, confirma pH estável em 5,8–6,2. */
  confirmarPhEstavel: projectProcedure
    .input(
      z.object({
        protocoloId: z.number().int().positive(),
        eventoId: z.number().int().positive(),
        phFinal: z.number().min(0).max(14),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const projetoId = projetoIdFromCtx(ctx);
      const p = await protocoloAtivo(projetoId, input.protocoloId);
      const eventos = await repo.listarEventos(p.id, 50);
      const evento = eventos.find((e) => e.id === input.eventoId && e.tipo === "correcao_ph");
      if (!evento) throw new TRPCError({ code: "NOT_FOUND", message: "Correção de pH não encontrada." });
      const agora = new Date();
      if (ymdManaus(evento.dataHora) !== ymdManaus(agora)) {
        bloqueio("Essa correção de pH é de outro dia. Registre a correção de pH de hoje.", null);
      }
      if (evento.phConfirmadoEm) return { success: true as const, jaConfirmado: true };
      const liberaEm = new Date(evento.dataHora.getTime() + ESPERA_CORRECAO_PH_MIN * 60_000);
      if (agora < liberaEm) {
        bloqueio("Aguarde 10–15 min depois da correção de pH para medir.", `a partir das ${fmtDataHoraManaus(liberaEm).hora}`);
      }
      if (!phNaFaixa(input.phFinal)) {
        await repo.atualizarEvento(evento.id, { phFinal: input.phFinal });
        bloqueio(
          `pH ${input.phFinal.toLocaleString("pt-BR")} fora da faixa ${PH_MIN.toLocaleString("pt-BR")}–${PH_MAX.toLocaleString("pt-BR")}. Faça nova correção de pH com hidróxido de potássio.`,
          null,
        );
      }
      await repo.atualizarEvento(evento.id, { phFinal: input.phFinal, phConfirmadoEm: agora });
      return { success: true as const, jaConfirmado: false };
    }),

  registrarAplicacao: projectProcedure
    .input(
      z.object({
        protocoloId: z.number().int().positive(),
        produto: produtoQuimicoSchema,
        observacoes: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const projetoId = projetoIdFromCtx(ctx);
      const p = await protocoloAtivo(projetoId, input.protocoloId);
      const agora = new Date();
      const hoje = ymdManaus(agora);
      const eventos = await repo.listarEventos(p.id, 400);
      const validacao = validarAplicacao({
        produto: input.produto,
        agora,
        ancoraYmd: p.ancoraData,
        eventos: paraMotor(eventos),
      });
      if (!validacao.ok) bloqueio(validacao.motivo, validacao.proximaJanela);

      const { volumeLitros } = await volumeEfetivo(p);
      const dose = doseProdutoPorVolume(input.produto, volumeLitros);
      const uv = produtoDesligaUv(input.produto) ? uvAposAplicacao(agora) : null;
      const id = await repo.registrarAplicacaoDoCiclo({
        caixaAguaId: p.caixaAguaId,
        // Nova aplicação antes de religar reinicia as 24 h a partir desta.
        uv,
        evento: {
          protocoloId: p.id,
          projetoId,
          tipo: "aplicacao",
          produto: input.produto,
          produtoNome: NOME_PRODUTO[input.produto],
          dose: dose?.texto ?? null,
          volumeLitros,
          dataHora: agora,
          diaCiclo: diaDoCiclo(p.ancoraData, hoje),
          cicloInicio: inicioDoCicloYmd(p.ancoraData, hoje),
          uvOffInicio: uv?.uvOffInicio ?? null,
          uvPodeLigarEm: uv?.uvPodeLigarEm ?? null,
          observacoes: [input.observacoes, ...validacao.avisos].filter(Boolean).join(" · ") || null,
          ...operador(ctx),
        },
      });
      return {
        id,
        dose: dose?.texto ?? null,
        avisos: validacao.avisos,
        alertaUv:
          input.produto === "infinito" || input.produto === "cercobin" ? mensagemDesligueUv(input.produto) : null,
        uvPodeLigarEm: uv?.uvPodeLigarEm ?? null,
      };
    }),

  /** Operador confirma que religou o UV (só depois de 24 h). */
  religarUv: projectProcedure
    .input(z.object({ protocoloId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const projetoId = projetoIdFromCtx(ctx);
      const p = await protocoloAtivo(projetoId, input.protocoloId);
      const agora = new Date();
      const validacao = validarReligarUv(estadoUv(p), agora);
      if (!validacao.ok) bloqueio(validacao.motivo, validacao.proximaJanela);
      await repo.atualizarProtocolo(p.id, { uvEstado: "ligado", uvReligadoEm: agora });
      const eventos = await repo.listarEventos(p.id, 50);
      for (const e of eventos) {
        if (e.tipo === "aplicacao" && e.uvPodeLigarEm && !e.uvReligadoEm) {
          await repo.atualizarEvento(e.id, { uvReligadoEm: agora });
        }
      }
      const hoje = ymdManaus(agora);
      await repo.registrarEvento({
        protocoloId: p.id,
        projetoId,
        tipo: "uv_religado",
        dataHora: agora,
        diaCiclo: diaDoCiclo(p.ancoraData, hoje),
        cicloInicio: inicioDoCicloYmd(p.ancoraData, hoje),
        uvOffInicio: p.uvOffInicio,
        uvPodeLigarEm: p.uvPodeLigarEm,
        uvReligadoEm: agora,
        ...operador(ctx),
      });
      return { success: true as const };
    }),

  /** Novo surto: o Infinito recomeça e o mesmo padrão de 14 dias segue a partir da nova âncora. */
  redefinirAncora: projectProcedure
    .input(
      z.object({
        protocoloId: z.number().int().positive(),
        ancoraData: ymdSchema,
        motivo: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const projetoId = projetoIdFromCtx(ctx);
      const p = await protocoloAtivo(projetoId, input.protocoloId);
      const hoje = ymdManaus(new Date());
      const delta = diasEntreYmd(hoje, input.ancoraData);
      if (delta > 14 || delta < -13) {
        bloqueio("A nova âncora (dia 0) precisa estar entre 13 dias atrás e 14 dias à frente.", null);
      }
      if (input.ancoraData === p.ancoraData) return { success: true as const };
      await repo.atualizarProtocolo(p.id, { ancoraData: input.ancoraData });
      await repo.registrarEvento({
        protocoloId: p.id,
        projetoId,
        tipo: "ancora_redefinida",
        dataHora: new Date(),
        diaCiclo: 0,
        cicloInicio: input.ancoraData,
        observacoes: [`Âncora ${p.ancoraData} → ${input.ancoraData}`, input.motivo].filter(Boolean).join(" · "),
        ...operador(ctx),
      });
      return { success: true as const };
    }),

  atualizarVolume: projectProcedure
    .input(
      z.object({
        protocoloId: z.number().int().positive(),
        /** null = volume cadastrado da caixa principal. */
        volumeLitros: z.number().int().min(50).max(100_000).nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const projetoId = projetoIdFromCtx(ctx);
      const p = await protocoloAtivo(projetoId, input.protocoloId);
      await repo.atualizarProtocolo(p.id, { volumeLitros: input.volumeLitros });
      await repo.registrarEvento({
        protocoloId: p.id,
        projetoId,
        tipo: "volume_alterado",
        dataHora: new Date(),
        volumeLitros: input.volumeLitros,
        observacoes: `Volume ${p.volumeLitros ?? "da caixa"} → ${input.volumeLitros ?? "da caixa"} L`,
        ...operador(ctx),
      });
      return { success: true as const };
    }),
});
