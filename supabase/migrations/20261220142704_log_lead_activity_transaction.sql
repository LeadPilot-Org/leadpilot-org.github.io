create or replace function public.log_lead_activity(p_lead_id uuid, p_activity_type text, p_subject text, p_body text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_organization_id uuid;
  v_type text := btrim(coalesce(p_activity_type, ''));
  v_subject text := btrim(coalesce(p_subject, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_now timestamptz := now();
begin
  if v_user is null then raise exception 'You must be signed in to log lead activity.'; end if;
  if v_type not in ('call','email','meeting','whatsapp','follow_up','note') then raise exception 'Choose a valid activity type.'; end if;
  if v_subject = '' or char_length(v_subject) > 200 then raise exception 'Activity subject is required and must be 200 characters or fewer.'; end if;
  if v_body = '' or char_length(v_body) > 1000 then raise exception 'Activity details are required and must be 1000 characters or fewer.'; end if;
  select l.organization_id into v_organization_id from public.leads l where l.id = p_lead_id for update;
  if not found then raise exception 'Lead not found or access denied.'; end if;
  if not (select private.is_org_member(v_organization_id)) then raise exception 'You do not have access to this workspace.'; end if;
  insert into public.activities (organization_id, lead_id, user_id, activity_type, subject, body, occurred_at)
  values (v_organization_id, p_lead_id, v_user, v_type, v_subject, v_body, v_now);
  if v_type in ('call','email','meeting','whatsapp','follow_up') then
    update public.leads set last_contact_at = v_now where id = p_lead_id and organization_id = v_organization_id;
  end if;
end;
$$;
revoke all on function public.log_lead_activity(uuid, text, text, text) from public, anon;
grant execute on function public.log_lead_activity(uuid, text, text, text) to authenticated;