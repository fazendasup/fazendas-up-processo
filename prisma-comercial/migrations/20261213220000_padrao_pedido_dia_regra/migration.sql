-- CreateTable: template de pedido por dia da semana na regra comercial
CREATE TABLE `regras_comerciais_pedido_dias` (
    `id` VARCHAR(191) NOT NULL,
    `regra_id` VARCHAR(191) NOT NULL,
    `dia_semana` INTEGER NOT NULL,
    `criado_em` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `atualizado_em` DATETIME(3) NOT NULL,

    UNIQUE INDEX `regras_comerciais_pedido_dias_regra_id_dia_semana_key`(`regra_id`, `dia_semana`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `regras_comerciais_pedido_itens` (
    `id` VARCHAR(191) NOT NULL,
    `dia_id` VARCHAR(191) NOT NULL,
    `produto_id` VARCHAR(191) NOT NULL,
    `quantidade` DECIMAL(12, 3) NOT NULL,
    `observacoes` TEXT NULL,

    INDEX `regras_comerciais_pedido_itens_produto_id_idx`(`produto_id`),
    UNIQUE INDEX `regras_comerciais_pedido_itens_dia_id_produto_id_key`(`dia_id`, `produto_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `regras_comerciais_pedido_dias`
    ADD CONSTRAINT `regras_comerciais_pedido_dias_regra_id_fkey`
    FOREIGN KEY (`regra_id`) REFERENCES `regras_comerciais_cliente`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `regras_comerciais_pedido_itens`
    ADD CONSTRAINT `regras_comerciais_pedido_itens_dia_id_fkey`
    FOREIGN KEY (`dia_id`) REFERENCES `regras_comerciais_pedido_dias`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `regras_comerciais_pedido_itens`
    ADD CONSTRAINT `regras_comerciais_pedido_itens_produto_id_fkey`
    FOREIGN KEY (`produto_id`) REFERENCES `produtos_comerciais`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;
