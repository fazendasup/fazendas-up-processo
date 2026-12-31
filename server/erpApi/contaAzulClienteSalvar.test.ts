import { describe, expect, it } from "vitest";
import { acaoEscritaComercial } from "./comercialEscritaAcoes";
import {
  ValidacaoClienteErro,
  corpoCriacaoCliente,
  corpoEdicaoCliente,
  lerEntradaClienteSalvar,
  mapearClienteLido,
  mascararDocumento,
  sanitizarEntradaAuditoria,
  validarDocumento,
  validarEmail,
  validarEntradaClienteSalvar,
  validarTelefone,
} from "./contaAzulClienteSalvarMap";

describe("ação contaAzul.clienteSalvar", () => {
  it("entra no catálogo com confirmação obrigatória", () => {
    const acao = acaoEscritaComercial("contaAzul.clienteSalvar");
    expect(acao?.exigeConfirmacao).toBe(true);
    expect(acao?.executar).toBeTypeOf("function");
    expect(acao?.entrada).toContain("contaAzulCustomerId?");
  });
});

describe("validação de cliente", () => {
  it("aceita CPF e CNPJ válidos e recusa documento inválido", () => {
    expect(validarDocumento("529.982.247-25").tipo).toBe("Física");
    expect(validarDocumento("04.252.011/0001-10").tipo).toBe("Jurídica");
    expect(() => validarDocumento("111.111.111-11")).toThrow(ValidacaoClienteErro);
    expect(() => validarEmail("sem-arroba")).toThrow(/e-mail/);
    expect(() => validarTelefone("9999")).toThrow(/DDD/);
  });

  it("cadastro exige nome, documento, e-mail e telefone", () => {
    expect(() => validarEntradaClienteSalvar(lerEntradaClienteSalvar({ nome: "Ana" }))).toThrow(ValidacaoClienteErro);
    const fisica = validarEntradaClienteSalvar(
      lerEntradaClienteSalvar({
        nome: "Ana Silva",
        documento: "52998224725",
        email: "Ana@Exemplo.com",
        telefone: "(92) 99999-0000",
      }),
    );
    expect(fisica.email).toBe("ana@exemplo.com");
    expect(fisica.telefone).toBe("92999990000");
  });

  it("empresa nova exige endereço completo do site", () => {
    expect(() =>
      validarEntradaClienteSalvar(
        lerEntradaClienteSalvar({
          nome: "Horta LTDA",
          documento: "04252011000110",
          email: "horta@exemplo.com",
          telefone: "9233334444",
        }),
      ),
    ).toThrow(/cep|endereço/);
  });

  it("edição aceita só o campo enviado", () => {
    const entrada = validarEntradaClienteSalvar(
      lerEntradaClienteSalvar({ contaAzulCustomerId: "cli-1", telefone: "92988887777" }),
    );
    expect(entrada.telefone).toBe("92988887777");
    expect(entrada.nome).toBeUndefined();
    expect(() => validarEntradaClienteSalvar(lerEntradaClienteSalvar({ contaAzulCustomerId: "cli-1" }))).toThrow(
      /ao menos um campo/,
    );
  });
});

describe("mapeamento Conta Azul", () => {
  it("criação física usa o mesmo POST do site", () => {
    const corpo = corpoCriacaoCliente({
      nome: "Ana Silva",
      documento: "529.982.247-25",
      email: "ana@exemplo.com",
      telefone: "92999990000",
    });
    expect(corpo).toMatchObject({
      tipo_pessoa: "Física",
      cpf: "529.982.247-25",
      telefone_celular: "92999990000",
      perfis: [{ tipo_perfil: "Cliente" }],
    });
  });

  it("edição parcial não apaga campo omitido e preserva id do endereço", () => {
    const patch = corpoEdicaoCliente(
      { telefone: "92911112222", cidade: "Manaus" },
      {
        enderecos: [
          {
            id: "end-1",
            logradouro: "Rua A",
            numero: "10",
            bairro: "Centro",
            cidade: "Manaus",
            estado: "AM",
            cep: "69000000",
          },
        ],
      },
    );
    expect(patch.nome).toBeUndefined();
    expect(patch.email).toBeUndefined();
    expect(patch.telefone_celular).toBe("92911112222");
    expect(patch.enderecos).toEqual([
      expect.objectContaining({ id: "end-1", logradouro: "Rua A", cidade: "Manaus", cep: "69000-000" }),
    ]);
  });

  it("leitura de volta devolve id, nome, documento, email e telefone", () => {
    expect(
      mapearClienteLido({
        id: "cli-1",
        nome: "Ana",
        documento: "529.982.247-25",
        email: "ana@exemplo.com",
        telefone_celular: "92999990000",
      }),
    ).toEqual({
      id: "cli-1",
      nome: "Ana",
      documento: "529.982.247-25",
      email: "ana@exemplo.com",
      telefone: "92999990000",
    });
  });

  it("auditoria mascara documento e registra ator e campos", () => {
    expect(mascararDocumento("529.982.247-25")).toBe("52***25");
    expect(
      sanitizarEntradaAuditoria({
        contaAzulCustomerId: "cli-1",
        documento: "529.982.247-25",
        telefone: "92999990000",
      }),
    ).toMatchObject({
      ator: "agente",
      contaAzulCustomerId: "cli-1",
      camposAlterados: ["documento", "telefone"],
      entrada: { documento: "52***25" },
    });
  });
});
