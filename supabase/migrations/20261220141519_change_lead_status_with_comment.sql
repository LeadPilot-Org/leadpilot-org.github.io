create or replace function public.change_lead_status(p_lead_id uuid, p_new_status text, p_comment text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_organization_id uuid;
  v_old_status text;
  v_comment text := btrim(coalesce(p_comment, ''));
begin
  if v_user is null then
    raise exception 'You must be signed in to change a lead status.';
  end if;
  if v_comment = '' then
    raise exception 'A comment is required when changing lead status.';
  end if;
  if coalesce(p_new_status, '') not in ('New','Contacted','Qualified','Viewing','Proposal','Won','Lost') then
    raise exception 'Choose a valid lead status.';
  end if;

  select l.organization_id, l.stage
    into v_organization_id, v_old_status
    from public.leads l
   where l.id = p_lead_id
   for update;

  if not found then
    raise exception 'Lead not found or access denied.';
  end if;
  if not (select private.is_org_member(v_organization_id)) then
    raise exception 'You do not have access to this workspace.';
  end if;
  if v_old_status = p_new_status then
    raise exception 'The lead already has this status.';
  end if;

  update public.leads
     set stage = p_new_status
   where id = p_lead_id
     and organization_id = v_organization_id;

  insert into public.activities (organization_id, lead_id, user_id, activity_type, subject, body, occurred_at)
  values (v_organization_id, p_lead_id, v_user, 'status_change',
          'Status changed from ' || v_old_status || ' to ' || p_new_status,
          v_comment, now());
end;
$$;

revoke all on function public.change_lead_status(uuid, text, text) from public, anon;
grant execute on function public.change_lead_status(uuid, text, text) to authenticated;