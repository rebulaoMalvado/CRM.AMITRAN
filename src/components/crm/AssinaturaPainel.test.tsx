import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const linha = {
  id: 'a1', status: 'assinada', created_at: '2026-12-22T16:12:32Z', expira_em: '2027-01-06T16:12:25Z',
  assinada_em: '2026-12-22T16:31:53Z', assinante_nome: 'José da Conceição', evidencia: null,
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

describe('AssinaturaPainel: baixar o PDF assinado', () => {
  let container: HTMLDivElement;
  let root: Root;
  let baixados: { nome: string; href: string }[];

  const botao = () => [...container.querySelectorAll('button')].find(b => /PDF assinado|Baixando/.test(b.textContent ?? ''))!;
  const clicar = () => act(async () => { botao().click(); });

  beforeEach(async () => {
    vi.clearAllMocks();
    baixados = [];
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      baixados.push({ nome: this.download, href: this.href });
    });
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
    vi.unstubAllGlobals();
  });

  it('baixa o arquivo com o nome do cliente, sem abrir outra janela', async () => {
    const abrir = vi.spyOn(window, 'open');
    const buscar = vi.fn(async () => new Response('%PDF', { status: 200 }));
    vi.stubGlobal('fetch', buscar);
    buscarPdf.mockResolvedValue({ pdf_url: 'https://exemplo.test/a.pdf' });

    await clicar();
    expect(buscar).toHaveBeenCalledWith('https://exemplo.test/a.pdf');
    expect(baixados).toEqual([{ nome: 'proposta-assinada-Jose-da-Conceicao.pdf', href: 'blob:pdf' }]);
    expect(abrir).not.toHaveBeenCalled();
    expect(avisos.success).toHaveBeenCalled();
  });

  it('mostra "Baixando..." e trava o botão enquanto o arquivo não chega', async () => {
    buscarPdf.mockReturnValue(new Promise(() => {}));
    await clicar();
    expect(botao().textContent).toBe('Baixando...');
    expect(botao().disabled).toBe(true);
  });

  it('se o arquivo não vier, avisa e libera o botão', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 400 })));
    buscarPdf.mockResolvedValue({ pdf_url: 'https://exemplo.test/a.pdf' });

    await clicar();
    expect(avisos.error).toHaveBeenCalledWith('Não consegui baixar o PDF. Tente de novo.');
    expect(baixados).toEqual([]);
    expect(botao().disabled).toBe(false);
  });
});
