import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const today = new Date();
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dia = ymd(new Date(today.getFullYear(), today.getMonth(), 15));

const base = { status: 'previsto', dealId: null, terceiro: false, local: 'Belo Horizonte', equipe: ['p1'], freelancers: [] as string[] };
const payload = {
  ok: true as const,
  eventos: [
    { ...base, id: 'e1', data: dia, tipo: 'coleta', cliente: 'Cliente Teste', caminhaoId: 'c1' },
    { ...base, id: 'e2', data: dia, tipo: 'entrega', cliente: 'Outro Cliente', caminhaoId: 'c1' }, // mesmo caminhão, outra mudança: conflito
  ],
  caminhoes: [{ id: 'c1', nome: 'Grande', modelo: null, ativo: true }, { id: 'c2', nome: 'Baú', modelo: null, ativo: true }],
  pessoas: [{ id: 'p1', nome: 'João', grupo: 'motorista', ativo: true }, { id: 'p2', nome: 'Pedro', grupo: 'ajudante', ativo: true }],
  fechadas: [{ id: 'd1', nome: 'Sem Agenda', origem: 'BH', destino: 'SP', dataMudanca: ymd(new Date(today.getFullYear() + 1, 0, 1)), terceiro: false }],
};
const fetchProgramacao = vi.fn(async () => payload);
vi.mock('@/lib/whatsapp-api', () => ({ fetchProgramacao: () => fetchProgramacao() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { name: 'Teste' }, isHead: false, signOut: () => {} }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import Programacao from './Programacao';

describe('Programação (só leitura)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<MemoryRouter><Programacao /></MemoryRouter>);
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('mostra o calendário do mês com as atividades, o conflito e o aviso de sem programação', () => {
    // sem altura de tela (jsdom) cabe 1 etiqueta por dia: o resto vira "+N mais"
    expect(container.querySelector(`[data-day="${dia}"]`)?.textContent).toContain('+2 mais');
    expect(container.textContent).toContain('2 atividades no mês');
    expect(container.textContent).toContain('2 conflitos');
    expect(container.querySelector('[data-testid="sem-programacao"]')?.textContent).toContain('1 sem programação');
    expect(container.textContent).toContain('Sem Agenda');
  });

  it('não oferece nada para criar, programar, editar ou apagar', () => {
    const labels = [...container.querySelectorAll('button')].map(b => (b.textContent ?? '').trim().toLowerCase());
    for (const forbidden of ['programar', 'atividade', 'salvar', 'excluir', 'apagar', 'editar']) {
      expect(labels.filter(l => l === forbidden || l === `+ ${forbidden}`)).toEqual([]);
    }
    expect(container.textContent).toContain('só visualização');
  });

  it('clicar no dia abre o detalhe, com quem está livre, e sem botão de programar', async () => {
    const cell = container.querySelector(`[data-day="${dia}"]`) as HTMLElement;
    await act(async () => cell.click());
    const dlg = container.querySelector('[role="dialog"]')!;
    expect(dlg.textContent).toContain('Grande');
    expect(dlg.textContent).toContain('Cliente Teste');
    expect(dlg.textContent).toContain('Caminhões livres: Baú');
    expect(dlg.textContent).toContain('Equipe sem escala: Pedro');
    expect(dlg.querySelector('button[aria-label="Fechar"]')).toBeTruthy();
    expect([...dlg.querySelectorAll('button')].length).toBe(1);
  });

  it('aba Caminhões filtra por caminhão', async () => {
    const tab = [...container.querySelectorAll('button')].find(b => b.textContent === 'Caminhões')!;
    await act(async () => tab.click());
    const baú = [...container.querySelectorAll('button')].find(b => b.textContent?.startsWith('Baú'))!;
    await act(async () => baú.click());
    expect(container.querySelector(`[data-day="${dia}"]`)?.textContent).not.toContain('mais');
    expect(container.textContent).toContain('0 atividades no mês');
  });
});
