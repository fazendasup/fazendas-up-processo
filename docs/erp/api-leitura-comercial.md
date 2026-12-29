# API de leitura — Comercial (v1)

Base: `https://app.fazendasup.com.br/api/erp/v1` · somente `GET` · JSON.

Edição e lançamento de pedidos usam outra chave: `docs/erp/api-escrita-comercial.md` (`POST /api/erp/v1/acoes/:id` com `ERP_COMERCIAL_API_KEY`).

Cada rota chama a mesma consulta usada pela tela (tRPC do comercial, banco MySQL comercial via Prisma), com as mesmas regras. Nenhuma regra foi alterada.

## Segurança

- Chave na variável de ambiente `ERP_API_KEY` (Railway). Sem ela, a API responde `503`.
- Envie a chave em `Authorization: Bearer <chave>` ou `X-API-Key: <chave>`. Chave errada ou ausente: `401`.
- Somente leitura, garantido em três camadas:
  1. O servidor só registra rotas que apontam para consultas (`query`) do comercial; se alguma apontar para mutação, a API não sobe.
  2. As consultas rodam com um cliente Prisma que bloqueia qualquer escrita (create, update, delete, upsert, SQL de escrita).
  3. `POST`, `PUT`, `PATCH` e `DELETE` retornam `405`.
- A resposta remove qualquer campo cujo nome contenha senha, password, hash, token, secret, api_key ou credencial.
- Lê apenas o banco comercial. A inadimplência consulta o Conta Azul usando o cache do sistema (sem forçar atualização).
- Limite: 120 requisições/min por IP (`ERP_API_RATE_LIMIT_PER_MINUTE`).

## Formato

Sucesso: `{ "ok": true, "rota": "/produtos", "geradoEm": "ISO", "dados": ... }`
Erro: `{ "ok": false, "rota": "...", "erro": "mensagem" }` com status 400 (parâmetro), 401, 404, 405, 429 ou 500.

- Datas de entrada: `AAAA-MM-DD`. `dia` padrão = hoje (Manaus). `inicio`/`fim` padrão = 1º dia do mês até hoje.
- Datas de saída: ISO 8601 (UTC). Valores decimais: número.
- `GET /api/erp/v1` lista todas as rotas com parâmetros.

## Rotas e campos

### Pedidos

