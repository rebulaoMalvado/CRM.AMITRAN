import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const linha = {
  id: 'a1', status: 'assinada', created_at: '2026-12-22T16:12:32Z', expira_em: '2027-01-06T16:12:25Z',
  assinada_em: '2026-12-22T16:31:53Z', assinante_nome: 'Cliente Teste', evidencia: null,
};
vi.mock('@/lib/supabase', () => {
  const consulta = { select: () => consulta, eq: () => consulta, order: () => consulta, limit: async () => ({ data: [linha], error: null }) };
  return { supabase: { from: () => consulta } };
});
const buscarPdf = vi.fn();
vi.mock('@/lib/whatsapp-api', () => ({ fetchAssinaturaPdfUrl: (id: string) => buscarPdf(id), sendWhatsappMessage: vi.fn() }));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast: avisos }));

import AssinaturaPainel from './AssinaturaPainel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('AssinaturaPainel: abrir o PDF assinado', () => {
  let container: HTMLDivElement;
  let root: Root;
  const janela = () => ({ opener: {} as unknown, location: { href: '' }, close: vi.fn() });

  const botao = () => [...container.querySelectorAll('button')].find(b => b.textContent === 'Abrir PDF assinado')!;
  const clicar = () => act(async () => { botao().click(); });

  beforeEach(async () => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <AssinaturaPainel dealId="d1" tipo="proposta" link={null} conversationId={null} windowOpen={false} mensagem={l => l} enabled />
        </QueryClientProvider>,
      );
    });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('abre a janela já no clique, antes de o servidor responder, e depois leva ao PDF', async () => {
    const nova = janela();
    const abrir = vi.spyOn(window, 'open').mockReturnValue(nova as unknown as Window);
    let responder!: (v: { pdf_url: string }) => void;
    buscarPdf.mockReturnValue(new Promise(r => { responder = r; }));

    await clicar();
    expect(abrir).toHaveBeenCalledWith('', '_blank');
    expect(nova.location.href).toBe('');

    await act(async () => { responder({ pdf_url: 'https://exemplo.test/a.pdf' }); });
    expect(nova.location.href).toBe('https://exemplo.test/a.pdf');
    expect(nova.opener).toBeNull();
  });

  it('se o servidor der erro, fecha a janela em branco e mostra o motivo', async () => {
    const nova = janela();
    vi.spyOn(window, 'open').mockReturnValue(nova as unknown as Window);
    buscarPdf.mockRejectedValue(new Error('Documento não encontrado.'));

    await clicar();
    expect(nova.close).toHaveBeenCalled();
    expect(avisos.error).toHaveBeenCalledWith('Documento não encontrado.');
  });

  it('se o navegador bloquear a janela, avisa e oferece um botão para abrir', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null);
    buscarPdf.mockResolvedValue({ pdf_url: 'https://exemplo.test/a.pdf' });

    await clicar();
    const [, opcoes] = avisos.info.mock.calls[0];
    opcoes.action.onClick();
    expect(abrir).toHaveBeenLastCalledWith('https://exemplo.test/a.pdf', '_blank', 'noopener');
  });
});
