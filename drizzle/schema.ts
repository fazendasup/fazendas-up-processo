import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  boolean,
  float,
  json,
  decimal,
  customType,
  uniqueIndex,
  primaryKey,
  date,
} from "drizzle-orm/mysql-core";

// ============================================================
// Fazendas Up — Schema do Banco de Dados
// Sistema supervisório para fazenda vertical hidropônica
// ============================================================

// ---- Usuários (auth) ----
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  passwordHash: varchar("passwordHash", { length: 256 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  /** VARCHAR na BD (mig. 0027): evita ENUM desalinhado com `platform_admin` em hosts antigos. */
  role: varchar("role", { length: 32 }).default("user").notNull(),
  /** Quem criou este usuário. Admin operacional só enxerga/gere usuários que criou (platform_admin vê todos). */
  criadoPorId: int("criadoPorId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ---- Projetos (multi-tenant) ----
export const projetos = mysqlTable("projetos", {
  id: int("id").autoincrement().primaryKey(),
  nome: varchar("nome", { length: 255 }).notNull(),
  tipo: mysqlEnum("tipo", ["fazenda_vertical", "hidroponia", "microverdes"]).notNull(),
  descricao: text("descricao"),
  endereco: varchar("endereco", { length: 500 }),
  responsavelId: int("responsavelId"),
  /** Dono do projeto: admin operacional só gere os projetos que ele mesmo criou (platform_admin gere todos). Nulo = legado/equipe. */
  criadoPorId: int("criadoPorId"),
  /** Em `microverdes`: permite usar o módulo de caixas d'água (rega automática futura). FV/hidroponia: normalmente true. */
  usarCaixaAgua: boolean("usarCaixaAgua").notNull().default(true),
  status: mysqlEnum("status", ["ativo", "inativo", "planejamento"]).default("ativo").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ProjetoRow = typeof projetos.$inferSelect;
export type InsertProjeto = typeof projetos.$inferInsert;

export const projetoUsuarios = mysqlTable(
  "projeto_usuarios",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    userId: int("userId").notNull(),
    role: mysqlEnum("role", ["admin", "operador", "visualizador"]).default("operador").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => ({
    unqProjetoUser: uniqueIndex("projeto_usuarios_projeto_user").on(t.projetoId, t.userId),
  }),
);

export type ProjetoUsuarioRow = typeof projetoUsuarios.$inferSelect;
export type InsertProjetoUsuario = typeof projetoUsuarios.$inferInsert;

/** Módulos SaaS opcionais por projeto (estoque, automação, etc.). */
export const projetoModulos = mysqlTable(
  "projeto_modulos",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    modulo: varchar("modulo", { length: 32 }).notNull(),
    habilitado: boolean("habilitado").notNull().default(false),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    uqProjetoModulo: uniqueIndex("uq_projeto_modulo").on(t.projetoId, t.modulo),
  }),
);


export type ProjetoModuloRow = typeof projetoModulos.$inferSelect;
export type InsertProjetoModulo = typeof projetoModulos.$inferInsert;

// ---- Hidroponia: bancadas ----
export const bancadas = mysqlTable(
  "bancadas",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    nome: varchar("nome", { length: 255 }).notNull(),
    codigo: varchar("codigo", { length: 50 }),
    /** Fase operacional alinhada às torres (mudas / vegetativa / maturacao). */
    fase: varchar("fase", { length: 32 }).notNull().default("vegetativa"),
    quantidadeCaixas: int("quantidadeCaixas").notNull().default(1),
    tipoCultivo: varchar("tipoCultivo", { length: 100 }),
    comprimentoMetros: decimal("comprimentoMetros", { precision: 5, scale: 2 }),
    status: mysqlEnum("status", ["ativa", "inativa", "manutencao"]).default("ativa").notNull(),
    ativa: boolean("ativa").notNull().default(true),
    /** Uma linha física/lógica alimenta várias caixas (nutriente compartilhado). */
    compartilhada: boolean("compartilhada").notNull().default(false),
    /** Plantio único da linha (sem andar/perfil): referência à variedade na tabela `variedades`. */
    plantioVariedadeId: int("plantioVariedadeId"),
    plantioDataEntrada: timestamp("plantioDataEntrada"),
    plantioPrevisaoColheita: timestamp("plantioPrevisaoColheita"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    bancadasProjetoSlug: uniqueIndex("bancadas_projeto_slug").on(t.projetoId, t.slug),
  }),
);

export type BancadaRow = typeof bancadas.$inferSelect;
export type InsertBancada = typeof bancadas.$inferInsert;

export const caixasBancada = mysqlTable("caixas_bancada", {
  id: int("id").autoincrement().primaryKey(),
  bancadaId: int("bancadaId").notNull(),
  projetoId: int("projetoId").notNull(),
  posicao: int("posicao").notNull(),
  variedadeId: int("variedadeId"),
  status: mysqlEnum("status", ["vazia", "plantada", "germinando", "colheita"]).default("vazia").notNull(),
  dataPlantio: timestamp("dataPlantio"),
  dataPrevisaoColheita: timestamp("dataPrevisaoColheita"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CaixaBancadaRow = typeof caixasBancada.$inferSelect;
export type InsertCaixaBancada = typeof caixasBancada.$inferInsert;

export const medicoesBancada = mysqlTable("medicoes_bancada", {
  id: int("id").autoincrement().primaryKey(),
  bancadaId: int("bancadaId").notNull(),
  projetoId: int("projetoId").notNull(),
  ph: decimal("ph", { precision: 4, scale: 2 }),
  ec: decimal("ec", { precision: 5, scale: 2 }),
  temperaturaAgua: decimal("temperaturaAgua", { precision: 4, scale: 1 }),
  temperaturaAmbiente: decimal("temperaturaAmbiente", { precision: 4, scale: 1 }),
  umidade: decimal("umidade", { precision: 4, scale: 1 }),
  observacoes: text("observacoes"),
  medidoPor: int("medidoPor"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type MedicaoBancadaRow = typeof medicoesBancada.$inferSelect;
export type InsertMedicaoBancada = typeof medicoesBancada.$inferInsert;

export const aplicacoesBancada = mysqlTable("aplicacoes_bancada", {
  id: int("id").autoincrement().primaryKey(),
  bancadaId: int("bancadaId").notNull(),
  projetoId: int("projetoId").notNull(),
  tipoAplicacao: varchar("tipoAplicacao", { length: 100 }).notNull(),
  produto: varchar("produto", { length: 255 }).notNull(),
  quantidade: decimal("quantidade", { precision: 10, scale: 3 }),
  unidade: varchar("unidade", { length: 20 }),
  observacoes: text("observacoes"),
  aplicadoPor: int("aplicadoPor"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AplicacaoBancadaRow = typeof aplicacoesBancada.$inferSelect;
export type InsertAplicacaoBancada = typeof aplicacoesBancada.$inferInsert;

// ---- Variedades de Plantas ----
export const variedades = mysqlTable(
  "variedades",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    nome: varchar("nome", { length: 128 }).notNull(),
    diasMudas: int("diasMudas").notNull().default(14),
    diasVegetativa: int("diasVegetativa").notNull().default(21),
    diasMaturacao: int("diasMaturacao").notNull().default(28),
    /** Torres 12×6: 2 células/furo em veg/mat; dobra sementes no planejamento contínuo. */
    babyLeaf: boolean("babyLeaf").notNull().default(false),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    variedadesProjetoSlug: uniqueIndex("variedades_projeto_slug").on(t.projetoId, t.slug),
  }),
);

export type Variedade = typeof variedades.$inferSelect;
export type InsertVariedade = typeof variedades.$inferInsert;

// ---- Configuração de Fases ----
export const fasesConfig = mysqlTable(
  "fases_config",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    fase: varchar("fase", { length: 32 }).notNull(),
    label: varchar("label", { length: 64 }).notNull(),
  ecMin: float("ecMin").notNull(),
  ecMax: float("ecMax").notNull(),
  phMin: float("phMin").notNull(),
  phMax: float("phMax").notNull(),
  cor: varchar("cor", { length: 64 }).notNull(),
  corLight: varchar("corLight", { length: 64 }).notNull(),
    icon: varchar("icon", { length: 16 }).notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    fasesConfigProjetoFase: uniqueIndex("fases_config_projeto_fase").on(t.projetoId, t.fase),
  }),
);

export type FaseConfigRow = typeof fasesConfig.$inferSelect;
export type InsertFaseConfig = typeof fasesConfig.$inferInsert;

// ---- Caixas d'Água ----
export const caixasAgua = mysqlTable(
  "caixas_agua",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    nome: varchar("nome", { length: 128 }).notNull(),
    fase: varchar("fase", { length: 32 }).notNull(),
    /** Volume nominal em litros (NULL = legado/não informado). */
    volumeLitros: int("volumeLitros"),
    /** FK conceitual para a caixa principal (vasos comunicantes). NULL = caixa independente ou é a principal. */
    caixaPrincipalId: int("caixaPrincipalId"),
    /**
     * Circuito da caixa:
     * - `normal`    = mudas/vegetativa/legado (sem vasos comunicantes)
     * - `conectado` = satélite de maturação ligada à principal
     * - `isolado`   = satélite cortada para aplicação individual
     */
    circuito: varchar("circuito", { length: 16 }).notNull().default("normal"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    caixasAguaProjetoSlug: uniqueIndex("caixas_agua_projeto_slug").on(t.projetoId, t.slug),
  }),
);

export type CaixaAgua = typeof caixasAgua.$inferSelect;
export type InsertCaixaAgua = typeof caixasAgua.$inferInsert;

// ---- Torres ----
export const torres = mysqlTable(
  "torres",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    nome: varchar("nome", { length: 128 }).notNull(),
  fase: varchar("fase", { length: 32 }).notNull(),
  /** Número operacional fixo por projeto (ordenação, relatórios); independente do nome exibido. */
  numeroTorre: int("numeroTorre").notNull().default(1),
  /** JSON opcional: override por fase `{ "vegetativa": { "perfis":12, "furosPorPerfil":6 } }`. */
  estruturaOverrideJson: text("estruturaOverrideJson"),
  numAndares: int("numAndares").notNull().default(10),
  /** `folhosa` (fazenda vertical) ou `microverdes` quando a torre deixou de ser mudas e o histórico ficou nela. */
  cultivo: varchar("cultivo", { length: 16 }).notNull().default("folhosa"),
  caixaAguaId: int("caixaAguaId"),
    ativa: boolean("ativa").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    torresProjetoSlug: uniqueIndex("torres_projeto_slug").on(t.projetoId, t.slug),
    torresProjetoNumero: uniqueIndex("torres_projeto_numero").on(t.projetoId, t.numeroTorre),
  }),
);

export type Torre = typeof torres.$inferSelect;
export type InsertTorre = typeof torres.$inferInsert;

// ---- Medições de Caixa d'Água ----
export const medicoesCaixa = mysqlTable("medicoes_caixa", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  caixaAguaId: int("caixaAguaId").notNull(),
  ec: float("ec").notNull(),
  ph: float("ph").notNull(),
  /** Temperatura da água (°C). Nullable para medições antigas. */
  temperaturaAgua: float("temperaturaAgua"),
  dataHora: timestamp("dataHora").notNull(),
  executadoPorId: int("executadoPorId"),
  executadoPorNome: varchar("executadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type MedicaoCaixa = typeof medicoesCaixa.$inferSelect;
export type InsertMedicaoCaixa = typeof medicoesCaixa.$inferInsert;

/** Auditoria de edição/exclusão de medições (caixa ou bancada) — preserva valores anteriores. */
export const medicoesAuditoria = mysqlTable("medicoes_auditoria", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  /** `caixa` | `bancada` */
  origem: varchar("origem", { length: 16 }).notNull(),
  medicaoId: int("medicaoId").notNull(),
  /** `edicao` | `exclusao` */
  acao: varchar("acao", { length: 16 }).notNull(),
  antesJson: text("antesJson").notNull(),
  depoisJson: text("depoisJson"),
  usuarioId: int("usuarioId"),
  usuarioNome: varchar("usuarioNome", { length: 128 }),
  motivo: varchar("motivo", { length: 255 }),
  criadoEm: timestamp("criadoEm").defaultNow().notNull(),
});

export type MedicaoAuditoriaRow = typeof medicoesAuditoria.$inferSelect;
export type InsertMedicaoAuditoria = typeof medicoesAuditoria.$inferInsert;

// ---- Aplicações em Caixa d'Água ----
export const aplicacoesCaixa = mysqlTable("aplicacoes_caixa", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  caixaAguaId: int("caixaAguaId").notNull(),
  tipo: varchar("tipo", { length: 32 }).notNull(),
  produto: varchar("produto", { length: 256 }).notNull(),
  quantidade: varchar("quantidade", { length: 128 }).notNull(),
  dataHora: timestamp("dataHora").notNull(),
  executadoPorId: int("executadoPorId"),
  executadoPorNome: varchar("executadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AplicacaoCaixa = typeof aplicacoesCaixa.$inferSelect;
export type InsertAplicacaoCaixa = typeof aplicacoesCaixa.$inferInsert;

// ---- Andares ----
export const andares = mysqlTable("andares", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  torreId: int("torreId").notNull(),
  numero: int("numero").notNull(),
  dataEntrada: timestamp("dataEntrada"),
  lavado: boolean("lavado").notNull().default(true),
  dataColheitaTotal: timestamp("dataColheitaTotal"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type AndarRow = typeof andares.$inferSelect;
export type InsertAndar = typeof andares.$inferInsert;

// ---- Perfis por Andar ----
export const perfis = mysqlTable("perfis", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  andarId: int("andarId").notNull(),
  perfilIndex: int("perfilIndex").notNull(),
  loteId: int("loteId"),
  variedadeId: int("variedadeId"),
  /** Receita de crescimento usada nos prazos deste perfil (desempate com várias receitas por variedade). */
  receitaId: int("receitaId"),
  ativo: boolean("ativo").notNull().default(false),
  dataEntrada: timestamp("dataEntrada"),
  /** FV mudas: quantidade real colocada neste perfil. NULL = legado/fallback operacional. */
  quantidadePlantas: int("quantidadePlantas"),
  /** Microverdes iluminação: vazio | plantado | colhido (sem furos por bandeja). */
  cultivoStatus: varchar("cultivoStatus", { length: 16 }),
});

export type Perfil = typeof perfis.$inferSelect;
export type InsertPerfil = typeof perfis.$inferInsert;

// ---- Furos por Andar ----
export const furos = mysqlTable("furos", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  andarId: int("andarId").notNull(),
  perfilIndex: int("perfilIndex").notNull(),
  furoIndex: int("furoIndex").notNull(),
  status: varchar("status", { length: 16 }).notNull().default("vazio"),
  loteId: int("loteId"),
  variedadeId: int("variedadeId"),
});

export type FuroRow = typeof furos.$inferSelect;
export type InsertFuro = typeof furos.$inferInsert;

// ---- Lotes de Produção ----
export const lotesProducao = mysqlTable("lotes_producao", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  codigo: varchar("codigo", { length: 64 }).notNull(),
  variedadeId: int("variedadeId").notNull(),
  variedadeNome: varchar("variedadeNome", { length: 128 }).notNull(),
  dataInicio: timestamp("dataInicio").notNull(),
  status: varchar("status", { length: 32 }).notNull().default("ativo"),
  quantidadeInicial: int("quantidadeInicial").notNull().default(0),
  quantidadeAtual: int("quantidadeAtual").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const loteEventos = mysqlTable("lote_eventos", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  loteId: int("loteId").notNull(),
  tipo: varchar("tipo", { length: 32 }).notNull(),
  dataHora: timestamp("dataHora").notNull(),
  quantidade: int("quantidade").notNull().default(0),
  faseOrigem: varchar("faseOrigem", { length: 32 }),
  faseDestino: varchar("faseDestino", { length: 32 }),
  origem: varchar("origem", { length: 128 }),
  destino: varchar("destino", { length: 128 }),
  observacoes: text("observacoes"),
  executadoPorId: int("executadoPorId"),
  executadoPorNome: varchar("executadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type LoteProducao = typeof lotesProducao.$inferSelect;
export type InsertLoteProducao = typeof lotesProducao.$inferInsert;
export type LoteEvento = typeof loteEventos.$inferSelect;
export type InsertLoteEvento = typeof loteEventos.$inferInsert;

// ---- Aplicações em Andar ----
export const aplicacoesAndar = mysqlTable("aplicacoes_andar", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  andarId: int("andarId").notNull(),
  tipo: varchar("tipo", { length: 32 }).notNull(),
  produto: varchar("produto", { length: 256 }).notNull(),
  quantidade: varchar("quantidade", { length: 128 }).notNull(),
  dataHora: timestamp("dataHora").notNull(),
  executadoPorId: int("executadoPorId"),
  executadoPorNome: varchar("executadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AplicacaoAndar = typeof aplicacoesAndar.$inferSelect;
export type InsertAplicacaoAndar = typeof aplicacoesAndar.$inferInsert;

// ---- Germinação (Lotes) ----
export const germinacao = mysqlTable("germinacao", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  variedadeId: int("variedadeId").notNull(),
  variedadeNome: varchar("variedadeNome", { length: 128 }).notNull(),
  quantidade: int("quantidade").notNull(),
  dataPlantio: timestamp("dataPlantio").notNull(),
  dataHora: timestamp("dataHora").notNull(),
  diasParaTransplantio: int("diasParaTransplantio").notNull().default(1),
  germinadas: int("germinadas").notNull().default(0),
  naoGerminadas: int("naoGerminadas").notNull().default(0),
  transplantadas: int("transplantadas").notNull().default(0),
  status: varchar("status", { length: 32 }).notNull().default("germinando"),
  observacoes: text("observacoes"),
  executadoPorId: int("executadoPorId"),
  executadoPorNome: varchar("executadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type GerminacaoRow = typeof germinacao.$inferSelect;
export type InsertGerminacao = typeof germinacao.$inferInsert;

// ---- Registros de Transplantio ----
export const transplantios = mysqlTable("transplantios", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  dataHora: timestamp("dataHora").notNull(),
  // Origem (para rastreabilidade)
  torreOrigemId: int("torreOrigemId"),
  andarOrigemId: int("andarOrigemId"),
  faseOrigem: varchar("faseOrigem", { length: 32 }).notNull(),
  faseDestino: varchar("faseDestino", { length: 32 }).notNull(),
  variedadeId: int("variedadeId").notNull(),
  variedadeNome: varchar("variedadeNome", { length: 128 }).notNull(),
  quantidadeTransplantada: int("quantidadeTransplantada").notNull(),
  quantidadeDesperdicio: int("quantidadeDesperdicio").notNull().default(0),
  motivoDesperdicio: varchar("motivoDesperdicio", { length: 64 }),
  torreDestinoId: int("torreDestinoId"),
  andarDestinoId: int("andarDestinoId"),
  observacoes: text("observacoes"),
  executadoPorId: int("executadoPorId"),
  executadoPorNome: varchar("executadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Transplantio = typeof transplantios.$inferSelect;
export type InsertTransplantio = typeof transplantios.$inferInsert;

// ---- Manutenções ----
export const manutencoes = mysqlTable("manutencoes", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  /** Fazenda vertical / microverdes: manutenção é por torre. Em hidroponia fica nulo (usa `bancadaId`). */
  torreId: int("torreId"),
  /** Hidroponia de bancada: manutenção é por bancada. Em FV/microverdes fica nulo (usa `torreId`). */
  bancadaId: int("bancadaId"),
  andarNumero: int("andarNumero"),
  tipo: varchar("tipo", { length: 32 }).notNull(),
  descricao: text("descricao").notNull(),
  dataAbertura: timestamp("dataAbertura").notNull(),
  prazo: timestamp("prazo"),
  dataConclusao: timestamp("dataConclusao"),
  solucao: text("solucao"),
  status: varchar("status", { length: 32 }).notNull().default("aberta"),
  lampadaIndex: int("lampadaIndex"),
  abertoPorId: int("abertoPorId"),
  abertoPorNome: varchar("abertoPorNome", { length: 128 }),
  concluidoPorId: int("concluidoPorId"),
  concluidoPorNome: varchar("concluidoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ManutencaoRow = typeof manutencoes.$inferSelect;
export type InsertManutencao = typeof manutencoes.$inferInsert;

// ---- Ciclos de Aplicação ----
export const ciclos = mysqlTable("ciclos", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  nome: varchar("nome", { length: 128 }).notNull(),
  frequencia: varchar("frequencia", { length: 32 }).notNull(),
  diasSemana: json("diasSemana"),
  intervaloDias: int("intervaloDias"),
  produto: varchar("produto", { length: 256 }).notNull(),
  tipo: varchar("tipo", { length: 64 }).notNull(),
  dosagem: varchar("dosagem", { length: 128 }),
  fasesAplicaveis: json("fasesAplicaveis").notNull(),
  alvo: varchar("alvo", { length: 16 }).notNull().default("caixa"),
  /** Caixas d'água em que este ciclo é aplicado. A execução de cada uma é independente. */
  caixaIds: json("caixaIds"),
  /** Âncora do agendamento (próximas aplicações / data de início no formulário). */
  dataInicio: timestamp("dataInicio"),
  ultimaExecucao: timestamp("ultimaExecucao"),
  ultimoExecutorId: int("ultimoExecutorId"),
  ultimoExecutorNome: varchar("ultimoExecutorNome", { length: 128 }),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CicloRow = typeof ciclos.$inferSelect;
export type InsertCiclo = typeof ciclos.$inferInsert;

/** Última aplicação de um ciclo em uma caixa. O ritmo seguinte parte desta data. */
export const cicloCaixaExecucoes = mysqlTable(
  "ciclo_caixa_execucoes",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    cicloId: int("cicloId").notNull(),
    caixaAguaId: int("caixaAguaId").notNull(),
    ultimaExecucao: timestamp("ultimaExecucao"),
    /** Próxima data desta caixa quando a sequência foi deslocada. Vale até a aplicação. */
    dataAgenda: timestamp("dataAgenda"),
    executorId: int("executorId"),
    executorNome: varchar("executorNome", { length: 128 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => ({
    uqCicloCaixa: uniqueIndex("uq_ciclo_caixa_exec").on(t.cicloId, t.caixaAguaId),
  }),
);

export type CicloCaixaExecucaoRow = typeof cicloCaixaExecucoes.$inferSelect;
export type InsertCicloCaixaExecucao = typeof cicloCaixaExecucoes.$inferInsert;

// ---- Receitas de Crescimento ----
export const receitasCrescimento = mysqlTable("receitas_crescimento", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  nome: varchar("nome", { length: 256 }).notNull(),
  variedadeId: int("variedadeId").notNull(),
  metodoColheita: varchar("metodoColheita", { length: 32 }).notNull().default("corte_unico"),
  diasGerminacao: int("diasGerminacao").notNull().default(5),
  diasMudas: int("diasMudas").notNull().default(14),
  diasVegetativa: int("diasVegetativa").notNull().default(21),
  diasMaturacao: int("diasMaturacao").notNull().default(28),
  ecPorFase: json("ecPorFase"), // { mudas: { min, max }, vegetativa: { min, max }, maturacao: { min, max } }
  /** Legado: pH por fase; preferir `ph` (único para todas as fases). */
  phPorFase: json("phPorFase"),
  /** pH único para germinação, mudas, vegetativa e maturação. */
  ph: float("ph"),
  /** Média °C (substitui min/max para novos cadastros). */
  temperaturaMedia: float("temperaturaMedia"),
  temperaturaMin: float("temperaturaMin"),
  temperaturaMax: float("temperaturaMax"),
  /** Média % (substitui min/max para novos cadastros). */
  umidadeMedia: float("umidadeMedia"),
  umidadeMin: float("umidadeMin"),
  umidadeMax: float("umidadeMax"),
  /** Legado: mesma luz para todas as fases. Preferir `horasLuzPorFase`. */
  horasLuz: int("horasLuz"),
  /** Horas de luz por fase (mudas, vegetativa, maturacao; germinação no escuro). */
  horasLuzPorFase: json("horasLuzPorFase"),
  densidadePorPerfil: int("densidadePorPerfil"),
  yieldEsperadoGramas: float("yieldEsperadoGramas"),
  observacoes: text("observacoes"),
  ativa: boolean("ativa").notNull().default(true),
  criadoPorId: int("criadoPorId"),
  criadoPorNome: varchar("criadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ReceitaCrescimento = typeof receitasCrescimento.$inferSelect;
export type InsertReceitaCrescimento = typeof receitasCrescimento.$inferInsert;

// ---- Tarefas Operacionais ----
export const tarefas = mysqlTable("tarefas", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  titulo: varchar("titulo", { length: 256 }).notNull(),
  descricao: text("descricao"),
  tipo: varchar("tipo", { length: 32 }).notNull().default("outro"),
  // tipos: ciclo, transplantio, colheita, lavagem, medicao, manutencao, outro
  prioridade: varchar("prioridade", { length: 16 }).notNull().default("media"),
  // prioridades: baixa, media, alta, urgente
  dataVencimento: timestamp("dataVencimento").notNull(),
  torreId: int("torreId"),
  andarNumero: int("andarNumero"),
  caixaAguaId: int("caixaAguaId"),
  cicloId: int("cicloId"),
  atribuidoParaId: int("atribuidoParaId"),
  atribuidoParaNome: varchar("atribuidoParaNome", { length: 128 }),
  status: varchar("status", { length: 32 }).notNull().default("pendente"),
  // status: pendente, em_andamento, concluida, cancelada
  concluidoPorId: int("concluidoPorId"),
  concluidoPorNome: varchar("concluidoPorNome", { length: 128 }),
  concluidoEm: timestamp("concluidoEm"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Tarefa = typeof tarefas.$inferSelect;
export type InsertTarefa = typeof tarefas.$inferInsert;

// ---- Registros de Colheita ----
export const registrosColheita = mysqlTable("registros_colheita", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  /** Fazenda vertical / microverdes: colheita por torre+andar. Em hidroponia fica nulo (usa `bancadaId`). */
  torreId: int("torreId"),
  andarId: int("andarId"),
  /** Hidroponia de bancada: colheita por bancada. Em FV/microverdes fica nulo (usa torre/andar). */
  bancadaId: int("bancadaId"),
  variedadeId: int("variedadeId"),
  variedadeNome: varchar("variedadeNome", { length: 128 }),
  receitaId: int("receitaId"),
  dataColheita: timestamp("dataColheita").notNull(),
  quantidadePlantas: int("quantidadePlantas").notNull().default(0),
  pesoTotalGramas: float("pesoTotalGramas"),
  qualidade: varchar("qualidade", { length: 8 }).default("B"),
  // qualidade: A (excelente), B (boa), C (abaixo)
  destino: varchar("destino", { length: 256 }),
  observacoes: text("observacoes"),
  executadoPorId: int("executadoPorId"),
  executadoPorNome: varchar("executadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type RegistroColheita = typeof registrosColheita.$inferSelect;
export type InsertRegistroColheita = typeof registrosColheita.$inferInsert;

// ---- Planos de Plantio ----
export const planosPlantio = mysqlTable("planos_plantio", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  receitaId: int("receitaId").notNull(),
  receitaNome: varchar("receitaNome", { length: 256 }).notNull(),
  variedadeId: int("variedadeId").notNull(),
  variedadeNome: varchar("variedadeNome", { length: 128 }).notNull(),
  quantidadePlantas: int("quantidadePlantas").notNull(),
  dataInicioGerminacao: timestamp("dataInicioGerminacao").notNull(),
  dataTransplantioMudas: timestamp("dataTransplantioMudas").notNull(),
  dataTransplantioVeg: timestamp("dataTransplantioVeg").notNull(),
  dataTransplantioMat: timestamp("dataTransplantioMat").notNull(),
  dataColheitaPrevista: timestamp("dataColheitaPrevista").notNull(),
  torreDestinoId: int("torreDestinoId"),
  andarDestinoId: int("andarDestinoId"),
  status: varchar("status", { length: 32 }).notNull().default("planejado"),
  // status: planejado, em_germinacao, em_producao, colhido, cancelado
  /** Contagem operacional na bandeja (mesmo conceito do antigo módulo germinação). */
  germinadas: int("germinadas").notNull().default(0),
  naoGerminadas: int("naoGerminadas").notNull().default(0),
  transplantadasGerminacao: int("transplantadasGerminacao").notNull().default(0),
  /** pendente | germinando | pronto_mudas — só relevante em planejado/em_germinacao */
  germinacaoFase: varchar("germinacaoFase", { length: 32 }).notNull().default("pendente"),
  observacoes: text("observacoes"),
  criadoPorId: int("criadoPorId"),
  criadoPorNome: varchar("criadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PlanoPlantio = typeof planosPlantio.$inferSelect;
export type InsertPlanoPlantio = typeof planosPlantio.$inferInsert;

// ---- Regras de Recomendação (Intelligence) ----
export const recommendationRules = mysqlTable("recommendation_rules", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  nome: varchar("nome", { length: 256 }).notNull(),
  tipo: varchar("tipo", { length: 64 }).notNull(),
  // tipos: risco_atraso, torre_subutilizada, lote_fora_padrao, manutencao_critica,
  //        capacidade_disponivel, sequencia_incompleta, inconsistencia_plano,
  //        desempenho_abaixo, concentracao_risco, oportunidade_antecipacao
  gatilho: text("gatilho").notNull(),
  condicao: text("condicao").notNull(),
  acaoSugerida: text("acaoSugerida").notNull(),
  faseAplicavel: varchar("faseAplicavel", { length: 32 }),
  prioridadePadrao: varchar("prioridadePadrao", { length: 16 }).notNull().default("media"),
  severidadePadrao: varchar("severidadePadrao", { length: 16 }).notNull().default("media"),
  ativo: boolean("ativo").notNull().default(true),
  versao: int("versao").notNull().default(1),
  criadoPorId: int("criadoPorId"),
  criadoPorNome: varchar("criadoPorNome", { length: 128 }),
  aprovadoPorId: int("aprovadoPorId"),
  aprovadoPorNome: varchar("aprovadoPorNome", { length: 128 }),
  fonte: varchar("fonte", { length: 256 }),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type RecommendationRule = typeof recommendationRules.$inferSelect;
export type InsertRecommendationRule = typeof recommendationRules.$inferInsert;

// ---- Alertas Inteligentes ----
export const intelligentAlerts = mysqlTable("intelligent_alerts", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  tipo: varchar("tipo", { length: 64 }).notNull(),
  severidade: varchar("severidade", { length: 16 }).notNull().default("media"),
  // severidade: baixa, media, alta, critica
  prioridade: varchar("prioridade", { length: 16 }).notNull().default("media"),
  // prioridade: baixa, media, alta, urgente
  titulo: varchar("titulo", { length: 512 }).notNull(),
  descricao: text("descricao").notNull(),
  entidadeTipo: varchar("entidadeTipo", { length: 32 }),
  // entidadeTipo: torre, andar, perfil, caixa_agua, manutencao, ciclo, plano, germinacao
  entidadeId: int("entidadeId"),
  entidadeNome: varchar("entidadeNome", { length: 256 }),
  fase: varchar("fase", { length: 32 }),
  origem: varchar("origem", { length: 64 }).notNull().default("motor_regras"),
  // origem: motor_regras, manual
  ruleId: int("ruleId"),
  dadosSnapshot: json("dadosSnapshot"),
  sugestaoAcao: text("sugestaoAcao").notNull(),
  nivelConfianca: varchar("nivelConfianca", { length: 16 }).notNull().default("alta"),
  // nivelConfianca: alta, media, baixa
  status: varchar("status", { length: 16 }).notNull().default("novo"),
  // status: novo, lido, em_andamento, resolvido, ignorado
  lidoPorId: int("lidoPorId"),
  lidoPorNome: varchar("lidoPorNome", { length: 128 }),
  resolvidoPorId: int("resolvidoPorId"),
  resolvidoPorNome: varchar("resolvidoPorNome", { length: 128 }),
  ignoradoPorId: int("ignoradoPorId"),
  ignoradoPorNome: varchar("ignoradoPorNome", { length: 128 }),
  ignoradoMotivo: text("ignoradoMotivo"),
  ignoradoPrazo: timestamp("ignoradoPrazo"),
  gerarTarefa: boolean("gerarTarefa").notNull().default(false),
  tarefaGeradaId: int("tarefaGeradaId"),
  hashUnico: varchar("hashUnico", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type IntelligentAlert = typeof intelligentAlerts.$inferSelect;
export type InsertIntelligentAlert = typeof intelligentAlerts.$inferInsert;

// ---- Eventos de Alerta (Histórico/Auditoria) ----
export const alertEvents = mysqlTable("alert_events", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  alertaId: int("alertaId").notNull(),
  eventoTipo: varchar("eventoTipo", { length: 32 }).notNull(),
  // eventoTipo: criado, lido, em_andamento, resolvido, ignorado, tarefa_criada, reaberto, atualizado
  usuarioId: int("usuarioId"),
  usuarioNome: varchar("usuarioNome", { length: 128 }),
  observacao: text("observacao"),
  dadosExtra: json("dadosExtra"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AlertEvent = typeof alertEvents.$inferSelect;
export type InsertAlertEvent = typeof alertEvents.$inferInsert;

// ---- Estoque (insumos) ----
export const estoqueItens = mysqlTable("estoque_itens", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  categoria: varchar("categoria", { length: 32 }).notNull(),
  nome: varchar("nome", { length: 256 }).notNull(),
  quantidadeTotal: float("quantidadeTotal").notNull().default(0),
  unidadeTipo: varchar("unidadeTipo", { length: 16 }).notNull().default("unidade"),
  /** Consumo por utilização (mesma unidade de `quantidadeTotal`). */
  usoPorEvento: float("usoPorEvento").notNull().default(0),
  /** Intervalo médio em dias entre utilizações (ex.: 7 = semanal). */
  frequenciaDias: float("frequenciaDias").notNull().default(1),
  prazoEntregaDias: int("prazoEntregaDias").notNull().default(7),
  /** Dias antes do esgotamento para sugerir encomenda (além do prazo de entrega). */
  diasMargemCompra: int("diasMargemCompra").notNull().default(7),
  nivelMinimo: float("nivelMinimo"),
  precoUnitario: float("precoUnitario"),
  fornecedor: varchar("fornecedor", { length: 256 }),
  observacoes: text("observacoes"),
  consumoAplicadoAte: timestamp("consumoAplicadoAte"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type EstoqueItemRow = typeof estoqueItens.$inferSelect;
export type InsertEstoqueItem = typeof estoqueItens.$inferInsert;

/** Classes/categorias de estoque por projeto (abas da página Estoque). */
export const estoqueCategorias = mysqlTable(
  "estoque_categorias",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    slug: varchar("slug", { length: 32 }).notNull(),
    nome: varchar("nome", { length: 80 }).notNull(),
    ordem: int("ordem").notNull().default(0),
    padrao: boolean("padrao").notNull().default(false),
    ativo: boolean("ativo").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uq: uniqueIndex("uq_estoque_cat_proj_slug").on(t.projetoId, t.slug),
  }),
);

export type EstoqueCategoriaRow = typeof estoqueCategorias.$inferSelect;
export type InsertEstoqueCategoria = typeof estoqueCategorias.$inferInsert;

/** Rubricas de custo de produção por variedade (R$/planta ou derivados). */
export const custosProducaoItens = mysqlTable("custos_producao_itens", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  /** Null = rubrica do projeto (com ou sem rateio entre variedades). */
  variedadeId: int("variedadeId"),
  grupo: varchar("grupo", { length: 64 }).notNull(),
  rubrica: varchar("rubrica", { length: 160 }).notNull(),
  descricao: text("descricao"),
  modo: mysqlEnum("modo", [
    "calculado",
    "por_planta",
    "por_ciclo",
    "mensal_rateio",
    "rateio_projeto",
  ])
    .notNull()
    .default("por_planta"),
  /** Para `rateio_projeto`: como repartir o valor mensal entre variedades. */
  rateioMetodo: varchar("rateioMetodo", { length: 24 }),
  /** Janela em dias para agregar colheitas quando o método usar dados de colheita. */
  rateioDiasColheita: int("rateioDiasColheita"),
  /** Preço da unidade de compra (R$), ex.: R$/kg — usado com quantidadePorPlanta */
  precoReferencia: decimal("precoReferencia", { precision: 18, scale: 8 }),
  unidadeCompra: varchar("unidadeCompra", { length: 32 }),
  quantidadePorPlanta: decimal("quantidadePorPlanta", { precision: 20, scale: 10 }),
  valorPorPlanta: decimal("valorPorPlanta", { precision: 14, scale: 6 }),
  valorPorCiclo: decimal("valorPorCiclo", { precision: 14, scale: 2 }),
  plantasPorCicloEstimado: int("plantasPorCicloEstimado"),
  valorMensal: decimal("valorMensal", { precision: 14, scale: 2 }),
  plantasMesEstimativa: int("plantasMesEstimativa"),
  ordem: int("ordem").notNull().default(0),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustoProducaoItemRow = typeof custosProducaoItens.$inferSelect;
export type InsertCustoProducaoItem = typeof custosProducaoItens.$inferInsert;

/**
 * Classificação editável do Financeiro Conta Azul (por projeto).
 * `tipo=parcela` → chave = id da parcela CA; `tipo=fornecedor` → chave = nome do fornecedor.
 */
export const financeiroCaClassificacoes = mysqlTable(
  "financeiro_ca_classificacoes",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    tipo: mysqlEnum("tipo", ["parcela", "fornecedor"]).notNull(),
    chave: varchar("chave", { length: 191 }).notNull(),
    rubricaOverride: varchar("rubricaOverride", { length: 191 }),
    centroCustoOverride: varchar("centroCustoOverride", { length: 191 }),
    excluido: boolean("excluido").notNull().default(false),
    nota: text("nota"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uq: uniqueIndex("uq_fin_ca_class_proj_tipo_chave").on(t.projetoId, t.tipo, t.chave),
  }),
);

export type FinanceiroCaClassificacaoRow = typeof financeiroCaClassificacoes.$inferSelect;
export type InsertFinanceiroCaClassificacao = typeof financeiroCaClassificacoes.$inferInsert;

/**
 * Meta por rúbrica Conta Azul (por projeto): custo fixo × variável editável.
 * `comportamentoCusto` null = usar heurística do sistema.
 */
export const financeiroCaRubricasMeta = mysqlTable(
  "financeiro_ca_rubricas_meta",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    rubrica: varchar("rubrica", { length: 191 }).notNull(),
    comportamentoCusto: mysqlEnum("comportamentoCusto", [
      "fixo",
      "variavel",
    ]),
    nota: text("nota"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uq: uniqueIndex("uq_fin_ca_rub_meta_proj_rub").on(t.projetoId, t.rubrica),
  }),
);

export type FinanceiroCaRubricaMetaRow =
  typeof financeiroCaRubricasMeta.$inferSelect;
export type InsertFinanceiroCaRubricaMeta =
  typeof financeiroCaRubricasMeta.$inferInsert;

/** Lançamentos manuais (acrescentar despesa/receita fora do Conta Azul) para relatórios. */
export const financeiroCaAjustesManuais = mysqlTable("financeiro_ca_ajustes_manuais", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  tipo: mysqlEnum("tipo", ["pagar", "receber"]).notNull().default("pagar"),
  descricao: varchar("descricao", { length: 255 }).notNull(),
  contraparte: varchar("contraparte", { length: 191 }),
  rubrica: varchar("rubrica", { length: 191 }).notNull(),
  centroCusto: varchar("centroCusto", { length: 191 }),
  valor: decimal("valor", { precision: 14, scale: 2 }).notNull(),
  dataCompetencia: varchar("dataCompetencia", { length: 10 }),
  dataVencimento: varchar("dataVencimento", { length: 10 }),
  nota: text("nota"),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type FinanceiroCaAjusteManualRow = typeof financeiroCaAjustesManuais.$inferSelect;
export type InsertFinanceiroCaAjusteManual = typeof financeiroCaAjustesManuais.$inferInsert;

/** Colunas extras na projeção de desembolso (além do padrão mês ant. + 3 meses). */
export const financeiroProjecaoColunas = mysqlTable(
  "financeiro_projecao_colunas",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    mesYm: varchar("mesYm", { length: 7 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => ({
    uq: uniqueIndex("uq_fin_proj_col_proj_mes").on(t.projetoId, t.mesYm),
  }),
);

/** Linhas manuais da projeção de desembolso. */
export const financeiroProjecaoLinhas = mysqlTable("financeiro_projecao_linhas", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  descricao: varchar("descricao", { length: 255 }).notNull(),
  fornecedor: varchar("fornecedor", { length: 191 }),
  rubrica: varchar("rubrica", { length: 191 }),
  natureza: mysqlEnum("natureza", ["parcela", "recorrente", "unico", "manual"])
    .notNull()
    .default("manual"),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Overrides de célula (valor / ativo) na projeção. */
export const financeiroProjecaoCelulas = mysqlTable(
  "financeiro_projecao_celulas",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    linhaId: varchar("linhaId", { length: 191 }).notNull(),
    mesYm: varchar("mesYm", { length: 7 }).notNull(),
    valorOverride: decimal("valorOverride", { precision: 14, scale: 2 }),
    ativo: boolean("ativo"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uq: uniqueIndex("uq_fin_proj_cel_proj_linha_mes").on(
      t.projetoId,
      t.linhaId,
      t.mesYm,
    ),
  }),
);

export type FinanceiroProjecaoColunaRow = typeof financeiroProjecaoColunas.$inferSelect;
export type FinanceiroProjecaoLinhaRow = typeof financeiroProjecaoLinhas.$inferSelect;
export type FinanceiroProjecaoCelulaRow = typeof financeiroProjecaoCelulas.$inferSelect;

/**
 * Rúbrica do comparativo marcada como concluída no mês
 * (pago a menos vira saldo liberado e abate o desembolso projetado).
 */
export const financeiroProjecaoRubricasMes = mysqlTable(
  "financeiro_projecao_rubricas_mes",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    mesYm: varchar("mesYm", { length: 7 }).notNull(),
    rubrica: varchar("rubrica", { length: 191 }).notNull(),
    concluida: boolean("concluida").notNull().default(false),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uq: uniqueIndex("uq_fin_proj_rub_proj_mes_rub").on(
      t.projetoId,
      t.mesYm,
      t.rubrica,
    ),
  }),
);

export type FinanceiroProjecaoRubricaMesRow =
  typeof financeiroProjecaoRubricasMes.$inferSelect;

/** Equipes de mão de obra — CLT vs PJ, processamento ou overhead fixo. */
export const custosMoEquipes = mysqlTable("custos_mo_equipes", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  nome: varchar("nome", { length: 160 }).notNull(),
  cargo: varchar("cargo", { length: 120 }),
  codigoFolha: varchar("codigoFolha", { length: 32 }),
  regime: mysqlEnum("regime", ["clt", "pj", "prolabore"]).notNull(),
  finalidade: mysqlEnum("finalidade", ["processamento", "overhead"]).notNull().default("processamento"),
  numPessoas: int("numPessoas").notNull().default(1),
  horasMes: decimal("horasMes", { precision: 10, scale: 2 }).notNull().default("0"),
  custoMensalBase: decimal("custoMensalBase", { precision: 14, scale: 2 }),
  encargosPct: decimal("encargosPct", { precision: 8, scale: 4 }),
  custoMensalTotal: decimal("custoMensalTotal", { precision: 14, scale: 2 }),
  liquidoMensal: decimal("liquidoMensal", { precision: 14, scale: 2 }),
  observacoes: text("observacoes"),
  ordem: int("ordem").notNull().default(0),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustoMoEquipeRow = typeof custosMoEquipes.$inferSelect;
export type InsertCustoMoEquipe = typeof custosMoEquipes.$inferInsert;

/** Preferências de cálculo MO por projeto. */
export const custosMoConfig = mysqlTable("custos_mo_config", {
  projetoId: int("projetoId").primaryKey(),
  usarLiquidoDesembolso: boolean("usarLiquidoDesembolso").notNull().default(false),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Imposto sobre a venda e taxa de cobrança (boleto) — margem líquida das fichas de custo. */
export const custosDeducoesVendaConfig = mysqlTable("custos_deducoes_venda_config", {
  projetoId: int("projetoId").primaryKey(),
  impostoPct: decimal("impostoPct", { precision: 6, scale: 3 }).notNull().default("6"),
  taxaBoletoReais: decimal("taxaBoletoReais", { precision: 10, scale: 2 }).notNull().default("2.19"),
  pctVendasBoleto: decimal("pctVendasBoleto", { precision: 6, scale: 2 }).notNull().default("100"),
  unidadesModo: mysqlEnum("unidadesModo", ["auto", "manual"]).notNull().default("auto"),
  unidadesPorVendaManual: decimal("unidadesPorVendaManual", { precision: 10, scale: 2 }),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustoMoConfigRow = typeof custosMoConfig.$inferSelect;
export type InsertCustoMoConfig = typeof custosMoConfig.$inferInsert;

/**
 * Config de saldos bancários do Financeiro.
 * Saldo consolidado (todas as contas): inicial + data âncora; baixas CA abatem.
 * Campos bradesco* são legado (mesmo significado).
 */
export const financeiroCaConfig = mysqlTable("financeiro_ca_config", {
  projetoId: int("projetoId").primaryKey(),
  contaAzulContaId: varchar("contaAzulContaId", { length: 64 }),
  bradescoContaId: varchar("bradescoContaId", { length: 64 }),
  bradescoSaldoInicial: decimal("bradescoSaldoInicial", { precision: 14, scale: 2 }),
  bradescoSaldoInicialData: varchar("bradescoSaldoInicialData", { length: 10 }),
  saldoBancarioInicial: decimal("saldoBancarioInicial", { precision: 14, scale: 2 }),
  saldoBancarioInicialData: varchar("saldoBancarioInicialData", { length: 10 }),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type FinanceiroCaConfigRow = typeof financeiroCaConfig.$inferSelect;
export type InsertFinanceiroCaConfig = typeof financeiroCaConfig.$inferInsert;

/** Valores comuns de processo industrial (embalagem, minutos MO) por projeto. */
export const custosProdutosProcessoConfig = mysqlTable("custos_produtos_processo_config", {
  projetoId: int("projetoId").primaryKey(),
  embalagemMicroverdeUn: decimal("embalagemMicroverdeUn", { precision: 14, scale: 6 })
    .notNull()
    .default("0.95"),
  embalagemOutrosUn: decimal("embalagemOutrosUn", { precision: 14, scale: 6 })
    .notNull()
    .default("0.60"),
  lavagemReaisKg: decimal("lavagemReaisKg", { precision: 18, scale: 8 }),
  lavagemMinutosUn: decimal("lavagemMinutosUn", { precision: 10, scale: 4 }),
  embalagemMinutosUn: decimal("embalagemMinutosUn", { precision: 10, scale: 4 }),
  corteMinutosUn: decimal("corteMinutosUn", { precision: 10, scale: 4 }),
  adesivoCustoUn: decimal("adesivoCustoUn", { precision: 14, scale: 6 }),
  regimeMoPadrao: mysqlEnum("regimeMoPadrao", ["clt", "pj", "qualquer"])
    .notNull()
    .default("qualquer"),
  incluirLavagem: boolean("incluirLavagem").notNull().default(true),
  incluirCorte: boolean("incluirCorte").notNull().default(false),
  incluirAdesivo: boolean("incluirAdesivo").notNull().default(true),
  logisticaPercentualPadrao: decimal("logisticaPercentualPadrao", { precision: 6, scale: 2 })
    .notNull()
    .default("15"),
  linhaProcessoJson: text("linhaProcessoJson"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustoProdutoProcessoConfigRow = typeof custosProdutosProcessoConfig.$inferSelect;
export type InsertCustoProdutoProcessoConfig = typeof custosProdutosProcessoConfig.$inferInsert;

/** Modelos de linha de processo (folhosas, legumes, etc.) — um projeto pode ter vários. */
export const custosProdutosProcessoModelos = mysqlTable(
  "custos_produtos_processo_modelos",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    nome: varchar("nome", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    descricao: text("descricao"),
    familia: mysqlEnum("familia", ["folhosas", "legumes", "microverdes", "flores", "outros"])
      .notNull()
      .default("folhosas"),
    isDefault: boolean("isDefault").notNull().default(false),
    kgReferenciaMes: decimal("kgReferenciaMes", { precision: 14, scale: 4 }),
    embalagemMicroverdeUn: decimal("embalagemMicroverdeUn", { precision: 14, scale: 6 })
      .notNull()
      .default("0.95"),
    embalagemOutrosUn: decimal("embalagemOutrosUn", { precision: 14, scale: 6 })
      .notNull()
      .default("0.60"),
    lavagemReaisKg: decimal("lavagemReaisKg", { precision: 18, scale: 8 }),
    corteMinutosUn: decimal("corteMinutosUn", { precision: 10, scale: 4 }),
    embalagemMinutosUn: decimal("embalagemMinutosUn", { precision: 10, scale: 4 }),
    adesivoCustoUn: decimal("adesivoCustoUn", { precision: 14, scale: 6 }),
    regimeMoPadrao: mysqlEnum("regimeMoPadrao", ["clt", "pj", "qualquer"])
      .notNull()
      .default("qualquer"),
    incluirAdesivo: boolean("incluirAdesivo").notNull().default(true),
    linhaProcessoJson: text("linhaProcessoJson"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    uqSlug: uniqueIndex("uq_processo_modelo_slug").on(t.projetoId, t.slug),
  }),
);

export type CustoProdutoProcessoModeloRow = typeof custosProdutosProcessoModelos.$inferSelect;
export type InsertCustoProdutoProcessoModelo = typeof custosProdutosProcessoModelos.$inferInsert;

/** Classificação manual por produto comercial (perfil de processo, kg/un). */
export const custosProdutosComercialMap = mysqlTable(
  "custos_produtos_comercial_map",
  {
    projetoId: int("projetoId").notNull(),
    produtoComercialId: varchar("produtoComercialId", { length: 64 }).notNull(),
    categoriaCusto: varchar("categoriaCusto", { length: 32 }).notNull().default("outros"),
    perfilProcesso: varchar("perfilProcesso", { length: 48 }).notNull().default("colheita_embalagem"),
    kgPorUnidade: decimal("kgPorUnidade", { precision: 20, scale: 10 }),
    modoCompraMp: mysqlEnum("modoCompraMp", ["kg", "unidade"]).default("kg"),
    processoModeloId: int("processoModeloId"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.projetoId, t.produtoComercialId] }),
  }),
);

export type CustoProdutoComercialMapRow = typeof custosProdutosComercialMap.$inferSelect;
export type InsertCustoProdutoComercialMap = typeof custosProdutosComercialMap.$inferInsert;

/** Ficha de custo por produto/SKU vendido. */
export const custosProdutosFichas = mysqlTable("custos_produtos_fichas", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  /** Ficha legada preservada para histórico, fora do catálogo operacional. */
  consolidadaEmFichaId: int("consolidadaEmFichaId"),
  tipo: mysqlEnum("tipo", ["producao_propria", "revenda_processada", "mix", "manual"])
    .notNull()
    .default("manual"),
  categoria: varchar("categoria", { length: 32 }).notNull().default("outros"),
  nome: varchar("nome", { length: 200 }).notNull(),
  produtoComercialId: varchar("produtoComercialId", { length: 64 }),
  unidadeVenda: varchar("unidadeVenda", { length: 32 }).notNull().default("unidade"),
  precoVendaReferencia: decimal("precoVendaReferencia", { precision: 14, scale: 2 }),
  precoVendaReferenciaModo: mysqlEnum("precoVendaReferenciaModo", ["automatico", "manual"])
    .notNull()
    .default("automatico"),
  precoCompraKg: decimal("precoCompraKg", { precision: 18, scale: 8 }),
  /** Até 3 orçamentos R$/kg — precoCompraKg = média automática. */
  orcamentosCompraKg: text("orcamentosCompraKg"),
  custoCompraUn: decimal("custoCompraUn", { precision: 14, scale: 6 }),
  modoCompraMp: mysqlEnum("modoCompraMp", ["kg", "unidade"]).default("kg"),
  /** Unidades de MP (cabeça, caixa…) consumidas por unidade vendida — modo compra/un. */
  unidadesMpPorUnidade: decimal("unidadesMpPorUnidade", { precision: 10, scale: 4 }),
  kgPorUnidadeCompra: decimal("kgPorUnidadeCompra", { precision: 20, scale: 10 }),
  kgBrutoPorUnidade: decimal("kgBrutoPorUnidade", { precision: 20, scale: 10 }),
  perdaLavagemPct: decimal("perdaLavagemPct", { precision: 8, scale: 4 }),
  perdaDescasquePct: decimal("perdaDescasquePct", { precision: 8, scale: 4 }),
  perdaSelecaoPct: decimal("perdaSelecaoPct", { precision: 8, scale: 4 }),
  variedadeId: int("variedadeId"),
  kgColhidoPorPlanta: decimal("kgColhidoPorPlanta", { precision: 20, scale: 10 }),
  kgProducaoPorUnidade: decimal("kgProducaoPorUnidade", { precision: 20, scale: 10 }),
  /** Insumo dono do preço de compra (e perdas padrão). Null = usa campos da própria ficha. */
  insumoId: int("insumoId"),
  observacoes: text("observacoes"),
  ordem: int("ordem").notNull().default(0),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  produtoPorProjeto: uniqueIndex("uq_ficha_projeto_produto").on(t.projetoId, t.produtoComercialId),
}));

/** Insumo comprado (vegetal, folha…): dono único do preço de compra e perdas padrão. */
export const custosInsumos = mysqlTable("custos_insumos", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  nome: varchar("nome", { length: 200 }).notNull(),
  modoCompra: mysqlEnum("modoCompra", ["kg", "unidade"]).notNull().default("kg"),
  /** R$/kg (modo kg) ou R$/unidade de compra (modo unidade). */
  preco: decimal("preco", { precision: 18, scale: 8 }),
  kgPorUnidadeCompra: decimal("kgPorUnidadeCompra", { precision: 20, scale: 10 }),
  perdaLavagemPct: decimal("perdaLavagemPct", { precision: 8, scale: 4 }),
  perdaDescasquePct: decimal("perdaDescasquePct", { precision: 8, scale: 4 }),
  perdaSelecaoPct: decimal("perdaSelecaoPct", { precision: 8, scale: 4 }),
  fornecedor: varchar("fornecedor", { length: 160 }),
  precoAtualizadoEm: timestamp("precoAtualizadoEm"),
  observacoes: text("observacoes"),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustoInsumoRow = typeof custosInsumos.$inferSelect;
export type InsertCustoInsumo = typeof custosInsumos.$inferInsert;

/** Histórico de cotações/preços de cada insumo. */
export const custosInsumosPrecos = mysqlTable("custos_insumos_precos", {
  id: int("id").autoincrement().primaryKey(),
  insumoId: int("insumoId").notNull(),
  preco: decimal("preco", { precision: 18, scale: 8 }).notNull(),
  fornecedor: varchar("fornecedor", { length: 160 }),
  origem: varchar("origem", { length: 32 }).notNull().default("manual"),
  criadoPorNome: varchar("criadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Produto usado em receita de mix → insumo que dá o preço (insumoId null = nenhum, sem sugestão automática). */
export const custosInsumosComponentes = mysqlTable(
  "custos_insumos_componentes",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    produtoComercialId: varchar("produtoComercialId", { length: 64 }).notNull(),
    insumoId: int("insumoId"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    uqProjetoProduto: uniqueIndex("uq_custos_insumos_componentes").on(t.projetoId, t.produtoComercialId),
  }),
);

export type CustoInsumoPrecoRow = typeof custosInsumosPrecos.$inferSelect;
export type InsertCustoInsumoPreco = typeof custosInsumosPrecos.$inferInsert;

export type CustoProdutoFichaRow = typeof custosProdutosFichas.$inferSelect;
export type InsertCustoProdutoFicha = typeof custosProdutosFichas.$inferInsert;

export const custosProdutosComponentes = mysqlTable("custos_produtos_componentes", {
  id: int("id").autoincrement().primaryKey(),
  fichaId: int("fichaId").notNull(),
  tipo: mysqlEnum("tipo", ["variedade", "estoque", "produto_comercial", "manual", "ficha"])
    .notNull()
    .default("manual"),
  variedadeId: int("variedadeId"),
  estoqueItemId: int("estoqueItemId"),
  produtoComercialId: varchar("produtoComercialId", { length: 64 }),
  componenteFichaId: int("componenteFichaId"),
  nomeManual: varchar("nomeManual", { length: 200 }),
  quantidadePorUnidade: decimal("quantidadePorUnidade", { precision: 20, scale: 10 }).notNull(),
  unidadeComponente: varchar("unidadeComponente", { length: 32 }).notNull().default("kg"),
  custoUnitarioManual: decimal("custoUnitarioManual", { precision: 18, scale: 8 }),
  ordem: int("ordem").notNull().default(0),
});

export type CustoProdutoComponenteRow = typeof custosProdutosComponentes.$inferSelect;
export type InsertCustoProdutoComponente = typeof custosProdutosComponentes.$inferInsert;

export const custosProdutosEtapas = mysqlTable("custos_produtos_etapas", {
  id: int("id").autoincrement().primaryKey(),
  fichaId: int("fichaId").notNull(),
  tipo: mysqlEnum("tipo", [
    "lavagem",
    "descasque_corte",
    "embalagem",
    "adesivo",
    "mao_de_obra",
    "logistica",
    "outros",
  ])
    .notNull()
    .default("outros"),
  nome: varchar("nome", { length: 160 }).notNull(),
  custoPorUnidade: decimal("custoPorUnidade", { precision: 14, scale: 6 }).notNull().default("0"),
  custoPorKgProcessado: decimal("custoPorKgProcessado", { precision: 18, scale: 8 }),
  custoPercentual: decimal("custoPercentual", { precision: 8, scale: 4 }),
  minutosPorUnidade: decimal("minutosPorUnidade", { precision: 10, scale: 4 }),
  regimeMo: mysqlEnum("regimeMo", ["clt", "pj", "qualquer"]).notNull().default("qualquer"),
  ordem: int("ordem").notNull().default(0),
});

export type CustoProdutoEtapaRow = typeof custosProdutosEtapas.$inferSelect;
export type InsertCustoProdutoEtapa = typeof custosProdutosEtapas.$inferInsert;

export const custosRentabilidadePeriodos = mysqlTable("custos_rentabilidade_periodos", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  titulo: varchar("titulo", { length: 160 }).notNull(),
  inicio: date("inicio").notNull(),
  fim: date("fim").notNull(),
  custoOperacionalTotal: decimal("custoOperacionalTotal", { precision: 14, scale: 2 }),
  usarCustoSugerido: boolean("usarCustoSugerido").notNull().default(true),
  modoOverhead: mysqlEnum("modoOverhead", ["itens", "sugerido", "manual"]).notNull().default("itens"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustoRentabilidadePeriodoRow = typeof custosRentabilidadePeriodos.$inferSelect;
export type InsertCustoRentabilidadePeriodo = typeof custosRentabilidadePeriodos.$inferInsert;

export const custosRentabilidadeLinhas = mysqlTable("custos_rentabilidade_linhas", {
  id: int("id").autoincrement().primaryKey(),
  periodoId: int("periodoId").notNull(),
  fichaId: int("fichaId"),
  nomeProduto: varchar("nomeProduto", { length: 200 }).notNull(),
  quantidade: decimal("quantidade", { precision: 20, scale: 6 }).notNull().default("0"),
  receitaTotal: decimal("receitaTotal", { precision: 14, scale: 2 }).notNull().default("0"),
  custoUnitarioManual: decimal("custoUnitarioManual", { precision: 18, scale: 8 }),
  observacoes: text("observacoes"),
  ordem: int("ordem").notNull().default(0),
});

export type CustoRentabilidadeLinhaRow = typeof custosRentabilidadeLinhas.$inferSelect;
export type InsertCustoRentabilidadeLinha = typeof custosRentabilidadeLinhas.$inferInsert;

/** Itens de overhead curados por período (import CA, modelos, manual). */
export const custosRentabilidadeOverheadItens = mysqlTable("custos_rentabilidade_overhead_itens", {
  id: int("id").autoincrement().primaryKey(),
  periodoId: int("periodoId").notNull(),
  origem: mysqlEnum("origem", ["manual", "conta_azul", "modelo_compartilhados", "modelo_mo"])
    .notNull()
    .default("manual"),
  contaAzulParcelaId: varchar("contaAzulParcelaId", { length: 64 }),
  refModeloId: int("refModeloId"),
  grupo: varchar("grupo", { length: 64 }).notNull(),
  rubrica: varchar("rubrica", { length: 160 }).notNull(),
  descricao: text("descricao"),
  valorOriginal: decimal("valorOriginal", { precision: 14, scale: 2 }),
  valor: decimal("valor", { precision: 14, scale: 2 }).notNull(),
  incluido: boolean("incluido").notNull().default(true),
  ordem: int("ordem").notNull().default(0),
});

export type CustoRentabilidadeOverheadItemRow = typeof custosRentabilidadeOverheadItens.$inferSelect;
export type InsertCustoRentabilidadeOverheadItem = typeof custosRentabilidadeOverheadItens.$inferInsert;

/** Análises de imagens do cultivo (visão computacional). */
export const visionCultivoAnalyses = mysqlTable("vision_cultivo_analyses", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  createdByUserId: int("createdByUserId").notNull(),
  torreSlug: varchar("torreSlug", { length: 64 }),
  variedadeNome: varchar("variedadeNome", { length: 256 }),
  contextoNotas: varchar("contextoNotas", { length: 512 }),
  mimeType: varchar("mimeType", { length: 64 }).notNull().default("image/jpeg"),
  imageSha256: varchar("imageSha256", { length: 64 }).notNull(),
  resultadoJson: json("resultadoJson").notNull(),
  modeloVersao: varchar("modeloVersao", { length: 32 }).notNull().default("stub-v1"),
  storageKey: varchar("storageKey", { length: 512 }),
  imagemArmazenada: text("imagemArmazenada"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type VisionCultivoAnalysisRow = typeof visionCultivoAnalyses.$inferSelect;
export type InsertVisionCultivoAnalysis = typeof visionCultivoAnalyses.$inferInsert;

/** Amostras rotuladas para treino supervisionado do modelo de visão. */
export const visionTrainingSamples = mysqlTable("vision_training_samples", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  analysisId: int("analysisId"),
  createdByUserId: int("createdByUserId").notNull(),
  rotuloPrincipal: varchar("rotuloPrincipal", { length: 64 }).notNull(),
  rotulosExtras: json("rotulosExtras"),
  splitTreino: mysqlEnum("splitTreino", ["treino", "validacao", "teste"]).notNull().default("treino"),
  imagemSha256: varchar("imagemSha256", { length: 64 }).notNull(),
  imagemBase64: text("imagemBase64").notNull(),
  mimeType: varchar("mimeType", { length: 64 }).notNull().default("image/jpeg"),
  confirmadoPorAdmin: boolean("confirmadoPorAdmin").notNull().default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type VisionTrainingSampleRow = typeof visionTrainingSamples.$inferSelect;
export type InsertVisionTrainingSample = typeof visionTrainingSamples.$inferInsert;

// ---- Prestação de serviços de terceiros (acesso público por CPF) ----

/** Prestador de serviço avulso (sem login na plataforma). */
export const terceirosPrestadores = mysqlTable(
  "terceiros_prestadores",
  {
    id: int("id").autoincrement().primaryKey(),
    /** CPF só dígitos (11). */
    cpf: varchar("cpf", { length: 11 }).notNull(),
    nomeCompleto: varchar("nomeCompleto", { length: 255 }).notNull(),
    /** Token de sessão após identificar CPF+nome. */
    acessoToken: varchar("acessoToken", { length: 64 }).notNull(),
    /**
     * Diária combinada para 8h (null = padrão global R$ 90).
     * Valor/hora = diariaBase ÷ 8.
     */
    diariaBase: decimal("diariaBase", { precision: 10, scale: 2 }),
    /**
     * acordo_mensal = valor mensal fechado ÷ horas esperadas do mês.
     * regra_atual = diária, hora avulsa ou outra regra já cadastrada.
     */
    modeloPagamento: varchar("modeloPagamento", { length: 32 }).notNull().default("regra_atual"),
    /**
     * Pausa diária descontada das horas: 30 ou 60 (padrão 60).
     */
    pausaMinutos: int("pausaMinutos").notNull().default(60),
    /** Observação operacional (acordo de diária, almoço, etc.). */
    observacao: text("observacao"),
    ativo: boolean("ativo").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uqCpf: uniqueIndex("uq_terceiros_prestadores_cpf").on(t.cpf),
    uqToken: uniqueIndex("uq_terceiros_prestadores_token").on(t.acessoToken),
  }),
);

export type TerceiroPrestadorRow = typeof terceirosPrestadores.$inferSelect;
export type InsertTerceiroPrestador = typeof terceirosPrestadores.$inferInsert;

/** Registro diário de entrada/saída do prestador. */
export const terceirosRegistros = mysqlTable(
  "terceiros_registros",
  {
    id: int("id").autoincrement().primaryKey(),
    prestadorId: int("prestadorId").notNull(),
    /** YYYY-MM-DD (America/Sao_Paulo). */
    dataServico: varchar("dataServico", { length: 10 }).notNull(),
    /** HH:mm */
    horaEntrada: varchar("horaEntrada", { length: 5 }).notNull(),
    /** HH:mm */
    horaSaida: varchar("horaSaida", { length: 5 }).notNull(),
    /**
     * Override do almoço na empresa (só os R$ 25).
     * null = automático (11h–13h); true = sem R$ 25; false = não almoçou (mantém os R$ 25).
     * O prestador só pode gravar false, e apenas quando o horário cai na regra.
     */
    almocouNaEmpresaOverride: boolean("almocouNaEmpresaOverride"),
    /**
     * Override admin legado da pausa (boolean).
     * Preferir minutosDescansoOverride. false = não desconta; true = 1h; null = padrão.
     */
    descontaDescansoOverride: boolean("descontaDescansoOverride"),
    /**
     * Override admin da pausa em minutos: null = padrão do prestador;
     * 0 = não descontar; 30 ou 60 = forçar.
     */
    minutosDescansoOverride: int("minutosDescansoOverride"),
    /** null = em aberto; preenchido quando admin marca como pago. */
    pagoAt: timestamp("pagoAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uqDia: uniqueIndex("uq_terceiros_registros_prest_dia").on(
      t.prestadorId,
      t.dataServico,
    ),
  }),
);

export type TerceiroRegistroRow = typeof terceirosRegistros.$inferSelect;
export type InsertTerceiroRegistro = typeof terceirosRegistros.$inferInsert;

/** Histórico de ajustes feitos pelo admin em um registro do PJ. */
export const terceirosAjustes = mysqlTable("terceiros_ajustes", {
  id: int("id").autoincrement().primaryKey(),
  registroId: int("registroId").notNull(),
  prestadorId: int("prestadorId").notNull(),
  /** horario | alimentacao */
  tipo: varchar("tipo", { length: 32 }).notNull(),
  /** Texto legível do que mudou (visível ao PJ). */
  descricao: text("descricao").notNull(),
  /** Snapshot JSON opcional (antes/depois). */
  detalheJson: text("detalheJson"),
  adminUserId: int("adminUserId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type TerceiroAjusteRow = typeof terceirosAjustes.$inferSelect;
export type InsertTerceiroAjuste = typeof terceirosAjustes.$inferInsert;

/** Valor mensal fechado do prestador, com vigência. */
export const terceirosAcordos = mysqlTable(
  "terceiros_acordos",
  {
    id: int("id").autoincrement().primaryKey(),
    prestadorId: int("prestadorId").notNull(),
    valorMensal: decimal("valorMensal", { precision: 10, scale: 2 }).notNull(),
    /** Primeiro dia em que este valor vale (AAAA-MM-DD). */
    vigenciaInicio: varchar("vigenciaInicio", { length: 10 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => ({
    uqVigencia: uniqueIndex("uq_terceiros_acordos_prest_vigencia").on(
      t.prestadorId,
      t.vigenciaInicio,
    ),
  }),
);

export type TerceiroAcordoRow = typeof terceirosAcordos.$inferSelect;
export type InsertTerceiroAcordo = typeof terceirosAcordos.$inferInsert;

/** Feriado ou dia sem expediente: sai das horas esperadas. */
export const terceirosDiasSemExpediente = mysqlTable("terceiros_dias_sem_expediente", {
  data: varchar("data", { length: 10 }).primaryKey(),
  motivo: varchar("motivo", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type TerceiroDiaSemExpedienteRow = typeof terceirosDiasSemExpediente.$inferSelect;

/** Pagamento do período (dia 15 ou fim do mês), sem mexer nos registros diários. */
export const terceirosPeriodosPagos = mysqlTable(
  "terceiros_periodos_pagos",
  {
    id: int("id").autoincrement().primaryKey(),
    prestadorId: int("prestadorId").notNull(),
    periodoInicio: varchar("periodoInicio", { length: 10 }).notNull(),
    periodoFim: varchar("periodoFim", { length: 10 }).notNull(),
    pagoAt: timestamp("pagoAt").defaultNow().notNull(),
  },
  t => ({
    uqPeriodo: uniqueIndex("uq_terceiros_periodos_pagos").on(
      t.prestadorId,
      t.periodoInicio,
      t.periodoFim,
    ),
  }),
);

export type TerceiroPeriodoPagoRow = typeof terceirosPeriodosPagos.$inferSelect;

/** Cabeçalho de NF de compra (XML importado ou sync Conta Azul). */
export const compraNf = mysqlTable(
  "compra_nf",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    chaveAcesso: varchar("chaveAcesso", { length: 44 }),
    numero: varchar("numero", { length: 32 }),
    serie: varchar("serie", { length: 8 }),
    dataEmissao: varchar("dataEmissao", { length: 10 }).notNull(),
    fornecedorNome: varchar("fornecedorNome", { length: 255 }).notNull(),
    fornecedorCnpj: varchar("fornecedorCnpj", { length: 18 }),
    fornecedorIdCa: varchar("fornecedorIdCa", { length: 64 }),
    valorTotal: decimal("valorTotal", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    externalIdCa: varchar("externalIdCa", { length: 64 }),
    fonte: mysqlEnum("fonte", ["xml", "conta_azul", "manual"])
      .notNull()
      .default("xml"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => ({
    uqChave: uniqueIndex("uq_compra_nf_proj_chave").on(t.projetoId, t.chaveAcesso),
    uqCa: uniqueIndex("uq_compra_nf_proj_ca").on(t.projetoId, t.externalIdCa),
  }),
);

export type CompraNfRow = typeof compraNf.$inferSelect;
export type InsertCompraNf = typeof compraNf.$inferInsert;
export type CompraNfFonte = CompraNfRow["fonte"];

/** Itens de NF de compra (produto × qtd × unidade). */
export const compraNfItens = mysqlTable("compra_nf_itens", {
  id: int("id").autoincrement().primaryKey(),
  compraNfId: int("compraNfId").notNull(),
  projetoId: int("projetoId").notNull(),
  nItem: int("nItem"),
  codigo: varchar("codigo", { length: 64 }),
  descricao: varchar("descricao", { length: 512 }).notNull(),
  quantidade: decimal("quantidade", { precision: 14, scale: 4 })
    .notNull()
    .default("0"),
  unidade: varchar("unidade", { length: 16 }),
  valorUnitario: decimal("valorUnitario", { precision: 14, scale: 4 }),
  valorTotal: decimal("valorTotal", { precision: 14, scale: 2 })
    .notNull()
    .default("0"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type CompraNfItemDbRow = typeof compraNfItens.$inferSelect;
export type InsertCompraNfItem = typeof compraNfItens.$inferInsert;

/** Subscriptions Web Push por aparelho/usuário. */
export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  endpoint: text("endpoint").notNull(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 128 }).notNull(),
  userAgent: varchar("userAgent", { length: 512 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type InsertPushSubscription = typeof pushSubscriptions.$inferInsert;

/**
 * Preferências de notificação por usuário.
 * `categorias` é JSON `{ operacional: true, financeiro: false, ... }`.
 */
export const pushPreferencias = mysqlTable("push_preferencias", {
  userId: int("userId").primaryKey(),
  ativo: boolean("ativo").notNull().default(true),
  categorias: json("categorias").$type<Record<string, boolean>>().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PushPreferenciaRow = typeof pushPreferencias.$inferSelect;
export type InsertPushPreferencia = typeof pushPreferencias.$inferInsert;

const bpfLongtext = customType<{ data: string }>({
  dataType() {
    return "longtext";
  },
});

/** Versão oficial dos POP/FIT, compartilhada pela fazenda. */
export const bpfEstado = mysqlTable("bpf_estado", {
  id: int("id").primaryKey(),
  conteudoJson: bpfLongtext("conteudoJson").notNull(),
  atualizadoPorId: int("atualizadoPorId"),
  atualizadoPorNome: varchar("atualizadoPorNome", { length: 255 }),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Texto das revisões, sem as fotos, para saber quem alterou. */
export const bpfRevisoes = mysqlTable("bpf_revisoes", {
  id: int("id").autoincrement().primaryKey(),
  resumo: varchar("resumo", { length: 255 }).notNull(),
  conteudoJson: bpfLongtext("conteudoJson").notNull(),
  userId: int("userId"),
  userName: varchar("userName", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/**
 * Pedidos de alteração de código/UI feitos pelo agente externo.
 * O Cursor (skill/comando FUP) consome via /api/cursor-bridge.
 */
export const solicitacoesAlteracaoSistema = mysqlTable("solicitacoes_alteracao_sistema", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  solicitadoPorId: int("solicitadoPorId").notNull(),
  solicitadoPorNome: varchar("solicitadoPorNome", { length: 255 }),
  pedido: text("pedido").notNull(),
  contextoConversacao: text("contextoConversacao"),
  /** pendente | em_execucao | concluida | falhou | cancelada */
  status: varchar("status", { length: 32 }).notNull().default("pendente"),
  resultado: text("resultado"),
  erro: text("erro"),
  commitSha: varchar("commitSha", { length: 64 }),
  claimedAt: timestamp("claimedAt"),
  concluidoAt: timestamp("concluidoAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SolicitacaoAlteracaoSistema = typeof solicitacoesAlteracaoSistema.$inferSelect;
export type InsertSolicitacaoAlteracaoSistema = typeof solicitacoesAlteracaoSistema.$inferInsert;

// ---- Acompanhamento de testes (ex.: Chlorella) ----
export const testesExperimentos = mysqlTable(
  "testes_experimentos",
  {
    id: int("id").autoincrement().primaryKey(),
    slug: varchar("slug", { length: 64 }).notNull(),
    titulo: varchar("titulo", { length: 255 }).notNull(),
    produto: varchar("produto", { length: 255 }).notNull(),
    /** ativo | pausado | concluido */
    status: varchar("status", { length: 32 }).notNull().default("ativo"),
    protocoloResumo: text("protocoloResumo"),
    doseAlvoMlPorL: float("doseAlvoMlPorL").notNull().default(0.2),
    intervaloLembreteDias: int("intervaloLembreteDias").notNull().default(2),
    notas: text("notas"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({
    uqSlug: uniqueIndex("uq_testes_experimentos_slug").on(table.slug),
  }),
);

export type TesteExperimento = typeof testesExperimentos.$inferSelect;
export type InsertTesteExperimento = typeof testesExperimentos.$inferInsert;

export const testeParcelas = mysqlTable("teste_parcelas", {
  id: int("id").autoincrement().primaryKey(),
  testeId: int("testeId").notNull(),
  /** microverdes | alface */
  cultura: varchar("cultura", { length: 32 }).notNull(),
  variedadeNome: varchar("variedadeNome", { length: 128 }).notNull(),
  variedadeId: int("variedadeId"),
  /** false = fora do ensaio (mantém histórico) */
  ativo: boolean("ativo").notNull().default(true),
  /** Microverdes: dias no escuro */
  diasEscuro: int("diasEscuro"),
  /** Microverdes: dias sob fotoperíodo / iluminação */
  diasFotoperiodo: int("diasFotoperiodo"),
  /** Horas de luz por dia (fotoperíodo) */
  horasLuz: int("horasLuz"),
  /** Alface: dias por fase */
  diasMudas: int("diasMudas"),
  diasVegetativa: int("diasVegetativa"),
  diasMaturacao: int("diasMaturacao"),
  biomassaEsperadaGramas: float("biomassaEsperadaGramas"),
  biomassaObservadaGramas: float("biomassaObservadaGramas"),
  dataInicio: date("dataInicio"),
  dataColheita: date("dataColheita"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type TesteParcela = typeof testeParcelas.$inferSelect;
export type InsertTesteParcela = typeof testeParcelas.$inferInsert;

export const testeDosagens = mysqlTable("teste_dosagens", {
  id: int("id").autoincrement().primaryKey(),
  testeId: int("testeId").notNull(),
  /** microverdes | alface — uma dosagem vale para todas as variedades da cultura */
  cultura: varchar("cultura", { length: 32 }).notNull(),
  /** Alface: mudas | vegetativa | maturacao. Microverdes: null */
  fase: varchar("fase", { length: 32 }),
  /** tanque | primeira_rega_pre_escuro */
  tipoAplicacao: varchar("tipoAplicacao", { length: 48 }).notNull().default("tanque"),
  doseMlPorL: float("doseMlPorL").notNull(),
  volumeTanqueLitros: int("volumeTanqueLitros").notNull(),
  doseTotalMl: float("doseTotalMl").notNull(),
  dataAplicacao: date("dataAplicacao").notNull(),
  proximaPrevista: date("proximaPrevista"),
  observacoes: text("observacoes"),
  registradoPorId: int("registradoPorId"),
  registradoPorNome: varchar("registradoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type TesteDosagem = typeof testeDosagens.$inferSelect;
export type InsertTesteDosagem = typeof testeDosagens.$inferInsert;

// ---- Perdas de processamento (yield natural × avaria) — por produto comercial ----
export const processamentoPerdaPadroes = mysqlTable(
  "processamento_perda_padroes",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    /** Produto do catálogo comercial (cenoura, batata, etc.). */
    produtoComercialId: varchar("produtoComercialId", { length: 64 }).notNull(),
    produtoNome: varchar("produtoNome", { length: 200 }).notNull(),
    /** % de perda natural esperada (ex.: 22 = 22% casca/pontas). */
    perdaNaturalPct: float("perdaNaturalPct").notNull().default(0),
    observacoes: text("observacoes"),
    updatedById: int("updatedById"),
    updatedByNome: varchar("updatedByNome", { length: 128 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    uniqProjetoProduto: uniqueIndex("proc_perda_padrao_projeto_prod").on(
      t.projetoId,
      t.produtoComercialId,
    ),
  }),
);

export type ProcessamentoPerdaPadrao = typeof processamentoPerdaPadroes.$inferSelect;
export type InsertProcessamentoPerdaPadrao = typeof processamentoPerdaPadroes.$inferInsert;

export const processamentoPerdaLancamentos = mysqlTable("processamento_perda_lancamentos", {
  id: int("id").autoincrement().primaryKey(),
  projetoId: int("projetoId").notNull(),
  produtoComercialId: varchar("produtoComercialId", { length: 64 }).notNull(),
  produtoNome: varchar("produtoNome", { length: 200 }).notNull(),
  /** natural | avaria */
  tipo: varchar("tipo", { length: 16 }).notNull(),
  dataProcesso: date("dataProcesso").notNull(),
  kgEntrada: float("kgEntrada").notNull().default(0),
  kgSaidaBoa: float("kgSaidaBoa").notNull().default(0),
  kgPerda: float("kgPerda").notNull().default(0),
  /** Etapa do fluxo (corte, lavagem, etc.). */
  etapa: varchar("etapa", { length: 48 }),
  /** Causa (só avaria). */
  causa: varchar("causa", { length: 48 }),
  observacoes: text("observacoes"),
  criadoPorId: int("criadoPorId"),
  criadoPorNome: varchar("criadoPorNome", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ProcessamentoPerdaLancamento = typeof processamentoPerdaLancamentos.$inferSelect;
export type InsertProcessamentoPerdaLancamento = typeof processamentoPerdaLancamentos.$inferInsert;

// ---- Ciclo recorrente de 14 dias (água contínua da caixa principal) ----
export const cicloRecorrenteProtocolos = mysqlTable(
  "ciclo_recorrente_protocolos",
  {
    id: int("id").autoincrement().primaryKey(),
    projetoId: int("projetoId").notNull(),
    /** Caixa principal; o químico vale para o volume que circula com as conectadas. */
    caixaAguaId: int("caixaAguaId").notNull(),
    nome: varchar("nome", { length: 128 }).notNull(),
    /** YYYY-MM-DD (America/Manaus) do dia 0. */
    ancoraData: varchar("ancoraData", { length: 10 }).notNull(),
    /** NULL = volume da caixa principal cadastrado. */
    volumeLitros: int("volumeLitros"),
    ativo: boolean("ativo").notNull().default(true),
    /** ligado | desligado */
    uvEstado: varchar("uvEstado", { length: 16 }).notNull().default("ligado"),
    uvOffInicio: timestamp("uvOffInicio"),
    uvPodeLigarEm: timestamp("uvPodeLigarEm"),
    uvReligadoEm: timestamp("uvReligadoEm"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    uqProjetoCaixa: uniqueIndex("uq_ciclo_recorrente_projeto_caixa").on(t.projetoId, t.caixaAguaId),
  }),
);

export type CicloRecorrenteProtocolo = typeof cicloRecorrenteProtocolos.$inferSelect;

export const cicloRecorrenteEventos = mysqlTable("ciclo_recorrente_eventos", {
  id: int("id").autoincrement().primaryKey(),
  protocoloId: int("protocoloId").notNull(),
  projetoId: int("projetoId").notNull(),
  /** correcao_ph | aplicacao | uv_religado | ancora_redefinida | volume_alterado | protocolo_ativado */
  tipo: varchar("tipo", { length: 32 }).notNull(),
  /** hidroxido_potassio | infinito | cercobin | thyper | h2o2 */
  produto: varchar("produto", { length: 32 }),
  produtoNome: varchar("produtoNome", { length: 128 }),
  dose: varchar("dose", { length: 64 }),
  volumeLitros: int("volumeLitros"),
  phAntes: float("phAntes"),
  phFinal: float("phFinal"),
  phConfirmadoEm: timestamp("phConfirmadoEm"),
  dataHora: timestamp("dataHora").notNull(),
  diaCiclo: int("diaCiclo"),
  cicloInicio: varchar("cicloInicio", { length: 10 }),
  uvOffInicio: timestamp("uvOffInicio"),
  uvPodeLigarEm: timestamp("uvPodeLigarEm"),
  uvReligadoEm: timestamp("uvReligadoEm"),
  operadorId: int("operadorId"),
  operadorNome: varchar("operadorNome", { length: 128 }),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type CicloRecorrenteEvento = typeof cicloRecorrenteEventos.$inferSelect;
