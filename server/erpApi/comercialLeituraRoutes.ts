import { createHash, timingSafeEqual } from "node:crypto";
import type { Express, NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { PROJETO_HEADER } from "@shared/const";
import type { User } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";
import { getComercialPrisma } from "../comercial/db";
import type { PrismaClient } from "../comercial/generated/prisma";
import { getComercialOwnerProjetoId } from "../comercial/owner-projeto";
import { EscritaBloqueadaError, prismaSomenteLeitura } from "./prismaSomenteLeitura";
import { appRouter } from "../routers";
import {
  ParametroInvalido,
  ROTAS_LEITURA_COMERCIAL,
  serializarSeguro,
  type RotaLeitura,
} from "./comercialLeituraRotas";
import { ROTAS_LEITURA_CONTA_AZUL, registrarRotasLeituraContaAzul } from "./contaAzulLeitura";

export const PREFIXO_API_ERP = "/api/erp/v1";

function digest(valor: string): Buffer {
  return createHash("sha256").update(valor, "utf8").digest();
}

/** Compara a chave recebida (Bearer ou X-API-Key) com ERP_API_KEY em tempo constante. */
export function chaveErpValida(req: Pick<Request, "headers">, chaveEsperada: string | undefined): boolean {
  if (!chaveEsperada) return false;
  const auth = String(req.headers.authorization ?? "");
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const alt = req.headers["x-api-key"];
  const recebida = bearer || (Array.isArray(alt) ? alt[0] : alt)?.trim() || "";
  if (!recebida) return false;
  return timingSafeEqual(digest(recebida), digest(chaveEsperada));
}

type Procedimento = { _def: { type: string } };

/** Garante que toda rota aponta para uma consulta (query) existente — nunca mutação. */
export function validarRotasSomenteLeitura(rotas: RotaLeitura[] = ROTAS_LEITURA_COMERCIAL): void {
  const procs = (appRouter as unknown as { _def: { procedures: Record<string, Procedimento> } })._def.procedures;
  for (const rota of rotas) {
    if (!rota.procedimento.startsWith("comercial.")) {
      throw new Error(`[ERP API] ${rota.caminho}: procedimento fora do comercial (${rota.procedimento})`);
    }
    const proc = procs[rota.procedimento];
    if (!proc) throw new Error(`[ERP API] ${rota.caminho}: procedimento inexistente (${rota.procedimento})`);
    if (proc._def.type !== "query") {
      throw new Error(`[ERP API] ${rota.caminho}: ${rota.procedimento} não é consulta (${proc._def.type})`);
    }
  }
}

/** Usuário de serviço só para leitura (resolve o perfil comercial ADMIN). Nunca é gravado. */
const USUARIO_API: User = {
  id: 0,
  openId: "erp-api-leitura",
  name: "API ERP (leitura)",
  email: null,
  passwordHash: null,
  loginMethod: "api_key",
  role: "platform_admin",
  criadoPorId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  lastSignedIn: new Date(0),
};

let prismaLeituraCache: PrismaClient | null = null;
function prismaLeitura(): PrismaClient {
  prismaLeituraCache ??= prismaSomenteLeitura(getComercialPrisma());
  return prismaLeituraCache;
}

async function contextoLeitura(req: Request, res: Response): Promise<TrpcContext> {
  const projetoId = await getComercialOwnerProjetoId();
  if (projetoId == null) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Projeto comercial não encontrado. Configure COMERCIAL_PROJETO_ID.",
    });
  }
  const reqServico = Object.create(req) as Request;
  Object.defineProperty(reqServico, "headers", {
    value: { [PROJETO_HEADER]: String(projetoId) },
    enumerable: true,
  });
  return {
    req: reqServico,
    res,
    prisma: prismaLeitura(),
    user: USUARIO_API,
    projetoId: null,
    projetoTipo: null,
    projetoUsuarioRole: null,
    projetoModulos: null,
  };
}

async function executarProcedimento(ctx: TrpcContext, caminho: string, entrada: unknown): Promise<unknown> {
  let alvo: unknown = appRouter.createCaller(ctx);
  for (const parte of caminho.split(".")) {
    alvo = (alvo as Record<string, unknown>)[parte];
  }
  if (typeof alvo !== "function") throw new Error(`Procedimento indisponível: ${caminho}`);
  return (alvo as (input: unknown) => Promise<unknown>)(entrada);
}

function caminhoExpress(rota: RotaLeitura): string {
  return `${PREFIXO_API_ERP}${rota.caminho}`;
}

