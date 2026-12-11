-- Maturação vasos comunicantes: caixa principal + satélites conectado/isolado
ALTER TABLE `caixas_agua` ADD COLUMN `volumeLitros` int NULL;
ALTER TABLE `caixas_agua` ADD COLUMN `caixaPrincipalId` int NULL;
ALTER TABLE `caixas_agua` ADD COLUMN `circuito` varchar(16) NOT NULL DEFAULT 'normal';
