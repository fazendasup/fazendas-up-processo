const STORAGE_KEY = "fazendas_up_active_projeto_id";

export function getActiveProjetoId(): number | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export function setActiveProjetoId(id: number | null): void {
  if (typeof window === "undefined") return;
  if (id == null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, String(id));
}

/**
 * Escolhe o projeto ativo sem inventar outro quando já existe escolha válida.
 * Ordem: o que ficou salvo neste aparelho, o cookie do servidor, o primeiro ativo.
 */
export function escolherProjetoAtivo(
  salvo: number | null,
  cookie: number | null,
  ativosIds: number[],
): number | null {
  if (ativosIds.length === 0) return null;
  if (salvo != null && ativosIds.includes(salvo)) return salvo;
  if (cookie != null && ativosIds.includes(cookie)) return cookie;
  return ativosIds[0] ?? null;
}
