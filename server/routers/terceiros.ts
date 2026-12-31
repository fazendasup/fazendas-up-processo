import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminProcedure, publicProcedure, router } from "../_core/trpc";
import {
  calcularPagamentoDiaTerceiro,
  formatarCpf,
  horaParaMinutos,
  horarioNaRegraAlmocoEmpresa,
  validarCpf,
} from "@shared/terceirosPagamento";
import {
  fecharPrestadorPeriodo,
  horasEsperadasDoMes,
  normalizarModeloPagamento,
  periodoPagamentoTerceiros,
  quinzenaDaData,
  ultimoDiaDoMes,
  valorDiaDoAcordo,
  valorHoraDoMes,
} from "@shared/terceirosAcordo";
import {
  ajustarRegistroAdmin,
  declararRefeicaoForaPrestador,
  deleteRegistroAdmin,
  deleteRegistroPrestador,
  getPrestadorById,
  getPrestadorByToken,
  identificarPrestador,
  listAcordosTodos,
  listAjustesPorPrestador,
  listAjustesPorRegistroIds,
  listDiasSemExpediente,
  listPeriodosPagos,
  listPrestadoresAdmin,
  listRegistrosAdmin,
  listRegistrosPrestador,
  marcarPeriodoPago,
  removerDiaSemExpediente,
  salvarAcordoPrestador,
  salvarDiaSemExpediente,
  salvarModeloPagamento,
  setRegistroPago,
  softDeletePrestador,
  updatePrestadorAdmin,
  upsertRegistroPrestador,
  valorMensalVigente,
} from "../terceirosDb";

const dataIso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (AAAA-MM-DD)");
const horaHm = z
  .string()
  .min(4)
  .max(8)
  .transform(s => {
    const t = s.trim();
    const m = /^(\d{1,2}):(\d{2})/.exec(t);
    if (!m) return t;
    return `${m[1]!.padStart(2, "0")}:${m[2]}`;
  })
  .refine(s => /^\d{2}:\d{2}$/.test(s), "Hora inválida (HH:mm)");

function assertHorarios(entrada: string, saida: string) {
  const e = horaParaMinutos(entrada);
  const s = horaParaMinutos(saida);
  if (e == null || s == null) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Horário inválido.",
    });
  }
  if (s === e) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Hora de saída deve ser diferente da entrada.",
    });
  }
  // s < e = jornada noturna (saída no dia seguinte) — permitido.
}

async function assertToken(token: string) {
  const prestador = await getPrestadorByToken(token);
  if (!prestador) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Sessão inválida. Identifique-se novamente com CPF e nome.",
    });
  }
  return prestador;
}

