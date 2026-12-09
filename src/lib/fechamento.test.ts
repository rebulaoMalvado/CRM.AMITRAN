import { beforeEach, describe, expect, it, vi } from 'vitest';

const { insert, rpc } = vi.hoisted(() => ({ insert: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ insert }), rpc },
}));

import { decidirFechamento, isFechamentoBloqueado, pedirAprovacao } from './fechamento';

beforeEach(() => {
  insert.mockReset();
  rpc.mockReset();
});

describe('fechamento (fechar só com a proposta assinada)', () => {
  it('reconhece o erro do banco pela marca, e só ele', () => {
    expect(isFechamentoBloqueado({ message: 'FECHAMENTO_SEM_ASSINATURA: o cliente precisa assinar' })).toBe(true);
    expect(isFechamentoBloqueado({ message: 'permission denied for table deals' })).toBe(false);
    expect(isFechamentoBloqueado(null)).toBe(false);
  });

  it('o pedido exige motivo com pelo menos 10 letras e não chama o banco antes disso', async () => {
    await expect(pedirAprovacao('d1', '  curto ')).rejects.toThrow(/motivo/i);
    expect(insert).not.toHaveBeenCalled();
  });

  it('envia o pedido só com o negócio e o motivo (o banco preenche quem pediu e o status)', async () => {
    insert.mockResolvedValue({ error: null });
    await pedirAprovacao('d1', '  Cliente pagou o sinal e confirmou por áudio.  ');
    expect(insert).toHaveBeenCalledWith({ deal_id: 'd1', motivo: 'Cliente pagou o sinal e confirmou por áudio.' });
  });

  it('segundo pedido pendente do mesmo negócio vira mensagem clara', async () => {
    insert.mockResolvedValue({ error: { code: '23505', message: 'duplicate key' } });
    await expect(pedirAprovacao('d1', 'Motivo bem explicado aqui')).rejects.toThrow('Já existe um pedido pendente');
  });

  it('decidir chama a função do banco; observação vazia vira null', async () => {
    rpc.mockResolvedValue({ error: null });
    await decidirFechamento('p1', true, '   ');
    expect(rpc).toHaveBeenCalledWith('decidir_fechamento', { p_id: 'p1', p_aprovar: true, p_motivo: null });
    await decidirFechamento('p1', false, ' sem sinal ');
    expect(rpc).toHaveBeenLastCalledWith('decidir_fechamento', { p_id: 'p1', p_aprovar: false, p_motivo: 'sem sinal' });
  });

  it('erro da função (ex.: não é Head) sobe com a mensagem', async () => {
    rpc.mockResolvedValue({ error: { message: 'Somente o Head pode decidir um pedido de fechamento.' } });
    await expect(decidirFechamento('p1', true, '')).rejects.toThrow('Somente o Head');
  });
});
