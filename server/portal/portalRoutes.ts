import type { Express, NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import * as db from "../db";
import { getComercialPrisma } from "../comercial/db";
import type { PrismaClient } from "../comercial/generated/prisma/index.js";
import { mensagemErroContaAzulFinanceiro } from "../comercial/integrations/conta-azul/conta-azul-date-window";
import { detalheInadimplenciaCliente, extratoReceberClienteCa } from "../comercial/lib/cliente-inadimplencia-ca";
import { hashPassword, verifyPassword } from "../comercial/lib/password";
import { sincronizarEstoqueAposPedidos } from "../comercial/lib/estoque-semanal-portal";
import {
  addCalendarDays,
  earliestDeliveryYmd,
  entregaPermitida,
  TAXA_ENTREGA_ABAIXO_MINIMO_REAIS,
  taxaEntregaAbaixoMinimo,
  todayYmd,
  upcomingDeliveryDates,
  type ModalidadeEntrega,
} from "./portalCalendario";
import { clienteAceitouRecorrencia } from "./contratoRecorrencia";
import { aceitarContrato, lerConta, minimoDaConta, salvarConta } from "./portalConta";
import { lerProgramacao, salvarProgramacao } from "./portalProgramacao";
import { fichaDoProduto, grupoEfetivo, normalizarNomeGrupo } from "./vitrineCopy";
import { pesoDoProduto } from "./produtoPeso";
import { acrescimoAvulsoPct, clienteRecorrente, precoAvulsoSite, precoUnitarioVenda } from "@shared/precoCanal";
import { alinharFotosDeEstoque, bytesDaFoto, cnpjValido, formatarCnpj, jpegDaFotoEnviada, jpegValido, LojaErro, preencherFichasDaVitrine, produtoVisivelNaLoja, reenviarCadastro, registrarEmpresa } from "./portalLoja";
import { baixarDocumentoCliente, DocumentoErro, lembrarTitulosDoCliente } from "./portalDocumentos";
import {
  pedidoAguardandoAprovacaoSite,
  pedidoAprovadoPelaFazenda,
  pedidoFaturadoSite,
  pedidoPessoaSite,
  regraComercialEhFaturada,
} from "./portalAprovacao";
import {
  alinharPagamentoPedidoCancelado,
  alterarFormaPagamentoPedido,
  cancelarPedidoCliente,
  formaPagamentoDoRegistro,
  idsParcelasPortalAtivas,
  lerPagamentoPedido,
} from "./portalPagamento";
import {
  lerEnderecoEntrega,
  rotuloPeriodo,
  salvarEnderecoEntrega,
  sincronizarEnderecoContaAzul,
  textoEndereco,
  type PeriodoEntrega,
} from "./portalEndereco";
import { ehPerfilPessoa, registrarPessoa } from "./portalPessoa";
import {
  emitirSessaoCliente,
  emitirSessaoEquipe,
  encerrarSessao,
  hashConvite,
  lerSessaoCliente,
  lerSessaoEquipe,
  novoConviteToken,
  origemPermitida,
  portalConfigurado,
  urlPublicaSite,
} from "./portalSession";

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { error: "Muitas tentativas. Espere alguns minutos e tente de novo." },
});

const documentoLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { error: "Muitos downloads. Espere alguns minutos e tente de novo." },
});

const cadastroLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { error: "Muitos cadastros em seguida. Espere alguns minutos." },
});

const conviteLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { error: "Muitas tentativas de convite. Espere alguns minutos." },
});

const senhaSchema = z.string().min(10, "A senha precisa ter pelo menos 10 caracteres.").max(72);
const emailSchema = z.string().trim().email().max(320).transform((value) => value.toLowerCase());

