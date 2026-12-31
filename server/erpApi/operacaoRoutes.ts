import type { Express, NextFunction, Request, Response } from "express";
import express from "express";
import rateLimit from "express-rate-limit";
import { sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { isOperationalAdminRole, PROJETO_HEADER } from "@shared/const";
import { calcularCorrecaoEc } from "@shared/correcaoEc";
import { calcularCorrecaoPh } from "@shared/correcaoPh";
import type { User } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";
import * as db from "../db";
import { getComercialOwnerProjetoId } from "../comercial/owner-projeto";
import { listarRevisoesBpf, obterBpfEstado, restaurarRevisaoBpf, salvarBpfEstado } from "../bpfDb";
import { appRouter } from "../routers";
import { chaveErpValida } from "./comercialLeituraRoutes";
import { serializarSeguro } from "./comercialLeituraRotas";
import {
  ACOES_OPERACAO,
  ConfirmacaoObrigatoria,
  acaoOperacao,
  exigirConfirmacao,
  reviverDatas,
  type AcaoOperacao,
} from "./operacaoAcoes";

export const PREFIXO_API_OPERACAO = "/api/erp/operacao/v1";

type Procedimento = { _def: { type: string } };

export function validarAcoesOperacao(acoes: AcaoOperacao[] = ACOES_OPERACAO): void {
  const procs = (appRouter as unknown as { _def: { procedures: Record<string, Procedimento> } })._def.procedures;
  const vistos = new Set<string>();
  for (const acao of acoes) {
    if (vistos.has(acao.id)) throw new Error(`[ERP operação] ação duplicada: ${acao.id}`);
    vistos.add(acao.id);
    const proc = procs[acao.procedimento];
    if (!proc) throw new Error(`[ERP operação] ${acao.id}: procedimento inexistente (${acao.procedimento})`);
    if (proc._def.type !== acao.tipo) {
      throw new Error(`[ERP operação] ${acao.id}: esperado ${acao.tipo}, encontrado ${proc._def.type}`);
    }
  }
}

class ErroApi extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function usuarioDaApi(): Promise<User> {
  const id = Number(process.env.ERP_OPERACAO_USER_ID?.trim());
  if (!Number.isInteger(id) || id <= 0) {
    throw new ErroApi(503, "ERP_OPERACAO_USER_ID não configurado.");
  }
  const user = await db.getUserById(id);
  if (!user) throw new ErroApi(503, "Usuário da API de operação não encontrado.");
  if (!isOperationalAdminRole(user.role)) {
    throw new ErroApi(503, "O usuário da API de operação precisa ser admin ou platform_admin.");
  }
  return user;
}

function projetoDaRequisicao(req: Request): number | null {
  const header = req.headers[PROJETO_HEADER];
  const bruto = (Array.isArray(header) ? header[0] : header) ?? req.query.projetoId;
  if (typeof bruto !== "string" || !bruto.trim()) return null;
  const id = Number(bruto.trim());
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function contexto(req: Request, res: Response, user: User): Promise<TrpcContext> {
  const projetoId = projetoDaRequisicao(req) ?? (await getComercialOwnerProjetoId());
  if (projetoId == null) throw new ErroApi(503, "Projeto da fazenda não encontrado.");
  const reqServico = Object.create(req) as Request;
  Object.defineProperty(reqServico, "headers", {
    value: { [PROJETO_HEADER]: String(projetoId) },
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
    await conn.execute(sql.raw(`CREATE TABLE IF NOT EXISTS \`erp_operacao_api_log\` (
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
      KEY \`idx_erp_operacao_api_log_criado\` (\`criadoEm\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`));
    auditoriaPronta = true;
  }
  const entrada = linha.entrada == null ? null : JSON.stringify(serializarSeguro(linha.entrada)).slice(0, 4000);
  await conn.execute(sql`
    INSERT INTO erp_operacao_api_log (usuarioId, projetoId, acao, pedido, entradaJson, ok, erro)
    VALUES (${linha.usuarioId}, ${linha.projetoId}, ${linha.acao}, ${linha.pedido}, ${entrada}, ${linha.ok ? 1 : 0}, ${linha.erro})
  `);
}

function pedidoDoAgente(req: Request): string | null {
  const bruto = req.headers["x-agente-pedido"];
  const texto = (Array.isArray(bruto) ? bruto[0] : bruto)?.trim();
  return texto ? texto.slice(0, 500) : null;
}

function numero(valor: unknown, nome: string): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  if (!Number.isFinite(n)) throw new ErroApi(400, `${nome} deve ser número.`);
  return n;
}

function catalogo() {
  return {
    ok: true,
    versao: "v1",
    leitura: true,
    edicao: true,
    projetoPadrao: "projeto comercial principal, ou header x-projeto-id",
    paginas: ["Dashboard", "Ciclos", "Testes", "Correção EC/pH", "Plantio", "Perdas processamento", "Automação", "Manutenção", "POP e FIT", "Estoque", "Terceiros"],
    calculos: [
      { metodo: "POST", caminho: `${PREFIXO_API_OPERACAO}/correcao/ec`, entrada: ["volumeCaixaL", "ecAtual", "ecAlvo", "receita?"] },
      { metodo: "POST", caminho: `${PREFIXO_API_OPERACAO}/correcao/ph`, entrada: ["volumeCaixaL", "phAtual", "phAlvo", "fatorKoh?", "fatorAcido?"] },
    ],
    bpf: [
      { metodo: "GET", caminho: `${PREFIXO_API_OPERACAO}/bpf` },
      { metodo: "PUT", caminho: `${PREFIXO_API_OPERACAO}/bpf`, entrada: ["conteudo", "resumo?", "registrarRevisao?"] },
      { metodo: "POST", caminho: `${PREFIXO_API_OPERACAO}/bpf/restaurar`, entrada: ["id", "confirmar"] },
    ],
    acoes: ACOES_OPERACAO.map((a) => ({
      id: a.id,
      pagina: a.pagina,
      descricao: a.descricao,
      tipo: a.tipo === "query" ? "leitura" : "edicao",
      entrada: a.entrada,
      exigeConfirmacao: Boolean(a.destrutiva),
      metodo: "POST",
      caminho: `${PREFIXO_API_OPERACAO}/acoes/${a.id}`,
    })),
  };
}

export function registerErpOperacaoApiRoutes(app: Express): void {
  validarAcoesOperacao();

  const limiter = rateLimit({
    windowMs: 60_000,
    max: Number(process.env.ERP_OPERACAO_API_RATE_LIMIT_PER_MINUTE ?? 60),
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
  });

  app.use(PREFIXO_API_OPERACAO, limiter, express.json({ limit: "18mb" }), (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store");
    const chave = process.env.ERP_OPERACAO_API_KEY?.trim();
    if (!chave) {
      res.status(503).json({ ok: false, erro: "ERP_OPERACAO_API_KEY não configurada no servidor." });
      return;
    }
    if (!chaveErpValida(req, chave)) {
      res.status(401).json({ ok: false, erro: "Chave de API inválida ou ausente." });
      return;
    }
    next();
  });

  app.get(PREFIXO_API_OPERACAO, (_req, res) => {
    res.json(catalogo());
  });

  const responderErro = (res: Response, rota: string, e: unknown) => {
    const status =
      e instanceof ErroApi || e instanceof ConfirmacaoObrigatoria
        ? e instanceof ErroApi
          ? e.status
          : 409
        : e instanceof TRPCError
          ? getHTTPStatusCodeFromError(e)
          : 500;
    const mensagem =
      status >= 500 && !(e instanceof ErroApi)
        ? "Erro interno."
        : e instanceof Error
          ? e.message
          : "Erro ao executar.";
    if (status >= 500) console.error(`[ERP operação] ${rota} ${status}:`, e);
    res.status(status).json({ ok: false, rota, erro: mensagem });
  };

  app.post(`${PREFIXO_API_OPERACAO}/acoes/:id`, async (req: Request, res: Response) => {
    const id = String(req.params.id ?? "");
    const item = acaoOperacao(id);
    if (!item) {
      res.status(404).json({ ok: false, erro: "Ação não encontrada. GET /api/erp/operacao/v1 lista as ações." });
      return;
    }
    const corpo = (req.body ?? {}) as { entrada?: unknown; confirmar?: unknown; confirmacao?: unknown };
    let user: User | null = null;
    let projetoId: number | null = null;
    try {
      exigirConfirmacao(item, corpo);
      user = await usuarioDaApi();
      const ctx = await contexto(req, res, user);
      projetoId = Number(ctx.req.headers[PROJETO_HEADER]);
      const entrada = item.entrada.length === 0 && corpo.entrada == null ? undefined : reviverDatas(corpo.entrada ?? {});
      const dados = serializarSeguro(await executar(ctx, item.procedimento, entrada));
      if (item.tipo === "mutation") {
        await registrarAuditoria({
          usuarioId: user.id,
          projetoId,
          acao: item.id,
          pedido: pedidoDoAgente(req),
          entrada: corpo.entrada ?? null,
          ok: true,
          erro: null,
        }).catch((err) => console.error("[ERP operação] auditoria:", err));
      }
      res.json({ ok: true, acao: item.id, tipo: item.tipo === "query" ? "leitura" : "edicao", geradoEm: new Date().toISOString(), dados });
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

  app.post(`${PREFIXO_API_OPERACAO}/correcao/ec`, (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const dados = calcularCorrecaoEc({
        volumeCaixaL: numero(body.volumeCaixaL, "volumeCaixaL"),
        ecAtual: numero(body.ecAtual, "ecAtual"),
        ecAlvo: numero(body.ecAlvo, "ecAlvo"),
        receita: body.receita,
      });
      res.json({ ok: true, dados });
    } catch (e) {
      responderErro(res, "correcao.ec", e);
    }
  });

  app.post(`${PREFIXO_API_OPERACAO}/correcao/ph`, (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const dados = calcularCorrecaoPh({
        volumeCaixaL: numero(body.volumeCaixaL, "volumeCaixaL"),
        phAtual: numero(body.phAtual, "phAtual"),
        phAlvo: numero(body.phAlvo, "phAlvo"),
        fatorKoh: body.fatorKoh == null ? undefined : numero(body.fatorKoh, "fatorKoh"),
        fatorAcido: body.fatorAcido == null ? undefined : numero(body.fatorAcido, "fatorAcido"),
      });
      res.json({ ok: true, dados });
    } catch (e) {
      responderErro(res, "correcao.ph", e);
    }
  });

  app.get(`${PREFIXO_API_OPERACAO}/bpf`, async (req: Request, res: Response) => {
    try {
      await usuarioDaApi();
      const estado = await obterBpfEstado();
      const revisoes = await listarRevisoesBpf(30);
      res.json({
        ok: true,
        dados: serializarSeguro({
          conteudo: estado?.conteudo ?? null,
          atualizadoEm: estado?.updatedAt ?? null,
          atualizadoPor: estado?.atualizadoPorNome ?? null,
          revisoes,
        }),
      });
    } catch (e) {
      responderErro(res, "bpf", e);
    }
  });

  app.put(`${PREFIXO_API_OPERACAO}/bpf`, async (req: Request, res: Response) => {
    let user: User | null = null;
    try {
      user = await usuarioDaApi();
      const conteudo = req.body?.conteudo;
      if (!conteudo || typeof conteudo !== "object") throw new ErroApi(400, "Conteúdo inválido.");
      await salvarBpfEstado({
        conteudo,
        resumo: typeof req.body?.resumo === "string" ? req.body.resumo : "Alteração pela API",
        registrarRevisao: req.body?.registrarRevisao === true,
        userId: user.id,
        userName: user.name || "API operação",
      });
      await registrarAuditoria({
        usuarioId: user.id,
        projetoId: null,
        acao: "bpf.salvar",
        pedido: pedidoDoAgente(req),
        entrada: { resumo: req.body?.resumo ?? null },
        ok: true,
        erro: null,
      }).catch(() => undefined);
      res.json({ ok: true, revisoes: serializarSeguro(await listarRevisoesBpf(30)) });
    } catch (e) {
      responderErro(res, "bpf.salvar", e);
    }
  });

  app.post(`${PREFIXO_API_OPERACAO}/bpf/restaurar`, async (req: Request, res: Response) => {
    try {
      if (req.body?.confirmar !== true) throw new ConfirmacaoObrigatoria("Restaurar revisão exige confirmar: true.");
      const user = await usuarioDaApi();
      const id = Number(req.body?.id);
      if (!Number.isInteger(id) || id <= 0) throw new ErroApi(400, "Revisão inválida.");
      const conteudo = await restaurarRevisaoBpf(id, user.id, user.name || "API operação");
      await registrarAuditoria({
        usuarioId: user.id,
        projetoId: null,
        acao: "bpf.restaurar",
        pedido: pedidoDoAgente(req),
        entrada: { id },
        ok: true,
        erro: null,
      }).catch(() => undefined);
      res.json({ ok: true, dados: serializarSeguro({ conteudo }) });
    } catch (e) {
      responderErro(res, "bpf.restaurar", e);
    }
  });

  app.use(PREFIXO_API_OPERACAO, (_req, res) => {
    res.status(404).json({ ok: false, erro: "Rota não encontrada. GET /api/erp/operacao/v1 lista as ações." });
  });
}
