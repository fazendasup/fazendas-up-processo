import { describe, expect, it } from "vitest";
import {
  clienteFaturaMesAntecipado,
  clientePodeAcumularPedidos,
} from "./clientesAcumuloPedidos";

describe("clientePodeAcumularPedidos (heurística de nome / auto-reparo)", () => {
  it("reconhece redes conhecidas pelo nome", () => {
    expect(clientePodeAcumularPedidos("Licco Casa Gourmet")).toBe(true);
    expect(clientePodeAcumularPedidos("Spoleto Shopping")).toBe(true);
    expect(clientePodeAcumularPedidos("Marinara")).toBe(true);
    expect(clientePodeAcumularPedidos("Ibis Novotel")).toBe(true);
    expect(clientePodeAcumularPedidos("Novotel Center Norte")).toBe(true);
    expect(clientePodeAcumularPedidos("Padoca do Bairro")).toBe(true);
  });

  it("não reconhece nomes fora da heurística (marcação manual usa a flag da regra)", () => {
    expect(clientePodeAcumularPedidos("Restaurante XYZ")).toBe(false);
    expect(clientePodeAcumularPedidos("Ibis Budget")).toBe(false);
    expect(clientePodeAcumularPedidos("")).toBe(false);
    expect(clientePodeAcumularPedidos(null)).toBe(false);
  });
});

describe("clienteFaturaMesAntecipado", () => {
  it("detecta Padoca", () => {
    expect(clienteFaturaMesAntecipado("Padoca Pão e Companhia")).toBe(true);
    expect(clienteFaturaMesAntecipado("Licco")).toBe(false);
  });
});
