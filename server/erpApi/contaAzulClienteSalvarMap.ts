/**
 * Validação e mapeamento do cadastro de cliente no Conta Azul.
 * Reusa as mesmas regras de documento, e-mail, telefone e endereço do site.
 */

import { validarCpf, formatarCpf } from "@shared/terceirosPagamento";
import { cnpjValido, corpoPessoa, formatarCep, formatarCnpj, type DadosEmpresa } from "../portal/portalLoja";

export class ValidacaoClienteErro extends Error {
  constructor(
    readonly campo: string,
    readonly motivo: string,
  ) {
    super(`${campo}: ${motivo}`);
  }
}

export class ClienteContaAzulErro extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type EntradaClienteSalvar = {
  contaAzulCustomerId?: string;
  nome?: string;
  documento?: string;
  email?: string;
  telefone?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  nomeFantasia?: string;
  inscricaoEstadual?: string;
};

export type ClienteSalvoLeitura = {
  id: string;
  nome: string | null;
  documento: string | null;
  email: string | null;
  telefone: string | null;
};

const CAMPOS_ENDERECO = ["cep", "logradouro", "numero", "complemento", "bairro", "cidade", "estado"] as const;
const CAMPOS_EDITAVEIS = [
  "nome",
  "documento",
  "email",
  "telefone",
  "nomeFantasia",
  "inscricaoEstadual",
  ...CAMPOS_ENDERECO,
] as const;

function texto(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t : undefined;
}

function soDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 320;
}

export function mascararDocumento(documento: string | null | undefined): string | null {
  const d = soDigitos(documento ?? "");
  if (!d) return null;
  if (d.length <= 4) return "***";
  return `${d.slice(0, 2)}***${d.slice(-2)}`;
}

export function lerEntradaClienteSalvar(bruto: unknown): EntradaClienteSalvar {
  if (bruto == null || typeof bruto !== "object" || Array.isArray(bruto)) {
    throw new ValidacaoClienteErro("entrada", "envie um objeto com os campos do cliente");
  }
  const o = bruto as Record<string, unknown>;
  const endereco = o.endereco && typeof o.endereco === "object" && !Array.isArray(o.endereco) ? (o.endereco as Record<string, unknown>) : {};
  const entrada: EntradaClienteSalvar = {};
  const id = texto(o.contaAzulCustomerId);
  if (id) entrada.contaAzulCustomerId = id;
  for (const campo of ["nome", "documento", "email", "telefone", "nomeFantasia", "inscricaoEstadual"] as const) {
    const v = texto(o[campo]);
    if (v) entrada[campo] = v;
  }
  for (const campo of CAMPOS_ENDERECO) {
    const v = texto(o[campo]) ?? texto(endereco[campo]);
    if (v) entrada[campo] = v;
  }
  return entrada;
}

export function camposPresentes(entrada: EntradaClienteSalvar): string[] {
  return CAMPOS_EDITAVEIS.filter((campo) => entrada[campo] != null);
}

export function tipoPessoaDoDocumento(documento: string): "Física" | "Jurídica" {
  const d = soDigitos(documento);
  if (d.length === 11) return "Física";
  if (d.length === 14) return "Jurídica";
  throw new ValidacaoClienteErro("documento", "informe CPF com 11 dígitos ou CNPJ com 14 dígitos");
}

export function validarDocumento(documento: string): { tipo: "Física" | "Jurídica"; digitos: string; formatado: string } {
  const tipo = tipoPessoaDoDocumento(documento);
  const digitos = soDigitos(documento);
  if (tipo === "Física") {
    if (!validarCpf(digitos)) throw new ValidacaoClienteErro("documento", "CPF inválido");
    return { tipo, digitos, formatado: formatarCpf(digitos) };
  }
  if (!cnpjValido(digitos)) throw new ValidacaoClienteErro("documento", "CNPJ inválido");
  return { tipo, digitos, formatado: formatarCnpj(digitos) };
}