function dataLocal(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

function falha(res: Response, status: number, error: string) {
  res.status(status).json({ error });
}

function dinheiro(valor: unknown): number | null {
  if (valor == null) return null;
  const n = Number(valor);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

/** Preço do produto no site para o visitante/cliente da sessão (ver `@shared/precoCanal`). */
function precoNoSite(
  produto: { id: string; precoBase: unknown; margemSite: unknown },
  cliente: PrecosCliente,
): number | null {
  return precoUnitarioVenda({
    canal: "site",
    precoBase: produto.precoBase,
    acrescimoAvulsoOverride: produto.margemSite,
    precoEspecial: cliente.especiais.get(produto.id),
    recorrente: cliente.recorrente,
  }).preco;
}

function podeEditarLoja(role: string | null | undefined) {
  return role === "comercial" || role === "admin" || role === "platform_admin";
}

function imagemValida(valor: string): boolean {
  if (valor.length > 500) return false;
  if (valor.startsWith("https://")) return true;
  return valor.startsWith("/produtos/") || valor.startsWith("/uploads/");
}

function estoqueNumero(valor: unknown): number | null {
  if (valor == null) return null;
  const n = Number(valor);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1000) / 1000;
}

function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

function senhaInicialDoCnpj(cnpj: string): string {
  return cnpj.slice(0, 5);
}

async function senhaDoPortalConfere(senhaHash: string | null, cnpj: string, senha: string): Promise<boolean> {
  if (!senhaHash) return senha === senhaInicialDoCnpj(cnpj);
  return verifyPassword(senha, senhaHash);
}

async function buscarClientePorCnpj(prisma: PrismaClient, cnpj: string) {
  const ids = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM clientes
    WHERE cnpj_cpf IS NOT NULL
      AND REPLACE(REPLACE(REPLACE(REPLACE(cnpj_cpf, '.', ''), '/', ''), '-', ''), ' ', '') = ${cnpj}
  `;
  if (ids.length === 0) return null;
  const clientes = await prisma.cliente.findMany({
    where: { id: { in: ids.map((row) => row.id) } },
    include: { portalAcesso: true },
  });
  return (
    clientes.find((cliente) => cliente.externalId && cliente.portalAcesso) ??
    clientes.find((cliente) => cliente.externalId) ??
    clientes[0] ??
    null
  );
}

async function criarAcessoPortal(
  prisma: PrismaClient,
  cliente: { id: string; emailPrincipal: string | null },
  cnpj: string,
) {
  const informado = cliente.emailPrincipal?.trim().toLowerCase() ?? "";
  let email = informado.includes("@") ? informado : `${cnpj}@cnpj.fazendasup.com.br`;
  const ocupado = await prisma.portalAcesso.findUnique({ where: { email } });
  if (ocupado && ocupado.clienteId !== cliente.id) email = `${cnpj}@cnpj.fazendasup.com.br`;
  return prisma.portalAcesso.create({
    data: { clienteId: cliente.id, email, ativo: true, perfil: "EMPRESA" },
  });
}

async function clienteDaSessao(req: Request) {
  const sessao = await lerSessaoCliente(req);
  if (!sessao) return null;
  const prisma = getComercialPrisma();
  const acesso = await prisma.portalAcesso.findUnique({
    where: { id: sessao.acessoId },
    include: { cliente: true },
  });
  if (!acesso || !acesso.ativo) return null;
  if (acesso.clienteId !== sessao.clienteId) return null;
  return acesso;
}

async function equipeDaSessao(req: Request) {
  const sessao = await lerSessaoEquipe(req);
  if (!sessao) return null;
  const user = await db.getUserById(sessao.userId);
  if (!user || !podeEditarLoja(user.role)) return null;
  return user;
}

async function dadosCliente(acesso: {
  email: string;
  perfil?: string | null;
  cliente: { id: string; nome: string; cnpjCpf: string | null; externalId: string | null };
}) {
  const perfil = ehPerfilPessoa(acesso.perfil, acesso.cliente.cnpjCpf) ? "pessoa" : "empresa";
  return {
    nome: acesso.cliente.nome,
    email: acesso.email,
    cnpj: acesso.cliente.cnpjCpf,
    documento: acesso.cliente.cnpjCpf,
    perfil: perfil as "pessoa" | "empresa",
    vinculado: Boolean(acesso.cliente.externalId),
    recorrente:
      perfil === "pessoa"
        ? false
        : await clienteAceitouRecorrencia(getComercialPrisma(), acesso.cliente.id),
  };
}

type PrecosCliente = { especiais: Map<string, number>; recorrente: boolean };

async function precosDoCliente(contaAzulCustomerId: string | null): Promise<PrecosCliente> {
  const especiais = new Map<string, number>();
  if (!contaAzulCustomerId) return { especiais, recorrente: false };
  const prisma = getComercialPrisma();
  const regra = await prisma.regraComercialCliente.findUnique({
    where: { contaAzulCustomerId },
    include: { precosEspeciais: true },
  });
  for (const item of regra?.precosEspeciais ?? []) {
    const preco = dinheiro(item.preco);
    if (preco != null) especiais.set(item.produtoId, preco);
  }
  return {
    especiais,
    recorrente: clienteRecorrente(
      regra ? { tipoVendaPadrao: regra.tipoVendaPadrao, temPrecosEspeciais: especiais.size > 0 } : null,
    ),
  };
}

export function registerPortalRoutes(app: Express): void {
  app.use("/api/portal", (req, res, next) => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    if (origin && !origemPermitida(origin)) {
      falha(res, 403, "Origem não permitida.");
      return;
    }
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Portal-Request");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (req.method !== "GET" && req.get("x-portal-request") !== "1") {
      falha(res, 403, "Pedido recusado.");
      return;
    }
    next();
  });

  app.get("/api/portal/regras", async (req, res) => {
    const agora = new Date();
    const acesso = await clienteDaSessao(req);
    const minimoReais = await minimoDaConta(getComercialPrisma(), acesso?.clienteId ?? null);
      res.json({
        minimoReais,
        taxaEntregaAbaixoMinimoReais: TAXA_ENTREGA_ABAIXO_MINIMO_REAIS,
        antecedenciaDiasUteis: 2,
      primeiraData: earliestDeliveryYmd(agora),
      datas: upcomingDeliveryDates(agora),
    });
  });

  app.get("/api/portal/vitrine", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const prisma = getComercialPrisma();
      await preencherFichasDaVitrine(prisma);
      await alinharFotosDeEstoque(prisma);
      const acesso = await clienteDaSessao(req);
      const precosCliente = await precosDoCliente(acesso?.cliente.externalId ?? null);
      const produtos = await prisma.produtoComercial.findMany({
        where: {
          ativo: true,
          visivelPortal: true,
          importadoOperacao: true,
          contaAzulProdutoId: { not: null },
        },
        orderBy: { nome: "asc" },
      });
      const agora = new Date();
      res.json({
        minimoReais: await minimoDaConta(prisma, acesso?.clienteId ?? null),
        taxaEntregaAbaixoMinimoReais: TAXA_ENTREGA_ABAIXO_MINIMO_REAIS,
        datas: upcomingDeliveryDates(agora),
        itens: produtos.flatMap((produto) => {
          const logado = Boolean(acesso);
          const especial = precosCliente.especiais.get(produto.id);
          if (
            !produtoVisivelNaLoja({
              visivel: produto.visivelPortal,
              exclusivo: produto.exclusivoPortal,
              temPrecoEspecial: especial != null,
              logado,
            })
          ) {
            return [];
          }
          const preco = precoNoSite(produto, precosCliente);
          if (preco == null || preco <= 0) return [];
          const ficha = fichaDoProduto(produto.nome);
          return [
            {
              id: produto.id,
              nome: produto.nome,
              grupo: grupoEfetivo(produto.nome, produto.grupoLoja),
              descricao: produto.descricaoLoja || ficha.descricao,
              aplicacao: produto.aplicacaoLoja || ficha.aplicacao,
              preco,
              precoEspecial: logado && especial != null,
              imagemUrl: produto.imagemUrl || ficha.foto,
              unidade: produto.modoCompra === "KG" ? "kg" : "un",
              peso: pesoDoProduto(produto.nome, produto.modoCompra),
              estoque: estoqueNumero(produto.estoqueLoja),
            },
          ];
        }),
      });
    } catch (error) {
      console.error("[portal] vitrine", error);
      falha(res, 503, "Não foi possível carregar os produtos.");
    }
  });

  app.post("/api/portal/cadastro/pessoa", cadastroLimit, async (req, res) => {
    if (!portalConfigurado()) {
      falha(res, 503, "O portal ainda não tem segredo de sessão configurado.");
      return;
    }
    const parsed = z
      .object({
        nome: z.string().trim().min(3).max(160),
        cpf: z.string().trim().min(11).max(14),
        email: emailSchema,
        telefone: z.string().trim().min(10).max(20),
        senha: z.string().min(8).max(72),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Informe nome, CPF, e-mail, telefone e uma senha com pelo menos 8 caracteres.");
      return;
    }
    try {
      const criado = await registrarPessoa({
        nome: parsed.data.nome,
        cpf: parsed.data.cpf,
        email: parsed.data.email,
        telefone: parsed.data.telefone,
        senha: parsed.data.senha,
      });
      await emitirSessaoCliente(req, res, criado.acessoId, criado.clienteId);
      const prisma = getComercialPrisma();
      const acesso = await prisma.portalAcesso.findUnique({
        where: { id: criado.acessoId },
        include: { cliente: true },
      });
      res.status(201).json({
        cliente: acesso ? await dadosCliente(acesso) : {
          nome: criado.nome,
          email: criado.email,
          cnpj: criado.cpf,
          documento: criado.cpf,
          perfil: "pessoa" as const,
          vinculado: true,
          recorrente: false,
        },
        mensagem: "Conta criada. Você já pode pedir.",
      });
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] cadastro pessoa", error);
      falha(res, 503, "Não foi possível criar a conta agora.");
    }
  });

  app.post("/api/portal/cadastro", cadastroLimit, async (req, res) => {
    const parsed = z
      .object({
        nome: z.string().trim().min(2).max(160),
        nomeFantasia: z.string().trim().max(160).optional(),
        cnpj: z.string().trim().max(20),
        email: emailSchema,
        telefone: z.string().trim().min(10).max(20),
        contato: z.string().trim().min(2).max(120),
        cep: z.string().trim().max(12),
        logradouro: z.string().trim().min(2).max(160),
        numero: z.string().trim().min(1).max(20),
        complemento: z.string().trim().max(120).optional(),
        bairro: z.string().trim().min(2).max(80),
        cidade: z.string().trim().min(2).max(80),
        estado: z.string().trim().length(2),
        inscricaoEstadual: z.string().trim().max(20).optional(),
        senha: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres.").max(72),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, parsed.error.issues[0]?.message ?? "Confira os dados da empresa. CNPJ, endereço, contato e senha são necessários.");
      return;
    }
    const cnpj = parsed.data.cnpj.replace(/\D/g, "");
    const cep = parsed.data.cep.replace(/\D/g, "");
    const telefone = parsed.data.telefone.replace(/\D/g, "");
    if (!cnpjValido(cnpj) || cep.length !== 8 || telefone.length < 10) {
      falha(res, 400, "Confira o CNPJ, o CEP e o telefone.");
      return;
    }
    if (parsed.data.senha === senhaInicialDoCnpj(cnpj)) {
      falha(res, 400, "Escolha uma senha diferente dos 5 primeiros dígitos do CNPJ.");
      return;
    }
    try {
      const senhaHash = await hashPassword(parsed.data.senha);
      const resultado = await registrarEmpresa({
        nome: parsed.data.nome,
        nomeFantasia: parsed.data.nomeFantasia?.trim() || null,
        cnpj,
        email: parsed.data.email,
        telefone,
        contato: parsed.data.contato,
        cep,
        logradouro: parsed.data.logradouro,
        numero: parsed.data.numero,
        complemento: parsed.data.complemento?.trim() || null,
        bairro: parsed.data.bairro,
        cidade: parsed.data.cidade,
        estado: parsed.data.estado.toUpperCase(),
        inscricaoEstadual: parsed.data.inscricaoEstadual?.trim() || null,
        senhaHash,
      });
      res.status(resultado.pendente ? 202 : 201).json(resultado);
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] cadastro", error);
      falha(res, 503, "Não foi possível cadastrar a empresa agora.");
    }
  });

  app.get("/api/portal/foto/:id", async (req, res) => {
    try {
      const prisma = getComercialPrisma();
      const foto = await prisma.portalFoto.findUnique({ where: { produtoId: req.params.id } });
      if (!foto) {
        res.status(404).end();
        return;
      }
      const bytes = bytesDaFoto(foto.conteudo);
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("Content-Length", String(bytes.length));
      res.setHeader("Cache-Control", "public, max-age=300");
      res.end(bytes);
    } catch (error) {
      console.error("[portal] foto", error);
      res.status(404).end();
    }
  });

  app.get("/api/portal/sessao", async (req, res) => {
    try {
      const acesso = await clienteDaSessao(req);
      const equipe = await equipeDaSessao(req);
      res.json({
        cliente: acesso ? await dadosCliente(acesso) : null,
        equipe: equipe
          ? { nome: equipe.name?.trim() || equipe.email || "Equipe", email: equipe.email }
          : null,
      });
    } catch (error) {
      console.error("[portal] sessao", error);
      falha(res, 503, "A loja não conseguiu consultar a sessão.");
    }
  });

  app.post("/api/portal/convite/ativar", conviteLimit, async (req, res) => {
    if (!portalConfigurado()) {
      falha(res, 503, "O portal ainda não tem segredo de sessão configurado.");
      return;
    }
    const parsed = z.object({ token: z.string().trim().min(20).max(200), senha: senhaSchema }).safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, parsed.error.issues[0]?.message ?? "Dados do convite inválidos.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const acesso = await prisma.portalAcesso.findFirst({
        where: { conviteHash: hashConvite(parsed.data.token) },
        include: { cliente: true },
      });
      if (!acesso || !acesso.ativo || !acesso.conviteExpiraEm || acesso.conviteExpiraEm.getTime() < Date.now()) {
        falha(res, 400, "Convite inválido ou vencido. Peça um novo acesso à fazenda.");
        return;
      }
      if (acesso.senhaHash) {
        falha(res, 400, "Esta conta já tem senha. Entre com o CNPJ.");
        return;
      }
      const senhaHash = await hashPassword(parsed.data.senha);
      await prisma.portalAcesso.update({
        where: { id: acesso.id },
        data: { senhaHash, conviteHash: null, conviteExpiraEm: null },
      });
      await emitirSessaoCliente(req, res, acesso.id, acesso.clienteId);
      res.json({ cliente: await dadosCliente(acesso) });
    } catch (error) {
      console.error("[portal] ativar", error);
      falha(res, 503, "Não foi possível criar a senha agora.");
    }
  });

  app.post("/api/portal/entrar", loginLimit, async (req, res) => {
    if (!portalConfigurado()) {
      falha(res, 503, "O portal ainda não tem segredo de sessão configurado.");
      return;
    }
    const parsed = z
      .object({
        cnpj: z.string().trim().min(11).max(20).optional(),
        cpf: z.string().trim().min(11).max(14).optional(),
        documento: z.string().trim().min(11).max(20).optional(),
        senha: z.string().min(1).max(72),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 401, "Documento ou senha não conferem.");
      return;
    }
    const documento = somenteDigitos(parsed.data.documento || parsed.data.cpf || parsed.data.cnpj || "");
    if (documento.length !== 11 && documento.length !== 14) {
      falha(res, 401, "Documento ou senha não conferem.");
      return;
    }
    const rotuloErro = documento.length === 11 ? "CPF ou senha não conferem." : "CNPJ ou senha não conferem.";
    try {
      const prisma = getComercialPrisma();
      const cliente = await buscarClientePorCnpj(prisma, documento);
      if (!cliente) {
        falha(res, 401, rotuloErro);
        return;
      }
      const acessoExistente = cliente.portalAcesso;
      if (documento.length === 11) {
        if (!acessoExistente?.senhaHash || acessoExistente.ativo === false) {
          falha(res, 401, rotuloErro);
          return;
        }
        const ok = await verifyPassword(parsed.data.senha, acessoExistente.senhaHash);
        if (!ok) {
          falha(res, 401, rotuloErro);
          return;
        }
        await emitirSessaoCliente(req, res, acessoExistente.id, acessoExistente.clienteId);
        const completo = await prisma.portalAcesso.findUnique({
          where: { id: acessoExistente.id },
          include: { cliente: true },
        });
        res.json({ cliente: completo ? await dadosCliente(completo) : null, senhaInicial: false });
        return;
      }
      const confere = await senhaDoPortalConfere(acessoExistente?.senhaHash ?? null, documento, parsed.data.senha);
      if (!confere || acessoExistente?.ativo === false) {
        falha(res, 401, rotuloErro);
        return;
      }
      const acesso = acessoExistente ?? (await criarAcessoPortal(prisma, cliente, documento));
      const completo = await prisma.portalAcesso.findUnique({
        where: { id: acesso.id },
        include: { cliente: true },
      });
      if (!completo) {
        falha(res, 503, "Não foi possível entrar agora.");
        return;
      }
      await emitirSessaoCliente(req, res, completo.id, completo.clienteId);
      res.json({ cliente: await dadosCliente(completo), senhaInicial: !completo.senhaHash });
    } catch (error) {
      console.error("[portal] entrar", error);
      falha(res, 503, "Não foi possível entrar agora.");
    }
  });

  app.post("/api/portal/sair", async (req, res) => {
    encerrarSessao(req, res, "cliente");
    res.json({ ok: true });
  });

  app.get("/api/portal/conta", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver a conta.");
      return;
    }
    if (ehPerfilPessoa(acesso.perfil, acesso.cliente.cnpjCpf)) {
      falha(res, 400, "Conta de pessoa física não usa o cadastro empresarial.");
      return;
    }
    try {
      res.json(await lerConta(getComercialPrisma(), acesso));
    } catch (error) {
      falha(res, 400, error instanceof Error ? error.message : "Não foi possível abrir a conta.");
    }
  });

  app.get("/api/portal/endereco", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver o endereço.");
      return;
    }
    try {
      res.json({
        nome: acesso.cliente.nome,
        email: acesso.email,
        endereco: await lerEnderecoEntrega(getComercialPrisma(), acesso.clienteId),
        telefone: acesso.cliente.telefoneWhatsapp ?? "",
        documento: acesso.cliente.cnpjCpf ?? "",
      });
    } catch (error) {
      console.error("[portal] endereco", error);
      falha(res, 503, "Não foi possível carregar o endereço.");
    }
  });

  app.patch("/api/portal/endereco", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para atualizar o endereço.");
      return;
    }
    const parsed = z
      .object({
        telefone: z.string().trim().min(10).max(20).optional(),
        endereco: z.object({
          cep: z.string().trim().min(8).max(16),
          logradouro: z.string().trim().min(2).max(255),
          numero: z.string().trim().min(1).max(32),
          complemento: z.string().trim().max(255).optional().default(""),
          bairro: z.string().trim().min(2).max(255),
          cidade: z.string().trim().min(2).max(255),
          estado: z.string().trim().min(2).max(2),
        }),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Confira telefone e endereço completos.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const telefone = parsed.data.telefone?.replace(/\D/g, "") || acesso.cliente.telefoneWhatsapp || "";
      const endereco = await salvarEnderecoEntrega(
        prisma,
        acesso.clienteId,
        parsed.data.endereco,
        telefone,
        acesso.cliente.nome,
      );
      if (telefone && telefone !== (acesso.cliente.telefoneWhatsapp ?? "")) {
        await prisma.cliente.update({
          where: { id: acesso.clienteId },
          data: { telefoneWhatsapp: telefone },
        });
      }
      const contaAzulId = acesso.cliente.externalId?.trim();
      if (contaAzulId) await sincronizarEnderecoContaAzul(prisma, contaAzulId, endereco);
      res.json({
        nome: acesso.cliente.nome,
        email: acesso.email,
        telefone,
        endereco,
        documento: acesso.cliente.cnpjCpf ?? "",
        mensagem: "Dados de entrega atualizados.",
      });
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] salvar endereco", error);
      falha(res, 503, "Não foi possível salvar o endereço agora.");
    }
  });

  app.patch("/api/portal/conta", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para atualizar a conta.");
      return;
    }
    const parsed = z
      .object({
        nome: z.string().trim().min(3).max(255),
        nomeFantasia: z.string().trim().max(255).optional().default(""),
        email: z.string().trim().min(5).max(320),
        telefone: z.string().trim().min(8).max(40),
        contato: z.string().trim().min(3).max(255),
        cep: z.string().trim().min(8).max(16),
        logradouro: z.string().trim().min(1).max(255),
        numero: z.string().trim().min(1).max(32),
        complemento: z.string().trim().max(255).optional().default(""),
        bairro: z.string().trim().min(1).max(255),
        cidade: z.string().trim().min(1).max(255),
        estado: z.string().trim().min(2).max(2),
        inscricaoEstadual: z.string().trim().max(20).optional().default(""),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Confira os dados da empresa.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const salvo = await salvarConta(prisma, acesso, { ...parsed.data, cnpj: acesso.cliente.cnpjCpf ?? "" });
      const conta = await lerConta(prisma, { ...acesso, email: parsed.data.email.trim().toLowerCase() });
      res.json({ ...conta, aviso: salvo.aviso });
    } catch (error) {
      falha(res, 400, error instanceof Error ? error.message : "Não foi possível salvar a conta.");
    }
  });

  app.post("/api/portal/conta/contrato", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para aceitar o contrato.");
      return;
    }
    const parsed = z
      .object({
        representanteNome: z.string().trim().min(5).max(255),
        representanteCpf: z.string().trim().min(11).max(14),
        representanteEmail: z.string().trim().min(5).max(320),
        liEAceito: z.literal(true),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Informe nome, CPF e e-mail de quem aceita, e confirme o contrato.");
      return;
    }
    const encaminhado = req.headers["x-forwarded-for"];
    const bruto = Array.isArray(encaminhado) ? encaminhado[0] : encaminhado;
    try {
      const prisma = getComercialPrisma();
      await aceitarContrato(prisma, acesso, {
        ...parsed.data,
        ip: (bruto?.split(",")[0]?.trim() || req.ip || "").slice(0, 64),
        userAgent: String(req.headers["user-agent"] ?? "").slice(0, 512),
      });
      res.json(await lerConta(prisma, acesso));
    } catch (error) {
      falha(res, 400, error instanceof Error ? error.message : "Não foi possível registrar o aceite.");
    }
  });

  app.post("/api/portal/senha", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para alterar a senha.");
      return;
    }
    const parsed = z
      .object({
        senhaAtual: z.string().min(1).max(72),
        senhaNova: z.string().min(6, "A nova senha precisa ter pelo menos 6 caracteres.").max(72),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, parsed.error.issues[0]?.message ?? "Confira a senha atual e a nova.");
      return;
    }
    const cnpj = somenteDigitos(acesso.cliente.cnpjCpf ?? "");
    if (cnpj.length !== 14) {
      falha(res, 400, "Este cadastro não tem CNPJ para trocar a senha.");
      return;
    }
    const confere = await senhaDoPortalConfere(acesso.senhaHash, cnpj, parsed.data.senhaAtual);
    if (!confere) {
      falha(res, 401, "A senha atual não confere.");
      return;
    }
    if (parsed.data.senhaNova === senhaInicialDoCnpj(cnpj)) {
      falha(res, 400, "Escolha uma senha diferente dos 5 primeiros dígitos do CNPJ.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      await prisma.portalAcesso.update({
        where: { id: acesso.id },
        data: { senhaHash: await hashPassword(parsed.data.senhaNova) },
      });
      res.json({ ok: true });
    } catch (error) {
      console.error("[portal] senha", error);
      falha(res, 503, "Não foi possível alterar a senha agora.");
    }
  });

  app.get("/api/portal/catalogo", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver os produtos.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const produtos = await prisma.produtoComercial.findMany({
        where: {
          ativo: true,
          visivelPortal: true,
          importadoOperacao: true,
          contaAzulProdutoId: { not: null },
          ocultoListaCompra: false,
        },
        orderBy: [{ categoria: "asc" }, { nome: "asc" }],
      });
      const precosCliente = await precosDoCliente(acesso.cliente.externalId);
      const itens = produtos.flatMap((produto) => {
        const especial = precosCliente.especiais.get(produto.id);
        if (
          !produtoVisivelNaLoja({
            visivel: produto.visivelPortal,
            exclusivo: produto.exclusivoPortal,
            temPrecoEspecial: especial != null,
            logado: true,
          })
        ) {
          return [];
        }
        const preco = precoNoSite(produto, precosCliente);
        if (preco == null || preco <= 0) return [];
        return [
          {
            id: produto.id,
            nome: produto.nome,
            categoria: produto.categoria,
            preco,
            precoEspecial: especial != null,
            imagemUrl: produto.imagemUrl,
            unidade: produto.modoCompra === "KG" ? "kg" : "un",
            peso: pesoDoProduto(produto.nome, produto.modoCompra),
          },
        ];
      });
      res.json({ itens });
    } catch (error) {
      console.error("[portal] catalogo", error);
      falha(res, 503, "Não foi possível carregar os produtos.");
    }
  });

  app.get("/api/portal/pedidos", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver os pedidos.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const hoje = todayYmd();
      const contaAzulId = acesso.cliente.externalId?.trim();
      const pedidos = await prisma.pedidoOperacional.findMany({
        where: {
          dataEntrega: { gte: new Date(`${addCalendarDays(hoje, -180)}T00:00:00.000-04:00`) },
          OR: [
            { clienteId: acesso.clienteId },
            ...(contaAzulId ? [{ contaAzulCustomerId: contaAzulId }] : []),
          ],
        },
        orderBy: { dataEntrega: "asc" },
        take: 80,
        include: { itens: true },
      });
      const pagamentos = await prisma.portalPedidoPagamento.findMany({
        where: { pedidoId: { in: pedidos.map((pedido) => pedido.id) } },
      });
      const pagamentoPorPedido = new Map(pagamentos.map((item) => [item.pedidoId, item]));
      const contaAzulIds = [
        ...new Set(
          pedidos
            .map((p) => p.contaAzulCustomerId?.trim())
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const regras = contaAzulIds.length
        ? await prisma.regraComercialCliente.findMany({
            where: { contaAzulCustomerId: { in: contaAzulIds } },
            select: { contaAzulCustomerId: true, prazoBoletoDias: true },
          })
        : [];
      const regraPorConta = new Map(regras.map((r) => [r.contaAzulCustomerId, r]));
      const acessoPerfilPessoa = ehPerfilPessoa(acesso.perfil, acesso.cliente.cnpjCpf);
      // Cura inconsistência: pedido cancelado com cobrança ainda "AGUARDANDO".
      for (const pedido of pedidos) {
        if (pedido.status !== "CANCELADO") continue;
        const pag = pagamentoPorPedido.get(pedido.id);
        if (!pag || pag.status === "CANCELADO" || pag.status === "PAGO") continue;
        void alinharPagamentoPedidoCancelado(prisma, pedido.id).catch((error) =>
          console.warn("[portal] alinhar pagamento cancelado", pedido.id, error),
        );
        pagamentoPorPedido.set(pedido.id, { ...pag, status: "CANCELADO", pixUrl: null, cartaoUrl: null });
      }
      res.json({
        pedidos: pedidos.map((pedido) => {
          const dataEntrega = new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Manaus",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(pedido.dataEntrega);
          const pagamento = pagamentoPorPedido.get(pedido.id);
          const obs = pedido.observacoes ?? "";
          const doSite = obs.includes("Pedido pelo site");
          const pessoaObs = pedidoPessoaSite(obs);
          const aprovado = pedidoAprovadoPelaFazenda(obs);
          const regra = pedido.contaAzulCustomerId
            ? regraPorConta.get(pedido.contaAzulCustomerId)
            : undefined;
          const faturadoRegra = regraComercialEhFaturada(regra ?? null);
          // Paywall: marcador no pedido, PF, ou PJ sem regra faturada — nunca faturado explícito.
          const faturado = pedidoFaturadoSite(obs) || (aprovado && faturadoRegra && !pessoaObs);
          const pagaAVista =
            pessoaObs ||
            acessoPerfilPessoa ||
            (!faturado && !faturadoRegra) ||
            (aprovado && /Aguardando pagamento\.?/i.test(obs));
          const pessoa = pagaAVista && !faturado;
          const aguardandoAprovacao = pedidoAguardandoAprovacaoSite({
            status: pedido.status,
            observacoes: obs,
            temPagamentoAguardandoOuPago:
              pagamento?.status === "AGUARDANDO" || pagamento?.status === "PAGO",
          });
          return {
            id: pedido.id,
            dataEntrega,
            status: pedido.status,
            programado: dataEntrega >= hoje && pedido.status !== "CANCELADO",
            doSite,
            pessoa,
            pagaAVista: pessoa,
            faturado,
            aprovado,
            aguardandoAprovacao,
            pagamento: pagamento
              ? {
                  status: pagamento.status,
                  pixUrl: pagamento.status === "CANCELADO" ? null : pagamento.pixUrl,
                  cartaoUrl: pagamento.status === "CANCELADO" ? null : pagamento.cartaoUrl,
                  total: dinheiro(pagamento.total),
                  formaPagamento:
                    pagamento.status === "CANCELADO" ? null : formaPagamentoDoRegistro(pagamento),
                }
              : null,
            itens: pedido.itens.map((item) => ({
              nome: item.produtoNome,
              quantidade: Number(item.quantidade),
              preco: dinheiro(item.precoUnit),
              peso: pesoDoProduto(item.produtoNome),
            })),
          };
        }),
      });
    } catch (error) {
      console.error("[portal] pedidos", error);
      falha(res, 503, "Não foi possível carregar os pedidos.");
    }
  });

  app.post("/api/portal/pedidos", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para lançar um pedido.");
      return;
    }
    const parsed = z
      .object({
        dataEntrega: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        observacoes: z.string().max(1500).optional(),
        periodoEntrega: z.enum(["manha", "tarde"]).optional(),
        formaPagamento: z.enum(["pix", "cartao"]).optional(),
        modalidade: z.enum(["entrega", "retirada"]).optional(),
        endereco: z
          .object({
            cep: z.string().trim().min(8).max(16),
            logradouro: z.string().trim().min(2).max(255),
            numero: z.string().trim().min(1).max(32),
            complemento: z.string().trim().max(255).optional().default(""),
            bairro: z.string().trim().min(2).max(255),
            cidade: z.string().trim().min(2).max(255),
            estado: z.string().trim().min(2).max(2),
          })
          .optional(),
        itens: z
          .array(
            z.object({
              produtoId: z.string().min(1).max(64),
              quantidade: z.number().positive().max(9999),
            }),
          )
          .min(1)
          .max(40),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Confira a data, os produtos e as quantidades.");
      return;
    }
    const ids = parsed.data.itens.map((item) => item.produtoId);
    if (new Set(ids).size !== ids.length) {
      falha(res, 400, "Cada produto entra uma vez no pedido.");
      return;
    }
    if (!entregaPermitida(parsed.data.dataEntrega)) {
      falha(res, 400, "A entrega precisa cair em dia útil, com 2 dias úteis de antecedência.");
      return;
    }
    const contaAzulId = acesso.cliente.externalId?.trim();
    if (!contaAzulId) {
      falha(res, 400, "Esta conta ainda não pode receber pedidos. Fale com a fazenda.");
      return;
    }
    const pessoa = ehPerfilPessoa(acesso.perfil, acesso.cliente.cnpjCpf);
    try {
      if (!pessoa) {
        try {
          const atraso = await detalheInadimplenciaCliente(contaAzulId);
          if (atraso.inadimplente) {
            falha(
              res,
              409,
              "Há um pagamento em atraso nesta conta. Regularize para enviar um novo pedido.",
            );
            return;
          }
        } catch (error) {
          console.error("[portal] checagem inadimplência", error);
          throw new LojaErro(
            503,
            "Não foi possível verificar pagamentos em atraso agora. Tente de novo em instantes.",
          );
        }
      }
      const prisma = getComercialPrisma();
      const produtos = await prisma.produtoComercial.findMany({
        where: {
          id: { in: ids },
          ativo: true,
          visivelPortal: true,
          importadoOperacao: true,
          contaAzulProdutoId: { not: null },
        },
      });
      if (produtos.length !== ids.length) {
        falha(res, 400, "Um ou mais produtos não estão disponíveis.");
        return;
      }
      const porId = new Map(produtos.map((produto) => [produto.id, produto]));
      const precosCliente = await precosDoCliente(contaAzulId);
      if (
        produtos.some(
          (produto) =>
            !produtoVisivelNaLoja({
              visivel: produto.visivelPortal,
              exclusivo: produto.exclusivoPortal,
              temPrecoEspecial: precosCliente.especiais.has(produto.id),
              logado: true,
            }),
        )
      ) {
        falha(res, 400, "Um ou mais produtos não estão disponíveis.");
        return;
      }
      const regra = await prisma.regraComercialCliente.findUnique({
        where: { contaAzulCustomerId: contaAzulId },
      });
      let total = 0;
      const linhas = parsed.data.itens.map((item) => {
        const produto = porId.get(item.produtoId)!;
        const especial = precosCliente.especiais.get(produto.id);
        const preco = precoNoSite(produto, precosCliente);
        if (preco == null || preco <= 0) return null;
        total += preco * item.quantidade;
        return { produto, quantidade: item.quantidade, preco, especial: especial != null };
      });
      if (linhas.some((linha) => linha == null)) {
        falha(res, 400, "Há produto sem preço.");
        return;
      }
      const totalProdutos = Math.round(total * 100) / 100;
      const minimo = await minimoDaConta(prisma, acesso.clienteId);
      const abaixoMinimo = minimo > 0 && totalProdutos < minimo;
      let modalidade: ModalidadeEntrega = parsed.data.modalidade ?? "entrega";
      if (abaixoMinimo && !parsed.data.modalidade) {
        falha(
          res,
          400,
          `Abaixo de R$ ${minimo.toFixed(2).replace(".", ",")} escolha retirada ou entrega com taxa de R$ 20,00.`,
        );
        return;
      }
      if (!abaixoMinimo) modalidade = "entrega";
      const taxaEntrega = taxaEntregaAbaixoMinimo(totalProdutos, minimo, modalidade);
      const totalReais = Math.round((totalProdutos + taxaEntrega) * 100) / 100;

      let enderecoSalvo: Awaited<ReturnType<typeof salvarEnderecoEntrega>> | null = null;
      let periodo: PeriodoEntrega | null = null;
      let formaPagamento: "pix" | "cartao" | null = null;
      if (pessoa) {
        if (!parsed.data.periodoEntrega) {
          falha(res, 400, modalidade === "retirada" ? "Escolha o período de retirada (manhã ou tarde)." : "Escolha o período de entrega (manhã ou tarde).");
          return;
        }
        if (!parsed.data.formaPagamento) {
          falha(res, 400, "Escolha Pix ou cartão para pagar.");
          return;
        }
        periodo = parsed.data.periodoEntrega;
        formaPagamento = parsed.data.formaPagamento;
        if (modalidade === "entrega") {
          if (!parsed.data.endereco) {
            falha(res, 400, "Informe o endereço completo de entrega.");
            return;
          }
          enderecoSalvo = await salvarEnderecoEntrega(
            prisma,
            acesso.clienteId,
            parsed.data.endereco,
            acesso.cliente.telefoneWhatsapp,
            acesso.cliente.nome,
          );
          await sincronizarEnderecoContaAzul(prisma, contaAzulId, enderecoSalvo);
        }
      }

      const nota = parsed.data.observacoes?.trim();
      // Meio-dia em Manaus: evita o pedido “cair” no dia anterior/seguinte no ERP (UTC).
      const dataEntrega = new Date(`${parsed.data.dataEntrega}T12:00:00.000-04:00`);
      const linhaModalidade =
        modalidade === "retirada"
          ? "Modalidade: retirada na fazenda (sem taxa de entrega)."
          : taxaEntrega > 0
            ? `Modalidade: entrega com taxa de R$ ${taxaEntrega.toFixed(2).replace(".", ",")} (pedido abaixo de R$ ${minimo.toFixed(2).replace(".", ",")}).`
            : "Modalidade: entrega (sem taxa — atingiu o valor mínimo).";
      const observacoes = pessoa
        ? [
            "Pedido pelo site (pessoa). Aguardando aprovação da fazenda.",
            linhaModalidade,
            modalidade === "retirada"
              ? `Retirada: ${rotuloPeriodo(periodo!)}`
              : `Entrega: ${rotuloPeriodo(periodo!)}`,
            modalidade === "entrega" && enderecoSalvo ? `Endereço: ${textoEndereco(enderecoSalvo)}` : null,
            formaPagamento === "pix"
              ? "Pagamento: Pix"
              : "Pagamento: cartão (taxa de 5%)",
            nota ? `Obs.: ${nota}` : null,
          ]
            .filter(Boolean)
            .join("\n")
        : [
            "Pedido pelo site. Aguardando aprovação da fazenda.",
            linhaModalidade,
            nota ? `Obs.: ${nota}` : null,
          ]
            .filter(Boolean)
            .join("\n");
      const pedido = await prisma.$transaction(async (tx) => {
        for (const linha of linhas) {
          if (linha!.produto.estoqueLoja == null) continue;
          const baixado = await tx.produtoComercial.updateMany({
            where: { id: linha!.produto.id, estoqueLoja: { gte: linha!.quantidade } },
            data: { estoqueLoja: { decrement: linha!.quantidade } },
          });
          if (baixado.count !== 1) {
            throw new LojaErro(409, `${linha!.produto.nome} não tem essa quantidade disponível.`);
          }
        }
        return tx.pedidoOperacional.create({
          data: {
            clienteId: acesso.clienteId,
            contaAzulCustomerId: contaAzulId,
            dataEntrega,
            diaSemana: dataEntrega.getDay(),
            tipoVenda: regra?.tipoVendaPadrao ?? "AVULSO",
            observacoes,
            itens: {
              create: linhas.map((linha) => ({
                produtoId: linha!.produto.id,
                produtoNome: linha!.produto.nome,
                categoria: linha!.produto.categoria,
                quantidade: linha!.quantidade.toFixed(3),
                precoUnit: linha!.preco.toFixed(2),
                precoEspecial: linha!.especial,
              })),
            },
          },
          include: { itens: true },
        });
      });

      await sincronizarEstoqueAposPedidos(prisma, [
        {
          dataEntrega: pedido.dataEntrega,
          produtoIds: pedido.itens.map(i => i.produtoId),
        },
      ]).catch(err =>
        console.warn("[portal] sync estoque semana após pedido", err),
      );

      // Conta Azul só no clique de pagar (após aprovação), nunca na criação.
      const pagaAVistaCriacao =
        pessoa || !regraComercialEhFaturada(regra);
      const mensagemAprovacao =
        modalidade === "retirada"
          ? "Pedido enviado para aprovação (retirada na fazenda). O pagamento será liberado após a fazenda aprovar."
          : taxaEntrega > 0
            ? "Pedido enviado para aprovação (entrega com taxa de R$ 20,00). O pagamento será liberado após a fazenda aprovar."
            : "Pedido enviado para aprovação. O pagamento será liberado após a fazenda aprovar.";
      const mensagemFaturado =
        modalidade === "retirada"
          ? "Pedido enviado para aprovação (retirada na fazenda)."
          : taxaEntrega > 0
            ? "Pedido enviado para aprovação (entrega com taxa de R$ 20,00)."
            : "Pedido enviado para aprovação.";
      res.status(201).json({
        id: pedido.id,
        dataEntrega: parsed.data.dataEntrega,
        total: totalReais,
        taxaEntrega,
        modalidade,
        perfil: pessoa ? "pessoa" : "empresa",
        pagaAVista: pagaAVistaCriacao,
        faturado: !pagaAVistaCriacao,
        aguardandoAprovacao: true,
        mensagem: pagaAVistaCriacao ? mensagemAprovacao : mensagemFaturado,
      });
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      // Alguns bundlers quebram instanceof entre módulos — ainda assim devolve a mensagem útil.
      if (error && typeof error === "object" && "status" in error && "message" in error) {
        const status = Number((error as { status: unknown }).status);
        const message = String((error as { message: unknown }).message ?? "");
        if (Number.isFinite(status) && status >= 400 && status < 600 && message && !/^\d+$/.test(message)) {
          falha(res, status, message);
          return;
        }
      }
      console.error("[portal] criar pedido", error);
      const detalhe = error instanceof Error ? error.message : String(error);
      if (/inadimpl|atraso|pagamento em atraso/i.test(detalhe)) {
        falha(res, 503, "Não foi possível verificar pagamentos em atraso agora. Tente de novo em instantes.");
        return;
      }
      if (/Conta Azul/i.test(detalhe)) {
        falha(
          res,
          503,
          /token|OAuth|não conectado/i.test(detalhe)
            ? "Pagamentos Conta Azul indisponíveis no momento. Fale com a fazenda ou tente de novo em instantes."
            : "Não foi possível falar com o Conta Azul agora. Tente de novo em instantes.",
        );
        return;
      }
      if (/estoque/i.test(detalhe)) {
        falha(res, 409, "Um ou mais produtos não têm essa quantidade disponível.");
        return;
      }
      if (/prisma|ECONN|timeout|ETIMEDOUT|ENOTFOUND/i.test(detalhe)) {
        falha(res, 503, "Não foi possível enviar o pedido agora. Tente de novo em instantes.");
        return;
      }
      falha(res, 503, "Não foi possível enviar o pedido agora.");
    }
  });

  app.get("/api/portal/pedidos/:id/pagamento", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver o pagamento.");
      return;
    }
    try {
      res.json(
        await lerPagamentoPedido(
          getComercialPrisma(),
          String(req.params.id),
          acesso.clienteId,
          acesso.cliente.externalId?.trim() || null,
        ),
      );
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] pagamento", error);
      falha(res, 503, "Não foi possível consultar o pagamento.");
    }
  });

  app.post("/api/portal/pedidos/:id/cancelar", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para cancelar o pedido.");
      return;
    }
    try {
      res.json(await cancelarPedidoCliente({
        prisma: getComercialPrisma(),
        pedidoId: String(req.params.id),
        clienteId: acesso.clienteId,
        contaAzulCustomerId: acesso.cliente.externalId?.trim() || null,
      }));
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] cancelar pedido", error);
      falha(res, 503, "Não foi possível cancelar o pedido agora.");
    }
  });

  app.post("/api/portal/pedidos/:id/forma-pagamento", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para alterar o pagamento.");
      return;
    }
    const parsed = z.object({ formaPagamento: z.enum(["pix", "cartao"]) }).safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Escolha Pix ou cartão.");
      return;
    }
    const contaAzulId = acesso.cliente.externalId?.trim();
    if (!contaAzulId) {
      falha(res, 400, "Esta conta ainda não pode alterar o pagamento.");
      return;
    }
    try {
      const cobranca = await alterarFormaPagamentoPedido({
        prisma: getComercialPrisma(),
        pedidoId: String(req.params.id),
        clienteId: acesso.clienteId,
        contaAzulCustomerId: contaAzulId,
        formaPagamento: parsed.data.formaPagamento,
      });
      res.json({
        ...cobranca,
        mensagem:
          parsed.data.formaPagamento === "pix"
            ? "Pagamento alterado para Pix (sem taxa de cartão)."
            : "Pagamento alterado para cartão com taxa de 5%.",
      });
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] forma pagamento", error);
      falha(res, 503, "Não foi possível alterar o pagamento agora.");
    }
  });

  app.get("/api/portal/programacao", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver a programação.");
      return;
    }
    const prisma = getComercialPrisma();
    if (!(await clienteAceitouRecorrencia(prisma, acesso.clienteId))) {
      falha(res, 403, "A programação abre depois do aceite do contrato.");
      return;
    }
    try {
      res.json(await lerProgramacao(prisma, acesso.clienteId, acesso.cliente.externalId?.trim() || null));
    } catch (error) {
      console.error("[portal] programacao", error);
      falha(res, 503, "Não foi possível carregar a programação.");
    }
  });

  app.post("/api/portal/programacao", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para programar as entregas.");
      return;
    }
    const prisma = getComercialPrisma();
    if (!(await clienteAceitouRecorrencia(prisma, acesso.clienteId))) {
      falha(res, 403, "A programação abre depois do aceite do contrato.");
      return;
    }
    const contaAzulId = acesso.cliente.externalId?.trim();
    if (!contaAzulId) {
      falha(res, 400, "Esta conta ainda não pode receber pedidos. Fale com a fazenda.");
      return;
    }
    const parsed = z
      .object({
        dias: z
          .array(
            z.object({
              diaSemana: z.number().int(),
              itens: z.array(
                z.object({
                  produtoId: z.string().min(1).max(64),
                  quantidade: z.number().positive().max(9999),
                }),
              ),
            }),
          )
          .max(5),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Confira os dias, os produtos e as quantidades.");
      return;
    }
    try {
      const atraso = await detalheInadimplenciaCliente(contaAzulId);
      if (atraso.inadimplente) {
        falha(res, 409, "Há um pagamento em atraso nesta conta. Regularize para programar as entregas.");
        return;
      }
      const salva = await salvarProgramacao(prisma, acesso.clienteId, contaAzulId, parsed.data.dias);
      res.json(salva);
    } catch (error) {
      if (error instanceof LojaErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] salvar programacao", error);
      falha(res, 503, "Não foi possível salvar a programação agora.");
    }
  });

  app.get("/api/portal/financeiro", async (req, res) => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver o financeiro.");
      return;
    }
    const contaAzulId = acesso.cliente.externalId?.trim();
    if (!contaAzulId) {
      res.json({
        titulos: [],
        totais: { recebido: 0, emAberto: 0, emAtraso: 0 },
        aviso: "Os pagamentos desta conta ainda não estão disponíveis.",
      });
      return;
    }
    try {
      const hoje = todayYmd();
      const extrato = await extratoReceberClienteCa({
        contaAzulCustomerId: contaAzulId,
        dataInicio: addCalendarDays(hoje, -180),
        dataFim: addCalendarDays(hoje, 90),
      });
      const pessoa = ehPerfilPessoa(acesso.perfil, acesso.cliente.cnpjCpf);
      // PF: só cobranças de pedidos vivos do portal (evita "a vencer" de cancelados/órfãos).
      const parcelasAtivas = pessoa
        ? await idsParcelasPortalAtivas(getComercialPrisma(), acesso.clienteId, contaAzulId)
        : null;
      const titulos = extrato.titulos
        .filter((titulo) => !/PERDIDO|CANCELADO/i.test(titulo.status))
        .filter((titulo) => {
          if (!pessoa || !parcelasAtivas) return true;
          if (titulo.valorAberto <= 0.009) return true;
          return parcelasAtivas.has(titulo.id);
        })
        .map((titulo) => ({
          id: titulo.id,
          descricao: titulo.descricao,
          vencimento: titulo.dataVencimento,
          pagamento: titulo.dataPagamento,
          status: titulo.status,
          valor: titulo.valorTotal,
          emAberto: titulo.valorAberto,
          pago: titulo.valorPago,
          referencia: titulo.referencia,
        }));
      const totais = {
        recebido: Math.round(titulos.reduce((s, t) => s + t.pago, 0) * 100) / 100,
        emAberto: Math.round(titulos.reduce((s, t) => s + t.emAberto, 0) * 100) / 100,
        emAtraso:
          Math.round(
            titulos
              .filter((t) => t.emAberto > 0.009 && t.vencimento && t.vencimento < hoje)
              .reduce((s, t) => s + t.emAberto, 0) * 100,
          ) / 100,
      };
      lembrarTitulosDoCliente(
        contaAzulId,
        titulos.map((titulo) => ({ id: titulo.id, vencimento: titulo.vencimento })),
      );
      res.json({
        totais,
        titulos,
        ...(pessoa && extrato.titulos.some((t) => t.valorAberto > 0.009 && !parcelasAtivas!.has(t.id))
          ? { aviso: "Cobranças antigas de pedidos cancelados foram ocultadas." }
          : {}),
      });
    } catch (error) {
      console.error("[portal] financeiro", error);
      falha(
        res,
        503,
        mensagemErroContaAzulFinanceiro(
          error,
          "Os pagamentos não carregaram agora. Tente de novo em instantes.",
        ),
      );
    }
  });

  const enviarDocumento = async (req: Request, res: Response, tipo: "boleto" | "nota") => {
    const acesso = await clienteDaSessao(req);
    if (!acesso) {
      falha(res, 401, "Entre para ver o financeiro.");
      return;
    }
    const contaAzulId = acesso.cliente.externalId?.trim();
    if (!contaAzulId) {
      falha(res, 404, "Os pagamentos desta conta ainda não estão disponíveis.");
      return;
    }
    try {
      const arquivo = await baixarDocumentoCliente({
        contaAzulCustomerId: contaAzulId,
        cnpj: acesso.cliente.cnpjCpf,
        parcelaId: String(req.params.id ?? ""),
        tipo,
      });
      res.setHeader("Content-Type", arquivo.contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${arquivo.nome}"`);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(arquivo.bytes);
    } catch (error) {
      if (error instanceof DocumentoErro) {
        falha(res, error.status, error.message);
        return;
      }
      console.error("[portal] documento", error);
      falha(res, 503, "Não foi possível baixar agora. Tente de novo em instantes.");
    }
  };

  app.get("/api/portal/financeiro/:id/boleto", documentoLimit, (req, res) => {
    void enviarDocumento(req, res, "boleto");
  });

  app.get("/api/portal/financeiro/:id/nota", documentoLimit, (req, res) => {
    void enviarDocumento(req, res, "nota");
  });

  app.post("/api/portal/equipe/entrar", loginLimit, async (req, res) => {
    if (!portalConfigurado()) {
      falha(res, 503, "O portal ainda não tem segredo de sessão configurado.");
      return;
    }
    const parsed = z.object({ email: emailSchema, senha: z.string().min(1).max(72) }).safeParse(req.body);
    if (!parsed.success) {
      falha(res, 401, "E-mail ou senha não conferem.");
      return;
    }
    try {
      const user = await db.getUserByEmail(parsed.data.email);
      const ok =
        user?.passwordHash &&
        podeEditarLoja(user.role) &&
        (await verifyPassword(parsed.data.senha, user.passwordHash));
      if (!ok || !user) {
        falha(res, 401, "E-mail ou senha não conferem.");
        return;
      }
      await emitirSessaoEquipe(req, res, user.id);
      res.json({ equipe: { nome: user.name?.trim() || user.email || "Equipe", email: user.email } });
    } catch (error) {
      console.error("[portal] equipe entrar", error);
      falha(res, 503, "Não foi possível entrar agora.");
    }
  });

  app.post("/api/portal/equipe/sair", async (req, res) => {
    encerrarSessao(req, res, "equipe");
    res.json({ ok: true });
  });

  app.get("/api/portal/equipe/produtos", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const produtos = await prisma.produtoComercial.findMany({
        where: { importadoOperacao: true, contaAzulProdutoId: { not: null } },
        orderBy: { nome: "asc" },
      });
      res.json({
        produtos: produtos.map((produto) => {
          const ficha = fichaDoProduto(produto.nome);
          const base = dinheiro(produto.precoBase);
          const margem = dinheiro(produto.margemSite);
          return {
            id: produto.id,
            nome: produto.nome,
            categoria: produto.categoria,
            grupo: grupoEfetivo(produto.nome, produto.grupoLoja),
            descricao: produto.descricaoLoja || ficha.descricao,
            aplicacao: produto.aplicacaoLoja || ficha.aplicacao,
            naLoja: produto.visivelPortal,
            exclusivo: produto.exclusivoPortal,
            preco: base,
            precoSite: precoAvulsoSite(base, margem),
            margemSite: margem,
            acrescimoAvulsoPct: acrescimoAvulsoPct(margem),
            imagemUrl: produto.imagemUrl || ficha.foto,
            unidade: produto.modoCompra === "KG" ? "kg" : "un",
            peso: pesoDoProduto(produto.nome, produto.modoCompra),
            estoque: estoqueNumero(produto.estoqueLoja),
          };
        }),
      });
    } catch (error) {
      console.error("[portal] equipe produtos", error);
      falha(res, 503, "Não foi possível listar os produtos.");
    }
  });

  app.post("/api/portal/equipe/produtos/liberar", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const resultado = await prisma.produtoComercial.updateMany({
        where: {
          ativo: true,
          importadoOperacao: true,
          contaAzulProdutoId: { not: null },
          precoBase: { not: null },
          ocultoListaCompra: false,
        },
        data: { visivelPortal: true },
      });
      res.json({ atualizados: resultado.count });
    } catch (error) {
      console.error("[portal] liberar produtos", error);
      falha(res, 503, "Não foi possível liberar os produtos.");
    }
  });

  app.patch("/api/portal/equipe/produtos/:id", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    if (req.body && typeof req.body === "object" && "preco" in req.body) {
      falha(res, 400, "Preço base do ERP não pode ser alterado pelo site. Use margem % do site.");
      return;
    }
    const parsed = z
      .object({
        naLoja: z.boolean().optional(),
        exclusivo: z.boolean().optional(),
        // precoBase só via Conta Azul. margemSite = acréscimo % do avulso (null = padrão da loja).
        margemSite: z.number().min(-90).max(300).nullable().optional(),
        imagemUrl: z.string().max(500).nullable().optional(),
        descricao: z.string().trim().max(400).optional(),
        aplicacao: z.string().trim().max(240).optional(),
        estoque: z.number().min(0).max(99999).nullable().optional(),
        grupo: z.string().trim().min(2).max(80).optional(),
      })
      .safeParse(req.body);
    const temCampo =
      parsed.success &&
      (parsed.data.naLoja != null ||
        parsed.data.exclusivo != null ||
        parsed.data.margemSite !== undefined ||
        parsed.data.imagemUrl !== undefined ||
        parsed.data.descricao != null ||
        parsed.data.aplicacao != null ||
        parsed.data.estoque !== undefined ||
        parsed.data.grupo != null);
    if (!parsed.success || !temCampo) {
      falha(res, 400, "Informe margem, foto, estoque, classe ou se o item fica na loja.");
      return;
    }
    if (parsed.data.imagemUrl && !imagemValida(parsed.data.imagemUrl)) {
      falha(res, 400, "A foto precisa ser um endereço https.");
      return;
    }
    const grupoNovo = parsed.data.grupo ? normalizarNomeGrupo(parsed.data.grupo) : undefined;
    if (parsed.data.grupo != null && !grupoNovo) {
      falha(res, 400, "Informe um nome de classe válido.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const atual = await prisma.produtoComercial.findUnique({ where: { id: req.params.id } });
      if (!atual || !atual.importadoOperacao || !atual.contaAzulProdutoId) {
        falha(res, 404, "Produto não encontrado na operação importada do Conta Azul.");
        return;
      }
      if (parsed.data.naLoja && !atual.ativo) {
        falha(res, 400, "Este produto está inativo na operação. Reative no sistema interno antes de colocar na loja.");
        return;
      }
      const atualizado = await prisma.produtoComercial.update({
        where: { id: atual.id },
        data: {
          ...(parsed.data.naLoja != null ? { visivelPortal: parsed.data.naLoja } : {}),
          ...(parsed.data.exclusivo != null ? { exclusivoPortal: parsed.data.exclusivo } : {}),
          ...(parsed.data.margemSite !== undefined
            ? { margemSite: parsed.data.margemSite == null ? null : parsed.data.margemSite.toFixed(2) }
            : {}),
          ...(parsed.data.imagemUrl !== undefined ? { imagemUrl: parsed.data.imagemUrl || null } : {}),
          ...(parsed.data.descricao != null ? { descricaoLoja: parsed.data.descricao } : {}),
          ...(parsed.data.aplicacao != null ? { aplicacaoLoja: parsed.data.aplicacao } : {}),
          ...(grupoNovo != null ? { grupoLoja: grupoNovo } : {}),
          ...(parsed.data.estoque !== undefined
            ? { estoqueLoja: parsed.data.estoque == null ? null : parsed.data.estoque.toFixed(3) }
            : {}),
        },
      });
      const baseResp = dinheiro(atualizado.precoBase);
      const margemResp = dinheiro(atualizado.margemSite);
      res.json({
        id: atualizado.id,
        naLoja: atualizado.visivelPortal,
        exclusivo: atualizado.exclusivoPortal,
        preco: baseResp,
        precoSite: precoAvulsoSite(baseResp, margemResp),
        margemSite: margemResp,
        acrescimoAvulsoPct: acrescimoAvulsoPct(margemResp),
        imagemUrl: atualizado.imagemUrl,
        descricao: atualizado.descricaoLoja,
        aplicacao: atualizado.aplicacaoLoja,
        estoque: estoqueNumero(atualizado.estoqueLoja),
        grupo: grupoEfetivo(atualizado.nome, atualizado.grupoLoja),
      });
    } catch (error) {
      console.error("[portal] patch produto", error);
      falha(res, 503, "Não foi possível salvar o produto.");
    }
  });

  app.post("/api/portal/equipe/grupos/renomear", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    const parsed = z
      .object({
        de: z.string().trim().min(2).max(80),
        para: z.string().trim().min(2).max(80),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Informe o nome atual e o novo nome da classe.");
      return;
    }
    const de = normalizarNomeGrupo(parsed.data.de);
    const para = normalizarNomeGrupo(parsed.data.para);
    if (!de || !para) {
      falha(res, 400, "Informe o nome atual e o novo nome da classe.");
      return;
    }
    if (de === para) {
      falha(res, 400, "O novo nome precisa ser diferente do atual.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const produtos = await prisma.produtoComercial.findMany({
        where: { importadoOperacao: true, contaAzulProdutoId: { not: null } },
        select: { id: true, nome: true, grupoLoja: true },
      });
      const ids = produtos
        .filter((produto) => grupoEfetivo(produto.nome, produto.grupoLoja) === de)
        .map((produto) => produto.id);
      if (ids.length === 0) {
        falha(res, 404, `Nenhum produto na classe “${de}”.`);
        return;
      }
      await prisma.produtoComercial.updateMany({
        where: { id: { in: ids } },
        data: { grupoLoja: para },
      });
      res.json({ atualizados: ids.length, de, para });
    } catch (error) {
      console.error("[portal] renomear grupo", error);
      falha(res, 503, "Não foi possível renomear a classe.");
    }
  });

  app.post("/api/portal/equipe/produtos/:id/foto", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    const parsed = z.object({ imagem: z.string().min(100).max(18_000_000) }).safeParse(req.body);
    if (!parsed.success) {
      falha(res, 400, "Escolha uma foto JPG, PNG ou a foto do celular.");
      return;
    }
    let conteudo: Buffer;
    try {
      conteudo = await jpegDaFotoEnviada(Buffer.from(parsed.data.imagem, "base64"));
    } catch (error) {
      falha(res, 400, error instanceof Error ? error.message : "Escolha uma foto JPG, PNG ou a foto do celular.");
      return;
    }
    if (!jpegValido(conteudo)) {
      falha(res, 400, "Escolha uma foto JPG, PNG ou a foto do celular.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const produto = await prisma.produtoComercial.findUnique({ where: { id: req.params.id } });
      if (!produto || !produto.importadoOperacao || !produto.contaAzulProdutoId) {
        falha(res, 404, "Produto não encontrado.");
        return;
      }
      const imagemUrl = `/api/portal/foto/${produto.id}?v=${Date.now()}`;
      await prisma.portalFoto.upsert({
        where: { produtoId: produto.id },
        create: { produtoId: produto.id, conteudo },
        update: { conteudo },
      });
      await prisma.produtoComercial.update({
        where: { id: produto.id },
        data: { imagemUrl },
      });
      res.json({ imagemUrl });
    } catch (error) {
      console.error("[portal] salvar foto", error);
      falha(res, 503, "Não foi possível guardar a foto.");
    }
  });

  app.get("/api/portal/equipe/cadastros", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const cadastros = await prisma.portalCadastro.findMany({
        orderBy: { criadoEm: "desc" },
        take: 40,
      });
      res.json({
        cadastros: cadastros.map((item) => ({
          id: item.id,
          nome: item.nome,
          cnpj: formatarCnpj(item.cnpj),
          email: item.email,
          cidade: item.cidade,
          estado: item.estado,
          status: item.status,
          erro: item.erro,
        })),
      });
    } catch (error) {
      console.error("[portal] cadastros", error);
      falha(res, 503, "Não foi possível listar os cadastros.");
    }
  });

  app.post("/api/portal/equipe/cadastros/:id/enviar", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    try {
      await reenviarCadastro(req.params.id);
      res.json({ ok: true });
    } catch (error) {
      console.error("[portal] reenviar cadastro", error);
      const prisma = getComercialPrisma();
      const texto = error instanceof Error ? error.message : "Falha ao enviar.";
      await prisma.portalCadastro.update({
        where: { id: req.params.id },
        data: { status: "ERRO", erro: texto.slice(0, 2000) },
      }).catch(() => undefined);
      falha(res, 503, "Não foi possível enviar este cadastro.");
    }
  });

  app.post("/api/portal/equipe/convites", async (req, res) => {
    const equipe = await equipeDaSessao(req);
    if (!equipe) {
      falha(res, 401, "Entre com o acesso da equipe.");
      return;
    }
    const parsed = z
      .object({
        email: emailSchema.optional(),
        redefinir: z.boolean().optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      falha(res, 400, "E-mail do convite inválido.");
      return;
    }
    if (parsed.data.redefinir && !parsed.data.email) {
      falha(res, 400, "Para redefinir a senha, informe o e-mail desse cliente.");
      return;
    }
    try {
      const prisma = getComercialPrisma();
      const clientes = await prisma.cliente.findMany({
        where: {
          emailPrincipal: parsed.data.email ? parsed.data.email : { not: null },
          externalId: { not: null },
        },
        include: { portalAcesso: true },
      });
      const filtrados = parsed.data.email
        ? clientes.filter((cliente) => cliente.emailPrincipal?.trim().toLowerCase() === parsed.data.email)
        : clientes;
      const expira = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      const criados: Array<{ nome: string; email: string; link: string }> = [];
      const ignorados: Array<{ nome: string; email: string | null; motivo: string }> = [];
      const vistos = new Set<string>();

      for (const cliente of filtrados) {
        const email = cliente.emailPrincipal?.trim().toLowerCase() ?? "";
        if (!email) {
          ignorados.push({ nome: cliente.nome, email: null, motivo: "Sem e-mail no Conta Azul." });
          continue;
        }
        if (vistos.has(email)) {
          ignorados.push({ nome: cliente.nome, email, motivo: "E-mail repetido em outro cadastro." });
          continue;
        }
        vistos.add(email);
        if (cliente.portalAcesso?.senhaHash && !parsed.data.redefinir) {
          ignorados.push({ nome: cliente.nome, email, motivo: "Já criou senha." });
          continue;
        }
        if (cliente.portalAcesso && cliente.portalAcesso.email !== email) {
          const dono = await prisma.portalAcesso.findUnique({ where: { email } });
          if (dono && dono.clienteId !== cliente.id) {
            ignorados.push({ nome: cliente.nome, email, motivo: "E-mail já usado por outro cliente." });
            continue;
          }
        }
        const outro = await prisma.portalAcesso.findUnique({ where: { email } });
        if (outro && outro.clienteId !== cliente.id) {
          ignorados.push({ nome: cliente.nome, email, motivo: "E-mail já usado por outro cliente." });
          continue;
        }
        const convite = novoConviteToken();
        await prisma.portalAcesso.upsert({
          where: { clienteId: cliente.id },
          create: {
            clienteId: cliente.id,
            email,
            conviteHash: convite.hash,
            conviteExpiraEm: expira,
          },
          update: {
            email,
            ativo: true,
            conviteHash: convite.hash,
            conviteExpiraEm: expira,
            ...(parsed.data.redefinir ? { senhaHash: null } : {}),
          },
        });
        criados.push({
          nome: cliente.nome,
          email,
          link: `${urlPublicaSite()}/pedidos?convite=${convite.token}`,
        });
      }
      res.json({ criados, ignorados });
    } catch (error) {
      console.error("[portal] convites", error);
      falha(res, 503, "Não foi possível gerar os convites.");
    }
  });

  app.use("/api/portal", (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError) {
      falha(res, 400, "Os dados enviados não são válidos.");
      return;
    }
    next(err);
  });
}
