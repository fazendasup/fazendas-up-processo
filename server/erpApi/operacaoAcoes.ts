/**
 * Catálogo da API de operação: cada ação chama o mesmo procedimento tRPC da tela.
 * Leitura e edição ficam restritas a esta lista. Exclusões e limpezas pedem confirmação.
 */

export type AcaoOperacao = {
  id: string;
  pagina: string;
  descricao: string;
  procedimento: string;
  tipo: "query" | "mutation";
  /** Campos de entrada esperados pelo procedimento, para o agente montar o pedido. */
  entrada: string[];
  /** Exclusão, reset ou limpeza em lote. */
  destrutiva?: boolean;
};

const acao = (
  id: string,
  pagina: string,
  descricao: string,
  procedimento: string,
  tipo: "query" | "mutation",
  entrada: string[] = [],
  destrutiva = false,
): AcaoOperacao => ({ id, pagina, descricao, procedimento, tipo, entrada, destrutiva });

export const ACOES_OPERACAO: AcaoOperacao[] = [
  // Dashboard e agenda
  acao("dashboard.fazenda", "Dashboard", "Torres, andares, caixas, ciclos, manutenções e medições do projeto.", "fazenda.loadAll", "query"),
  acao("dashboard.resumo", "Dashboard", "Indicadores leves do projeto, sem furos nem histórico completo.", "fazenda.resumo", "query"),
  acao("dashboard.qualidade", "Dashboard", "Pendências de cadastro, sem corrigir dados.", "fazenda.qualidade", "query"),
  acao("dashboard.hoje", "Hoje", "Exceções do dia sem furos e sem histórico completo.", "fazenda.hoje", "query"),
  acao("dashboard.tarefas", "Dashboard", "Tarefas da agenda.", "tarefas.list", "query"),
  acao("dashboard.planos", "Dashboard", "Planos de plantio.", "planosPlantio.list", "query"),
  acao("tarefas.criar", "Dashboard", "Cria tarefa.", "tarefas.create", "mutation", ["titulo", "dataVencimento", "descricao?", "tipo?", "prioridade?", "torreId?", "andarNumero?", "caixaAguaId?", "cicloId?", "atribuidoParaId?", "atribuidoParaNome?"]),
  acao("tarefas.atualizar", "Dashboard", "Atualiza tarefa.", "tarefas.update", "mutation", ["id", "titulo?", "descricao?", "tipo?", "prioridade?", "dataVencimento?", "status?", "atribuidoParaId?", "atribuidoParaNome?"]),
  acao("tarefas.concluir", "Dashboard", "Conclui tarefa.", "tarefas.concluir", "mutation", ["id", "observacoes?"]),
  acao("tarefas.confirmar", "Dashboard", "Check-in rápido. Sem force, ciclo duplicado no dia volta blocked.", "tarefas.quickConfirm", "mutation", ["tarefaId", "observacoes?", "force?"]),
  acao("tarefas.adiar", "Dashboard", "Adia tarefa em horas.", "tarefas.adiar", "mutation", ["tarefaId", "horas"]),
  acao("tarefas.gerarAutomaticas", "Dashboard", "Regenera tarefas automáticas do dia.", "tarefas.gerarAutomaticas", "mutation", ["timeZone?"]),
  acao("tarefas.excluir", "Dashboard", "Exclui tarefa.", "tarefas.delete", "mutation", ["id"], true),

  // Ciclos
  acao("ciclos.listar", "Ciclos", "Ciclos de aplicação.", "ciclos.list", "query"),
  acao("ciclos.criar", "Ciclos", "Cria ciclo.", "ciclos.create", "mutation", ["nome", "frequencia", "produto", "tipo", "fasesAplicaveis", "diasSemana?", "intervaloDias?", "dosagem?", "alvo?", "caixaIds?", "ativo?", "dataInicio?"]),
  acao("ciclos.atualizar", "Ciclos", "Atualiza ciclo.", "ciclos.update", "mutation", ["id", "nome?", "frequencia?", "produto?", "tipo?", "fasesAplicaveis?", "diasSemana?", "intervaloDias?", "dosagem?", "alvo?", "caixaIds?", "ativo?", "dataInicio?", "ultimaExecucao?"]),
  acao("ciclos.marcarExecutado", "Ciclos", "Marca aplicação foliar como executada.", "ciclos.marcarExecutado", "mutation", ["id", "ultimaExecucao"]),
  acao("ciclos.aplicarNaCaixa", "Ciclos", "Registra aplicação do ciclo numa caixa.", "ciclos.aplicarNaCaixa", "mutation", ["cicloId", "caixaAguaId", "dataHora?"]),
  acao("ciclos.excluir", "Ciclos", "Exclui ciclo.", "ciclos.delete", "mutation", ["id"], true),
  acao("cicloRecorrente.painel", "Ciclos", "Painel do ciclo recorrente de 14 dias.", "cicloRecorrente.painel", "query"),
  acao("cicloRecorrente.registrarCorrecaoPh", "Ciclos", "Registra dose de hidróxido na correção de pH.", "cicloRecorrente.registrarCorrecaoPh", "mutation", ["protocoloId", "phAntes?", "dose?", "observacoes?"]),
  acao("cicloRecorrente.confirmarPh", "Ciclos", "Confirma pH estável depois da espera.", "cicloRecorrente.confirmarPhEstavel", "mutation", ["protocoloId", "eventoId", "phFinal"]),
  acao("cicloRecorrente.registrarAplicacao", "Ciclos", "Registra produto do ciclo recorrente.", "cicloRecorrente.registrarAplicacao", "mutation", ["protocoloId", "produto", "observacoes?"]),
  acao("cicloRecorrente.religarUv", "Ciclos", "Confirma UV religado.", "cicloRecorrente.religarUv", "mutation", ["protocoloId"]),
  acao("cicloRecorrente.redefinirAncora", "Ciclos", "Redefine o dia 0 do ciclo.", "cicloRecorrente.redefinirAncora", "mutation", ["protocoloId", "ancoraData", "motivo?"]),
  acao("cicloRecorrente.atualizarVolume", "Ciclos", "Atualiza volume usado nas doses.", "cicloRecorrente.atualizarVolume", "mutation", ["protocoloId", "volumeLitros"]),
  acao("caixas.listar", "Ciclos", "Caixas d'água.", "caixasAgua.list", "query"),
  acao("caixas.circuito", "Ciclos", "Liga ou isola caixa satélite.", "caixasAgua.setCircuito", "mutation", ["caixaAguaId", "circuito"]),
  acao("medicoes.listar", "Ciclos", "Medições de uma caixa.", "medicoesCaixa.listByCaixa", "query", ["caixaAguaId"]),
  acao("medicoes.criar", "Ciclos", "Registra EC, pH e temperatura.", "medicoesCaixa.create", "mutation", ["caixaAguaId", "ec", "ph", "temperaturaAgua", "dataHora"]),
  acao("medicoes.atualizar", "Ciclos", "Corrige uma medição.", "medicoesCaixa.update", "mutation", ["id", "ec", "ph", "temperaturaAgua", "dataHora?", "motivo?"]),
  acao("medicoes.excluir", "Ciclos", "Exclui medição.", "medicoesCaixa.delete", "mutation", ["id", "motivo?"], true),
  acao("aplicacoesCaixa.listar", "Ciclos", "Aplicações de uma caixa.", "aplicacoesCaixa.listByCaixa", "query", ["caixaAguaId"]),
  acao("aplicacoesCaixa.criar", "Ciclos", "Registra aplicação avulsa na caixa.", "aplicacoesCaixa.create", "mutation", ["caixaAguaId", "tipo", "produto", "quantidade", "dataHora"]),
  acao("aplicacoesCaixa.excluir", "Ciclos", "Exclui aplicação da caixa.", "aplicacoesCaixa.delete", "mutation", ["id"], true),

  // Testes
  acao("testes.listar", "Testes", "Lista testes.", "testes.list", "query"),
  acao("testes.obter", "Testes", "Detalhe do teste.", "testes.bySlug", "query", ["slug"]),
  acao("testes.atualizar", "Testes", "Atualiza cabeçalho do teste.", "testes.update", "mutation", ["id", "titulo?", "status?", "protocoloResumo?", "doseAlvoMlPorL?", "intervaloLembreteDias?", "notas?"]),
  acao("testes.atualizarParcela", "Testes", "Atualiza parcela.", "testes.updateParcela", "mutation", ["id", "variedadeNome?", "ativo?", "diasEscuro?", "diasFotoperiodo?", "horasLuz?", "diasMudas?", "diasVegetativa?", "diasMaturacao?", "biomassaEsperadaGramas?", "biomassaObservadaGramas?", "dataInicio?", "dataColheita?", "observacoes?"]),
  acao("testes.adicionarParcela", "Testes", "Adiciona parcela.", "testes.addParcela", "mutation", ["testeId", "cultura", "variedadeNome", "ativo?", "diasEscuro?", "diasFotoperiodo?", "horasLuz?", "diasMudas?", "diasVegetativa?", "diasMaturacao?", "biomassaEsperadaGramas?"]),
  acao("testes.excluirParcela", "Testes", "Exclui parcela.", "testes.deleteParcela", "mutation", ["id"], true),
  acao("testes.registrarDosagem", "Testes", "Registra dosagem.", "testes.registrarDosagem", "mutation", ["testeId", "cultura", "tipoAplicacao", "doseMlPorL", "volumeTanqueLitros", "dataAplicacao", "fase?", "observacoes?"]),
  acao("testes.excluirDosagem", "Testes", "Exclui dosagem.", "testes.deleteDosagem", "mutation", ["id"], true),

  // Correção EC/pH
  acao("correcao.faixas", "Correção EC/pH", "Faixas de EC e pH por fase.", "fasesConfig.list", "query"),
  acao("correcao.salvarFaixa", "Correção EC/pH", "Grava faixa de uma fase.", "fasesConfig.upsert", "mutation", ["fase", "label", "ecMin", "ecMax", "phMin", "phMax", "cor", "corLight", "icon"]),

  // Plantio e cultivo das torres (Dashboard e Plantio)
  acao("plantio.receitas", "Plantio", "Receitas de plantio.", "receitas.list", "query"),
  acao("plantio.variedades", "Plantio", "Variedades.", "variedades.list", "query"),
  acao("plantio.criar", "Plantio", "Cria plano, com recorrência opcional.", "planosPlantio.create", "mutation", ["receitaId", "receitaNome", "variedadeId", "variedadeNome", "quantidadePlantas", "dataInicioGerminacao", "dataTransplantioMudas", "dataTransplantioVeg", "dataTransplantioMat", "dataColheitaPrevista", "torreDestinoId?", "andarDestinoId?", "observacoes?", "recorrencia?", "intervaloDiasPersonalizado?", "repeticoes?"]),
  acao("plantio.atualizar", "Plantio", "Atualiza plano.", "planosPlantio.update", "mutation", ["id", "quantidadePlantas?", "datas?", "torreDestinoId?", "andarDestinoId?", "status?", "observacoes?", "germinadas?", "naoGerminadas?", "transplantadasGerminacao?", "germinacaoFase?"]),
  acao("plantio.avancar", "Plantio", "Avança status do plano.", "planosPlantio.avancarStatus", "mutation", ["id", "novoStatus"]),
  acao("plantio.contarGerminacao", "Plantio", "Registra contagem de germinação.", "planosPlantio.registrarContagemGerminacao", "mutation", ["id", "germinadas", "naoGerminadas"]),
  acao("plantio.germinacaoPronta", "Plantio", "Marca germinação pronta para mudas.", "planosPlantio.marcarGerminacaoPronta", "mutation", ["id"]),
  acao("plantio.deslocarVariedade", "Plantio", "Desloca datas dos planos ativos da variedade.", "planosPlantio.deslocarDatasPorVariedade", "mutation", ["variedadeId", "dias"]),
  acao("plantio.excluir", "Plantio", "Exclui um plano.", "planosPlantio.delete", "mutation", ["id"], true),
  acao("plantio.excluirTodos", "Plantio", "Exclui todos os planos do projeto.", "planosPlantio.deleteAll", "mutation", [], true),
  acao("germinacao.listar", "Plantio", "Lotes de germinação.", "germinacao.list", "query"),
  acao("germinacao.criar", "Plantio", "Cria lote de germinação.", "germinacao.create", "mutation", ["variedadeId", "variedadeNome", "quantidade", "dataPlantio", "dataHora", "diasParaTransplantio?", "observacoes?"]),
  acao("germinacao.atualizar", "Plantio", "Atualiza lote de germinação.", "germinacao.update", "mutation", ["id", "germinadas?", "naoGerminadas?", "transplantadas?", "status?", "observacoes?"]),
  acao("germinacao.excluir", "Plantio", "Exclui lote de germinação.", "germinacao.delete", "mutation", ["id"], true),
  acao("transplantios.listar", "Dashboard", "Histórico de transplantios.", "transplantios.list", "query"),
  acao("transplantios.criar", "Dashboard", "Registra transplantio.", "transplantios.create", "mutation", ["dataHora", "faseOrigem", "faseDestino", "variedadeId", "variedadeNome", "quantidadeTransplantada", "torreOrigemId?", "andarOrigemId?", "torreDestinoId?", "andarDestinoId?", "quantidadeDesperdicio?", "motivoDesperdicio?", "observacoes?"]),
  acao("transplantios.excluir", "Dashboard", "Exclui transplantio.", "transplantios.delete", "mutation", ["id"], true),
  acao("colheitas.listar", "Dashboard", "Registros de colheita.", "registrosColheita.list", "query"),
  acao("colheitas.criar", "Dashboard", "Registra colheita.", "registrosColheita.create", "mutation", ["dataColheita", "quantidadePlantas", "torreId?", "andarId?", "bancadaId?", "variedadeId?", "variedadeNome?", "receitaId?", "pesoTotalGramas?", "qualidade?", "destino?", "observacoes?"]),
  acao("colheitas.excluir", "Dashboard", "Exclui registro de colheita.", "registrosColheita.delete", "mutation", ["id"], true),
  acao("torres.listar", "Dashboard", "Torres do projeto.", "torres.list", "query"),
  acao("andares.listar", "Dashboard", "Andares.", "andares.list", "query"),
  acao("andares.daTorre", "Dashboard", "Andares de uma torre.", "andares.listByTorre", "query", ["torreId"]),
  acao("andares.atualizar", "Dashboard", "Atualiza andar.", "andares.update", "mutation", ["id", "dataEntrada?", "lavado?", "dataColheitaTotal?"]),
  acao("andares.limpar", "Dashboard", "Esvazia andar, perfis e furos.", "andares.clearAndar", "mutation", ["id"], true),
  acao("andares.moverPerfil", "Dashboard", "Move um perfil entre andares da mesma fase.", "andares.moverPerfil", "mutation", ["origemAndarId", "perfilIndex", "destinoAndarId", "destinoPerfilIndex"]),
  acao("andares.moverAndar", "Dashboard", "Move o andar inteiro.", "andares.moverAndar", "mutation", ["origemAndarId", "destinoAndarId"]),
  acao("andares.transplantar", "Dashboard", "Transplantio distribuído a partir de um andar.", "andares.transplantarDistribuido", "mutation", ["andarOrigemId", "destinos", "dataHora?"]),
  acao("furos.listar", "Dashboard", "Furos de um andar.", "furos.listByAndar", "query", ["andarId"]),
  acao("furos.atualizar", "Dashboard", "Atualiza um furo.", "furos.update", "mutation", ["andarId", "perfilIndex", "furoIndex", "status?", "variedadeId?", "loteId?"]),
  acao("furos.lote", "Dashboard", "Atualiza vários furos.", "furos.batchUpdate", "mutation", ["andarId", "updates"]),
  acao("furos.definirTodos", "Dashboard", "Define o mesmo estado em todos os furos do andar.", "furos.setAll", "mutation", ["andarId", "status?", "variedadeId?"], true),
  acao("furos.resetar", "Dashboard", "Zera os furos do andar.", "furos.resetByAndar", "mutation", ["andarId"], true),
  acao("aplicacoesAndar.listar", "Dashboard", "Aplicações de um andar.", "aplicacoesAndar.listByAndar", "query", ["andarId"]),
  acao("aplicacoesAndar.criar", "Dashboard", "Registra aplicação foliar no andar.", "aplicacoesAndar.create", "mutation", ["andarId", "tipo", "produto", "quantidade", "dataHora"]),
  acao("aplicacoesAndar.excluir", "Dashboard", "Exclui aplicação do andar.", "aplicacoesAndar.delete", "mutation", ["id"], true),

  // Perdas
  acao("perdas.produtos", "Perdas processamento", "Produtos de processamento.", "processamentoPerdas.listProdutos", "query"),
  acao("perdas.padroes", "Perdas processamento", "Padrões de perda.", "processamentoPerdas.listPadroes", "query"),
  acao("perdas.resumo", "Perdas processamento", "Resumo por produto.", "processamentoPerdas.resumoPorProduto", "query"),
  acao("perdas.lancamentos", "Perdas processamento", "Lançamentos.", "processamentoPerdas.listLancamentos", "query", ["produtoComercialId?", "tipo?", "limit?"]),
  acao("perdas.lancar", "Perdas processamento", "Lança perda ou avaria.", "processamentoPerdas.createLancamento", "mutation", ["produtoComercialId", "tipo", "dataProcesso", "kgEntrada", "kgSaidaBoa?", "kgPerda?", "etapa?", "causa?", "observacoes?"]),
  acao("perdas.salvarPadrao", "Perdas processamento", "Grava padrão de perda natural.", "processamentoPerdas.upsertPadrao", "mutation", ["produtoComercialId", "perdaNaturalPct", "observacoes?"]),
  acao("perdas.excluir", "Perdas processamento", "Exclui lançamento.", "processamentoPerdas.deleteLancamento", "mutation", ["id"], true),

  // Manutenção
  acao("manutencao.listar", "Manutenção", "Chamados de manutenção.", "manutencoes.list", "query"),
  acao("manutencao.criar", "Manutenção", "Abre manutenção.", "manutencoes.create", "mutation", ["tipo", "descricao", "dataAbertura", "torreId?", "bancadaId?", "andarNumero?", "prazo?", "lampadaIndex?"]),
  acao("manutencao.atualizar", "Manutenção", "Atualiza ou conclui manutenção.", "manutencoes.update", "mutation", ["id", "status?", "dataConclusao?", "solucao?"]),
  acao("manutencao.excluir", "Manutenção", "Exclui manutenção.", "manutencoes.delete", "mutation", ["id"], true),
  acao("bancadas.listar", "Manutenção", "Bancadas da hidroponia.", "bancadas.list", "query"),
  acao("medicoesBancada.ultimas", "Automação", "Últimas medições das bancadas.", "medicoesBancada.ultimasPorProjeto", "query"),
  acao("medicoesBancada.criar", "Automação", "Registra medição da bancada.", "medicoesBancada.create", "mutation", ["bancadaId", "ec", "ph", "temperaturaAgua?", "temperaturaAmbiente?", "umidade?", "observacoes?"]),
  acao("aplicacoesBancada.criar", "Automação", "Registra aplicação na bancada.", "aplicacoesBancada.create", "mutation", ["bancadaId", "tipoAplicacao", "produto", "quantidade?", "unidade?", "observacoes?"]),

  // Automação
  acao("automacao.dados", "Automação", "Dados operacionais do painel.", "automacao.dadosOperacionais", "query"),
  acao("automacao.mqtt", "Automação", "Estado da ligação MQTT, sem credenciais.", "system.mqttStatus", "query"),

  // Estoque
  acao("estoque.listar", "Estoque", "Itens de estoque.", "estoque.list", "query"),
  acao("estoque.kpis", "Estoque", "Indicadores de estoque.", "estoque.kpis", "query"),
  acao("estoque.categorias", "Estoque", "Classes de estoque.", "estoque.listCategorias", "query"),
  acao("estoque.criar", "Estoque", "Cria item.", "estoque.create", "mutation", ["categoria", "nome", "quantidadeTotal", "unidadeTipo", "usoPorEvento", "frequenciaDias", "prazoEntregaDias?", "diasMargemCompra?", "nivelMinimo?", "precoUnitario?", "fornecedor?", "observacoes?"]),
  acao("estoque.atualizar", "Estoque", "Atualiza item.", "estoque.update", "mutation", ["id", "categoria?", "nome?", "quantidadeTotal?", "unidadeTipo?", "usoPorEvento?", "frequenciaDias?", "prazoEntregaDias?", "diasMargemCompra?", "nivelMinimo?", "precoUnitario?", "fornecedor?", "observacoes?"]),
  acao("estoque.excluir", "Estoque", "Exclui item.", "estoque.delete", "mutation", ["id"], true),
  acao("estoque.consumoDiario", "Estoque", "Aplica o consumo diário.", "estoque.aplicarConsumoDiario", "mutation"),
  acao("estoque.criarCategoria", "Estoque", "Cria classe.", "estoque.createCategoria", "mutation", ["nome", "slug?"]),
  acao("estoque.renomearCategoria", "Estoque", "Renomeia classe.", "estoque.renameCategoria", "mutation", ["id", "nome"]),
  acao("estoque.excluirCategoria", "Estoque", "Exclui classe.", "estoque.deleteCategoria", "mutation", ["id"], true),

  // Terceiros (página admin /terceiros-admin)
  acao("terceiros.prestadores", "Terceiros", "Prestadores ativos, com modelo de pagamento, diária, pausa e observação.", "terceiros.listPrestadores", "query"),
  acao("terceiros.registros", "Terceiros", "Dias, horas e totais do intervalo.", "terceiros.listRegistros", "query", ["inicio", "fim", "prestadorId?"]),
  acao("terceiros.fechamento", "Terceiros", "Fechamento do período: horas esperadas, valor da hora, horas trabalhadas, diferença e valor a pagar. Aceita dia 15, fim do mês ou período livre.", "terceiros.fechamento", "query", ["inicio", "fim", "prestadorId?"]),
  acao("terceiros.atualizarPrestador", "Terceiros", "Atualiza diária, pausa ou observação do prestador.", "terceiros.atualizarPrestador", "mutation", ["id", "diariaBase?", "observacao?", "pausaMinutos?"]),
  acao("terceiros.salvarAcordo", "Terceiros", "Grava valor mensal com vigência, sem alterar fechamento anterior.", "terceiros.salvarAcordo", "mutation", ["prestadorId", "valorMensal", "vigenciaInicio", "modeloPagamento?"]),
  acao("terceiros.salvarModelo", "Terceiros", "Define acordo mensal ou a regra atual do prestador.", "terceiros.salvarModeloPagamento", "mutation", ["prestadorId", "modeloPagamento"]),
  acao("terceiros.diasSemExpediente", "Terceiros", "Feriados e dias sem expediente do intervalo.", "terceiros.listarDiasSemExpediente", "query", ["inicio", "fim"]),
  acao("terceiros.salvarDiaSemExpediente", "Terceiros", "Inclui feriado ou dia sem expediente.", "terceiros.salvarDiaSemExpediente", "mutation", ["data", "motivo"]),
  acao("terceiros.removerDiaSemExpediente", "Terceiros", "Remove dia sem expediente.", "terceiros.removerDiaSemExpediente", "mutation", ["data"], true),
  acao("terceiros.ajustarRegistro", "Terceiros", "Ajusta horário, almoço ou descanso de um dia.", "terceiros.ajustarRegistro", "mutation", ["id", "horaEntrada?", "horaSaida?", "almocouNaEmpresaOverride?", "descontaDescansoOverride?", "minutosDescansoOverride?"]),
  acao("terceiros.marcarPago", "Terceiros", "Marca o dia como pago ou devolve para em aberto.", "terceiros.marcarPago", "mutation", ["id", "pago"]),
  acao("terceiros.marcarPeriodoPago", "Terceiros", "Marca o fechamento do dia 15 ou do fim do mês, sem alterar os registros diários.", "terceiros.marcarPeriodoPago", "mutation", ["prestadorId", "inicio", "fim", "pago"]),
  acao("terceiros.excluirPrestador", "Terceiros", "Remove o prestador da lista ativa.", "terceiros.excluirPrestador", "mutation", ["id"], true),
  acao("terceiros.excluirRegistro", "Terceiros", "Exclui um dia registrado.", "terceiros.excluirRegistro", "mutation", ["id"], true),
];

