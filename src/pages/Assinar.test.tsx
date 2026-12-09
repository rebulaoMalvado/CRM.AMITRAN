import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const vista = {
  ok: true as const,
  status: 'visualizada' as const,
  tipo: 'proposta' as 'proposta' | 'os',
  resumo: { cliente: 'Maria Cliente', linhas: [{ label: 'Origem', valor: 'Belo Horizonte' }, { label: 'Destino', valor: 'Curitiba' }], total: 'R$ 5.000,00' } as { cliente: string; linhas: { label: string; valor: string }[]; total?: string },
  pdf_url: 'https://files.test/proposta.pdf',
  expira_em: '2027-01-01T00:00:00Z',
  assinada_em: null,
  aceite_texto: 'Li a proposta e aceito os termos.',
  declaracao_ressalvas: null as string | null,
};
const verAssinatura = vi.fn(async (_t: string): Promise<typeof vista> => vista);
const assinarDocumento = vi.fn(async (_i: unknown) => ({ ok: true as const, status: 'assinada' as const, protocolo: 'ABC12345', assinada_em: '2026-12-09T15:00:00Z', pdf_url: 'https://files.test/assinado.pdf' }));
vi.mock('@/lib/whatsapp-api', () => ({ verAssinatura: (t: string) => verAssinatura(t), assinarDocumento: (i: unknown) => assinarDocumento(i) }));
// O quadro de desenho usa canvas (que o jsdom não tem): aqui só importa que ele entrega a assinatura.
vi.mock('@/components/crm/SignaturePad', () => ({
  default: ({ onChange }: { onChange: (v: string | null) => void }) => <button onClick={() => onChange('data:image/png;base64,FAKE')}>desenhar</button>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import Assinar from './Assinar';

const setValue = (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('página pública de assinatura', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/assinar/tok_abcdefghijklmnopqrstuvwxyz']}>
          <Routes><Route path="/assinar/:token" element={<Assinar />} /></Routes>
        </MemoryRouter>,
      );
    });
  };
  beforeEach(() => {
    verAssinatura.mockClear();
    assinarDocumento.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const button = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.includes(text)) as HTMLButtonElement;

  it('mostra o resumo e o link do PDF; o botão de assinar só libera com tudo preenchido', async () => {
    await render();
    expect(verAssinatura).toHaveBeenCalledWith('tok_abcdefghijklmnopqrstuvwxyz');
    expect(container.textContent).toContain('Maria Cliente');
    expect(container.textContent).toContain('Curitiba');
    expect(container.querySelector('a[href="https://files.test/proposta.pdf"]')).toBeTruthy();
    expect(button('Assinar proposta').disabled).toBe(true);

    const [nome, cpf] = [...container.querySelectorAll('input')] as HTMLInputElement[];
    await act(async () => setValue(nome, 'Maria da Silva'));
    await act(async () => setValue(cpf, '52998224725'));
    expect(cpf.value).toBe('529.982.247-25'); // máscara
    await act(async () => button('desenhar').click());
    expect(button('Assinar proposta').disabled).toBe(true); // falta o aceite
    await act(async () => (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(button('Assinar proposta').disabled).toBe(false);
  });

  it('assina: envia nome, CPF e a assinatura, e mostra a confirmação com o PDF assinado', async () => {
    await render();
    const [nome, cpf] = [...container.querySelectorAll('input')] as HTMLInputElement[];
    await act(async () => setValue(nome, 'Maria da Silva'));
    await act(async () => setValue(cpf, '52998224725'));
    await act(async () => button('desenhar').click());
    await act(async () => (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await act(async () => button('Assinar proposta').click());

    expect(assinarDocumento).toHaveBeenCalledWith({ token: 'tok_abcdefghijklmnopqrstuvwxyz', nome: 'Maria da Silva', cpf: '529.982.247-25', assinatura: 'data:image/png;base64,FAKE' });
    expect(container.querySelector('[data-testid="assinada"]')?.textContent).toContain('ABC12345');
    expect(container.querySelector('a[href="https://files.test/assinado.pdf"]')).toBeTruthy();
    expect(container.textContent).not.toContain('Assinar proposta');
  });

  it('link inválido ou vencido: mostra a mensagem do servidor e nenhum formulário', async () => {
    verAssinatura.mockRejectedValueOnce(new Error('Este link expirou. Peça um novo ao seu consultor.'));
    await render();
    expect(container.textContent).toContain('Este link expirou');
    expect(container.querySelector('input')).toBeNull();
  });

  it('proposta já assinada: mostra o PDF assinado e não deixa assinar de novo', async () => {
    verAssinatura.mockResolvedValueOnce({ ...vista, status: 'assinada' as never, assinada_em: '2026-12-09T15:00:00Z', pdf_url: 'https://files.test/assinado.pdf' });
    await render();
    expect(container.querySelector('[data-testid="assinada"]')).toBeTruthy();
    expect(container.querySelector('input')).toBeNull();
  });

  describe('ordem de serviço', () => {
    const vistaOs = {
      ...vista,
      tipo: 'os' as const,
      resumo: { cliente: 'Maria Cliente', linhas: [{ label: 'Entrega', valor: '23/12/2026' }] },
      aceite_texto: 'Declaro ter recebido em perfeita ordem e quantidade os volumes.',
      declaracao_ressalvas: 'Declaro ter recebido COM AS RESSALVAS descritas.',
    };
    const preencher = async () => {
      const [nome, cpf] = [...container.querySelectorAll('input[type="text"], input:not([type])')] as HTMLInputElement[];
      await act(async () => setValue(nome, 'Maria da Silva'));
      await act(async () => setValue(cpf, '52998224725'));
      await act(async () => button('desenhar').click());
      await act(async () => (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    };
    const radio = (i: number) => container.querySelectorAll('input[type="radio"]')[i] as HTMLInputElement;

    it('exige escolher como recebeu; "perfeita ordem" assina sem ressalvas', async () => {
      verAssinatura.mockResolvedValueOnce(vistaOs);
      await render();
      expect(container.textContent).toContain('Como você recebeu a mudança?');
      expect(container.querySelector('[data-testid="conforme-contrato"]')?.textContent).toContain('48 horas');
      await preencher();
      expect(button('Confirmar e assinar').disabled).toBe(true); // falta escolher
      await act(async () => radio(0).click());
      expect(button('Confirmar e assinar').disabled).toBe(false);
      await act(async () => button('Confirmar e assinar').click());
      expect(assinarDocumento).toHaveBeenCalledWith(expect.objectContaining({ resultado: 'ok', ressalvas: undefined, fotos: undefined }));
      expect(container.textContent).toContain('Recebimento confirmado');
    });

    it('com ressalvas: só libera com o texto descrito e mostra a declaração das ressalvas', async () => {
      verAssinatura.mockResolvedValueOnce(vistaOs);
      await render();
      await preencher();
      await act(async () => radio(1).click());
      expect(container.textContent).toContain('COM AS RESSALVAS');
      expect(button('Confirmar e assinar').disabled).toBe(true);
      const area = container.querySelector('textarea') as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(area, 'Espelho da sala chegou quebrado.');
        area.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(button('Confirmar e assinar').disabled).toBe(false);
      await act(async () => button('Confirmar e assinar').click());
      expect(assinarDocumento).toHaveBeenCalledWith(expect.objectContaining({ resultado: 'ressalvas', ressalvas: 'Espelho da sala chegou quebrado.', fotos: [] }));
    });
  });
});