| Rota | Parâmetros | Campos principais |
|---|---|---|
| `/pedidos/agenda` | dia, cliente (id Conta Azul), busca | pedidos do dia: id, clienteId, contaAzulCustomerId, dataEntrega, diaSemana, tipoVenda, status, statusConciliacao, canalPreco, freteCortesia, prioridadeEntrega, statusEnvioContaAzul, enviadoContaAzulEm, alteradoAposEnvioCaEm, origemSite, precoSite, cliente{…}, itens[{produtoId, produtoNome, categoria, quantidade, precoUnit, precoEspecial, pronto, quantidadePronta}], avarias[], criadoPor{nome, email} |
| `/pedidos/dashboard` | dia, escopo=dia\|semana | por cliente: contaAzulCustomerId, cliente{…}, regras{tipoVendaPadrao, diasEntrega, prazoBoletoDias, acumulaPedidos, precosEspeciais…}, status, dataEntrega, prioridadeEntrega, pedidos[], itens[], avarias[], avisosAcumulo[] |
| `/pedidos/compras` | dia, incluirOcultos | cfgMix{…}, linhas[{produtoId, nome, quantidadePedido, quantidadeMix, unidadesParaCompra, modoCompra, comprarValor, comprarTexto, comprarUnidade}], totais{sumNec, sumUn, sumKg} |
| `/pedidos/estoque-semanal` | dia | semanaInicio, semanaFim, rotulo, itens[{produtoId, nome, categoria, visivelPortal, estoqueLoja, quantidade, reservado, disponivel}] |
| `/pedidos/site-aprovacao` | — | pedidos do site aguardando aprovação |
| `/pedidos/clientes` | busca, dia, limite | id, externalId, nome, cnpjCpf, contatoPrincipal, emailPrincipal, telefoneWhatsapp |
| `/pedidos/clientes/:contaAzulCustomerId/contexto` | — | cliente{…}, regra{… precosEspeciais, padraoDias, padraoPedido}, semRegras |
| `/pedidos/clientes/:contaAzulCustomerId/aviso-avarias` | dia, janelaDias | janelaDias, inicio, fim, possuiAvarias, quantidadeTotal, produtos[], lancamentos[] |
| `/pedidos/:pedidoId/auditoria` | — | [{usuarioNome, acao, antes{…}, depois{…}, criadoEm}] |
| `/pedidos/historico` | inicio, fim, cliente, status, canal, busca | resumo{pedidos, clientes, unidades, valorEstimado, contaAzulValor, diferencaValorContaAzul…}, produtos[{nome, categoria, quantidade, pedidos}], pedidos[…], contaAzul{vendas, conciliacao} |
| `/pedidos/historico/avarias` | inicio, fim, cliente, canal, busca | resumo{registros, quantidade, clientes, produtos}, produtos[], avarias[{pedidoId, dataEntrega, produtoNome, quantidade, observacoes, cliente, criadoPor}] |
| `/pedidos/inadimplentes` | dia | semana{inicio, fim}, carenciaDiasUteis, clientes[{contaAzulCustomerId, clienteNome, quantidadeTitulos, valorEmAberto, vencimentoMaisAntigo, diasAtraso, telefoneWhatsapp, pedidosSemana}] |
| `/pedidos/inadimplentes/:contaAzulCustomerId` | — | inadimplente, valorEmAberto, titulos[{descricao, dataVencimento, status, valorTotal, valorAberto, valorPago, numeroVenda, numeroNf}] |
| `/pedidos/inadimplencia/resumo` | clientes=id1,id2 (até 200) | [{contaAzulCustomerId, inadimplente, quantidadeTitulos, valorEmAberto}] |
| `/pedidos/conciliacao/referencias-avaria` | clienteId, dataEntrega | referências de avaria do cliente na data |
| `/pedidos/conciliacao/vendas/:pedidoContaAzulId/candidatos` | janelaDias | pedidos candidatos a vincular à venda |
| `/pedidos/conciliacao/vendas/:pedidoContaAzulId/produtos-faltantes` | — | produtos da venda sem cadastro no ERP |

### Produtos

| Rota | Parâmetros | Campos principais |
|---|---|---|
| `/produtos` | incluirInativos, apenasOperacao, busca | id, nome, sku, contaAzulProdutoId, statusContaAzul, precoBase, categoria, ativo, modoCompra, fatorCompraUnidade, rendimentoPorKg, mixAtivo, visivelPortal, exclusivoPortal, grupoLoja, estoqueLoja, margemSite, usoPedidos |
| `/produtos/mixes` | — | id, nome, produtoReferenciaNome, perdaPercentual, ativo, componentes[{produtoId, produtoNome, quantidade}] |
| `/produtos/estoque-vivo/processamento` | dia, escopo=dia\|semana | mixesUsados[], ingredientes[{produtoId, nome, kgProcessar, gramasTotais}], pedidosSemMix[], totais{mixes, ingredientes, kgTotal}, periodo |

### Entregas

| Rota | Parâmetros | Campos principais |
|---|---|---|
| `/entregas/roteiro` | dia, rotaId | rota (selecionada), rotas[], planejadas[{contaAzulCustomerId, clienteNome, endereco, telefoneWhatsapp, periodoEntrega, horarioMaximoEntrega, prioridade, ordemSugerida, pedidosCount, itensResumo, avariasCount, statusPedidos}] |
| `/entregas/entregadores` | — | [{id, nome, perfil}] (sem e-mail) |

### Painel comercial

