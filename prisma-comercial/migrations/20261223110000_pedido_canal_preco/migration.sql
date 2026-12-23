-- AlterTable: canal de preço do pedido (SITE = avulso do site, mesmo lançado manualmente)
ALTER TABLE `pedidos_operacionais`
  ADD COLUMN `canal_preco` ENUM('SISTEMA','SITE') NOT NULL DEFAULT 'SISTEMA';

-- Pedidos que vieram do portal já eram precificados como site
UPDATE `pedidos_operacionais`
  SET `canal_preco` = 'SITE'
  WHERE `observacoes` LIKE '%Pedido pelo site%';