function parseDiariaBase(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** MySQL/drizzle pode devolver boolean como 0/1. */
function parseAlmocoOverride(
  raw: boolean | number | string | null | undefined,
): boolean | null {
  if (raw === true || raw === 1 || raw === "1") return true;
  if (raw === false || raw === 0 || raw === "0") return false;
  return null;
}

function mapAjuste(a: {
  id: number;
  registroId: number;
  tipo: string;
  descricao: string;
  createdAt: Date;
}) {
  return {
    id: a.id,
    registroId: a.registroId,
    tipo: a.tipo,
    descricao: a.descricao,
    createdAt: a.createdAt,
  };
}

function parseMinutosDescansoOverride(
  v: unknown,
): 0 | 30 | 60 | null {
  if (v === 0 || v === 30 || v === 60) return v;
  if (typeof v === "string") {
    const n = Number(v);
    if (n === 0 || n === 30 || n === 60) return n;
  }
  return null;
}

function registroComPagamento(
  r: {
    id: number;
    dataServico: string;
    horaEntrada: string;
    horaSaida: string;
    almocouNaEmpresaOverride?: boolean | null;
    descontaDescansoOverride?: boolean | null;
    minutosDescansoOverride?: number | null;
    pagoAt: Date | null;
    createdAt: Date;
  },
  opts: {
    diariaBase?: number | null;
    pausaMinutos?: number | null;
  } = {},
  ajustes: Array<{
    id: number;
    registroId: number;
    tipo: string;
    descricao: string;
    createdAt: Date;
  }> = [],
) {
  const override = parseAlmocoOverride(r.almocouNaEmpresaOverride);
  const descanso = parseAlmocoOverride(r.descontaDescansoOverride);
  const minutosOv = parseMinutosDescansoOverride(r.minutosDescansoOverride);
  const pagamento = calcularPagamentoDiaTerceiro({
    horaEntrada: r.horaEntrada,
    horaSaida: r.horaSaida,
    diariaBase: opts.diariaBase,
    almocouNaEmpresaOverride: override,
    pausaMinutosPadrao: opts.pausaMinutos,
    minutosDescansoOverride: minutosOv,
    descontaDescansoOverride: descanso,
  });
  const pago = r.pagoAt != null;
  return {
    id: r.id,
    dataServico: r.dataServico,
    horaEntrada: r.horaEntrada,
    horaSaida: r.horaSaida,
    almocouNaEmpresaOverride: override,
    descontaDescansoOverride: descanso,
    minutosDescansoOverride: minutosOv,
    pausaMinutosPadrao: opts.pausaMinutos === 30 ? 30 : 60,
    pago,
    pagoAt: r.pagoAt,
    createdAt: r.createdAt,
    pagamento,
    valorTotal: pagamento?.valorTotal ?? 0,
    ajustes: ajustes.map(mapAjuste),
  };
}

function aplicarAcordoNoRegistro<T extends {
  dataServico: string;
  pagamento: {
    horasTrabalhadas: number;
    almocouNaEmpresa: boolean;
    valorHoras: number;
    valorValeTransporte: number;
    valorAlimentacao: number;
    valorTotal: number;
  } | null;
  valorTotal: number;
}>(
  registro: T,
  modelo: ReturnType<typeof normalizarModeloPagamento>,
  acordos: Array<{ vigenciaInicio: string; valorMensal: number }>,
  feriados: ReadonlySet<string>,
): T {
  if (modelo !== "acordo_mensal" || !registro.pagamento) return registro;
  const ano = Number(registro.dataServico.slice(0, 4));
  const mes = Number(registro.dataServico.slice(5, 7));
  const valorMensal = valorMensalVigente(acordos, `${registro.dataServico.slice(0, 7)}-01`);
  const hora = valorMensal == null ? null : valorHoraDoMes(valorMensal, horasEsperadasDoMes(ano, mes, feriados));
  const valorDia = valorDiaDoAcordo(registro.pagamento.horasTrabalhadas, hora) ?? 0;
  return {
    ...registro,
    pagamento: {
      ...registro.pagamento,
      almocouNaEmpresa: true,
      valorHoras: valorDia,
      valorValeTransporte: 0,
      valorAlimentacao: 0,
      valorTotal: valorDia,
    },
    valorTotal: valorDia,
  };
}

export const terceirosRouter = router({
  /** CPF + nome → cria/atualiza prestador e devolve token de sessão. */
  identificar: publicProcedure
    .input(
      z.object({
        cpf: z.string().min(11).max(18),
        nomeCompleto: z.string().min(3).max(255),
      }),
    )
    .mutation(async ({ input }) => {
      if (!validarCpf(input.cpf)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "CPF inválido.",
        });
      }
      try {
        const p = await identificarPrestador(input);
        return {
          prestadorId: p.id,
          nomeCompleto: p.nomeCompleto,
          cpfMascarado: formatarCpf(p.cpf),
          acessoToken: p.acessoToken,
        };
      } catch (e) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: e instanceof Error ? e.message : "Falha ao identificar.",
        });
      }
    }),

  /** Sessão atual (histórico próprio + em aberto + ajustes admin). */
  meuHistorico: publicProcedure
    .input(z.object({ acessoToken: z.string().min(16) }))
    .query(async ({ input }) => {
      const p = await assertToken(input.acessoToken);
      const diaria = parseDiariaBase(p.diariaBase);
      const regs = await listRegistrosPrestador(p.id);
      const ajustesAll = await listAjustesPorPrestador(p.id);
      const porReg = new Map<number, typeof ajustesAll>();
      for (const a of ajustesAll) {
        const list = porReg.get(a.registroId) ?? [];
        list.push(a);
        porReg.set(a.registroId, list);
      }
      const modelo = normalizarModeloPagamento(p.modeloPagamento);
      const acordosP = (await listAcordosTodos())
        .filter(a => a.prestadorId === p.id)
        .map(a => ({ vigenciaInicio: a.vigenciaInicio, valorMensal: Number(a.valorMensal) }));
      const feriados = new Set((await listDiasSemExpediente()).map(d => d.data));
      const registros = regs.map(r =>
        aplicarAcordoNoRegistro(
          registroComPagamento(
            r,
            { diariaBase: diaria, pausaMinutos: p.pausaMinutos },
            porReg.get(r.id) ?? [],
          ),
          modelo,
          acordosP,
          feriados,
        ),
      );
      const emAberto = Math.round(
        registros
          .filter(r => !r.pago)
          .reduce((s, r) => s + r.valorTotal, 0) * 100,
      ) / 100;
      const jaPago = Math.round(
        registros
          .filter(r => r.pago)
          .reduce((s, r) => s + r.valorTotal, 0) * 100,
      ) / 100;
      return {
        prestador: {
          id: p.id,
          nomeCompleto: p.nomeCompleto,
          cpfMascarado: formatarCpf(p.cpf),
          diariaBase: diaria,
          pausaMinutos: p.pausaMinutos === 30 ? 30 : 60,
          observacao: p.observacao,
          modeloPagamento: normalizarModeloPagamento(p.modeloPagamento),
        },
        registros,
        ajustes: ajustesAll.map(mapAjuste),
        emAberto,
        jaPago,
      };
    }),

  salvarRegistro: publicProcedure
    .input(
      z.object({
        acessoToken: z.string().min(16),
        dataServico: dataIso,
        horaEntrada: horaHm,
        horaSaida: horaHm,
        /** Só é aplicado se o horário cair na regra de almoço e o dia estiver em aberto. */
        refeicaoForaDaEmpresa: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const p = await assertToken(input.acessoToken);
      assertHorarios(input.horaEntrada, input.horaSaida);
      let row = await upsertRegistroPrestador({
        prestadorId: p.id,
        dataServico: input.dataServico,
        horaEntrada: input.horaEntrada,
        horaSaida: input.horaSaida,
      });
      let refeicaoFora = false;
      if (
        input.refeicaoForaDaEmpresa != null &&
        row.pagoAt == null &&
        horarioNaRegraAlmocoEmpresa(row.horaEntrada, row.horaSaida)
      ) {
        const declarado = await declararRefeicaoForaPrestador({
          prestadorId: p.id,
          registroId: row.id,
          refeicaoForaDaEmpresa: input.refeicaoForaDaEmpresa,
        });
        row = declarado.registro;
        refeicaoFora = input.refeicaoForaDaEmpresa && declarado.mudou;
      }
      const { dispararPushNotificacao } = await import("../pushService");
      dispararPushNotificacao({
        categoria: "terceiros",
        titulo: "Registro de terceiro",
        corpo: refeicaoFora
          ? `${p.nomeCompleto} registrou ${input.horaEntrada}–${input.horaSaida} em ${input.dataServico}, com refeição fora da empresa.`
          : `${p.nomeCompleto} registrou ${input.horaEntrada}–${input.horaSaida} em ${input.dataServico}.`,
        url: "/terceiros-admin",
        tag: `terceiro-${row.id}`,
      });
      const ajustes = await listAjustesPorRegistroIds([row.id]);
      return registroComPagamento(
        row,
        {
          diariaBase: parseDiariaBase(p.diariaBase),
          pausaMinutos: p.pausaMinutos,
        },
        ajustes,
      );
    }),

  /** Prestador marca refeição fora da empresa num dia já registrado. */
  declararRefeicaoFora: publicProcedure
    .input(
      z.object({
        acessoToken: z.string().min(16),
        registroId: z.number().int().positive(),
        refeicaoForaDaEmpresa: z.boolean(),
      }),
    )
    .mutation(async ({ input }) => {
      const p = await assertToken(input.acessoToken);
      try {
        const { registro, mudou } = await declararRefeicaoForaPrestador({
          prestadorId: p.id,
          registroId: input.registroId,
          refeicaoForaDaEmpresa: input.refeicaoForaDaEmpresa,
        });
        if (mudou) {
          const { dispararPushNotificacao } = await import("../pushService");
          dispararPushNotificacao({
            categoria: "terceiros",
            titulo: "Refeição de terceiro",
            corpo: input.refeicaoForaDaEmpresa
              ? `${p.nomeCompleto} registrou refeição fora da empresa em ${registro.dataServico}.`
              : `${p.nomeCompleto} voltou o desconto da refeição ao horário em ${registro.dataServico}.`,
            url: "/terceiros-admin",
            tag: `terceiro-refeicao-${registro.id}`,
          });
        }
        const ajustes = await listAjustesPorRegistroIds([registro.id]);
        return registroComPagamento(
          registro,
          {
            diariaBase: parseDiariaBase(p.diariaBase),
            pausaMinutos: p.pausaMinutos,
          },
          ajustes,
        );
      } catch (e) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: e instanceof Error ? e.message : "Falha ao registrar a refeição.",
        });
      }
    }),

  excluirMeuRegistro: publicProcedure
    .input(
      z.object({
        acessoToken: z.string().min(16),
        registroId: z.number().int().positive(),
      }),
    )
    .mutation(async ({ input }) => {
      const p = await assertToken(input.acessoToken);
      const regs = await listRegistrosPrestador(p.id);
      const alvo = regs.find(r => r.id === input.registroId);
      if (!alvo) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Registro não encontrado.",
        });
      }
      if (alvo.pagoAt != null) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Dia já pago não pode ser removido. Contate a administração.",
        });
      }
      await deleteRegistroPrestador(p.id, input.registroId);
      return { ok: true as const };
    }),

  /** Admin: lista prestadores ativos. */
  listPrestadores: adminProcedure.query(async () => {
    const rows = await listPrestadoresAdmin();
    const acordos = await listAcordosTodos();
    const hoje = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    return rows.map(p => {
      const acordosP = acordos
        .filter(a => a.prestadorId === p.id)
        .map(a => ({ vigenciaInicio: a.vigenciaInicio, valorMensal: Number(a.valorMensal) }));
      const vigente = acordosP.length
        ? valorMensalVigente(acordosP, hoje)
        : null;
      const vigencia = acordosP
        .filter(a => a.vigenciaInicio <= hoje)
        .sort((a, b) => a.vigenciaInicio.localeCompare(b.vigenciaInicio))
        .at(-1);
      return {
        id: p.id,
        cpfMascarado: formatarCpf(p.cpf),
        cpf: p.cpf,
        nomeCompleto: p.nomeCompleto,
        diariaBase: parseDiariaBase(p.diariaBase),
        pausaMinutos: p.pausaMinutos === 30 ? 30 : 60,
        observacao: p.observacao,
        modeloPagamento: normalizarModeloPagamento(p.modeloPagamento),
        valorMensal: vigente,
        vigenciaInicio: vigencia?.vigenciaInicio ?? null,
        createdAt: p.createdAt,
      };
    });
  }),

  atualizarPrestador: adminProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        diariaBase: z.number().positive().max(10_000).nullable().optional(),
        observacao: z.string().max(2000).nullable().optional(),
        pausaMinutos: z.union([z.literal(30), z.literal(60)]).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const p = await updatePrestadorAdmin(input);
      return {
        id: p.id,
        cpfMascarado: formatarCpf(p.cpf),
        cpf: p.cpf,
        nomeCompleto: p.nomeCompleto,
        diariaBase: parseDiariaBase(p.diariaBase),
        pausaMinutos: p.pausaMinutos === 30 ? 30 : 60,
        observacao: p.observacao,
      };
    }),

  /** Admin: registros no período com cálculo de pagamento. */
  listRegistros: adminProcedure
    .input(
      z.object({
        inicio: dataIso,
        fim: dataIso,
        prestadorId: z.number().int().positive().nullable().optional(),
      }),
    )
    .query(async ({ input }) => {
      if (input.fim < input.inicio) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Período inválido.",
        });
      }
      const rows = await listRegistrosAdmin({
        inicioIso: input.inicio,
        fimIso: input.fim,
        prestadorId: input.prestadorId,
      });
      const ajustesAll = await listAjustesPorRegistroIds(rows.map(r => r.id));
      const porReg = new Map<number, typeof ajustesAll>();
      for (const a of ajustesAll) {
        const list = porReg.get(a.registroId) ?? [];
        list.push(a);
        porReg.set(a.registroId, list);
      }
      const acordos = await listAcordosTodos();
      const feriados = new Set((await listDiasSemExpediente()).map(d => d.data));

      const itens = rows.map(r => {
        const diaria = parseDiariaBase(r.diariaBase);
        const pausaMinutos = r.pausaMinutos === 30 ? 30 : 60;
        const modelo = normalizarModeloPagamento(r.modeloPagamento);
        const acordosP = acordos
          .filter(a => a.prestadorId === r.prestadorId)
          .map(a => ({ vigenciaInicio: a.vigenciaInicio, valorMensal: Number(a.valorMensal) }));
        const base = aplicarAcordoNoRegistro(
          registroComPagamento(
            r,
            { diariaBase: diaria, pausaMinutos },
            porReg.get(r.id) ?? [],
          ),
          modelo,
          acordosP,
          feriados,
        );
        return {
          ...base,
          prestadorId: r.prestadorId,
          nomeCompleto: r.nomeCompleto,
          cpfMascarado: formatarCpf(r.cpf),
          diariaBase: diaria,
          pausaMinutos,
          observacao: r.observacao,
          modeloPagamento: modelo,
        };
      });

      const porPrestador = new Map<
        number,
        {
          prestadorId: number;
          nomeCompleto: string;
          cpfMascarado: string;
          diariaBase: number | null;
          observacao: string | null;
          dias: number;
          horasTrabalhadas: number;
          horasExtras: number;
          valorTotal: number;
          emAberto: number;
        }
      >();

      for (const it of itens) {
        const cur = porPrestador.get(it.prestadorId) ?? {
          prestadorId: it.prestadorId,
          nomeCompleto: it.nomeCompleto,
          cpfMascarado: it.cpfMascarado,
          diariaBase: it.diariaBase,
          observacao: it.observacao,
          dias: 0,
          horasTrabalhadas: 0,
          horasExtras: 0,
          valorTotal: 0,
          emAberto: 0,
        };
        cur.dias += 1;
        cur.horasTrabalhadas += it.pagamento?.horasTrabalhadas ?? 0;
        cur.horasExtras += it.pagamento?.horasExtras ?? 0;
        cur.valorTotal += it.valorTotal;
        if (!it.pago) cur.emAberto += it.valorTotal;
        porPrestador.set(it.prestadorId, cur);
      }

      const totais = {
        dias: itens.length,
        valorTotal: itens.reduce((s, i) => s + i.valorTotal, 0),
        emAberto: itens
          .filter(i => !i.pago)
          .reduce((s, i) => s + i.valorTotal, 0),
        horasExtras: itens.reduce(
          (s, i) => s + (i.pagamento?.horasExtras ?? 0),
          0,
        ),
      };

      return {
        itens,
        porPrestador: Array.from(porPrestador.values())
          .map(p => ({
            ...p,
            horasTrabalhadas: Math.round(p.horasTrabalhadas * 100) / 100,
            horasExtras: Math.round(p.horasExtras * 100) / 100,
            valorTotal: Math.round(p.valorTotal * 100) / 100,
            emAberto: Math.round(p.emAberto * 100) / 100,
          }))
          .sort((a, b) => a.nomeCompleto.localeCompare(b.nomeCompleto, "pt-BR")),
        totais: {
          dias: totais.dias,
          valorTotal: Math.round(totais.valorTotal * 100) / 100,
          emAberto: Math.round(totais.emAberto * 100) / 100,
          horasExtras: Math.round(totais.horasExtras * 100) / 100,
        },
      };
    }),

  /** Admin: ajusta horário e/ou desconto de alimentação; histórico visível ao PJ. */
  ajustarRegistro: adminProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        horaEntrada: horaHm.optional(),
        horaSaida: horaHm.optional(),
        /** null = automático; true = almoço na empresa (sem R$ 25); false = mantém os R$ 25 */
        almocouNaEmpresaOverride: z.boolean().nullable().optional(),
        /** Legado: null/true/false — preferir minutosDescansoOverride */
        descontaDescansoOverride: z.boolean().nullable().optional(),
        /** null = padrão do prestador; 0 = não descontar; 30 | 60 = forçar */
        minutosDescansoOverride: z
          .union([z.literal(0), z.literal(30), z.literal(60)])
          .nullable()
          .optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      if (
        input.horaEntrada != null &&
        input.horaSaida != null
      ) {
        assertHorarios(input.horaEntrada, input.horaSaida);
      } else if (input.horaEntrada != null || input.horaSaida != null) {
        // precisa ambos se alterar horário — busca atual no DB via ajustar
      }
      try {
        const { registro, ajustes } = await ajustarRegistroAdmin({
          id: input.id,
          horaEntrada: input.horaEntrada,
          horaSaida: input.horaSaida,
          almocouNaEmpresaOverride: input.almocouNaEmpresaOverride,
          descontaDescansoOverride: input.descontaDescansoOverride,
          minutosDescansoOverride: input.minutosDescansoOverride,
          adminUserId: ctx.user?.id ?? null,
        });
        assertHorarios(registro.horaEntrada, registro.horaSaida);
        const p = await getPrestadorById(registro.prestadorId);
        return registroComPagamento(
          registro,
          {
            diariaBase: parseDiariaBase(p?.diariaBase),
            pausaMinutos: p?.pausaMinutos,
          },
          ajustes,
        );
      } catch (e) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: e instanceof Error ? e.message : "Falha ao ajustar.",
        });
      }
    }),

  marcarPago: adminProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        pago: z.boolean(),
      }),
    )
    .mutation(async ({ input }) => {
      const row = await setRegistroPago(input.id, input.pago);
      const p = await getPrestadorById(row.prestadorId);
      const ajustes = await listAjustesPorRegistroIds([row.id]);
      return registroComPagamento(
        row,
        {
          diariaBase: parseDiariaBase(p?.diariaBase),
          pausaMinutos: p?.pausaMinutos,
        },
        ajustes,
      );
    }),

  excluirPrestador: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await softDeletePrestador(input.id);
      return { ok: true as const };
    }),

  excluirRegistro: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await deleteRegistroAdmin(input.id);
      return { ok: true as const };
    }),

  fechamento: adminProcedure
    .input(
      z.object({
        inicio: dataIso,
        fim: dataIso,
        prestadorId: z.number().int().positive().nullable().optional(),
      }),
    )
    .query(async ({ input }) => {
      if (input.fim < input.inicio) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Período inválido." });
      }
      const hoje = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      const prestadores = (await listPrestadoresAdmin()).filter(
        p => input.prestadorId == null || p.id === input.prestadorId,
      );
      const registros = await listRegistrosAdmin({
        inicioIso: input.inicio,
        fimIso: input.fim,
        prestadorId: input.prestadorId,
      });
      const acordos = await listAcordosTodos();
      const feriados = await listDiasSemExpediente();
      const semExpediente = new Set(feriados.map(d => d.data));
      const pagos = await listPeriodosPagos(input.inicio, input.fim);
      const pagoPorPrestador = new Map(pagos.map(p => [p.prestadorId, p.pagoAt]));

      const itens = prestadores.map(p => {
        const modelo = normalizarModeloPagamento(p.modeloPagamento);
        const acordosP = acordos
          .filter(a => a.prestadorId === p.id)
          .map(a => ({ vigenciaInicio: a.vigenciaInicio, valorMensal: Number(a.valorMensal) }));
        const regs = registros
          .filter(r => r.prestadorId === p.id)
          .map(r => ({
            dataServico: r.dataServico,
            horaEntrada: r.horaEntrada,
            horaSaida: r.horaSaida,
            almocouNaEmpresaOverride: parseAlmocoOverride(r.almocouNaEmpresaOverride),
            descontaDescansoOverride: parseAlmocoOverride(r.descontaDescansoOverride),
            minutosDescansoOverride: r.minutosDescansoOverride,
            pausaMinutosPadrao: p.pausaMinutos,
            pago: r.pagoAt != null,
          }));
        const fechamento = fecharPrestadorPeriodo({
          inicio: input.inicio,
          fim: input.fim,
          modelo,
          valorMensal: valorMensalVigente(acordosP, input.inicio),
          valorMensalPorMes: (ano, mes) =>
            valorMensalVigente(acordosP, `${ano}-${String(mes).padStart(2, "0")}-01`),
          diasSemExpediente: semExpediente,
          registros: regs,
          diariaBase: parseDiariaBase(p.diariaBase),
          hojeIso: hoje,
        });
        const pago = pagoPorPrestador.has(p.id);
        return {
          prestadorId: p.id,
          nomeCompleto: p.nomeCompleto,
          cpfMascarado: formatarCpf(p.cpf),
          modeloPagamento: modelo,
          pago,
          pagoAt: pagoPorPrestador.get(p.id) ?? null,
          ...fechamento,
          valorEmAberto: pago ? 0 : fechamento.valorEmAberto,
        };
      }).filter(
        item =>
          input.prestadorId != null ||
          item.modeloPagamento === "acordo_mensal" ||
          registros.some(r => r.prestadorId === item.prestadorId),
      );

      return {
        inicio: input.inicio,
        fim: input.fim,
        diasSemExpediente: feriados.filter(d => d.data >= input.inicio && d.data <= input.fim),
        itens,
        totais: {
          horasTrabalhadas: Math.round(itens.reduce((s, i) => s + i.horasTrabalhadas, 0) * 100) / 100,
          valorAPagar: Math.round(itens.reduce((s, i) => s + (i.valorAPagar ?? 0), 0) * 100) / 100,
          valorValeTransporte: Math.round(itens.reduce((s, i) => s + i.valorValeTransporte, 0) * 100) / 100,
          valorAlimentacao: Math.round(itens.reduce((s, i) => s + i.valorAlimentacao, 0) * 100) / 100,
        },
      };
    }),

  salvarAcordo: adminProcedure
    .input(
      z.object({
        prestadorId: z.number().int().positive(),
        valorMensal: z.number().positive().max(100_000),
        vigenciaInicio: dataIso,
        modeloPagamento: z.enum(["acordo_mensal", "regra_atual"]).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const row = await salvarAcordoPrestador(input);
      return {
        id: row.id,
        prestadorId: row.prestadorId,
        valorMensal: Number(row.valorMensal),
        vigenciaInicio: row.vigenciaInicio,
      };
    }),

  salvarModeloPagamento: adminProcedure
    .input(
      z.object({
        prestadorId: z.number().int().positive(),
        modeloPagamento: z.enum(["acordo_mensal", "regra_atual"]),
      }),
    )
    .mutation(async ({ input }) => {
      await salvarModeloPagamento(input.prestadorId, input.modeloPagamento);
      return { ok: true as const };
    }),

  listarDiasSemExpediente: adminProcedure
    .input(z.object({ inicio: dataIso, fim: dataIso }))
    .query(async ({ input }) => listDiasSemExpediente(input.inicio, input.fim)),

  salvarDiaSemExpediente: adminProcedure
    .input(z.object({ data: dataIso, motivo: z.string().max(255) }))
    .mutation(async ({ input }) => {
      await salvarDiaSemExpediente(input.data, input.motivo);
      return { ok: true as const };
    }),

  removerDiaSemExpediente: adminProcedure
    .input(z.object({ data: dataIso }))
    .mutation(async ({ input }) => {
      await removerDiaSemExpediente(input.data);
      return { ok: true as const };
    }),

  marcarPeriodoPago: adminProcedure
    .input(
      z.object({
        prestadorId: z.number().int().positive(),
        inicio: dataIso,
        fim: dataIso,
        pago: z.boolean(),
      }),
    )
    .mutation(async ({ input }) => {
      const inicioDia = Number(input.inicio.slice(8, 10));
      const fimDia = Number(input.fim.slice(8, 10));
      const mesmoMes = input.inicio.slice(0, 7) === input.fim.slice(0, 7);
      const ano = Number(input.inicio.slice(0, 4));
      const mes = Number(input.inicio.slice(5, 7));
      const oficial =
        mesmoMes &&
        ((inicioDia === 1 && fimDia === 15) ||
          (inicioDia === 16 && fimDia === ultimoDiaDoMes(ano, mes)));
      if (!oficial) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Marque pago só no fechamento do dia 15 ou do último dia do mês.",
        });
      }
      await marcarPeriodoPago({
        prestadorId: input.prestadorId,
        periodoInicio: input.inicio,
        periodoFim: input.fim,
        pago: input.pago,
      });
      return { ok: true as const, pago: input.pago };
    }),

  periodoPagamento: adminProcedure
    .input(z.object({ dia: dataIso }))
    .query(({ input }) => {
      const ano = Number(input.dia.slice(0, 4));
      const mes = Number(input.dia.slice(5, 7));
      return periodoPagamentoTerceiros(ano, mes, quinzenaDaData(input.dia));
    }),
});
