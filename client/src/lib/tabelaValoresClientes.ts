import { downloadTablePdf } from "@/lib/exportTableDocument";

const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const FUSO = "America/Manaus";

export type LinhaValorCliente = {
  item: string;
  centavos: number | null;
};

export type ExportacaoTabelaClientes = {
  title: string;
  subtitle: string;
  filename: string;
  headers: ["Item", "Valor"];
  rows: [string, string][];
  omitidas: number;
};

function dataIsoManaus(agora: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

function dataExtensoManaus(agora: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, dateStyle: "long" }).format(agora);
}

export function formatarValorCliente(centavos: number): string {
  return reais.format(centavos / 100);
}

/** Arquivo para o cliente: só o nome do item e o valor final. */
export function montarExportacaoTabelaClientes(
  linhas: LinhaValorCliente[],
  agora = new Date(),
): ExportacaoTabelaClientes {
  const rows: [string, string][] = [];
  for (const linha of linhas) {
    const item = linha.item.trim();
    if (!item || linha.centavos == null || !Number.isSafeInteger(linha.centavos) || linha.centavos <= 0) continue;
    rows.push([item, formatarValorCliente(linha.centavos)]);
  }
  return {
    title: "Tabela de valores",
    subtitle: `Fazendas Up · ${dataExtensoManaus(agora)}`,
    filename: `fazendas-up-tabela-valores-${dataIsoManaus(agora)}.pdf`,
    headers: ["Item", "Valor"],
    rows,
    omitidas: linhas.length - rows.length,
  };
}

export function textoTabelaClientes(exportacao: ExportacaoTabelaClientes): string {
  return [["Item", "Valor"].join("\t"), ...exportacao.rows.map((row) => row.join("\t"))].join("\n");
}

export function baixarPdfTabelaClientes(exportacao: ExportacaoTabelaClientes): void {
  if (exportacao.rows.length === 0) {
    throw new Error("Não há itens com valor final para exportar.");
  }
  downloadTablePdf({
    title: exportacao.title,
    subtitle: exportacao.subtitle,
    filename: exportacao.filename,
    headers: [...exportacao.headers],
    rows: exportacao.rows,
  });
}
