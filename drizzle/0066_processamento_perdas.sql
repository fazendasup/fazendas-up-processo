CREATE TABLE IF NOT EXISTS `processamento_perda_padroes` (
  `id` int AUTO_INCREMENT NOT NULL,
  `projetoId` int NOT NULL,
  `variedadeId` int NOT NULL,
  `perdaNaturalPct` float NOT NULL DEFAULT 0,
  `observacoes` text,
  `updatedById` int,
  `updatedByNome` varchar(128),
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `processamento_perda_padroes_id` PRIMARY KEY(`id`),
  CONSTRAINT `proc_perda_padrao_projeto_var` UNIQUE(`projetoId`,`variedadeId`)
);

CREATE TABLE IF NOT EXISTS `processamento_perda_lancamentos` (
  `id` int AUTO_INCREMENT NOT NULL,
  `projetoId` int NOT NULL,
  `variedadeId` int NOT NULL,
  `variedadeNome` varchar(128) NOT NULL,
  `tipo` varchar(16) NOT NULL,
  `dataProcesso` date NOT NULL,
  `kgEntrada` float NOT NULL DEFAULT 0,
  `kgSaidaBoa` float NOT NULL DEFAULT 0,
  `kgPerda` float NOT NULL DEFAULT 0,
  `etapa` varchar(48),
  `causa` varchar(48),
  `observacoes` text,
  `criadoPorId` int,
  `criadoPorNome` varchar(128),
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `processamento_perda_lancamentos_id` PRIMARY KEY(`id`)
);

CREATE INDEX `proc_perda_lanc_projeto_data` ON `processamento_perda_lancamentos` (`projetoId`, `dataProcesso`);
CREATE INDEX `proc_perda_lanc_projeto_var` ON `processamento_perda_lancamentos` (`projetoId`, `variedadeId`);
