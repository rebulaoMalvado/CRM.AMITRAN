import { describe, expect, it } from 'vitest';
import { AVISO_TV, COMODOS_PADRAO, DECLARACAO_INVENTARIO, TERMOS_INVENTARIO, contaItens, paraEnvio, parseValorBR, reaisTexto, subtotalItem, totalComodos } from './inventario';

describe('relação de bens: contas e conteúdo', () => {
  const comodos = [
    { nome: 'Sala', itens: [{ item: 'Sofá', quantidade: 2, valor: 1500.55 }, { item: 'Tapete', quantidade: 1, valor: 0 }] },
    { nome: 'Cozinha', itens: [{ item: 'Geladeira', quantidade: 1, valor: 4000 }] },
  ];

  it('subtotal e total somam quantidade x valor, com centavos arredondados', () => {
    expect(subtotalItem(comodos[0].itens[0])).toBe(3001.1);
    expect(totalComodos(comodos)).toBe(7001.1);
    expect(contaItens(comodos)).toBe(3);
    expect(totalComodos([])).toBe(0);
  });

  it('formata em reais com espaço comum', () => {
    expect(reaisTexto(1234.5)).toBe('R$ 1.234,50');
    expect(reaisTexto(Number.NaN)).toBe('R$ 0,00');
  });

  it('traz os cômodos do exemplo do pedido, cada um com exemplos', () => {
    const nomes = COMODOS_PADRAO.map(c => c.nome);
    for (const n of ['Quarto de casal', 'Quarto do filho 1', 'Sala de estar', 'Copa', 'Cozinha']) expect(nomes).toContain(n);
    for (const c of COMODOS_PADRAO) expect(c.exemplos.length).toBeGreaterThan(2);
  });

  it('a declaração usa os valores da aba Inventário e os termos têm as 4 seções do verso', () => {
    expect(DECLARACAO_INVENTARIO).toContain('R$ 22,80');
    expect(DECLARACAO_INVENTARIO).toContain('R$ 48,80');
    expect(DECLARACAO_INVENTARIO).not.toContain('11,90');
    expect(TERMOS_INVENTARIO.map(t => t.titulo.slice(0, 1))).toEqual(['1', '2', '3', '4']);
    expect(TERMOS_INVENTARIO.flatMap(t => t.itens).join(' ')).toContain('Belo Horizonte/MG');
  });

  it('os termos não voltam a ter os erros de português do texto original', () => {
    const tudo = [...TERMOS_INVENTARIO.flatMap(t => [t.titulo, ...t.itens]), DECLARACAO_INVENTARIO, AVISO_TV].join(' ');
    for (const erro of ['responsabilizara', 'desobrigara', 'deveram', 'atendera', 'providenciara', 'representara', 'emitira', 'devera', 'xicaras', 'analises', 'vicio', 'renuncia', 'ate 20', 'e etc', 'sequência listada abaixo.?', 'Será verificado os', 'tornando-se', 'consignado,']) {
      expect(tudo).not.toContain(erro);
    }
    expect(tudo).toContain('responsabilizará');
    expect(tudo).toContain('vício intrínseco');
  });
});

describe('o que o cliente digita', () => {
  it('valor no jeito brasileiro: vírgula, ponto de milhar, R$ e lixo', () => {
    expect(parseValorBR('1.500,50')).toBe(1500.5);
    expect(parseValorBR('R$ 2.000')).toBe(2000);
    expect(parseValorBR('1.500')).toBe(1500);
    expect(parseValorBR('150,5')).toBe(150.5);
    expect(parseValorBR('1500.5')).toBe(1500.5);
    expect(parseValorBR('')).toBe(0);
    expect(parseValorBR('abc')).toBe(0);
    expect(parseValorBR('-20')).toBe(0);
  });

  it('prepara o envio: tira linhas sem nome e cômodos vazios, quantidade mínima 1 e máxima 9999', () => {
    const r = paraEnvio([
      { nome: ' Sala ', itens: [{ item: ' Sofá ', quantidade: '', valor: '1.200,00' }, { item: '   ', quantidade: '3', valor: '10' }, { item: 'Tapete', quantidade: '2x', valor: '' }, { item: 'Vaso', quantidade: '99999', valor: '5' }] },
      { nome: 'Copa', itens: [{ item: '', quantidade: '1', valor: '1' }] },
    ]);
    expect(r).toEqual([{ nome: 'Sala', itens: [{ item: 'Sofá', quantidade: 1, valor: 1200 }, { item: 'Tapete', quantidade: 2, valor: 0 }, { item: 'Vaso', quantidade: 9999, valor: 5 }] }]);
  });
});
