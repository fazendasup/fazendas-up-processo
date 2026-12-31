import type { Express, NextFunction, Request, Response } from "express";
import express from "express";
import rateLimit from "express-rate-limit";
import { sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { isOperationalAdminRole, PROJETO_HEADER } from "@shared/const";
import type { User } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";
import * as db from "../db";
import { getComercialOwnerProjetoId } from "../comercial/owner-projeto";
import { appRouter } from "../routers";
import { chaveErpValida, PREFIXO_API_ERP } from "./comercialLeituraRoutes";
import { serializarSeguro } from "./comercialLeituraRotas";
import {
  ACOES_ESCRITA_COMERCIAL,
  ConfirmacaoObrigatoria,
  acaoEscritaComercial,
  exigirConfirmacaoComercial,
  reviverDatasPedido,
  type AcaoComercial,
} from "./comercialEscritaAcoes";
import { ClienteContaAzulErro, ValidacaoClienteErro, sanitizarEntradaAuditoria } from "./contaAzulClienteSalvarMap";

export const PREFIXO_ACOES_COMERCIAL = `${PREFIXO_API_ERP}/acoes`;

type Procedimento = { _def: { type: string } };

export function validarAcoesEscritaComercial(acoes: AcaoComercial[] = ACOES_ESCRITA_COMERCIAL): void {
  const procs = (appRouter as unknown as { _def: { procedures: Record<string, Procedimento> } })._def.procedures;
  const vistos = new Set<string>();
  for (const item of acoes) {
    if (vistos.has(item.id)) throw new Error(`[ERP comercial] ação duplicada: ${item.id}`);
    vistos.add(item.id);
    if (item.executar) continue;
    if (!item.procedimento.startsWith("comercial.pedidos.")) {
      throw new Error(`[ERP comercial] ${item.id}: procedimento fora de pedidos (${item.procedimento})`);
    }
    const proc = procs[item.procedimento];
    if (!proc) throw new Error(`[ERP comercial] ${item.id}: procedimento inexistente (${item.procedimento})`);
    if (proc._def.type !== item.tipo) {
      throw new Error(`[ERP comercial] ${item.id}: esperado ${item.tipo}, encontrado ${proc._def.type}`);
    }
  }
}

class ErroApi extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** A edição usa a mesma chave da API comercial já criada no Railway. */
export function chaveEscritaComercial(): string | undefined {
  return process.env.ERP_API_KEY?.trim() || undefined;
}

/** Usuário das gravações: o comercial, ou o mesmo admin já usado pela API de operação. */
export function idUsuarioEscritaComercial(): number | undefined {
  const bruto = process.env.ERP_COMERCIAL_USER_ID?.trim() || process.env.ERP_OPERACAO_USER_ID?.trim();
  const id = Number(bruto);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

async function usuarioDaApi(): Promise<User> {
  const id = idUsuarioEscritaComercial();
  if (id == null) {
    throw new ErroApi(503, "Usuário da API comercial não configurado.");
  }
  const user = await db.getUserById(id);
  if (!user) throw new ErroApi(503, "Usuário da API comercial não encontrado.");
  if (!isOperationalAdminRole(user.role)) {
    throw new ErroApi(503, "O usuário da API comercial precisa ser admin ou platform_admin.");
  }
  return user;
}

async function contexto(req: Request, res: Response, user: User): Promise<TrpcContext> {
  const projetoId = await getComercialOwnerProjetoId();
  if (projetoId == null) throw new ErroApi(503, "Projeto comercial não encontrado. Configure COMERCIAL_PROJETO_ID.");
  const reqServico = Object.create(req) as Request;
  Object.defineProperty(reqServico, "headers", {
    value: { ...req.headers, [PROJETO_HEADER]: String(projetoId) },
    enumerable: true,
  });
  return {
    req: reqServico,
    res,
    user,
    projetoId: null,
    projetoTipo: null,
    projetoUsuarioRole: null,
    projetoModulos: null,
  };
}

async function executar(ctx: TrpcContext, caminho: string, entrada: unknown): Promise<unknown> {
  let alvo: unknown = appRouter.createCaller(ctx);
  for (const parte of caminho.split(".")) alvo = (alvo as Record<string, unknown>)[parte];
  if (typeof alvo !== "function") throw new Error(`Procedimento indisponível: ${caminho}`);
  return (alvo as (input: unknown) => Promise<unknown>)(entrada);
}

let auditoriaPronta = false;
async function registrarAuditoria(linha: {
  usuarioId: number;
  projetoId: number | null;
  acao: string;
  pedido: string | null;
  entrada: unknown;
  ok: boolean;
  erro: string | null;
}): Promise<void> {
  const conn = await db.getDb();
  if (!conn) return;
  if (!auditoriaPronta) {
    await conn.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`erp_comercial_api_log\` (
      \`id\` int AUTO_INCREMENT NOT NULL,
      \`usuarioId\` int NOT NULL,
      \`projetoId\` int NULL,
      \`acao\` varchar(80) NOT NULL,
      \`pedido\` varchar(500) NULL,
      \`entradaJson\` text NULL,
      \`ok\` tinyint NOT NULL,
      \`erro\` varchar(500) NULL,
      \`criadoEm\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_erp_comercial_api_log_criado\` (\`criadoEm\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
    auditoriaPronta = true;
  }
  const entradaBruta =
    linha.acao === "contaAzul.clienteSalvar" ? sanitizarEntradaAuditoria(linha.entrada) : linha.entrada;
  const entrada = entradaBruta == null ? null : JSON.stringify(serializarSeguro(entradaBruta)).slice(0, 4000);
  await conn.execute(sql`
    INSERT INTO erp_comercial_api_log (usuarioId, projetoId, acao, pedido, entradaJson, ok, erro)
    VALUES (${linha.usuarioId}, ${linha.projetoId}, ${linha.acao}, ${linha.pedido}, ${entrada}, ${linha.ok ? 1 : 0}, ${linha.erro})
  `);
}

function pedidoDoAgente(req: Request): string | null {
  const bruto = req.headers["x-agente-pedido"];
  const texto = (Array.isArray(bruto) ? bruto[0] : bruto)?.trim();
  return texto ? texto.slice(0, 500) : null;
}

export function catalogoEscritaComercial() {
  return {
    ok: true,
    versao: "v1",
    leitura: "GET /api/erp/v1 com ERP_API_KEY",
    edicao: true,
    lancamentoPedidos: true,
    chave: "ERP_API_KEY",
    usuario: "ERP_COMERCIAL_USER_ID ou ERP_OPERACAO_USER_ID",
    acoes: ACOES_ESCRITA_COMERCIAL.map((a) => ({
      id: a.id,
      pagina: a.pagina,
      descricao: a.descricao,
      tipo: a.tipo === "query" ? "leitura" : "edicao",
      entrada: a.entrada,
      exigeConfirmacao: Boolean(a.exigeConfirmacao),
      metodo: "POST",
      caminho: `${PREFIXO_ACOES_COMERCIAL}/${a.id}`,
    })),
  };
}

export function registerErpComercialEscritaRoutes(app: Express): void {
  validarAcoesEscritaComercial();

  const limiter = rateLimit({
    windowMs: 60_000,
    max: Number(process.env.ERP_COMERCIAL_API_RATE_LIMIT_PER_MINUTE ?? 60),
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
  });

  app.use(PREFIXO_ACOES_COMERCIAL, limiter, express.json({ limit: "2mb" }), (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store");
    const chave = chaveEscritaComercial();
    if (!chave) {
      res.status(503).json({ ok: false, erro: "ERP_API_KEY não configurada no servidor." });
      return;
    }
    if (!chaveErpValida(req, chave)) {
      res.status(401).json({ ok: false, erro: "Chave de API inválida ou ausente." });
      return;
    }
    next();
  });

  const responderErro = (res: Response, rota: string, e: unknown) => {
    const status =
      e instanceof ValidacaoClienteErro
        ? 400
        : e instanceof ClienteContaAzulErro || e instanceof ErroApi
          ? e.status
          : e instanceof ConfirmacaoObrigatoria
            ? 409
            : e instanceof TRPCError
              ? getHTTPStatusCodeFromError(e)
              : 500;
    const mensagem =
      status >= 500 && !(e instanceof ErroApi) && !(e instanceof ClienteContaAzulErro)
        ? "Erro interno."
        : e instanceof Error
          ? e.message
          : "Erro ao executar.";
    if (status >= 500) console.error(`[ERP comercial] ${rota} ${status}`);
    res.status(status).json({
      ok: false,
      rota,
      erro: mensagem,
      ...(e instanceof ValidacaoClienteErro ? { campo: e.campo, motivo: e.motivo } : {}),
    });
  };

  app.get(PREFIXO_ACOES_COMERCIAL, (_req, res) => {
    res.json(catalogoEscritaComercial());
  });

  app.all(`${PREFIXO_ACOES_COMERCIAL}/:id`, (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "POST") {
      next();
      return;
    }
    res.setHeader("Allow", "POST");
    res.status(405).json({ ok: false, erro: "Use POST." });
  });

  app.post(`${PREFIXO_ACOES_COMERCIAL}/:id`, async (req: Request, res: Response) => {
    const id = String(req.params.id ?? "");
    const item = acaoEscritaComercial(id);
    if (!item) {
      res.status(404).json({ ok: false, erro: "Ação não encontrada. GET /api/erp/v1/acoes lista as ações." });
      return;
    }
    const corpo = (req.body ?? {}) as { entrada?: unknown; confirmar?: unknown };
    let user: User | null = null;
    let projetoId: number | null = null;
    try {
      exigirConfirmacaoComercial(item, corpo);
      user = await usuarioDaApi();
      const ctx = await contexto(req, res, user);
      projetoId = Number(ctx.req.headers[PROJETO_HEADER]);
      const entrada =
        item.entrada.length === 0 && corpo.entrada == null ? undefined : reviverDatasPedido(corpo.entrada ?? {});
      const dados = serializarSeguro(
        item.executar ? await item.executar(entrada) : await executar(ctx, item.procedimento, entrada),
      );
      if (item.tipo === "mutation") {
        await registrarAuditoria({
          usuarioId: user.id,
          projetoId,
          acao: item.id,
          pedido: pedidoDoAgente(req),
          entrada: corpo.entrada ?? null,
          ok: true,
          erro: null,
        }).catch((err) => console.error("[ERP comercial] auditoria:", err));
      }
      res.json({
        ok: true,
        acao: item.id,
        tipo: item.tipo === "query" ? "leitura" : "edicao",
        geradoEm: new Date().toISOString(),
        dados,
      });
    } catch (e) {
      if (item.tipo === "mutation" && user) {
        await registrarAuditoria({
          usuarioId: user.id,
          projetoId,
          acao: item.id,
          pedido: pedidoDoAgente(req),
          entrada: corpo.entrada ?? null,
          ok: false,
          erro: e instanceof Error ? e.message.slice(0, 500) : "erro",
        }).catch(() => undefined);
      }
      responderErro(res, item.id, e);
    }
  });

  app.use(PREFIXO_ACOES_COMERCIAL, (_req, res) => {
    res.status(404).json({ ok: false, erro: "Rota não encontrada. GET /api/erp/v1/acoes lista as ações." });
  });
}
