import { pedidoPessoaSite, pedidoSiteLiberadoNaOperacao } from "../../portal/portalAprovacao";
import type { PrismaClient } from "../generated/prisma/index.js";
import type { Env } from "../env";
import { logger } from "./logger";
import { clienteAcumulaFaturamento, criarOperacionalDeVenda } from "./conciliacao-pedidos.js";
import { repararConciliacaoSemana, TOLERANCIA_DIAS_VINCULO_AUTOMATICO } from "./conciliacao-semana-reparo.js";
import { classificarStatusPedido } from "./pedido-status.js";
import { fimSemana, GO_LIVE_PEDIDOS, inicioSemana } from "./semana.js";

const DIA_MS = 86_400_000;
const USUARIO_AUTOMATICO = { id: "sistema-conciliacao", nome: "Conciliação automática" } as const;
/** Venda CA sem vínculo a até N dias do pedido: pode ser o mesmo pedido lançado à mão — não envia (evita duplicar). */
export const JANELA_DIAS_VENDA_CA_SUSPEITA = 3;

export type ResultadoConciliacaoAutomatica = {
  dia: string;
  syncOk: boolean;
  vinculados: number;
  enviados: Array<{ pedidoId: string; cliente: string; modo: string }>;
  reenviados: Array<{ pedidoId: string; cliente: string }>;
  naoEnviados: Array<{ pedidoId: string; cliente: string; motivo: string }>;
  pedidosCriados: Array<{ pedidoContaAzulId: string; pedidoOperacionalId: string; cliente: string; numeroVenda: string | null }>;
  vendasParaRevisar: Array<{ pedidoContaAzulId: string; cliente: string; numeroVenda: string | null; motivo: string }>;
};

function flagLigada(nome: string, padrao: boolean): boolean {
  const raw = process.env[nome]?.trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "off") return false;
  if (raw === "true" || raw === "1" || raw === "on") return true;
  return padrao;
}

export function conciliacaoAutomaticaLigada(): boolean {
  return flagLigada("COMERCIAL_CONCILIACAO_AUTOMATICA", true);
}

