import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) },
}));
vi.mock('@/lib/whatsapp-api', () => ({ createAssinatura: vi.fn(), downloadPropostaPdf: vi.fn(), sendPropostaWhatsapp: vi.fn() }));
vi.mock('@/lib/proposta', async () => ({
  ...(await vi.importActual<typeof import('@/lib/proposta')>('@/lib/proposta')),
  buildPropostaHtml: async () => '<html></html>',
  imprimirProposta: vi.fn(),
}));
vi.mock('./AssinaturaPainel', () => ({ default: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let crm: { profiles: unknown[]; updateDeal: () => void; refresh: () => void };
vi.mock('@/contexts/CRMContext', () => ({ useCRM: () => crm }));

import PropostaModal from './PropostaModal';
import type { Deal } from '@/types/crm';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const novoDeal = (): Deal =>
  ({ id: 'd1', nome: 'Maria Cliente', telefone: '31999990000', origem: 'BH', destino: 'SP', dataMudanca: '2026-12-28', tipoServico: 'completo', valor: 5000, stage: 'negociacao', sellerId: 'v1', sellerName: 'Vendedora' }) as Deal;
const novosPerfis = () => [{ id: 'v1', name: 'Vendedora', email: 'v@x.com' }];

describe('PropostaModal: o que o vendedor digitou não se perde', () => {
  let container: HTMLDivElement;
  let root: Root;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const render = async (deal: Deal) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <PropostaModal deal={deal} isOpen onClose={() => {}} />
        </QueryClientProvider>,
      );
    });
  };
  const setValue = (el: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const campo = (placeholder: string) => container.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement;

  beforeEach(() => {
    crm = { profiles: novosPerfis(), updateDeal: () => {}, refresh: () => {} };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('ao voltar para a aba os dados são recarregados (objetos novos, mesmos ids): o formulário continua como estava', async () => {
    await render(novoDeal());
    await act(async () => setValue(campo('ex: 22'), '35'));
    await act(async () => setValue(campo('ex: 1 dia'), '3 dias'));
    expect(campo('ex: 22').value).toBe('35');

    // recarga: o CRM devolve perfis e negócios "novos" (como depois do refresh ao voltar para a aba)
    crm = { ...crm, profiles: novosPerfis() };
    await render(novoDeal());

    expect(campo('ex: 22').value).toBe('35');
    expect(campo('ex: 1 dia').value).toBe('3 dias');
  });

  it('trocar para OUTRO negócio começa o formulário do zero', async () => {
    await render(novoDeal());
    await act(async () => setValue(campo('ex: 22'), '35'));
    await render({ ...novoDeal(), id: 'd2', nome: 'Outro Cliente' });
    expect(campo('ex: 22').value).toBe('');
  });
});
