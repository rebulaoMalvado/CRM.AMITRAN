-- 009: um negócio só vai para "Fechado" depois que o cliente assina a proposta pelo link.
-- Sem a assinatura, o vendedor pede aprovação ao Head (com o motivo) e o Head aprova ou recusa.
--
-- 1) Gatilho em deals: trava a entrada em "fechado" no banco (não dá para burlar pela tela, pelo mapa nem pela API).
--    Passa quando: o usuário é Head, OU a proposta do negócio foi assinada, OU não há usuário logado
--    (chave de serviço do servidor e SQL do painel não são barrados).
--    Quem já está "fechado" não é afetado; só quem ENTRA em fechado.
-- 2) Tabela aprovacoes_fechamento: o pedido do vendedor e a decisão do Head (fica o registro de quem aprovou, quando e por quê).
-- 3) Função decidir_fechamento: só o Head chama; se aprova, move o negócio para fechado na mesma hora.
-- APLICADO em 2026-12-09 (migration "fechado_exige_assinatura").

begin;

create or replace function public.deals_fechado_exige_assinatura()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.stage = 'fechado' and (tg_op = 'INSERT' or old.stage is distinct from 'fechado') then
    if auth.uid() is null or public.is_head() then
      return new;
    end if;
    if exists (
      select 1 from public.assinaturas a
      where a.deal_id = new.id and a.tipo = 'proposta' and a.status = 'assinada'
    ) then
      return new;
    end if;
    raise exception 'FECHAMENTO_SEM_ASSINATURA: o cliente precisa assinar a proposta pelo link, ou o Head precisa aprovar o fechamento.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists deals_fechado_exige_assinatura on public.deals;
create trigger deals_fechado_exige_assinatura
  before insert or update on public.deals
  for each row execute function public.deals_fechado_exige_assinatura();

create table public.aprovacoes_fechamento (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  solicitante_id uuid not null default auth.uid() references public.profiles(id),
  motivo text not null check (char_length(btrim(motivo)) >= 10),
  status text not null default 'pendente' check (status in ('pendente', 'aprovada', 'recusada')),
  created_at timestamptz not null default now(),
  decidido_por uuid references public.profiles(id),
  decidido_em timestamptz,
  decisao_motivo text
);

-- Só um pedido pendente por negócio.
create unique index aprovacoes_fechamento_pendente_uq on public.aprovacoes_fechamento (deal_id) where status = 'pendente';
create index aprovacoes_fechamento_deal_idx on public.aprovacoes_fechamento (deal_id, created_at desc);

alter table public.aprovacoes_fechamento enable row level security;
revoke all on public.aprovacoes_fechamento from anon, authenticated;
grant select on public.aprovacoes_fechamento to authenticated;
-- O vendedor só informa o negócio e o motivo; o resto (quem pediu, status, datas) é do banco.
grant insert (deal_id, motivo) on public.aprovacoes_fechamento to authenticated;

create policy aprovacoes_fechamento_select on public.aprovacoes_fechamento
  for select to authenticated
  using (
    public.is_head()
    or solicitante_id = auth.uid()
    or exists (select 1 from public.deals d where d.id = aprovacoes_fechamento.deal_id and d.seller_id = auth.uid())
  );

create policy aprovacoes_fechamento_insert on public.aprovacoes_fechamento
  for insert to authenticated
  with check (
    solicitante_id = auth.uid()
    and status = 'pendente'
    and (
      public.is_head()
      or exists (select 1 from public.deals d where d.id = aprovacoes_fechamento.deal_id and d.seller_id = auth.uid())
    )
  );

-- Só o Head decide. Aprovar move o negócio para fechado (o gatilho acima deixa passar porque quem chama é Head).
create or replace function public.decidir_fechamento(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deal uuid;
begin
  if not public.is_head() then
    raise exception 'Somente o Head pode decidir um pedido de fechamento.';
  end if;

  select deal_id into v_deal from public.aprovacoes_fechamento where id = p_id and status = 'pendente' for update;
  if v_deal is null then
    raise exception 'Pedido não encontrado ou já decidido.';
  end if;

  update public.aprovacoes_fechamento
     set status = case when p_aprovar then 'aprovada' else 'recusada' end,
         decidido_por = auth.uid(),
         decidido_em = now(),
         decisao_motivo = nullif(btrim(coalesce(p_motivo, '')), '')
   where id = p_id;

  if p_aprovar then
    update public.deals set stage = 'fechado' where id = v_deal;
  end if;
end;
$$;

revoke all on function public.decidir_fechamento(uuid, boolean, text) from public, anon;
grant execute on function public.decidir_fechamento(uuid, boolean, text) to authenticated;

commit;

-- ---------------------------------------------------------------------------------------------
-- Para desfazer:
--   drop trigger deals_fechado_exige_assinatura on public.deals;
--   drop function public.deals_fechado_exige_assinatura();
--   drop function public.decidir_fechamento(uuid, boolean, text);
--   drop table public.aprovacoes_fechamento;
