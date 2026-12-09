-- 008: assinatura digital de propostas (o aceite vira o contrato).
-- APLICADO em 2026-12-09 (migration "assinaturas").
--
-- Cada linha é um pedido de assinatura de um documento (hoje só "proposta"; depois a "os", ordem de serviço).
-- O link que o cliente recebe NÃO fica guardado: só o hash dele (token_hash). Quem vazar o banco não vê os links.
-- Só o servidor (chave de serviço) cria e altera. O vendedor dono do negócio e o Head só LEEM (para ver o status).
-- Os arquivos (PDF original, assinatura desenhada e PDF assinado) ficam num bucket privado "assinaturas".

begin;

create table public.assinaturas (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  tipo text not null default 'proposta' check (tipo in ('proposta', 'os')),
  status text not null default 'pendente' check (status in ('pendente', 'visualizada', 'assinada', 'cancelada')),
  token_hash text not null unique,
  expira_em timestamptz not null,
  -- O que o cliente viu, congelado na hora do envio (dados do formulário da proposta) e o PDF correspondente.
  snapshot jsonb not null,
  pdf_path text not null,
  pdf_sha256 text not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  visualizada_em timestamptz,
  -- Preenchidos quando o cliente assina.
  assinada_em timestamptz,
  assinante_nome text,
  assinante_cpf text,
  assinatura_path text,
  assinado_pdf_path text,
  assinado_pdf_sha256 text,
  evidencia jsonb,
  cancelada_em timestamptz
);

create index assinaturas_deal_idx on public.assinaturas (deal_id, created_at desc);

alter table public.assinaturas enable row level security;
revoke all on public.assinaturas from anon, authenticated;
grant select on public.assinaturas to authenticated;

create policy assinaturas_select on public.assinaturas
  for select to authenticated
  using (
    public.is_head()
    or exists (select 1 from public.deals d where d.id = assinaturas.deal_id and d.seller_id = auth.uid())
  );

-- Bucket privado (sem política nenhuma: só a chave de serviço do servidor lê e grava).
insert into storage.buckets (id, name, public)
values ('assinaturas', 'assinaturas', false)
on conflict (id) do nothing;

commit;

-- Para desfazer: drop table public.assinaturas; (e apagar o bucket "assinaturas" pelo painel, depois de esvaziar).
