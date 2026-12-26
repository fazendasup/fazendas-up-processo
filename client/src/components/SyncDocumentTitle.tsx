import { useEffect } from "react";
import { useLocation } from "wouter";

const BASE = "Fazendas Up";

const STATIC: Record<string, string> = {
  "/": "Início",
  "/login": "Entrar",
  "/privacidade": "Privacidade",
  "/hoje": "Hoje",
  "/medir": "Medir",
  "/aplicar": "Aplicar",
  "/analytics": "Analytics",
  "/germinacao": "Germinação",
  "/manutencao": "Manutenção",
  "/processamento-perdas": "Perdas de processamento",
  "/testes": "Testes",
  "/estoque": "Estoque",
  "/ciclos": "Ciclos",
  "/config": "Configuração",
  "/administracao": "Administração",
  "/terceiros": "Prestação de serviços",
  "/terceiros-admin": "Terceiros",
  "/plataforma/modulos": "Módulos",
  "/planejamento": "Planejamento",
  "/planejamento-colheita": "Projeção de colheita",
  "/capacidade": "Capacidade",
  "/custos-producao": "Custos de produção",
  "/comercial": "Comercial",
  "/comercial/pedidos": "Comercial — Pedidos",
  "/comercial/produtos": "Comercial — Produtos",
  "/comercial/entregas": "Comercial — Entregas",
  "/comercial/entregador": "Comercial — Modo entregador",
  "/comercial/estoque-vivo": "Comercial — Kg a processar",
  "/comercial/estoque-vivo/compras": "Comercial — Kg a processar · Compras",
  "/comercial/estoque-vivo/mixes": "Comercial — Kg a processar",
  "/comercial/mixes": "Comercial — Kg a processar",
  "/comercial/pedidos-historico": "Comercial — Histórico de pedidos",
  "/comercial/dashboard": "Comercial — Painel",
  "/comercial/clientes": "Comercial — Carteira",
  "/comercial/oportunidades": "Comercial — Oportunidades",
  "/comercial/mensagens": "Comercial — Mensagens",
  "/comercial/kpis": "Comercial — KPIs",
  "/comercial/acompanhamento-avarias": "Comercial — Acompanhamento avarias",
  "/comercial/configuracoes": "Comercial — Configurações",
  "/comercial/execucoes": "Comercial — Execuções",
  "/receitas": "Receitas",
  "/cadastros": "Cadastros",
  "/tarefas": "Tarefas",
  "/inteligencia": "Inteligência",
  "/visao": "Visão",
  "/automacao": "Automação",
  "/bpf": "POP e FIT",
  "/correcao-ec": "Correção EC/pH",
  "/calculadora": "Calculadora EC/pH",
  "/usuarios": "Usuários",
  "/projetos": "Projetos",
  "/404": "Não encontrado",
};

function normalizePath(raw: string): string {
  const path = (raw.split("?")[0] ?? "").replace(/\/$/, "") || "/";
  return path;
}

function titleForPath(path: string): string {
  if (STATIC[path]) return `${STATIC[path]} · ${BASE}`;
  if (path.startsWith("/testes/")) return `Teste · ${BASE}`;
  if (path.startsWith("/torre/")) return `Torre · ${BASE}`;
  if (path.startsWith("/bancada/")) return `Bancada · ${BASE}`;
  return `Página não encontrada · ${BASE}`;
}

/**
 * Mantém `document.title` alinhado à rota (separador do browser e atalhos).
 */
export function SyncDocumentTitle() {
  const [location] = useLocation();

  useEffect(() => {
    const path = normalizePath(location);
    document.title = titleForPath(path);
  }, [location]);

  return null;
}
