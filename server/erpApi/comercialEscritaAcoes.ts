/**
 * Catálogo da API de edição comercial: cada ação chama o mesmo procedimento tRPC
 * da página Pedidos (e abas). A mesma ERP_API_KEY da API comercial abre estas rotas.
 */

import {
  COMERCIAL_PEDIDOS_PROCEDURE_LABEL,
  type ComercialPedidosAssistantProcedure,
} from "../comercial/assistant-pedidos-allowlist";
import { salvarClienteContaAzul } from "./contaAzulClienteSalvar";

export type AcaoComercial = {
  id: string;
  pagina: string;
  descricao: string;
  procedimento: string;
  tipo: "query" | "mutation";
  entrada: string[];
  /** Cancelar, excluir, fechar semana ou lançar no Conta Azul. */
  exigeConfirmacao?: boolean;
  /** Quando presente, a ação não passa por tRPC. */
  executar?: (entrada: unknown) => Promise<unknown>;
};

const acao = (
  id: string,
  pagina: string,
  descricao: string,
  procedimento: string,
  tipo: "query" | "mutation",
  entrada: string[] = [],
  exigeConfirmacao = false,
): AcaoComercial => ({ id, pagina, descricao, procedimento, tipo, entrada, exigeConfirmacao });

const proc = (nome: ComercialPedidosAssistantProcedure) => `comercial.pedidos.${nome}`;
const label = (nome: ComercialPedidosAssistantProcedure) => COMERCIAL_PEDIDOS_PROCEDURE_LABEL[nome];

