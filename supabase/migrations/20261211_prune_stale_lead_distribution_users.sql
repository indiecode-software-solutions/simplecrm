-- Remove stale, deleted, or cross-company user entries from pipelines.lead_distribution
-- and lead_routing_config.user_rules (originally seeded across tenants or left behind after user deletion).

update public.pipelines p
set lead_distribution = jsonb_set(
  jsonb_set(
    p.lead_distribution,
    '{user_rules}',
    coalesce(
      (
        select jsonb_agg(rule)
        from jsonb_array_elements(coalesce(p.lead_distribution->'user_rules', '[]'::jsonb)) as rule
        where exists (
          select 1
          from public.crm_users u
          where u.company_id = p.company_id
            and (
              (rule->>'id' is not null and u.id::text = rule->>'id')
              or (rule->>'email' is not null and lower(trim(u.email)) = lower(trim(rule->>'email')))
              or (rule->>'name' is not null and lower(trim(u.name)) = lower(trim(rule->>'name')))
            )
        )
      ),
      '[]'::jsonb
    )
  ),
  '{default_assignee}',
  to_jsonb(
    case
      when coalesce(p.lead_distribution->>'default_assignee', '') = '' or lower(p.lead_distribution->>'default_assignee') = 'unassigned' then 'unassigned'
      when exists (
        select 1
        from public.crm_users u
        where u.company_id = p.company_id
          and (
            lower(trim(u.name)) = lower(trim(p.lead_distribution->>'default_assignee'))
            or lower(trim(u.email)) = lower(trim(p.lead_distribution->>'default_assignee'))
          )
      ) then p.lead_distribution->>'default_assignee'
      else 'unassigned'
    end
  )
)
where p.lead_distribution is not null
  and jsonb_typeof(p.lead_distribution) = 'object';

update public.lead_routing_config r
set
  user_rules = coalesce(
    (
      select jsonb_agg(rule)
      from jsonb_array_elements(coalesce(r.user_rules, '[]'::jsonb)) as rule
      where exists (
        select 1
        from public.crm_users u
        where u.company_id = r.company_id
          and (
            (rule->>'id' is not null and u.id::text = rule->>'id')
            or (rule->>'email' is not null and lower(trim(u.email)) = lower(trim(rule->>'email')))
            or (rule->>'name' is not null and lower(trim(u.name)) = lower(trim(rule->>'name')))
          )
      )
    ),
    '[]'::jsonb
  ),
  default_assignee = case
    when coalesce(r.default_assignee, '') = '' or lower(r.default_assignee) = 'unassigned' then 'unassigned'
    when exists (
      select 1
      from public.crm_users u
      where u.company_id = r.company_id
        and (
          lower(trim(u.name)) = lower(trim(r.default_assignee))
          or lower(trim(u.email)) = lower(trim(r.default_assignee))
        )
    ) then r.default_assignee
    else 'unassigned'
  end;
