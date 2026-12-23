import { describe, expect, it, vi } from 'vitest';
import { buscarTodas } from './buscar-todas';

const banco = (total: number) => {
  const linhas = Array.from({ length: total }, (_, i) => i);
  // Como o Supabase: nunca mais de 1000 linhas por pedido.
  return vi.fn(async (de: number, ate: number) => ({ data: linhas.slice(de, Math.min(ate + 1, de + 1000)), error: null }));
};

describe('buscarTodas', () => {
  it.each([0, 1, 999, 1000, 1088, 2000, 2500])('com %i linhas no banco, traz todas sem repetir', async total => {
    const { data, error } = await buscarTodas(banco(total));
    expect(error).toBeNull();
    expect(data).toEqual(Array.from({ length: total }, (_, i) => i));
  });

  it('com 1088 linhas faz dois pedidos', async () => {
    const pedaco = banco(1088);
    await buscarTodas(pedaco);
    expect(pedaco.mock.calls).toEqual([[0, 999], [1000, 1999]]);
  });

  it('se um pedaço falhar, devolve o erro e não um total pela metade', async () => {
    const pedaco = vi.fn(async (de: number) =>
      de === 0 ? { data: Array.from({ length: 1000 }, (_, i) => i), error: null } : { data: null, error: { message: 'caiu' } });
    expect(await buscarTodas(pedaco)).toEqual({ data: null, error: { message: 'caiu' } });
  });
});
