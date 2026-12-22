-- Aplicado em runtime por ensureCustosProdutosTables (server/custosProdutoDb.ts).
CREATE TABLE IF NOT EXISTS `custos_insumos_componentes` (
  `id` int AUTO_INCREMENT NOT NULL,
  `projetoId` int NOT NULL,
  `produtoComercialId` varchar(64) NOT NULL,
  `insumoId` int NULL,
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `custos_insumos_componentes_id` PRIMARY KEY(`id`),
  UNIQUE KEY `uq_custos_insumos_componentes` (`projetoId`, `produtoComercialId`)
);
