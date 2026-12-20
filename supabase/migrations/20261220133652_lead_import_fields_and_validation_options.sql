alter table public.leads
  add column if not exists lead_name_ar text,
  add column if not exists salesman_name text,
  add column if not exists sales_product text,
  add column if not exists sector text,
  add column if not exists branch text,
  add column if not exists region text,
  add column if not exists number_of_units integer,
  add column if not exists segment text,
  add column if not exists contact_name text,
  add column if not exists job_title text,
  add column if not exists contact_preferences text[] not null default '{}'::text[],
  add column if not exists description text;

alter table public.leads
  add constraint leads_lead_name_ar_len check (lead_name_ar is null or char_length(lead_name_ar) <= 50),
  add constraint leads_contact_name_len check (contact_name is null or char_length(contact_name) <= 50),
  add constraint leads_job_title_len check (job_title is null or char_length(job_title) <= 100),
  add constraint leads_phone_len check (phone is null or char_length(phone) <= 50),
  add constraint leads_description_len check (description is null or char_length(description) <= 500),
  add constraint leads_number_of_units_nonnegative check (number_of_units is null or number_of_units >= 0);

create table public.lead_import_options (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  option_type text not null check (option_type in ('source','salesman','sales_product','sector','branch','region','segment','contact_preference')),
  label text not null check (char_length(btrim(label)) between 1 and 100),
  branch_label text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint lead_import_options_salesman_branch check (option_type <> 'salesman' or (branch_label is not null and char_length(btrim(branch_label)) between 1 and 100))
);
create unique index lead_import_options_unique_label
  on public.lead_import_options (organization_id, option_type, lower(btrim(label)), lower(btrim(coalesce(branch_label,''))));
create index lead_import_options_lookup on public.lead_import_options (organization_id, option_type);

alter table public.lead_import_options enable row level security;
grant select, insert, update, delete on public.lead_import_options to authenticated;

create policy lead_import_options_select_member on public.lead_import_options
for select to authenticated
using ((select private.is_org_member(organization_id)));

create policy lead_import_options_insert_admin on public.lead_import_options
for insert to authenticated
with check (
  (select private.has_org_role(organization_id, array['owner','admin']::text[]))
  and created_by = (select auth.uid())
);

create policy lead_import_options_update_admin on public.lead_import_options
for update to authenticated
using ((select private.has_org_role(organization_id, array['owner','admin']::text[])))
with check ((select private.has_org_role(organization_id, array['owner','admin']::text[])));

create policy lead_import_options_delete_admin on public.lead_import_options
for delete to authenticated
using ((select private.has_org_role(organization_id, array['owner','admin']::text[])));