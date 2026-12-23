-- AlterTable: marca pedido editado depois de enviado ao Conta Azul (documento CA desatualizado)
ALTER TABLE `pedidos_operacionais`
  ADD COLUMN `alterado_apos_envio_ca_em` DATETIME(3) NULL;