export function validarEmail(email: string): string {
  const normalizado = email.trim().toLowerCase();
  if (!emailValido(normalizado)) throw new ValidacaoClienteErro("email", "informe um e-mail válido");
  return normalizado;
}

export function validarTelefone(telefone: string): string {
  const digitos = soDigitos(telefone);
  if (digitos.length < 10 || digitos.length > 13) {
    throw new ValidacaoClienteErro("telefone", "informe um telefone com DDD");
  }
  return digitos;
}

function validarEnderecoParcial(entrada: EntradaClienteSalvar, obrigatorio: boolean): void {
  const presentes = CAMPOS_ENDERECO.filter((c) => entrada[c] != null);
  if (presentes.length === 0) {
    if (obrigatorio) throw new ValidacaoClienteErro("cep", "informe o endereço completo");
    return;
  }
  if (obrigatorio || presentes.length > 0) {
    for (const campo of ["cep", "logradouro", "numero", "bairro", "cidade", "estado"] as const) {
      if (!entrada[campo]) throw new ValidacaoClienteErro(campo, "endereço incompleto");
    }
  }
  const cep = soDigitos(entrada.cep ?? "");
  if (cep.length !== 8) throw new ValidacaoClienteErro("cep", "CEP deve ter 8 dígitos");
  if ((entrada.estado ?? "").length !== 2) throw new ValidacaoClienteErro("estado", "UF deve ter 2 letras");
}

export function validarEntradaClienteSalvar(entrada: EntradaClienteSalvar): EntradaClienteSalvar {
  const edicao = Boolean(entrada.contaAzulCustomerId);
  if (!edicao) {
    if (!entrada.nome) throw new ValidacaoClienteErro("nome", "informe o nome");
    if (entrada.nome.length < 3) throw new ValidacaoClienteErro("nome", "informe o nome completo");
    if (!entrada.documento) throw new ValidacaoClienteErro("documento", "informe CPF ou CNPJ");
    if (!entrada.email) throw new ValidacaoClienteErro("email", "informe o e-mail");
    if (!entrada.telefone) throw new ValidacaoClienteErro("telefone", "informe o telefone");
  } else if (camposPresentes(entrada).length === 0) {
    throw new ValidacaoClienteErro("entrada", "informe ao menos um campo para alterar");
  }

  const saida: EntradaClienteSalvar = { ...entrada };
  if (entrada.nome) {
    if (entrada.nome.trim().length < 3) throw new ValidacaoClienteErro("nome", "informe o nome completo");
    saida.nome = entrada.nome.trim();
  }
  if (entrada.documento) {
    const doc = validarDocumento(entrada.documento);
    saida.documento = doc.formatado;
  }
  if (entrada.email) saida.email = validarEmail(entrada.email);
  if (entrada.telefone) saida.telefone = validarTelefone(entrada.telefone);

  const juridica =
    (entrada.documento ? tipoPessoaDoDocumento(entrada.documento) === "Jurídica" : false) ||
    (!edicao && entrada.documento != null && soDigitos(entrada.documento).length === 14);
  validarEnderecoParcial(saida, !edicao && juridica);
  if (saida.cep) saida.cep = soDigitos(saida.cep);
  if (saida.estado) saida.estado = saida.estado.toUpperCase();
  return saida;
}

export function corpoCriacaoCliente(entrada: EntradaClienteSalvar): Record<string, unknown> {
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
    return corpoPessoa(dados, true);
  }
  const corpo: Record<string, unknown> = {
    nome: entrada.nome,
    tipo_pessoa: "Física",
    cpf: doc.formatado,
    email: entrada.email,
    telefone_celular: entrada.telefone,
    ativo: true,
    perfis: [{ tipo_perfil: "Cliente" }],
  };
  if (entrada.cep) {
    corpo.enderecos = [
      {
        logradouro: entrada.logradouro,
        numero: entrada.numero,
        complemento: entrada.complemento?.trim() || "Sem complemento",
        bairro: entrada.bairro,
        cidade: entrada.cidade,
        estado: entrada.estado,
        cep: formatarCep(entrada.cep),
        pais: "Brasil",
      },
    ];
  }
  return corpo;
}

