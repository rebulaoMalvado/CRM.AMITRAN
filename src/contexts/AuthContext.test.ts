import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
import type { Session } from '@supabase/supabase-js';
import { mesmaSessao } from './AuthContext';

const sessao = (id: string, token: string) => ({ user: { id }, access_token: token }) as unknown as Session;

describe('mesmaSessao (voltar para a aba não pode recarregar o CRM inteiro)', () => {
  it('mesma pessoa e mesmo token = mesma sessão, mesmo que o objeto seja novo', () => {
    expect(mesmaSessao(sessao('u1', 't1'), sessao('u1', 't1'))).toBe(true);
  });
  it('token renovado ou outra pessoa = sessão diferente', () => {
    expect(mesmaSessao(sessao('u1', 't1'), sessao('u1', 't2'))).toBe(false);
    expect(mesmaSessao(sessao('u1', 't1'), sessao('u2', 't1'))).toBe(false);
  });
  it('sem sessão: só é igual a sem sessão', () => {
    expect(mesmaSessao(null, null)).toBe(true);
    expect(mesmaSessao(null, sessao('u1', 't1'))).toBe(false);
    expect(mesmaSessao(sessao('u1', 't1'), null)).toBe(false);
  });
});