function catalogo() {
  return [
    ...ROTAS_LEITURA_COMERCIAL.map((r) => ({
      metodo: "GET",
      caminho: caminhoExpress(r),
      pagina: r.pagina,
      descricao: r.descricao,
      parametros: r.parametros,
    })),
    ...ROTAS_LEITURA_CONTA_AZUL.map((r) => ({
      metodo: r.metodo,
      caminho: `${PREFIXO_API_ERP}${r.caminho}`,
      pagina: r.pagina,
      descricao: r.descricao,
      parametros: r.parametros,
    })),
  ];
}

export function registerErpComercialApiRoutes(app: Express): void {
  validarRotasSomenteLeitura();

  const limiter = rateLimit({
    windowMs: 60_000,
    max: Number(process.env.ERP_API_RATE_LIMIT_PER_MINUTE ?? 120),
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
  });

  app.use(PREFIXO_API_ERP, limiter, (req: Request, res: Response, next: NextFunction) => {
    if (ehRotaAcoesComercial(req)) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const chave = process.env.ERP_API_KEY?.trim();
    if (!chave) {
      res.status(503).json({ ok: false, erro: "ERP_API_KEY não configurada no servidor." });
      return;
    }
    if (!chaveErpValida(req, chave)) {
      res.status(401).json({ ok: false, erro: "Chave de API inválida ou ausente." });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET");
      res.status(405).json({ ok: false, erro: "API somente leitura: use GET." });
      return;
    }
    next();
  });

  app.get(PREFIXO_API_ERP, (_req, res) => {
    res.json({
      ok: true,
      versao: "v1",
      somenteLeitura: true,
      escrita: {
        chave: "ERP_API_KEY",
        catalogo: `GET ${PREFIXO_API_ERP}/acoes`,
        executar: `POST ${PREFIXO_API_ERP}/acoes/:id`,
      },
      rotas: catalogo(),
    });
  });

  for (const rota of ROTAS_LEITURA_COMERCIAL) {
    app.get(caminhoExpress(rota), async (req: Request, res: Response) => {
      const inicio = Date.now();
      try {
        const entrada = rota.entrada({
          query: req.query as Record<string, unknown>,
          params: req.params as Record<string, string>,
        });
        const ctx = await contextoLeitura(req, res);
        const bruto = await executarProcedimento(ctx, rota.procedimento, entrada);
        const dados = serializarSeguro(rota.pos ? rota.pos(bruto) : bruto);
        res.json({ ok: true, rota: rota.caminho, geradoEm: new Date().toISOString(), dados });
        console.log(`[ERP API] GET ${rota.caminho} 200 ${Date.now() - inicio}ms`);
      } catch (e) {
        const escritaBloqueada =
          e instanceof EscritaBloqueadaError || (e instanceof TRPCError && e.cause instanceof EscritaBloqueadaError);
        const status =
          e instanceof ParametroInvalido ? 400 : e instanceof TRPCError ? getHTTPStatusCodeFromError(e) : 500;
        const mensagem = escritaBloqueada
          ? "Esta consulta tentou gravar dados e foi bloqueada (API somente leitura)."
          : status >= 500
            ? "Erro interno ao consultar."
            : e instanceof Error
              ? e.message
              : "Erro ao consultar.";
        if (status >= 500) console.error(`[ERP API] GET ${rota.caminho} ${status}:`, e);
        res.status(status).json({ ok: false, rota: rota.caminho, erro: mensagem });
      }
    });
  }

  registrarRotasLeituraContaAzul(app, PREFIXO_API_ERP, prismaLeitura);

  app.use(PREFIXO_API_ERP, (req: Request, res: Response, next: NextFunction) => {
    if (ehRotaAcoesComercial(req)) {
      next();
      return;
    }
    res.status(404).json({
      ok: false,
      erro: "Rota não encontrada. GET /api/erp/v1 lista as consultas. GET /api/erp/v1/acoes lista edição e lançamento.",
    });
  });
}

export function ehRotaAcoesComercial(req: Pick<Request, "path" | "originalUrl" | "baseUrl" | "url">): boolean {
  const candidatos = [req.originalUrl, `${req.baseUrl || ""}${req.path || ""}`, req.url, req.path]
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.split("?")[0] ?? "");
  return candidatos.some(
    (p) => p === "/acoes" || p.startsWith("/acoes/") || p === `${PREFIXO_API_ERP}/acoes` || p.startsWith(`${PREFIXO_API_ERP}/acoes/`),
  );
}
