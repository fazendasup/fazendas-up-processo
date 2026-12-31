ALTER TABLE `terceiros_prestadores`
  ADD COLUMN `modeloPagamento` varchar(32) NOT NULL DEFAULT 'regra_atual';

CREATE TABLE IF NOT EXISTS `terceiros_acordos` (
  `id` int AUTO_INCREMENT NOT NULL,
  `prestadorId` int NOT NULL,
  `valorMensal` decimal(10, 2) NOT NULL,
  `vigenciaInicio` varchar(10) NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_terceiros_acordos_prest_vigencia` (`prestadorId`, `vigenciaInicio`)
);

CREATE TABLE IF NOT EXISTS `terceiros_dias_sem_expediente` (
  `data` varchar(10) NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`data`)
);

CREATE TABLE IF NOT EXISTS `terceiros_periodos_pagos` (
  `id` int AUTO_INCREMENT NOT NULL,
  `prestadorId` int NOT NULL,
  `periodoInicio` varchar(10) NOT NULL,
  `periodoFim` varchar(10) NOT NULL,
  `pagoAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_terceiros_periodos_pagos` (`prestadorId`, `periodoInicio`, `periodoFim`)
);
