/**
 * Cadastro e edição de cliente no Conta Azul pela API comercial.
 * Reusa o POST/PATCH /v1/pessoas do cadastro do site. Não altera o fluxo do site.
 */

import {
  contaAzulGet,
  contaAzulPatch,
  contaAzulPost,
  createContaAzulHttp,
} from "../comercial/integrations/conta-azul/conta-azul.client";
import { ensureValidAccessToken } from "../comercial/integrations/conta-azul/sync.service";
import { getComercialPrisma } from "../comercial/db";
import { getComercialEnv } from "../comercial/env";
import { corpoPessoa, type DadosEmpresa } from "../portal/portalLoja";
import { textoErroContaAzul } from "@shared/contaAzulErroUsuario";
import {
  ClienteContaAzulErro,
  ValidacaoClienteErro,
  camposPresentes,
  corpoCriacaoCliente,
  corpoEdicaoCliente,
  lerEntradaClienteSalvar,
  mapearClienteLido,
  tipoPessoaDoDocumento,
  validarDocumento,
  validarEntradaClienteSalvar,
  type ClienteSalvoLeitura,
  type EntradaClienteSalvar,
} from "./contaAzulClienteSalvarMap";

async function httpCa() {
  const env = getComercialEnv();
  const prisma = getComercialPrisma();
  const cred = await ensureValidAccessToken(prisma, env);
  if (!cred?.accessToken) {
    throw new ClienteContaAzulErro(503, "Conta Azul não conectado. Configure em Comercial → Configurações.");
  }
  return createContaAzulHttp(env, cred.accessToken);
}

function statusDoErroCa(erro: unknown): number {
  const msg = erro instanceof Error ? erro.message : String(erro ?? "");
  if (/\(404\)/.test(msg)) return 404;
  if (/\(429\)/.test(msg)) return 429;
  if (/\(401\)|\(403\)/.test(msg)) return 503;
  return 502;
}

function mensagemCa(erro: unknown): string {
  const bruto = erro instanceof Error ? erro.message : String(erro ?? "");
  return textoErroContaAzul(bruto)
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .slice(0, 280);
}

async function lerCliente(http: Awaited<ReturnType<typeof httpCa>>, id: string): Promise<Record<string, unknown>> {
  try {
    const raw = await contaAzulGet<unknown>(http, `/v1/pessoas/${encodeURIComponent(id)}`);
    if (!raw || typeof raw !== "object") {
      throw new ClienteContaAzulErro(404, "Cliente não encontrado no Conta Azul.");
    }
    return raw as Record<string, unknown>;
  } catch (e) {
    if (e instanceof ClienteContaAzulErro) throw e;
    if (statusDoErroCa(e) === 404) {
      throw new ClienteContaAzulErro(404, "Cliente não encontrado no Conta Azul.");
    }
    throw new ClienteContaAzulErro(statusDoErroCa(e), mensagemCa(e));
  }
}

async function criarNoContaAzul(
  http: Awaited<ReturnType<typeof httpCa>>,
  entrada: EntradaClienteSalvar,
): Promise<string> {
  const doc = validarDocumento(entrada.documento ?? "");
  if (doc.tipo === "Jurídica") {
    const dados: DadosEmpresa = {
      nome: entrada.nome!,
      nomeFantasia: entrada.nomeFantasia ?? null,
      cnpj: doc.digitos,
      email: entrada.email!,
      telefone: entrada.telefone!,
      contato: entrada.nome!,
      cep: entrada.cep!,
      logradouro: entrada.logradouro!,
      numero: entrada.numero!,
      complemento: entrada.complemento ?? null,
      bairro: entrada.bairro!,
      cidade: entrada.cidade!,
      estado: entrada.estado!,
      inscricaoEstadual: entrada.inscricaoEstadual ?? null,
    };
    try {
      const criado = await contaAzulPost<{ id?: string }>(http, "/v1/pessoas", corpoPessoa(dados, true));
      if (criado?.id) return criado.id;
    } catch (primeiro) {
      try {
        const criado = await contaAzulPost<{ id?: string }>(http, "/v1/pessoas", corpoPessoa(dados, false));
        if (criado?.id) return criado.id;
      } catch {
        throw new ClienteContaAzulErro(statusDoErroCa(primeiro), mensagemCa(primeiro));
      }
      throw new ClienteContaAzulErro(statusDoErroCa(primeiro), mensagemCa(primeiro));
    }
    throw new ClienteContaAzulErro(502, "O Conta Azul não confirmou o cadastro.");
  }

  try {
    const criado = await contaAzulPost<{ id?: string }>(http, "/v1/pessoas", corpoCriacaoCliente(entrada));
    if (!criado?.id) throw new ClienteContaAzulErro(502, "O Conta Azul não confirmou o cadastro.");
    return criado.id;
  } catch (e) {
    if (e instanceof ClienteContaAzulErro) throw e;
    throw new ClienteContaAzulErro(statusDoErroCa(e), mensagemCa(e));
  }
}

export async function salvarClienteContaAzul(bruto: unknown): Promise<
  ClienteSalvoLeitura & {
    camposAlterados: string[];
    escritaIncerta?: boolean;
    aviso?: string;
  }
> {
  const entrada = validarEntradaClienteSalvar(lerEntradaClienteSalvar(bruto));
  const http = await httpCa();
  const camposAlterados = camposPresentes(entrada);
  let id = entrada.contaAzulCustomerId ?? "";

  if (id) {
    const atual = await lerCliente(http, id);
    if (entrada.documento) {
      const tipoAtual = String(atual.tipo_pessoa ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      const tipoNovo = tipoPessoaDoDocumento(entrada.documento);
      const fisica = tipoAtual.includes("fisica");
      const juridica = tipoAtual.includes("juridica");
      if ((tipoNovo === "Física" && juridica) || (tipoNovo === "Jurídica" && fisica)) {
        throw new ValidacaoClienteErro("documento", "o tipo de pessoa do cadastro não confere com o documento");
      }
    }
    const patch = corpoEdicaoCliente(entrada, atual);
    if (Object.keys(patch).length === 0) {
      throw new ValidacaoClienteErro("entrada", "informe ao menos um campo para alterar");
    }
    try {
      await contaAzulPatch(http, `/v1/pessoas/${encodeURIComponent(id)}`, patch);
    } catch (e) {
      throw new ClienteContaAzulErro(statusDoErroCa(e), mensagemCa(e));
    }
  } else {
    id = await criarNoContaAzul(http, entrada);
  }

  try {
    const lido = mapearClienteLido(await contaAzulGet<unknown>(http, `/v1/pessoas/${encodeURIComponent(id)}`));
    if (!lido) {
      return {
        id,
        nome: null,
        documento: null,
        email: null,
        telefone: null,
        camposAlterados,
        escritaIncerta: true,
        aviso: "A gravação foi enviada, mas a leitura de volta não confirmou o cadastro. Não repetir a escrita.",
      };
    }
    return { ...lido, camposAlterados };
  } catch {
    return {
      id,
      nome: null,
      documento: null,
      email: null,
      telefone: null,
      camposAlterados,
      escritaIncerta: true,
      aviso: "A gravação foi enviada, mas a leitura de volta falhou. Não repetir a escrita.",
    };
  }
}
