import { describe, expect, it } from 'vitest';
import { ESTRUTURA_OVERRIDE_FV_12x6 } from '@shared/types';
import {
  capacidadePorFaseInstalacaoComFiltro,
  etapasPlantasAPartirDeSementes,
  metaColheitaMaximaPorCapacidade,
  metaColheitaPorLoteRitmo,
  plantasEsperadasNoTransplantio,
  plantasPorAndarTorre,
  RITMO_COLHEITA_TORRES_POR_DIA,
  RITMO_INTERVALO_DIAS_LOTE,
  RITMO_PLANTAS_POR_TORRE_MAT_PADRAO,
  RITMO_TORRES_MAT_POR_LOTE_VEG,
  resumoInstalacaoCapacidadeFv,
  sementesParaColheitaEsperada,
  torreReservadaGrelhaBabyLeaf,
  type TorreCapInput,
} from './planejamentoContinuo';

describe('torreReservadaGrelhaBabyLeaf', () => {
  it('identifica preset FV 12×6', () => {
    const t: TorreCapInput = {
      fase: 'maturacao',
      numAndares: 1,
      ativa: true,
      estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6,
    };
    expect(torreReservadaGrelhaBabyLeaf(t)).toBe(true);
  });

  it('ignora torre sem override', () => {
    const t: TorreCapInput = { fase: 'maturacao', numAndares: 1, ativa: true };
    expect(torreReservadaGrelhaBabyLeaf(t)).toBe(false);
  });

  it('aceita patch parcial 12×6 em maturação', () => {
    const t: TorreCapInput = {
      fase: 'maturacao',
      numAndares: 1,
      ativa: true,
      estruturaOverride: { maturacao: { perfis: 12, furosPorPerfil: 6 } },
    };
    expect(torreReservadaGrelhaBabyLeaf(t)).toBe(true);
  });
});

describe('capacidadePorFaseInstalacaoComFiltro', () => {
  const projeto = 'fazenda_vertical';
  const torres: TorreCapInput[] = [
    {
      fase: 'maturacao',
      numAndares: 1,
      ativa: true,
      estruturaOverride: null,
    },
    {
      fase: 'maturacao',
      numAndares: 1,
      ativa: true,
      estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6,
    },
  ];

  it('soma só torres 12×6 no filtro baby leaf', () => {
    const onlyBaby = capacidadePorFaseInstalacaoComFiltro(torres, projeto, 'apenas_baby_leaf');
    const noBaby = capacidadePorFaseInstalacaoComFiltro(torres, projeto, 'exceto_baby_leaf');
    const all = capacidadePorFaseInstalacaoComFiltro(torres, projeto, 'todas');
    expect(onlyBaby.maturacao + noBaby.maturacao).toBe(all.maturacao);
    expect(onlyBaby.maturacao).toBeGreaterThan(0);
    expect(noBaby.maturacao).toBeGreaterThan(0);
  });

  it('baby leaf mat colheita = 1 posição por furo (72/and.)', () => {
    const t: TorreCapInput = {
      fase: 'maturacao',
      numAndares: 1,
      ativa: true,
      estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6,
    };
    expect(plantasPorAndarTorre(t, projeto, 'colheita')).toBe(72);
    expect(plantasPorAndarTorre(t, projeto, 'plantio')).toBe(144);
    const cap = capacidadePorFaseInstalacaoComFiltro([t], projeto, 'apenas_baby_leaf', 'colheita');
    expect(cap.maturacao).toBe(72);
  });

  it('2 torres mat 12×6 com 9 andares = 1296 posições de colheita', () => {
    const torres: TorreCapInput[] = [
      { fase: 'maturacao', numAndares: 9, ativa: true, estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6 },
      { fase: 'maturacao', numAndares: 9, ativa: true, estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6 },
    ];
    const cap = capacidadePorFaseInstalacaoComFiltro(torres, projeto, 'apenas_baby_leaf', 'colheita');
    expect(cap.maturacao).toBe(1296);
    expect(cap.vegetativa).toBe(0);
  });

  it('8 torres mat padrão 6×6 com 9 andares = 2592 em maturação', () => {
    const torres: TorreCapInput[] = Array.from({ length: 8 }, () => ({
      fase: 'maturacao' as const,
      numAndares: 9,
      ativa: true,
      estruturaOverride: null,
    }));
    const cap = capacidadePorFaseInstalacaoComFiltro(torres, projeto, 'exceto_baby_leaf');
    expect(cap.maturacao).toBe(2592);
  });

  it('20 padrão + 2 baby mat = 6480 + 1296 colheita', () => {
    const padrao = Array.from({ length: 20 }, () => ({
      fase: 'maturacao' as const,
      numAndares: 9,
      ativa: true,
      estruturaOverride: null,
    }));
    const baby = Array.from({ length: 2 }, () => ({
      fase: 'maturacao' as const,
      numAndares: 9,
      ativa: true,
      estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6,
    }));
    const resumo = resumoInstalacaoCapacidadeFv([...padrao, ...baby], projeto);
    expect(resumo.torresPorFase.maturacao).toBe(22);
    expect(resumo.maturacaoPadrao.quantidadeTorres).toBe(20);
    expect(resumo.maturacaoPadrao.capacidadeColheita).toBe(6480);
    expect(resumo.maturacaoBabyLeaf.quantidadeTorres).toBe(2);
    expect(resumo.maturacaoBabyLeaf.capacidadeColheita).toBe(1296);
    expect(resumo.maturacaoTotalColheita).toBe(7776);
  });

  it('ignora torres desativadas na capacidade', () => {
    const torres: TorreCapInput[] = [
      { fase: 'maturacao', numAndares: 9, ativa: false, estruturaOverride: null },
      { fase: 'maturacao', numAndares: 9, ativa: true, estruturaOverride: null },
      { fase: 'maturacao', numAndares: 9, ativa: false, estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6 },
    ];
    const resumo = resumoInstalacaoCapacidadeFv(torres, projeto);
    expect(resumo.torresCadastradas).toBe(1);
    expect(resumo.torresPorFase.maturacao).toBe(1);
    expect(resumo.maturacaoPadrao.quantidadeTorres).toBe(1);
    expect(resumo.maturacaoPadrao.capacidadeColheita).toBe(324);
    expect(resumo.maturacaoBabyLeaf.capacidadeColheita).toBe(0);
  });

  it('3 torres veg 12×6 com 12 andares = 5184 só em vegetativa (plantio)', () => {
    const torres: TorreCapInput[] = [
      { fase: 'vegetativa', numAndares: 12, ativa: true, estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6 },
      { fase: 'vegetativa', numAndares: 12, ativa: true, estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6 },
      { fase: 'vegetativa', numAndares: 12, ativa: true, estruturaOverride: ESTRUTURA_OVERRIDE_FV_12x6 },
    ];
    const cap = capacidadePorFaseInstalacaoComFiltro(torres, projeto, 'apenas_baby_leaf', 'plantio');
    expect(cap.vegetativa).toBe(5184);
    expect(cap.maturacao).toBe(0);
  });
});