export function corpoEdicaoCliente(
  entrada: EntradaClienteSalvar,
  atual: Record<string, unknown>,
): Record<string, unknown> {
  const corpo: Record<string, unknown> = {};
  if (entrada.nome) corpo.nome = entrada.nome;
  if (entrada.nomeFantasia) corpo.nome_fantasia = entrada.nomeFantasia;
  if (entrada.email) corpo.email = entrada.email;
  if (entrada.telefone) {
    corpo.telefone_celular = entrada.telefone;
    corpo.telefone_comercial = entrada.telefone;
  }
  if (entrada.documento) {
    const doc = validarDocumento(entrada.documento);
    if (doc.tipo === "Física") corpo.cpf = doc.formatado;
    else corpo.cnpj = doc.formatado;
  }
  const temEndereco = CAMPOS_ENDERECO.some((c) => entrada[c] != null);
  if (temEndereco) {
    const atuais = Array.isArray(atual.enderecos) ? atual.enderecos : [];
    const primeiro = atuais[0] && typeof atuais[0] === "object" ? (atuais[0] as Record<string, unknown>) : {};
    corpo.enderecos = [
      {
        ...(typeof primeiro.id === "string" && primeiro.id ? { id: primeiro.id } : {}),
        logradouro: entrada.logradouro ?? primeiro.logradouro,
        numero: entrada.numero ?? primeiro.numero,
        complemento: entrada.complemento ?? primeiro.complemento ?? "Sem complemento",
        bairro: entrada.bairro ?? primeiro.bairro,
        cidade: entrada.cidade ?? primeiro.cidade,
        estado: entrada.estado ?? primeiro.estado,
        cep: formatarCep(soDigitos(String(entrada.cep ?? primeiro.cep ?? ""))),
        pais: "Brasil",
      },
    ];
  }
  if (entrada.inscricaoEstadual) {
    const atuais = Array.isArray(atual.inscricoes) ? atual.inscricoes : [];
    const primeira = atuais[0] && typeof atuais[0] === "object" ? (atuais[0] as Record<string, unknown>) : {};
    corpo.inscricoes = [
      {
        ...(typeof primeira.id === "string" && primeira.id ? { id: primeira.id } : {}),
        indicador_inscricao_estadual: "CONTRIBUINTE",
        inscricao_estadual: entrada.inscricaoEstadual,
      },
    ];
  }
  return corpo;
}

export function mapearClienteLido(raw: unknown): ClienteSalvoLeitura | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!id) return null;
  const telefone =
    (typeof o.telefone_celular === "string" && o.telefone_celular.trim()) ||
    (typeof o.telefone_comercial === "string" && o.telefone_comercial.trim()) ||
    (typeof o.telefone === "string" && o.telefone.trim()) ||
    null;
  return {
    id,
    nome: typeof o.nome === "string" ? o.nome : null,
    documento: typeof o.documento === "string" ? o.documento : typeof o.cpf === "string" ? o.cpf : typeof o.cnpj === "string" ? o.cnpj : null,
    email: typeof o.email === "string" ? o.email : null,
    telefone,
  };
}

export function sanitizarEntradaAuditoria(entrada: unknown): unknown {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
    return { ator: "agente", entrada: entrada ?? null };
  }
  const o = { ...(entrada as Record<string, unknown>) };
  if (typeof o.documento === "string") o.documento = mascararDocumento(o.documento);
  let camposAlterados: string[] = [];
  let contaAzulCustomerId: string | null = typeof o.contaAzulCustomerId === "string" ? o.contaAzulCustomerId : null;
  try {
    const lida = lerEntradaClienteSalvar(entrada);
    camposAlterados = camposPresentes(lida);
    contaAzulCustomerId = lida.contaAzulCustomerId ?? null;
  } catch {
    camposAlterados = [];
  }
  return {
    ator: "agente",
    contaAzulCustomerId,
    camposAlterados,
    entrada: o,
  };
}
