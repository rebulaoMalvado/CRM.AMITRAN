import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
const refresh = vi.hoisted(() => vi.fn(async () => {}));
const crm = vi.hoisted(() => ({ profiles: [{ id: 'v1', name: 'Vendedora Teste' }] as { id: string; name: string }[], refresh: null as unknown }));
crm.refresh = refresh;
vi.mock('@/contexts/CRMContext', () => ({ useCRM: () => crm }));

const lib = vi.hoisted(() => ({
  pedirAprovacao: vi.fn(async () => {}),
  ultimoPedido: vi.fn(async () => null as unknown),
  listarPendentes: vi.fn(async () => [] as unknown[]),
  decidirFechamento: vi.fn(async () => {}),
}));
vi.mock('@/lib/fechamento', async () => ({ ...(await vi.importActual<typeof import('@/lib/fechamento')>('@/lib/fechamento')), ...lib }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import PedirAprovacaoModal from './PedirAprovacaoModal';
import { AprovacoesButton } from './AprovacoesFechamento';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('fechamento sem assinatura', () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = async (ui: React.ReactNode) => {
    await act(async () => {
      root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
    });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); }); // deixa a consulta terminar
  };
  const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const botao = (texto: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.includes(texto)) as HTMLButtonElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    Object.values(lib).forEach(f => f.mockClear());
    lib.ultimoPedido.mockResolvedValue(null);
    lib.listarPendentes.mockResolvedValue([]);
    refresh.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
  });

  it('vendedor: o pedido só libera com motivo de 10+ letras e envia o negócio e o motivo', async () => {
    const onClose = vi.fn();
    await render(<PedirAprovacaoModal deal={{ id: 'd1', nome: 'Maria Cliente' }} onClose={onClose} />);
    expect(document.body.textContent).toContain('Fechar sem a assinatura?');
    expect(botao('Pedir aprovação ao Head').disabled).toBe(true);
    await act(async () => setValue(document.querySelector('textarea')!, 'curto'));
    expect(botao('Pedir aprovação ao Head').disabled).toBe(true);
    await act(async () => setValue(document.querySelector('textarea')!, 'Cliente pagou o sinal e confirmou por áudio.'));
    await act(async () => botao('Pedir aprovação ao Head').click());
    expect(lib.pedirAprovacao).toHaveBeenCalledWith('d1', 'Cliente pagou o sinal e confirmou por áudio.');
    expect(onClose).toHaveBeenCalled();
  });

  it('vendedor: se já há pedido pendente, mostra o aviso e não deixa pedir de novo', async () => {
    lib.ultimoPedido.mockResolvedValue({ id: 'p1', deal_id: 'd1', motivo: 'Já pagou o sinal', status: 'pendente', created_at: '', decidido_em: null, decisao_motivo: null });
    await render(<PedirAprovacaoModal deal={{ id: 'd1', nome: 'Maria Cliente' }} onClose={() => {}} />);
    expect(document.querySelector('[data-testid="pedido-pendente"]')?.textContent).toContain('Já pagou o sinal');
    expect(document.querySelector('textarea')).toBeNull();
    expect(botao('Pedir aprovação ao Head')).toBeUndefined();
  });

  it('sem negócio barrado, nada aparece', async () => {
    await render(<PedirAprovacaoModal deal={null} onClose={() => {}} />);
    expect(document.body.textContent).not.toContain('Fechar sem a assinatura?');
  });

  const pedido = { id: 'p1', deal_id: 'd1', motivo: 'Cliente pagou o sinal', status: 'pendente', created_at: '2026-12-09T12:00:00Z', decidido_em: null, decisao_motivo: null, deals: { nome: 'Maria Cliente', valor: 5000, seller_id: 'v1' } };

  it('Head: o botão mostra quantos pedidos esperam e a janela lista o negócio, o vendedor e o motivo', async () => {
    lib.listarPendentes.mockResolvedValue([pedido]);
    await render(<AprovacoesButton />);
    expect(document.querySelector('[data-testid="aprovacoes-total"]')?.textContent).toBe('1');
    await act(async () => botao('Aprovações').click());
    const item = document.querySelector('[data-testid="pedido-fechamento"]')!;
    expect(item.textContent).toContain('Maria Cliente');
    expect(item.textContent).toContain('Vendedora Teste');
    expect(item.textContent).toContain('Cliente pagou o sinal');
  });

  it('Head: aprovar chama a decisão e atualiza o quadro; recusar sem observação é barrado', async () => {
    lib.listarPendentes.mockResolvedValue([pedido]);
    await render(<AprovacoesButton />);
    await act(async () => botao('Aprovações').click());
    await act(async () => botao('Recusar').click());
    expect(lib.decidirFechamento).not.toHaveBeenCalled();
    await act(async () => botao('Aprovar e fechar').click());
    expect(lib.decidirFechamento).toHaveBeenCalledWith('p1', true, '');
    expect(refresh).toHaveBeenCalled();
  });

  it('Head: recusar com observação envia a observação ao vendedor', async () => {
    lib.listarPendentes.mockResolvedValue([pedido]);
    await render(<AprovacoesButton />);
    await act(async () => botao('Aprovações').click());
    await act(async () => setValue(document.querySelector('input')!, 'Sem sinal pago ainda'));
    await act(async () => botao('Recusar').click());
    expect(lib.decidirFechamento).toHaveBeenCalledWith('p1', false, 'Sem sinal pago ainda');
    expect(refresh).not.toHaveBeenCalled();
  });
});
