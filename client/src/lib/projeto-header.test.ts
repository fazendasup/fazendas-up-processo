import { describe, expect, it, beforeEach, vi } from "vitest";
import { escolherProjetoAtivo, getActiveProjetoId, setActiveProjetoId } from "./projeto-header";

describe("projeto ativo persistido", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
  });

  it("mantém o mesmo id depois de gravar e ler de novo", () => {
    setActiveProjetoId(2);
    expect(getActiveProjetoId()).toBe(2);
    expect(getActiveProjetoId()).toBe(2);
  });

  it("não inventa projeto quando o valor salvo é inválido", () => {
    store.set("fazendas_up_active_projeto_id", "abc");
    expect(getActiveProjetoId()).toBeNull();
  });

  it("mantém o projeto salvo mesmo se o cookie ou a lista apontarem outro", () => {
    expect(escolherProjetoAtivo(2, 1, [1, 2, 3])).toBe(2);
  });

  it("usa o cookie quando este aparelho ainda não salvou projeto", () => {
    expect(escolherProjetoAtivo(null, 3, [1, 2, 3])).toBe(3);
  });

  it("não escolhe projeto arquivado nem id fora da lista", () => {
    expect(escolherProjetoAtivo(9, 8, [1, 2])).toBe(1);
    expect(escolherProjetoAtivo(null, null, [])).toBeNull();
  });
});
