-- 007: fecha as tabelas que qualquer usuário logado podia ler e alterar.
-- APLICADO em 2026-12-09 (migration "fechar_tabelas_abertas"), depois de confirmar que só os Heads usam o app de Processos.
--
-- Antes: políticas "para todo usuário logado, tudo liberado" (using true) em folha, extrato, contas a pagar,
-- colaboradores (salários), caminhões, manutenções, locações/boxes, programação e processos.
-- Depois: só o Head (public.is_head()) lê e escreve. O servidor do CRM usa a chave de serviço e não é afetado;
-- a tela Programação do CRM lê por esse servidor, então os vendedores continuam vendo o calendário.

begin;

-- 1) Quem era vendedor podia se promover a Head: a política profiles_update_self deixa cada um alterar a
--    própria linha e a coluna "role" é editável. Com isso, todas as travas de Head valeriam nada.
--    Este gatilho impede mudar o próprio papel (o painel do Supabase e a chave de serviço continuam podendo).
create or replace function public.profiles_bloqueia_troca_de_papel()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null and not public.is_head() then
    raise exception 'Somente o Head pode mudar o papel de um usuário.';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_bloqueia_troca_de_papel on public.profiles;
create trigger profiles_bloqueia_troca_de_papel
  before update on public.profiles
  for each row execute function public.profiles_bloqueia_troca_de_papel();

-- 2) Tabelas financeiras e de RH/logística: só o Head.
do $$
declare
  t text;
  p record;
begin
  foreach t in array array[
    'caminhoes', 'colaboradores', 'contas_pagar', 'extrato_transacoes', 'folha_pagamento',
    'gm_boxes', 'gm_locacoes', 'gm_pagamentos', 'manutencoes', 'programacao', 'processos'
  ] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_head()) with check (public.is_head())',
      t || '_head_only', t
    );
  end loop;
end $$;

commit;

-- ---------------------------------------------------------------------------------------------
-- Para desfazer (volta ao estado aberto de antes):
--   drop trigger profiles_bloqueia_troca_de_papel on public.profiles;
--   drop function public.profiles_bloqueia_troca_de_papel();
--   e, para cada tabela acima: drop policy <t>_head_only on public.<t>;
--   create policy <t>_all_authenticated on public.<t> for all to authenticated using (true) with check (true);
-- ---------------------------------------------------------------------------------------------
