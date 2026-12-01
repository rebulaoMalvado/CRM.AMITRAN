import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Deal } from '@/types/crm';

// Dois leads iguais no mapa, na mesma rota e em datas próximas (um casamento): um é do usuário, o outro de um colega.
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const base = { origem: 'Belo Horizonte', destino: 'Curitiba', stage: 'orcamento_enviado', valor: 0, sellerName: 'X' };
const mapRows = [
  { ...base, id: 'meu', nome: 'Lead Meu', dataMudanca: inDays(5) },
  { ...base, id: 'colega', nome: 'Lead do Colega', dataMudanca: inDays(7) },
];

const fetchMapDeals = vi.fn(async () => ({ ok: true as const, deals: mapRows, lost: 0 }));
vi.mock('@/lib/whatsapp-api', () => ({ fetchMapDeals: () => fetchMapDeals() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { name: 'Teste' }, isHead: false, signOut: () => {} }) }));

const updateDeal = vi.fn(async () => {});
const deleteDeal = vi.fn(async () => {});
const addDeal = vi.fn(async () => {});
// Funções e lista FIXAS (como no CRM real): se mudassem a cada desenho, a tela refaria tudo sem parar.
const crm = { deals: [{ id: 'meu', nome: 'Lead Meu' } as Deal], updateDeal, deleteDeal, addDeal };
vi.mock('@/contexts/CRMContext', () => ({ CRMProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>, useCRM: () => crm }));

let modalProps: { deal: Deal | null; isOpen: boolean; onUpdate: (id: string, u: Partial<Deal>) => Promise<void>; onDelete: (id: string) => Promise<void>; onClose: () => void } | null = null;
vi.mock('@/components/crm/DealModal', () => ({
  default: (props: NonNullable<typeof modalProps>) => {
    modalProps = props;
    return props.isOpen ? <div data-testid="modal">{props.deal?.nome}</div> : null;
  },
}));
vi.mock('@/components/crm/RouteMap', () => ({ default: () => <div />, STATUS_COLOR: { fechado: 'g', negociacao: 'o', aberto: 'b' } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import Mapa from './Mapa';

describe('Mapa: abrir o lead pela lista', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    fetchMapDeals.mockClear();
    updateDeal.mockClear();
    modalProps = null;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter>
          <Mapa />
        </MemoryRouter>,
      );
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const rowButton = (nome: string) =>
    [...container.querySelectorAll('button')].find(b => b.textContent?.includes(nome)) as HTMLButtonElement | undefined;

  it('o lead do próprio usuário é um botão e abre o formulário completo', async () => {
    const btn = rowButton('Lead Meu');
    expect(btn).toBeTruthy();
    await act(async () => btn!.click());
    expect(container.querySelector('[data-testid="modal"]')?.textContent).toBe('Lead Meu');
  });

  it('o lead de outro vendedor aparece, mas não abre (o banco só deixa o dono ou o Head editar)', () => {
    expect(container.textContent).toContain('Lead do Colega');
    expect(rowButton('Lead do Colega')).toBeUndefined();
  });

  it('salvar no formulário atualiza o lead e recarrega o mapa', async () => {
    await act(async () => rowButton('Lead Meu')!.click());
    const calls = fetchMapDeals.mock.calls.length;
    await act(async () => {
      await modalProps!.onUpdate('meu', { destino: 'Joinville - SC' });
    });
    expect(updateDeal).toHaveBeenCalledWith('meu', { destino: 'Joinville - SC' });
    expect(fetchMapDeals.mock.calls.length).toBe(calls + 1);
  });

  it('excluir (Lixeira) pelo formulário também recarrega o mapa', async () => {
    await act(async () => rowButton('Lead Meu')!.click());
    const calls = fetchMapDeals.mock.calls.length;
    await act(async () => {
      await modalProps!.onDelete('meu');
    });
    expect(deleteDeal).toHaveBeenCalledWith('meu');
    expect(fetchMapDeals.mock.calls.length).toBe(calls + 1);
  });

  it('fechar o formulário esconde o modal', async () => {
    await act(async () => rowButton('Lead Meu')!.click());
    await act(async () => modalProps!.onClose());
    expect(container.querySelector('[data-testid="modal"]')).toBeNull();
  });
});
