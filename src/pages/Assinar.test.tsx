import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const vista = {
  ok: true as const,
  status: 'visualizada' as const,
  tipo: 'proposta' as 'proposta' | 'os' | 'inventario',
  resumo: { cliente: 'Maria Cliente', linhas: [{ label: 'Origem', valor: 'Belo Horizonte' }, { label: 'Destino', valor: 'Curitiba' }], total: 'R$ 5.000,00' } as { cliente: string; linhas: { label: string; valor: string }[]; total?: string },
  pdf_url: 'https://files.test/proposta.pdf',
  expira_em: '2027-01-01T00:00:00Z',
  assinada_em: null,
  aceite_texto: 'Li a proposta e aceito os termos.',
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
      resumo: { cliente: 'Maria Cliente', linhas: [{ label: 'Entrega', valor: '23/12/2026' }] } as { cliente: string; linhas: { label: string; valor: string }[]; total?: string },
      aceite_texto: 'Declaro ter recebido em perfeita ordem e quantidade os volumes.',
    };
    const preencher = async () => {
      const [nome, cpf] = [...container.querySelectorAll('input[type="text"], input:not([type])')] as HTMLInputElement[];
      await act(async () => setValue(nome, 'Maria da Silva'));
      await act(async () => setValue(cpf, '52998224725'));
      await act(async () => button('desenhar').click());
      await act(async () => (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    };
    const estrela = (grupo: string, n: number) => (container.querySelector(`[aria-label="${grupo}"]`)!.querySelectorAll('button')[n - 1]) as HTMLButtonElement;

    it('mostra as cláusulas, só a caixinha da declaração (sem escolha de ressalvas) e exige as três notas', async () => {
      verAssinatura.mockResolvedValueOnce(vistaOs);
      await render();
      expect(container.querySelector('[data-testid="conforme-contrato"]')?.textContent).toContain('48 horas');
      expect(container.textContent).not.toContain('Como você recebeu a mudança?');
      expect(container.querySelector('input[type="radio"]')).toBeNull();
      expect(container.querySelectorAll('textarea')).toHaveLength(1); // só a caixinha de sugestões
      expect(container.textContent).toContain('Sugestões (opcional)');
      await preencher();
      expect(button('Confirmar e assinar').disabled).toBe(true); // faltam as notas
      await act(async () => estrela('Atendimento do comercial', 5).click());
      await act(async () => estrela('Atendimento da operação (equipe da mudança)', 4).click());
      expect(button('Confirmar e assinar').disabled).toBe(true); // falta "voltaria"
      await act(async () => (container.querySelector('[aria-label="Voltaria a fazer a mudança, de 1 a 10"]')!.querySelectorAll('button')[8] as HTMLButtonElement).click());
      expect(button('Confirmar e assinar').disabled).toBe(false);
      await act(async () => button('Confirmar e assinar').click());
      expect(assinarDocumento).toHaveBeenCalledWith(expect.objectContaining({ avaliacao: { comercial: 5, operacao: 4, voltaria: 9 }, sugestoes: undefined }));
      expect(container.textContent).toContain('Recebimento confirmado');
    });

    it('a proposta não mostra avaliação', async () => {
      await render();
      expect(container.querySelector('[data-testid="avaliacao"]')).toBeNull();
    });
  });
  describe('relação de bens', () => {
    const vistaInv = {
      ...vista,
      tipo: 'inventario' as const,
      resumo: { cliente: 'Maria Cliente', linhas: [{ label: 'Origem', valor: 'Belo Horizonte' }] } as { cliente: string; linhas: { label: string; valor: string }[]; total?: string },
      aceite_texto: 'Declaro, para todos os efeitos legais, serem da minha propriedade os itens desta relação.',
    };
    const q = (sel: string) => container.querySelector(sel) as HTMLInputElement;
    const preencherAssinatura = async () => {
      await act(async () => setValue(q('input[autocomplete="name"]'), 'Maria da Silva'));
      await act(async () => setValue(q('input[placeholder="000.000.000-00"]'), '52998224725'));
      await act(async () => button('desenhar').click());
      await act(async () => (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    };
    const exemplo = async (texto: string) => act(async () => button(`+ ${texto}`).click());

    it('mostra os cômodos com exemplos, o link das condições e só libera com pelo menos um bem', async () => {
      verAssinatura.mockResolvedValueOnce(vistaInv);
      await render();
      for (const c of ['Quarto de casal', 'Quarto do filho 1', 'Sala de estar', 'Copa', 'Cozinha']) expect(container.querySelector(`[data-testid="comodo-${c}"]`)).toBeTruthy();
      expect(container.querySelector('a[href="https://files.test/proposta.pdf"]')?.textContent).toContain('condições de transporte');
      expect(container.querySelector('[data-testid="termos-inventario"]')?.textContent).toContain('Foro');
      await preencherAssinatura();
      expect(button('Assinar relação de bens').disabled).toBe(true); // nenhum bem relacionado
      await exemplo('Cama de casal com colchão');
      expect(button('Assinar relação de bens').disabled).toBe(false);
    });

    it('um toque no exemplo adiciona a linha; quantidade e valor entram no total (jeito brasileiro) e vão ao servidor', async () => {
      verAssinatura.mockResolvedValueOnce(vistaInv);
      await render();
      await exemplo('Cama de casal com colchão');
      await exemplo('Geladeira');
      const quarto = container.querySelector('[data-testid="comodo-Quarto de casal"]')!;
      expect((quarto.querySelector('input[aria-label="Item (Quarto de casal)"]') as HTMLInputElement).value).toBe('Cama de casal com colchão');
      await act(async () => setValue(quarto.querySelector('input[aria-label="Quantidade (Cama de casal com colchão)"]') as HTMLInputElement, '2'));
      await act(async () => setValue(quarto.querySelector('input[aria-label="Valor de cada (Cama de casal com colchão)"]') as HTMLInputElement, '1.500,50'));
      expect(container.querySelector('[data-testid="inventario-total"]')?.textContent).toContain('R$ 3.001,00');
      await preencherAssinatura();
      await act(async () => button('Assinar relação de bens').click());
      expect(assinarDocumento).toHaveBeenCalledWith(
        expect.objectContaining({
          inventario: {
            comodos: [
              { nome: 'Quarto de casal', itens: [{ item: 'Cama de casal com colchão', quantidade: 2, valor: 1500.5 }] },
              { nome: 'Cozinha', itens: [{ item: 'Geladeira', quantidade: 1, valor: 0 }] },
            ],
          },
        }),
      );
      expect(container.textContent).toContain('Relação de bens assinada');
    });

    it('permite acrescentar outro cômodo e remover uma linha; linha sem nome não conta', async () => {
      verAssinatura.mockResolvedValueOnce(vistaInv);
      await render();
      await act(async () => setValue(q('input[aria-label="Nome do novo cômodo"]'), 'Varanda'));
      // o botão do cômodo novo se chama só "Adicionar" (os outros são "Adicionar item")
      await act(async () => ([...container.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Adicionar') as HTMLButtonElement).click());
      const varanda = container.querySelector('[data-testid="comodo-Varanda"]')!;
      expect(varanda.querySelectorAll('[data-testid="item-linha"]')).toHaveLength(1);
      await preencherAssinatura();
      expect(button('Assinar relação de bens').disabled).toBe(true); // a linha nova está sem nome
      await act(async () => setValue(varanda.querySelector('input[aria-label="Item (Varanda)"]') as HTMLInputElement, 'Rede de descanso'));
      expect(button('Assinar relação de bens').disabled).toBe(false);
      await act(async () => (varanda.querySelector('button[aria-label="Remover item"]') as HTMLButtonElement).click());
      expect(varanda.querySelectorAll('[data-testid="item-linha"]')).toHaveLength(0);
      expect(button('Assinar relação de bens').disabled).toBe(true);
    });

    it('a proposta não mostra a relação de bens', async () => {
      await render();
      expect(container.querySelector('[data-testid="inventario"]')).toBeNull();
    });
  });
});
