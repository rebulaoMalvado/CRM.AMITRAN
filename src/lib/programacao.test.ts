import { describe, expect, it } from 'vitest';
import { detectarConflitos, matchFiltro, semProgramacao, type ProgEvento, type ProgMudanca } from './programacao';

const ev = (o: Partial<ProgEvento> & { id: string }): ProgEvento => ({
  data: '2026-12-10', tipo: 'coleta', status: 'previsto', dealId: null, cliente: 'Cliente A', caminhaoId: null,
  terceiro: false, local: null, equipe: [], freelancers: [], ...o,
});
const nomeCam = (id: string) => `Caminhão ${id}`;
const nomePessoa = (id: string) => `Pessoa ${id}`;

describe('detectarConflitos', () => {
  it('mesmo caminhão em duas mudanças no mesmo dia: conflito nas duas', () => {
    const out = detectarConflitos([ev({ id: 'a', caminhaoId: 'c1' }), ev({ id: 'b', caminhaoId: 'c1', cliente: 'Cliente B' })], nomeCam, nomePessoa);
    expect(out.get('a')).toEqual(['Caminhão c1 está em mais de uma mudança neste dia.']);
    expect(out.has('b')).toBe(true);
  });

  it('etapas da MESMA mudança no mesmo caminhão não conflitam', () => {
    const out = detectarConflitos([ev({ id: 'a', caminhaoId: 'c1' }), ev({ id: 'b', caminhaoId: 'c1', tipo: 'entrega' })], nomeCam, nomePessoa);
    expect(out.size).toBe(0);
  });

  it('manutenção conflita com qualquer atividade do caminhão no dia; cancelado é ignorado', () => {
    const out = detectarConflitos(
      [ev({ id: 'm', caminhaoId: 'c1', tipo: 'manutencao', cliente: null }), ev({ id: 'a', caminhaoId: 'c1' }), ev({ id: 'x', caminhaoId: 'c1', cliente: 'Outro', status: 'cancelado' })],
      nomeCam, nomePessoa,
    );
    expect(out.get('a')).toEqual(['Caminhão c1 está em manutenção neste dia.']);
    expect(out.has('x')).toBe(false);
  });

  it('mesma pessoa ou mesmo chapa em duas mudanças no mesmo dia', () => {
    const out = detectarConflitos(
      [ev({ id: 'a', equipe: ['p1'], freelancers: ['Zé'] }), ev({ id: 'b', cliente: 'B', equipe: ['p1'], freelancers: ['zé'] })],
      nomeCam, nomePessoa,
    );
    expect(out.get('a')).toEqual(expect.arrayContaining(['Pessoa p1 está escalado(a) em mais de uma mudança neste dia.', 'Zé (chapa) está escalado(a) em mais de uma mudança neste dia.']));
  });
});

describe('matchFiltro', () => {
  it('filtra por caminhão, terceiro, sem caminhão, pessoa e chapa', () => {
    const e = ev({ id: 'a', caminhaoId: 'c1', equipe: ['p1'], freelancers: ['Zé'] });
    expect(matchFiltro(e, 'todos')).toBe(true);
    expect(matchFiltro(e, 'c:c1')).toBe(true);
    expect(matchFiltro(e, 'c:c2')).toBe(false);
    expect(matchFiltro(e, 'p:p1')).toBe(true);
    expect(matchFiltro(e, 'f:ze')).toBe(true);
    expect(matchFiltro(e, 'terc')).toBe(false);
    expect(matchFiltro(e, 'sem')).toBe(false);
    expect(matchFiltro(ev({ id: 'b' }), 'sem')).toBe(true);
    expect(matchFiltro(ev({ id: 'b' }), 'semeq')).toBe(true);
  });
});

describe('semProgramacao', () => {
  const fechada = (o: Partial<ProgMudanca> & { id: string; nome: string }): ProgMudanca => ({ origem: '', destino: '', dataMudanca: '2026-12-20', terceiro: false, ...o });
  it('só entra o que ainda vai acontecer e não tem atividade ativa (por cliente ou por deal)', () => {
    const fechadas = [
      fechada({ id: 'd1', nome: 'João Silva' }), // programado pelo nome (sem acento/caixa)
      fechada({ id: 'd2', nome: 'Maria' }), // programado pelo deal
      fechada({ id: 'd3', nome: 'Pedro', dataMudanca: '2026-12-01' }), // já passou
      fechada({ id: 'd4', nome: 'Ana', dataMudanca: '' }), // sem data: entra
      fechada({ id: 'd5', nome: 'Rosa', dataMudanca: '2026-12-15' }),
      fechada({ id: 'd6', nome: 'Cancelada', dataMudanca: '2026-12-18' }), // só cancelado: continua sem programação
    ];
    const eventos = [
      ev({ id: 'a', cliente: 'joão silva' }),
      ev({ id: 'b', cliente: null, dealId: 'd2' }),
      ev({ id: 'c', cliente: 'Cancelada', status: 'cancelado' }),
    ];
    expect(semProgramacao(fechadas, eventos, '2026-12-09').map(d => d.id)).toEqual(['d5', 'd6', 'd4']);
  });
});