export const ACOES_ESCRITA_COMERCIAL: AcaoComercial[] = [
  acao(
    "pedidos.salvar",
    "Pedidos · Agenda",
    label("salvarPedido") + ". Sem id, lança pedido novo.",
    proc("salvarPedido"),
    "mutation",
    [
      "contaAzulCustomerId",
      "dataEntrega",
      "tipoVenda",
      "itens[{produtoId, quantidade, observacoes?}]",
      "id?",
      "observacoes?",
      "canalPreco=SISTEMA|SITE",
      "freteCortesia?",
      "avarias[{produtoId, quantidade, observacoes?}]",
    ],
  ),
  acao("pedidos.alterarData", "Pedidos · Agenda", label("alterarDataPedido"), proc("alterarDataPedido"), "mutation", [
    "pedidoId",
    "dataEntrega",
    "moverClienteDia?",
  ]),
  acao("pedidos.copiarParaDia", "Pedidos · Agenda", label("copiarPedidoParaDia"), proc("copiarPedidoParaDia"), "mutation", [
    "pedidoId",
    "dataEntrega",
  ]),
  acao("pedidos.copiarSemanaAnterior", "Pedidos · Agenda", label("copiarSemanaAnterior"), proc("copiarSemanaAnterior"), "mutation", [
    "dia",
  ]),
  acao(
    "pedidos.cancelar",
    "Pedidos · Agenda",
    label("cancelarPedido"),
    proc("cancelarPedido"),
    "mutation",
    ["pedidoId"],
    true,
  ),
  acao(
    "pedidos.reativar",
    "Pedidos · Agenda",
    label("reativarPedidosCancelados"),
    proc("reativarPedidosCancelados"),
    "mutation",
    ["pedidoIds"],
  ),
  acao(
    "pedidos.statusClienteDia",
    "Pedidos · Operacional",
    label("atualizarStatusClienteDia"),
    proc("atualizarStatusClienteDia"),
    "mutation",
    ["contaAzulCustomerId", "dia", "status=PENDENTE|PRONTO|ENTREGUE|CANCELADO", "statusAtual?"],
  ),
  acao(
    "pedidos.prioridadeClienteDia",
    "Pedidos · Operacional",
    label("atualizarPrioridadeClienteDia"),
    proc("atualizarPrioridadeClienteDia"),
    "mutation",
    ["contaAzulCustomerId", "dia", "prioridadeEntrega"],
  ),
  acao("pedidos.itemPronto", "Pedidos · Operacional", label("atualizarItemPronto"), proc("atualizarItemPronto"), "mutation", [
    "itemId",
    "pronto",
  ]),
  acao(
    "pedidos.quantidadePronta",
    "Pedidos · Operacional",
    label("definirQuantidadeProntaVariedade"),
    proc("definirQuantidadeProntaVariedade"),
    "mutation",
    ["itemIds", "quantidade"],
  ),
  acao("pedidos.aprovarSite", "Pedidos · Site", "Aprova pedido do site e lança na operação.", "comercial.pedidos.aprovarPedidoSite", "mutation", [
    "pedidoId",
  ]),
  acao(
    "pedidos.rejeitarSite",
    "Pedidos · Site",
    "Rejeita pedido do site.",
    "comercial.pedidos.rejeitarPedidoSite",
    "mutation",
    ["pedidoId", "motivo?"],
    true,
  ),
  acao("pedidos.salvarRegra", "Pedidos · Regras", label("salvarRegraCliente"), proc("salvarRegraCliente"), "mutation", [
    "contaAzulCustomerId",
    "diasEntrega?",
    "periodoEntrega?",
    "tipoVendaPadrao?",
    "precosEspeciais?",
    "acumulaPedidos?",
  ]),
  acao("pedidos.salvarPadrao", "Pedidos · Regras", label("salvarPadraoPedido"), proc("salvarPadraoPedido"), "mutation", [
    "contaAzulCustomerId",
    "padraoPedido[{diaSemana, itens}]",
  ]),
  acao(
    "pedidos.importarPadrao",
    "Pedidos · Regras",
    label("importarPadraoDaEmissao"),
    proc("importarPadraoDaEmissao"),
    "mutation",
    ["contaAzulCustomerId", "dia?"],
  ),
  acao("pedidos.salvarProduto", "Pedidos · Produtos", label("salvarProduto"), proc("salvarProduto"), "mutation", [
    "id",
    "nome",
    "ativo?",
    "modoCompra?",
    "categoria?",
  ]),
  acao(
    "pedidos.atualizarCadastroProduto",
    "Pedidos · Produtos",
    "Atualiza categoria, modo de compra, fator e mix do produto.",
    "comercial.pedidos.atualizarCadastroProduto",
    "mutation",
    ["id", "categoria?", "modoCompra?", "fatorCompraUnidade?", "rendimentoPorKg?", "mixAtivo?"],
  ),
  acao(
    "pedidos.excluirProduto",
    "Pedidos · Produtos",
    label("excluirProduto"),
    proc("excluirProduto"),
    "mutation",
    ["id"],
    true,
  ),
  acao(
    "pedidos.salvarEstoqueSemanal",
    "Pedidos · Estoque da semana",
    "Grava quantidade liberada da semana (portal/site).",
    "comercial.pedidos.salvarEstoqueSemanal",
    "mutation",
    ["dia", "itens[{produtoId, quantidade}]"],
  ),
  acao("pedidos.atualizarCompra", "Pedidos · Compras", label("atualizarCompraProduto"), proc("atualizarCompraProduto"), "mutation", [
    "produtoId",
    "modoCompra?",
  ]),
  acao("pedidos.salvarMix", "Pedidos · Estoque vivo", "Salva mix do estoque vivo.", "comercial.pedidos.salvarMixEstoqueVivo", "mutation", [
    "nome",
    "componentes[{produtoId, quantidade}]",
    "id?",
    "produtoReferenciaId?",
    "perdaPercentual?",
    "ativo?",
  ]),
  acao(
    "pedidos.excluirMix",
    "Pedidos · Estoque vivo",
    "Exclui mix do estoque vivo.",
    "comercial.pedidos.excluirMixEstoqueVivo",
    "mutation",
    ["id"],
    true,
  ),
  acao(
    "pedidos.salvarConfigMix",
    "Pedidos · Estoque vivo",
    label("salvarConfigMixFolhaLeve"),
    proc("salvarConfigMixFolhaLeve"),
    "mutation",
    ["referenciaProduto", "variedades"],
  ),
  acao("pedidos.fecharSemana", "Pedidos · Semana", label("fecharSemana"), proc("fecharSemana"), "mutation", ["dia", "ignorarConciliacao?"], true),
  acao("pedidos.reabrirSemana", "Pedidos · Semana", label("reabrirSemana"), proc("reabrirSemana"), "mutation", ["dia"], true),
  acao(
    "pedidos.sincronizarCatalogo",
    "Pedidos · Conta Azul",
    label("sincronizarCatalogoContaAzul"),
    proc("sincronizarCatalogoContaAzul"),
    "mutation",
  ),
  acao(
    "pedidos.importarProdutos",
    "Pedidos · Conta Azul",
    label("importarProdutosContaAzul"),
    proc("importarProdutosContaAzul"),
    "mutation",
    ["produtoIds"],
  ),
  acao(
    "pedidos.repararProdutosInativos",
    "Pedidos · Conta Azul",
    label("repararProdutosInativosContaAzul"),
    proc("repararProdutosInativosContaAzul"),
    "mutation",
    ["sincronizarAntes?"],
  ),
  acao(
    "pedidos.validarEnvioContaAzul",
    "Pedidos · Conta Azul",
    "Pré-checagem antes de lançar o pedido no Conta Azul.",
    "comercial.pedidos.validarEnvioContaAzul",
    "query",
    ["pedidoOperacionalId"],
  ),
  acao(
    "pedidos.enviarContaAzul",
    "Pedidos · Conta Azul",
    label("enviarOperacionalContaAzul") + ". Sem acúmulo cria venda; com acúmulo cria orçamento.",
    proc("enviarOperacionalContaAzul"),
    "mutation",
    ["pedidoOperacionalId", "forcarModo=ORCAMENTO|VENDA"],
    true,
  ),
  acao(
    "pedidos.liberarReenvioContaAzul",
    "Pedidos · Conta Azul",
    label("liberarReenvioVendaContaAzul"),
    proc("liberarReenvioVendaContaAzul"),
    "mutation",
    ["pedidoOperacionalId"],
    true,
  ),
  acao(
    "pedidos.previewAcumuloContaAzul",
    "Pedidos · Conta Azul",
    "Prévia do período de acúmulo antes de fechar e lançar a venda.",
    "comercial.pedidos.previewPeriodoAcumuloContaAzul",
    "query",
    ["contaAzulCustomerId", "dataReferencia", "pedidoOperacionalIds?"],
  ),
  acao(
    "pedidos.fecharAcumuloContaAzul",
    "Pedidos · Conta Azul",
    label("fecharPeriodoAcumuloContaAzul"),
    proc("fecharPeriodoAcumuloContaAzul"),
    "mutation",
    ["contaAzulCustomerId", "dataReferencia", "pedidoOperacionalIds?"],
    true,
  ),
  acao(
    "pedidos.conciliacaoVincular",
    "Pedidos · Conciliação",
    label("conciliacaoConfirmarVinculo"),
    proc("conciliacaoConfirmarVinculo"),
    "mutation",
    ["pedidoOperacionalId", "pedidoContaAzulId", "observacoes?"],
  ),
  acao(
    "pedidos.conciliacaoVincularMultiplo",
    "Pedidos · Conciliação",
    label("conciliacaoConfirmarVinculoMultiplo"),
    proc("conciliacaoConfirmarVinculoMultiplo"),
    "mutation",
    ["pedidoOperacionalIds", "pedidoContaAzulId", "observacoes?"],
  ),
  acao(
    "pedidos.conciliacaoVendaErrada",
    "Pedidos · Conciliação",
    label("conciliacaoMarcarVendaErrada"),
    proc("conciliacaoMarcarVendaErrada"),
    "mutation",
    ["pedidoContaAzulId", "pedidoOperacionalId?", "observacoes?"],
    true,
  ),
  acao(
    "pedidos.conciliacaoIgnorarVenda",
    "Pedidos · Conciliação",
    label("conciliacaoIgnorarVenda"),
    proc("conciliacaoIgnorarVenda"),
    "mutation",
    ["pedidoContaAzulId", "observacoes?"],
  ),
  acao(
    "pedidos.conciliacaoManterOperacional",
    "Pedidos · Conciliação",
    label("conciliacaoManterOperacional"),
    proc("conciliacaoManterOperacional"),
    "mutation",
    ["pedidoOperacionalId"],
  ),
  acao(
    "pedidos.conciliacaoCriarOperacional",
    "Pedidos · Conciliação",
    label("conciliacaoCriarOperacionalDeVenda"),
    proc("conciliacaoCriarOperacionalDeVenda"),
    "mutation",
    ["pedidoContaAzulId", "tipoVenda", "observacoes?"],
  ),
  acao(
    "pedidos.conciliacaoDesvincular",
    "Pedidos · Conciliação",
    label("conciliacaoDesvincular"),
    proc("conciliacaoDesvincular"),
    "mutation",
    ["pedidoOperacionalId"],
    true,
  ),
  acao(
    "pedidos.conciliacaoCorrigir",
    "Pedidos · Conciliação",
    label("conciliacaoAplicarCorrecao"),
    proc("conciliacaoAplicarCorrecao"),
    "mutation",
    ["pedidoOperacionalId", "pedidoContaAzulId", "campos?", "observacoes?"],
  ),
  acao(
    "pedidos.conciliacaoCorrigirAgregada",
    "Pedidos · Conciliação",
    label("conciliacaoAplicarCorrecaoAgregada"),
    proc("conciliacaoAplicarCorrecaoAgregada"),
    "mutation",
    ["pedidoOperacionalIds", "pedidoContaAzulId", "campos?", "observacoes?"],
  ),
  acao(
    "pedidos.ignorarAlteracaoAposEnvio",
    "Pedidos · Conciliação",
    "Ignora alteração operacional depois do envio ao Conta Azul.",
    "comercial.pedidos.ignorarAlteracaoAposEnvio",
    "mutation",
    ["pedidoOperacionalId"],
  ),
  acao(
    "pedidos.conciliacaoAutomatica",
    "Pedidos · Conciliação",
    "Roda a conciliação automática da semana.",
    "comercial.pedidos.executarConciliacaoAutomatica",
    "mutation",
    ["enviar?"],
    true,
  ),
  {
    id: "contaAzul.clienteSalvar",
    pagina: "Conta Azul",
    descricao:
      "Cadastra ou edita cliente no Conta Azul pelo mesmo POST/PATCH /v1/pessoas do site. Sem contaAzulCustomerId, cria. Na edição, campo omitido permanece.",
    procedimento: "conta-azul.pessoas.salvar",
    tipo: "mutation",
    entrada: [
      "contaAzulCustomerId?",
      "nome",
      "documento",
      "email",
      "telefone",
      "cep?",
      "logradouro?",
      "numero?",
      "complemento?",
      "bairro?",
      "cidade?",
      "estado?",
      "nomeFantasia?",
      "inscricaoEstadual?",
    ],
    exigeConfirmacao: true,
    executar: (entrada) => salvarClienteContaAzul(entrada),
  },
];

