-- Insumos de custo: dono único do preço de compra e perdas padrão.
-- (Aplicado em runtime por ensureCustosProdutosTables; arquivo mantido como documentação.)
CREATE TABLE IF NOT EXISTS `custos_insumos` (
  `id` int AUTO_INCREMENT NOT NULL,
  `projetoId` int NOT NULL,
  `nome` varchar(200) NOT NULL,
  `modoCompra` enum('kg','unidade') NOT NULL DEFAULT 'kg',
  `preco` decimal(18,8) NULL,
  `kgPorUnidadeCompra` decimal(20,10) NULL,
  `perdaLavagemPct` decimal(8,4) NULL,
  `perdaDescasquePct` decimal(8,4) NULL,
  `perdaSelecaoPct` decimal(8,4) NULL,
  `fornecedor` varchar(160) NULL,
  `precoAtualizadoEm` timestamp NULL,
  `observacoes` text NULL,
  `ativo` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `custos_insumos_id` PRIMARY KEY(`id`),
  KEY `idx_custos_insumos_proj` (`projetoId`)
);

CREATE TABLE IF NOT EXISTS `custos_insumos_precos` (
  `id` int AUTO_INCREMENT NOT NULL,
  `insumoId` int NOT NULL,
  `preco` decimal(18,8) NOT NULL,
  `fornecedor` varchar(160) NULL,
  `origem` varchar(32) NOT NULL DEFAULT 'manual',
  `criadoPorNome` varchar(128) NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `custos_insumos_precos_id` PRIMARY KEY(`id`),
  KEY `idx_custos_insumos_precos_insumo` (`insumoId`, `createdAt`)
);

ALTER TABLE `custos_produtos_fichas` ADD COLUMN `insumoId` int NULL;