| Rota | Parâmetros | Campos principais |
|---|---|---|
| `/painel/resumo` | inicio, fim | periodo, kpis{faturamento, vendasRealizadas, orcamentos, ticketMedio, pedidos, clientesAtivos, clientesEmRisco, oportunidadesAbertas, valorLiquidoContaAzul…}, oportunidadesPorTipo[], topOportunidades[], ultimasExecucoes[] |
| `/painel/serie-faturamento` | inicio, fim, bucket=day\|week | [{periodo, valor, vendas, orcamentos}] |
| `/painel/projecao-pedidos` | dia | semana{pedidos, clientes, unidades, valor…}, hoje{…}, porDia[] |
| `/painel/carteira` | busca, tipo, statusRelacionamento, limite | id, nome, tipo, cnpjCpf, statusRelacionamento, scoreComercial, telefoneWhatsapp, tags, resumo{totalPedidos, valorTotal, ticketMedio, ultimaCompra, diasDesdeUltimaCompra}, oportunidadesAbertas, insights[] |
| `/painel/clientes` | busca, tipo, statusRelacionamento, limite | id, nome, tipo, cnpjCpf, statusRelacionamento, scoreComercial, telefoneWhatsapp, tags |
| `/painel/clientes/:id` | — | cliente{… pedidos, interacoes, oportunidades}, execucoes[] |
| `/painel/oportunidades` | status, prioridade, clienteStatus | id, tipoOportunidade, descricao, valorEstimado, probabilidadeConversao, prioridade, statusOportunidade, dataCriacao, cliente{…} |
| `/painel/oportunidades/:id` | — | oportunidade{…}, cliente{…}, score, probabilidade, sinais{…}, mix, evidencias[], ultimosPedidos[] |
| `/painel/mensagens` | aba=pendentes\|rascunhos\|historico, status | fila de mensagens |
| `/painel/kpis` | inicio, fim | clientesAtivosComprando, pedidosVenda, valorLiquido, valorBruto, valorFrete, ticketMedioPedido, sinalChurnClientes, serie[] |
| `/painel/kpis/snapshots` | periodo, limite | snapshots históricos |
| `/painel/relatorios` | inicio, fim, clienteSituacao | comparacaoPeriodo, abcClientes[], abcProdutos[], margemPorCliente[], clientesRisco[], vendasPorCliente[], cmv, lucroMargemMes[], vendasDetalhadas[], produtosVendidosDetalhados[], vendasPorClasse[], vendasPorMes[]… |
| `/painel/relatorios/mapa-vendas-por-classe` | — | mapa{unificarClasse, produtoParaClasse}, classesDisponiveis[] |

### Acompanhamento de avarias

| Rota | Parâmetros | Campos principais |
|---|---|---|
| `/avarias/redes` | apenasSupermercado | [{id, nome, tipo, unidades[{id, nome, externalId}], totalUnidades}] |
| `/avarias/clientes-supermercado` | — | [{id, nome, externalId, grupoId, statusRelacionamento}] |
| `/avarias/relatorio` | inicio, fim, grupoId, unidadeClienteId | kpis{volumeEntregue, avariaQtdTotal, valorPerdidoTotal, taxaAvaria, pontualidade}, topProdutosAvaria[], serieSemanal[], breakdownUnidades[], sugestoesPedido[], lancamentosRecentes[], insights[] |

## Fora da API (precisam de aprovação)

- `pedidos.conciliacaoPainel` e `pedidos.statusSemana`: ao abrir, a tela roda o reparo automático da conciliação (grava no banco). Para expor, é preciso uma versão sem reparo.
- Configurações, Execuções, Integrações, Modo entregador (rastreio público), extrato do Conta Azul e prévias de envio/fechamento.

## Como testar

```bash
# lista de rotas
curl -H "Authorization: Bearer $ERP_API_KEY" https://app.fazendasup.com.br/api/erp/v1

# pedidos de hoje
curl -H "X-API-Key: $ERP_API_KEY" "https://app.fazendasup.com.br/api/erp/v1/pedidos/agenda?dia=2026-12-23"

# painel do mês
curl -H "X-API-Key: $ERP_API_KEY" "https://app.fazendasup.com.br/api/erp/v1/painel/resumo?inicio=2026-12-01&fim=2026-12-23"
```

PowerShell:

```powershell
$h = @{ "X-API-Key" = $env:ERP_API_KEY }
Invoke-RestMethod -Headers $h "https://app.fazendasup.com.br/api/erp/v1/produtos"
```

Testes automáticos: `npx vitest run server/erpApi`.