const DATA_ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const CAMPOS_DATA_PEDIDO = /^(dia|dataEntrega)$/i;

/** Converte dia/dataEntrega; mantém dataReferencia como AAAA-MM-DD. */
export function reviverDatasPedido(valor: unknown, chave = ""): unknown {
  if (typeof valor === "string" && CAMPOS_DATA_PEDIDO.test(chave) && DATA_ISO.test(valor)) {
    const data = valor.length === 10 ? new Date(`${valor}T12:00:00-04:00`) : new Date(valor);
    return Number.isNaN(data.getTime()) ? valor : data;
  }
  if (Array.isArray(valor)) return valor.map((item) => reviverDatasPedido(item, chave));
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, reviverDatasPedido(v, k)]));
  }
  return valor;
}

export function acaoEscritaComercial(id: string): AcaoComercial | undefined {
  return ACOES_ESCRITA_COMERCIAL.find((a) => a.id === id);
}

export class ConfirmacaoObrigatoria extends Error {}

export function exigirConfirmacaoComercial(
  item: AcaoComercial,
  corpo: { confirmar?: unknown },
): void {
  if (!item.exigeConfirmacao) return;
  if (corpo.confirmar !== true) {
    throw new ConfirmacaoObrigatoria("Esta ação exige confirmar: true.");
  }
}