const POR_ID = new Map(ACOES_OPERACAO.map((a) => [a.id, a]));

export function acaoOperacao(id: string): AcaoOperacao | undefined {
  return POR_ID.get(id);
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const CAMPO_DATA = /data|prazo|execucao|vencimento|hora/i;
/** Datas civis que o procedimento espera como texto AAAA-MM-DD. */
const CAMPO_DATA_TEXTO = /^(dataServico|inicio|fim|vigenciaInicio)$/;

/** Converte textos de data da API para Date, porque vários procedimentos usam z.date(). */
export function reviverDatas(valor: unknown, chave = ""): unknown {
  if (typeof valor === "string" && CAMPO_DATA_TEXTO.test(chave)) return valor;
  if (typeof valor === "string" && CAMPO_DATA.test(chave) && DATA_ISO.test(valor)) {
    const data = valor.length === 10 ? new Date(`${valor}T12:00:00-04:00`) : new Date(valor);
    return Number.isNaN(data.getTime()) ? valor : data;
  }
  if (Array.isArray(valor)) return valor.map((item) => reviverDatas(item, chave));
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, reviverDatas(v, k)]));
  }
  return valor;
}

export class ConfirmacaoObrigatoria extends Error {}

export const FRASE_EXCLUIR_PLANOS = "APAGAR TODOS OS PLANOS";
export const FRASE_EXCLUIR_PLANO = "EXCLUIR PLANO";
export const FRASE_EXCLUIR_CICLO = "EXCLUIR CICLO";

const FRASE_POR_ACAO: Record<string, string> = {
  "plantio.excluirTodos": FRASE_EXCLUIR_PLANOS,
  "plantio.excluir": FRASE_EXCLUIR_PLANO,
  "ciclos.excluir": FRASE_EXCLUIR_CICLO,
};

/** Exclusões só seguem com confirmação. Ciclo e plantio exigem a frase administrativa. */
export function exigirConfirmacao(acaoItem: AcaoOperacao, corpo: { confirmar?: unknown; confirmacao?: unknown }): void {
  if (!acaoItem.destrutiva) return;
  const frase = FRASE_POR_ACAO[acaoItem.id];
  if (frase) {
    if (corpo.confirmacao !== frase) {
      throw new ConfirmacaoObrigatoria(`Exclusão de ciclo ou plantio exige confirmação administrativa. Envie confirmacao: "${frase}".`);
    }
    return;
  }
  if (corpo.confirmar !== true) {
    throw new ConfirmacaoObrigatoria("Esta ação apaga ou zera dados. Envie confirmar: true.");
  }
}
