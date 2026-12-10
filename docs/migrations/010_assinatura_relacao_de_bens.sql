-- 010: a relação de bens (inventário para averbação do seguro) vira um terceiro tipo de documento assinado.
-- NÃO APLICADO ainda (aplicar antes de publicar o código que cria esse tipo).
--
-- O cliente recebe um link depois que a mudança está fechada, relaciona os bens de cada cômodo (item, quantidade e
-- valor), lê as condições de transporte e assina. O que ele preencheu fica na trilha (assinaturas.evidencia ->
-- 'inventario') e no PDF assinado. Nada muda nas permissões: só o servidor grava; o dono do negócio e o Head leem.

begin;

alter table public.assinaturas drop constraint if exists assinaturas_tipo_check;
alter table public.assinaturas
  add constraint assinaturas_tipo_check check (tipo in ('proposta', 'os', 'inventario'));

commit;

-- Para desfazer (só se não houver nenhuma relação de bens criada):
--   alter table public.assinaturas drop constraint assinaturas_tipo_check;
--   alter table public.assinaturas add constraint assinaturas_tipo_check check (tipo in ('proposta', 'os'));