/** Data civil de Manaus (YYYY-MM-DD) — dataEntrega é gravada como meia-noite UTC desse dia. */
export function diaCivilManaus(agora: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Manaus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

function erroMsg(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

/**
 * Pedido do dia elegível para envio automático ao CA (fim do dia de entrega).
 * Só sem acúmulo, pronto/entregue, liberado na operação e não pago pelo portal (PF já tem recebível no CA).
 */
export function motivoNaoEnviarAutomatico(input: {
  status: string;
  observacoes: string | null;
  acumula: boolean;
  temVendaCaSuspeita: boolean;
}): string | null {
  if (input.acumula) return "Cliente com faturamento acumulado (orçamento/fechamento do período continuam manuais).";
  if (input.status !== "PRONTO" && input.status !== "ENTREGUE") {
    return "Pedido ainda pendente no fim do dia — marque pronto/entregue ou cancele.";
  }
  if (pedidoPessoaSite(input.observacoes)) return "Pedido do site pago no portal (recebível já criado no Conta Azul).";
  if (!pedidoSiteLiberadoNaOperacao({ status: input.status, observacoes: input.observacoes })) {
    return "Pedido do site ainda não liberado (aprovação/pagamento).";
  }
  if (input.temVendaCaSuspeita) {
    return "Há venda no Conta Azul sem vínculo para este cliente perto da data — confira para não duplicar.";
  }
  return null;
}

async function enviarPedidosDoDia(
  prisma: PrismaClient,
  env: Env,
  diaUtc: Date,
  resultado: ResultadoConciliacaoAutomatica,
) {
  const { enviarOperacionalContaAzul } = await import(
    "../integrations/conta-azul/venda-outbound.service.js"
  );
  const pedidos = await prisma.pedidoOperacional.findMany({
    where: {
      dataEntrega: { gte: diaUtc, lt: new Date(diaUtc.getTime() + DIA_MS) },
      status: { not: "CANCELADO" },
      statusEnvioContaAzul: "NAO_ENVIADO",
      pedidoContaAzulId: null,
    },
    select: {
      id: true,
      status: true,
      observacoes: true,
      contaAzulCustomerId: true,
      dataEntrega: true,
      cliente: {
        select: { nome: true, regraComercial: { select: { acumulaPedidos: true } } },
      },
    },
    orderBy: { criadoEm: "asc" },
  });

  const janela = JANELA_DIAS_VENDA_CA_SUSPEITA * DIA_MS;
  for (const pedido of pedidos) {
    const cliente = pedido.cliente?.nome ?? pedido.contaAzulCustomerId;
    const acumula = clienteAcumulaFaturamento(pedido.cliente?.regraComercial, pedido.cliente?.nome);
    const vendasSoltas = acumula
      ? []
      : await prisma.pedido.findMany({
          where: {
            cliente: { externalId: pedido.contaAzulCustomerId },
            dataPedido: {
              gte: new Date(pedido.dataEntrega.getTime() - janela),
              lte: new Date(pedido.dataEntrega.getTime() + janela),
            },
            statusConciliacao: { in: ["NAO_CONCILIADA", "SUGERIDA"] },
            pedidosOperacionaisVinculo: { none: {} },
          },
          select: { statusPedido: true },
        });
    const motivo = motivoNaoEnviarAutomatico({
      status: pedido.status,
      observacoes: pedido.observacoes,
      acumula,
      temVendaCaSuspeita: vendasSoltas.some((v) => classificarStatusPedido(v.statusPedido) === "venda"),
    });
    if (motivo) {
      resultado.naoEnviados.push({ pedidoId: pedido.id, cliente, motivo });
      continue;
    }
    try {
      const r = await enviarOperacionalContaAzul(prisma, env, pedido.id, { forcarModo: "VENDA" });
      resultado.enviados.push({ pedidoId: pedido.id, cliente, modo: r.modo });
    } catch (err) {
      resultado.naoEnviados.push({ pedidoId: pedido.id, cliente, motivo: `Falha no envio: ${erroMsg(err)}` });
    }
  }
}

/**
 * Orçamento (cliente acumulador) editado após envio: reenvia sozinho — orçamento não tem boleto.
 * Venda com boleto fica marcada para revisão (PUT no CA não atualiza boleto já emitido/enviado ao cliente).
 */
async function reenviarOrcamentosAlterados(
  prisma: PrismaClient,
  env: Env,
  diaUtc: Date,
  resultado: ResultadoConciliacaoAutomatica,
) {
  const { enviarOperacionalContaAzul } = await import(
    "../integrations/conta-azul/venda-outbound.service.js"
  );
  const pedidos = await prisma.pedidoOperacional.findMany({
    where: {
      alteradoAposEnvioCaEm: { not: null },
      statusEnvioContaAzul: "ENVIADO_ORCAMENTO",
      status: { not: "CANCELADO" },
      dataEntrega: { gte: new Date(diaUtc.getTime() - 31 * DIA_MS), lt: new Date(diaUtc.getTime() + DIA_MS) },
    },
    select: { id: true, contaAzulCustomerId: true, cliente: { select: { nome: true } } },
  });
  for (const pedido of pedidos) {
    const cliente = pedido.cliente?.nome ?? pedido.contaAzulCustomerId;
    try {
      await enviarOperacionalContaAzul(prisma, env, pedido.id, { forcarModo: "ORCAMENTO" });
      resultado.reenviados.push({ pedidoId: pedido.id, cliente });
    } catch (err) {
      resultado.naoEnviados.push({ pedidoId: pedido.id, cliente, motivo: `Reenvio do orçamento falhou: ${erroMsg(err)}` });
    }
  }
}

/** Venda lançada só no CA (sem acúmulo, ≥1 dia, sem pedido candidato) → cria o pedido no FUP já vinculado. */
async function criarPedidosDeVendasSoNoCa(
  prisma: PrismaClient,
  diaUtc: Date,
  resultado: ResultadoConciliacaoAutomatica,
) {
  const desde = new Date(Math.max(diaUtc.getTime() - TOLERANCIA_DIAS_VINCULO_AUTOMATICO * DIA_MS, GO_LIVE_PEDIDOS.getTime()));
  const vendas = await prisma.pedido.findMany({
    where: {
      origemPedido: "CONTA_AZUL",
      dataPedido: { gte: desde, lt: diaUtc },
      statusConciliacao: "NAO_CONCILIADA",
      pedidosOperacionaisVinculo: { none: {} },
    },
    select: {
      id: true,
      externalId: true,
      numeroVenda: true,
      statusPedido: true,
      dataPedido: true,
      cliente: {
        select: {
          externalId: true,
          nome: true,
          regraComercial: { select: { acumulaPedidos: true, tipoVendaPadrao: true } },
        },
      },
    },
  });

  const janela = TOLERANCIA_DIAS_VINCULO_AUTOMATICO * DIA_MS;
  for (const venda of vendas) {
    if (classificarStatusPedido(venda.statusPedido) !== "venda") continue;
    const ext = venda.cliente.externalId;
    if (!ext) continue;
    if (clienteAcumulaFaturamento(venda.cliente.regraComercial, venda.cliente.nome)) continue;
    const base = { pedidoContaAzulId: venda.id, cliente: venda.cliente.nome, numeroVenda: venda.numeroVenda };

    if (venda.externalId) {
      const enviadoPeloFup = await prisma.pedidoOperacional.count({
        where: { contaAzulEnvioExternalId: venda.externalId },
      });
      if (enviadoPeloFup > 0) continue;
    }

    const pedidoProximo = await prisma.pedidoOperacional.findFirst({
      where: {
        contaAzulCustomerId: ext,
        status: { not: "CANCELADO" },
        pedidoContaAzulId: null,
        dataEntrega: {
          gte: new Date(venda.dataPedido.getTime() - janela),
          lte: new Date(venda.dataPedido.getTime() + janela),
        },
      },
      select: { id: true },
    });
    if (pedidoProximo) {
      resultado.vendasParaRevisar.push({
        ...base,
        motivo: "Há pedido deste cliente perto da data com itens diferentes — vincule ou corrija manualmente.",
      });
      continue;
    }

    try {
      const { pedidoOperacionalId } = await criarOperacionalDeVenda(prisma, {
        pedidoContaAzulId: venda.id,
        tipoVenda: venda.cliente.regraComercial?.tipoVendaPadrao ?? "AVULSO",
        usuario: { id: null, nome: USUARIO_AUTOMATICO.nome },
        status: "ENTREGUE",
        observacoes: `Criado automaticamente: venda${venda.numeroVenda ? ` nº ${venda.numeroVenda}` : ""} lançada direto no Conta Azul.`,
      });
      resultado.pedidosCriados.push({ ...base, pedidoOperacionalId });
    } catch (err) {
      resultado.vendasParaRevisar.push({ ...base, motivo: erroMsg(err) });
    }
  }
}

/**
 * Rotina de fim do dia: sync CA → vínculos automáticos (semana atual e anterior) →
 * envia ao CA os pedidos do dia → cria no FUP as vendas lançadas só no CA.
 */
export async function executarConciliacaoAutomatica(
  prisma: PrismaClient,
  env: Env,
  opts?: { agora?: Date; enviar?: boolean; criarPedidos?: boolean; sincronizar?: boolean },
): Promise<ResultadoConciliacaoAutomatica> {
  const agora = opts?.agora ?? new Date();
  const dia = diaCivilManaus(agora);
  const diaUtc = new Date(`${dia}T00:00:00.000Z`);
  const resultado: ResultadoConciliacaoAutomatica = {
    dia,
    syncOk: false,
    vinculados: 0,
    enviados: [],
    reenviados: [],
    naoEnviados: [],
    pedidosCriados: [],
    vendasParaRevisar: [],
  };

  if (opts?.sincronizar !== false) {
    try {
      const { runContaAzulSync } = await import("../integrations/conta-azul/sync.service.js");
      await runContaAzulSync(prisma, env, { mode: "cron", skipIfBusy: true });
      resultado.syncOk = true;
    } catch (err) {
      logger.warn({ err: erroMsg(err) }, "Conciliação automática: sync CA falhou — seguindo com dados locais");
    }
  }

  const referencia = new Date(`${dia}T12:00:00`);
  for (const semanaRef of [referencia, new Date(referencia.getTime() - 7 * DIA_MS)]) {
    try {
      const r = await repararConciliacaoSemana(prisma, inicioSemana(semanaRef), fimSemana(semanaRef), USUARIO_AUTOMATICO);
      resultado.vinculados += r.vinculosMultiplos + r.vinculosSimples + r.sugestoesConfirmadas;
    } catch (err) {
      logger.warn({ err: erroMsg(err) }, "Conciliação automática: reparo da semana falhou");
    }
  }

  if (opts?.enviar ?? flagLigada("COMERCIAL_ENVIO_AUTOMATICO_CA", true)) {
    await enviarPedidosDoDia(prisma, env, diaUtc, resultado);
    await reenviarOrcamentosAlterados(prisma, env, diaUtc, resultado);
  }
  if (opts?.criarPedidos ?? flagLigada("COMERCIAL_CRIAR_PEDIDO_DE_VENDA_CA", true)) {
    await criarPedidosDeVendasSoNoCa(prisma, diaUtc, resultado);
  }

  try {
    await prisma.pedidoConciliacaoEvento.create({
      data: {
        tipo: "ROTINA_AUTOMATICA",
        depois: resultado as unknown as object,
        usuarioNome: USUARIO_AUTOMATICO.nome,
        observacoes: `Enviados ${resultado.enviados.length} · reenviados ${resultado.reenviados.length} · criados ${resultado.pedidosCriados.length} · vinculados ${resultado.vinculados} · a revisar ${resultado.naoEnviados.length + resultado.vendasParaRevisar.length}`,
      },
    });
  } catch (err) {
    logger.warn({ err: erroMsg(err) }, "Conciliação automática: resumo não registrado");
  }

  logger.info(
    {
      dia,
      enviados: resultado.enviados.length,
      naoEnviados: resultado.naoEnviados.length,
      criados: resultado.pedidosCriados.length,
      revisar: resultado.vendasParaRevisar.length,
      vinculados: resultado.vinculados,
    },
    "Conciliação automática concluída",
  );
  return resultado;
}