describe('sementesParaColheitaEsperada', () => {
  it('dobra sementes para baby leaf (2 células/furo)', () => {
    const base = sementesParaColheitaEsperada(100);
    const baby = sementesParaColheitaEsperada(100, { multiplicadorPlantio: 2 });
    expect(baby).toBeGreaterThanOrEqual(base * 2 - 1);
    expect(baby).toBeLessThanOrEqual(base * 2 + 1);
  });
});

describe('etapasPlantasAPartirDeSementes', () => {
  it('aplica 10% / 10% / 5% em sequência', () => {
    expect(etapasPlantasAPartirDeSementes(100)).toEqual({
      aposGerminacao: 90,
      passarParaVegetativa: 81,
      passarParaMaturacao: 77,
    });
  });
});

describe('plantasEsperadasNoTransplantio', () => {
  it('sempre contabiliza perda no passe (mudas 10%; vegetativa 5%)', () => {
    expect(plantasEsperadasNoTransplantio(100, 'mudas')).toEqual({
      esperadoPassar: 90,
      perdaPercentual: 10,
      descarteContabilizado: 10,
    });
    expect(plantasEsperadasNoTransplantio(100, 'vegetativa')).toEqual({
      esperadoPassar: 95,
      perdaPercentual: 5,
      descarteContabilizado: 5,
    });
  });
});

describe('ritmo operacional da fazenda', () => {
  it('constantes do ritmo padrão (semeadura diária)', () => {
    expect(RITMO_COLHEITA_TORRES_POR_DIA).toBe(2);
    expect(RITMO_INTERVALO_DIAS_LOTE).toBe(1);
    expect(RITMO_TORRES_MAT_POR_LOTE_VEG).toBe(4);
    expect(RITMO_PLANTAS_POR_TORRE_MAT_PADRAO).toBe(324);
  });

  it('meta de colheita por lote = 2 × 324 = 648', () => {
    expect(metaColheitaPorLoteRitmo()).toBe(648);
  });

  it('sementes para 648 colheita ≈ 843 (perdas 10/10/5%)', () => {
    const sementes = sementesParaColheitaEsperada(648);
    // taxa acumulada = 0.9 * 0.9 * 0.95 = 0.7695
    expect(sementes).toBe(Math.ceil(648 / 0.7695)); // 843
  });

  it('aceita override de torres e plantas', () => {
    expect(metaColheitaPorLoteRitmo({ torresMatPorLote: 4, plantasPorTorreMat: 324 })).toBe(1296);
  });
});

describe('metaColheitaMaximaPorCapacidade', () => {
  it('com maturação uniforme: meta = capacidade × intervalo / diasMat', () => {
    // 7560 posições, mat 14d, intervalo 1 → 540/dia
    const max = metaColheitaMaximaPorCapacidade({
      variedades: [{ percent: 100, diasMaturacao: 14, babyLeaf: true }],
      intervaloDias: 1,
      capBabyMat: 7560,
      capPadraoMat: 0,
    });
    expect(max).toBe(540);
  });

  it('pondera dias de maturação pelo % do mix', () => {
    // 50% com 10d + 50% com 20d → peso médio 15; cap 1500; intervalo 1 → 100
    const max = metaColheitaMaximaPorCapacidade({
      variedades: [
        { percent: 50, diasMaturacao: 10, babyLeaf: false },
        { percent: 50, diasMaturacao: 20, babyLeaf: false },
      ],
      intervaloDias: 1,
      capBabyMat: 0,
      capPadraoMat: 1500,
    });
    expect(max).toBe(100);
  });

  it('respeita o grupo (baby vs padrão) mais apertado', () => {
    // peso por grupo = % × (diasMat/intervalo); 50% × 10 = 5
    // baby: 200/5 = 40; padrão: 100/5 = 20 → limita em 20
    const max = metaColheitaMaximaPorCapacidade({
      variedades: [
        { percent: 50, diasMaturacao: 10, babyLeaf: true },
        { percent: 50, diasMaturacao: 10, babyLeaf: false },
      ],
      intervaloDias: 1,
      capBabyMat: 200,
      capPadraoMat: 100,
    });
    expect(max).toBe(20);
  });
});
