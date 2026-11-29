-- Analytics functions. The dashboard and the AI analyst both read these, so they
-- always see the same numbers. Every function applies the data rules:
--   1. Snapshot = end of the selected day in Asia/Kolkata. Timestamped rows count when
--      ts < (as_of + 1 day) 00:00 IST. Daily marketing rows count when activity_date <= as_of.
--   2. Targets: latest version with effective_at <= snapshot.
--   3. Dedupe on stable IDs (activity_id, history_id, event_id, interaction_id, registration_id).
--   4. Registration status: latest history version with effective_at <= snapshot.
--   5. Attendance: distinct external person_id with an admitted + verified check-in.
--   6. Internal, staff and test people are excluded from external KPIs.
--   7. Walk-ins attend without a registration; they are unattributed.
-- Note: functions set enable_nestloop = off. The planner badly underestimates rows after
-- the dedupe step and picks nested loops; hash joins are always fine at this data size.

create or replace function fn_cutoff(p_as_of date) returns timestamptz
language sql immutable as $$
  select ((p_as_of + 1)::timestamp at time zone 'Asia/Kolkata')
$$;

-- Distinct people known by the snapshot (all person types).
create or replace function fn_people(p_ws text, p_as_of date)
returns table (person_id text, person_type text, first_seen_at timestamptz, first_touch_source text,
               first_campaign_id text, sub_unit_type text, sub_unit_id text)
language plpgsql stable rows 5000 set enable_nestloop = off as $$
#variable_conflict use_column
begin
  return query
  select distinct on (p.person_id) p.person_id, p.person_type, p.first_seen_at, p.first_touch_source,
         p.first_campaign_id, p.sub_unit_type, p.sub_unit_id
  from people p
  where p.workspace_id = p_ws and p.first_seen_at < fn_cutoff(p_as_of)
  order by p.person_id, p.row_id;
end
$$;

-- Deduped interactions up to the snapshot, joined to person type.
create or replace function fn_interactions(p_ws text, p_as_of date)
returns table (interaction_id text, person_id text, person_type text, campaign_id text,
               occurred_at timestamptz, event_type text)
language plpgsql stable rows 5000 set enable_nestloop = off as $$
#variable_conflict use_column
begin
  return query
  select i.interaction_id, i.person_id, pp.person_type, i.campaign_id, i.occurred_at, i.event_type
  from (
    select distinct on (interaction_id) *
    from interactions
    where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of)
    order by interaction_id, row_id
  ) i
  left join (select distinct on (person_id) person_id, person_type from people
             where workspace_id = p_ws order by person_id, row_id) pp on pp.person_id = i.person_id;
end
$$;

-- External registrations created by the snapshot, with the latest status at the snapshot.
create or replace function fn_regs(p_ws text, p_as_of date)
returns table (registration_id text, person_id text, reg_campaign_id text, first_campaign_id text,
               registered_at timestamptz, status text, status_at timestamptz)
language plpgsql stable rows 5000 set enable_nestloop = off as $$
#variable_conflict use_column
begin
  return query
  with r as (
    select distinct on (registration_id) registration_id, person_id, campaign_id, registered_at
    from registrations
    where workspace_id = p_ws and registered_at < fn_cutoff(p_as_of)
    order by registration_id, row_id
  ),
  h as (
    select distinct on (registration_id) registration_id, status, effective_at
    from (select distinct on (history_id) * from registration_history
          where workspace_id = p_ws and effective_at < fn_cutoff(p_as_of)
          order by history_id, row_id) d
    order by registration_id, effective_at desc, history_id desc
  ),
  pp as (select distinct on (person_id) person_id, person_type, first_campaign_id from people
         where workspace_id = p_ws order by person_id, row_id)
  select r.registration_id, r.person_id, r.campaign_id, pp.first_campaign_id, r.registered_at,
         coalesce(h.status, 'unknown'), h.effective_at
  from r
  join pp on pp.person_id = r.person_id and pp.person_type = 'external'
  left join h on h.registration_id = r.registration_id;
end
$$;

-- Verified external attendees (one row per person) at the snapshot.
create or replace function fn_attendees(p_ws text, p_as_of date)
returns table (person_id text, first_admitted_at timestamptz, admission_events bigint,
               reg_campaign_id text, first_campaign_id text, registration_id text, is_walk_in boolean)
language plpgsql stable rows 5000 set enable_nestloop = off as $$
#variable_conflict use_column
begin
  return query
  with c as (
    select distinct on (event_id) *
    from checkins
    where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of)
    order by event_id, row_id
  ),
  pp as (select distinct on (person_id) person_id, person_type, first_campaign_id from people
         where workspace_id = p_ws order by person_id, row_id),
  a as (
    select c.person_id, min(c.occurred_at) as first_admitted_at, count(*) as admission_events
    from c join pp on pp.person_id = c.person_id and pp.person_type = 'external'
    where c.result = 'admitted' and c.verification = 'verified'
    group by c.person_id
  ),
  r as materialized (select distinct on (person_id) * from fn_regs(p_ws, p_as_of) order by person_id, registered_at)
  select a.person_id, a.first_admitted_at, a.admission_events, r.reg_campaign_id, pp.first_campaign_id,
         r.registration_id, (r.registration_id is null)
  from a
  join pp on pp.person_id = a.person_id
  left join r on r.person_id = a.person_id;
end
$$;

-- Deduped daily marketing rows up to the snapshot date.
create or replace function fn_daily(p_ws text, p_as_of date)
returns table (activity_id text, campaign_id text, activity_date date, impressions bigint, clicks bigint,
               reported_reach bigint, landing_page_sessions bigint, registration_starts bigint,
               marketing_spend_inr bigint, platform text)
language plpgsql stable rows 5000 set enable_nestloop = off as $$
#variable_conflict use_column
begin
  return query
  select distinct on (activity_id) activity_id, campaign_id, activity_date, impressions, clicks, reported_reach,
         landing_page_sessions, registration_starts, marketing_spend_inr, platform
  from daily_marketing
  where workspace_id = p_ws and activity_date <= p_as_of
  order by activity_id, row_id;
end
$$;

-- Target version in force at the snapshot.
drop function if exists fn_targets_at(text, date);
create or replace function fn_targets_at(p_ws text, p_as_of date, p_scenario text default 'base')
returns table (target_version text, effective_at timestamptz, identified_external_people_goal integer,
               registration_goal integer, unique_external_visitors_goal integer, marketing_budget_inr bigint)
language sql stable as $$
  select target_version, effective_at, identified_external_people_goal, registration_goal,
         unique_external_visitors_goal, marketing_budget_inr
  from targets
  where workspace_id = p_ws and effective_at < fn_cutoff(p_as_of) and scenario = coalesce(p_scenario, 'base')
  order by effective_at desc, row_id desc
  limit 1
$$;

-- Overall (or single campaign) funnel. Returns one JSON object.
-- p_campaign: null for all campaigns. p_attribution: 'registration' (default) or 'first_touch'.
-- People-level stages before registration always use first touch (first_campaign_id),
-- because a person has no registration campaign before registering.
create or replace function fn_funnel(p_ws text, p_as_of date, p_campaign text default null,
                                     p_attribution text default 'registration')
returns jsonb language sql stable set enable_nestloop = off as $$
  with d as (select * from fn_daily(p_ws, p_as_of) where p_campaign is null or campaign_id = p_campaign),
  ppl as (select * from fn_people(p_ws, p_as_of) where person_type = 'external'),
  ppl_c as (select * from ppl where p_campaign is null or first_campaign_id = p_campaign),
  i as (select * from fn_interactions(p_ws, p_as_of) where person_type = 'external'),
  starts as (select distinct i.person_id from i join ppl_c on ppl_c.person_id = i.person_id
             where i.event_type = 'registration_start'),
  r as (select * from fn_regs(p_ws, p_as_of)
        where p_campaign is null
           or (case when p_attribution = 'first_touch' then first_campaign_id else reg_campaign_id end) = p_campaign),
  a as (select * from fn_attendees(p_ws, p_as_of)
        where p_campaign is null
           or (case when p_attribution = 'first_touch' then first_campaign_id else reg_campaign_id end) = p_campaign)
  select jsonb_build_object(
    'workspace_id', p_ws, 'as_of', p_as_of, 'campaign_id', p_campaign, 'attribution', coalesce(p_attribution, 'registration'),
    'impressions', (select coalesce(sum(impressions),0) from d),
    'clicks', (select coalesce(sum(clicks),0) from d),
    'landing_page_sessions', (select coalesce(sum(landing_page_sessions),0) from d),
    'registration_start_events', (select coalesce(sum(registration_starts),0) from d),
    'spend_inr', (select coalesce(sum(marketing_spend_inr),0) from d),
    'identified_people', (select count(*) from ppl_c),
    'identified_via_campaign', (select count(*) from ppl_c where first_touch_source = 'campaign'),
    'identified_walk_in', (select count(*) from ppl_c where first_touch_source = 'walk_in'),
    'identified_other', (select count(*) from ppl_c where coalesce(first_touch_source,'') not in ('campaign','walk_in')),
    'registration_started_people', (select count(*) from starts),
    'registered_people', (select count(distinct person_id) from r),
    'registrations', (select count(*) from r),
    'status_confirmed', (select count(*) from r where status = 'confirmed'),
    'status_cancelled', (select count(*) from r where status = 'cancelled'),
    'status_waitlisted', (select count(*) from r where status = 'waitlisted'),
    'status_interested', (select count(*) from r where status = 'interested'),
    'attended_total', (select count(*) from a),
    'attended_registered', (select count(*) from a where not is_walk_in),
    'attended_walk_in', (select count(*) from a where is_walk_in),
    'verified_admission_events', (select coalesce(sum(admission_events),0) from a)
  )
$$;

-- Per campaign metrics. One row per campaign in the workspace.
create or replace function fn_campaign_metrics(p_ws text, p_as_of date, p_attribution text default 'registration')
returns table (
  campaign_id text, campaign_name text, channel text, owner_name text, status text, bet text,
  budget_inr bigint, planned_start_at timestamptz, planned_end_at timestamptz,
  spend_inr bigint, impressions bigint, clicks bigint, landing_page_sessions bigint, registration_start_events bigint,
  active_days bigint, first_activity date, last_activity date,
  people bigint, reg_started_people bigint, regs bigint, confirmed bigint, cancelled bigint, waitlisted bigint,
  interested bigint, attendees bigint, opted_out bigint, email_sent bigint, email_opened bigint, email_clicked bigint
)
language sql stable set enable_nestloop = off as $$
  with d as (select * from fn_daily(p_ws, p_as_of)),
  ppl as (select * from fn_people(p_ws, p_as_of) where person_type = 'external'),
  i as (select * from fn_interactions(p_ws, p_as_of) where person_type = 'external'),
  r as (select *, case when p_attribution = 'first_touch' then first_campaign_id else reg_campaign_id end as att
        from fn_regs(p_ws, p_as_of)),
  a as (select *, case when p_attribution = 'first_touch' then first_campaign_id else reg_campaign_id end as att
        from fn_attendees(p_ws, p_as_of)),
  -- identified-person level engagement, grouped by the person's first campaign
  ie as (select ppl.first_campaign_id as cid, i.event_type, count(distinct i.person_id) as n
         from i join ppl on ppl.person_id = i.person_id group by 1, 2)
  select c.campaign_id, c.campaign_name, c.channel, c.owner_name, c.status, c.bet, c.budget_inr,
         c.planned_start_at, c.planned_end_at,
         (select coalesce(sum(marketing_spend_inr),0) from d where d.campaign_id = c.campaign_id)::bigint,
         (select coalesce(sum(impressions),0) from d where d.campaign_id = c.campaign_id)::bigint,
         (select coalesce(sum(clicks),0) from d where d.campaign_id = c.campaign_id)::bigint,
         (select coalesce(sum(landing_page_sessions),0) from d where d.campaign_id = c.campaign_id)::bigint,
         (select coalesce(sum(registration_starts),0) from d where d.campaign_id = c.campaign_id)::bigint,
         (select count(distinct activity_date) from d where d.campaign_id = c.campaign_id),
         (select min(activity_date) from d where d.campaign_id = c.campaign_id),
         (select max(activity_date) from d where d.campaign_id = c.campaign_id),
         (select count(*) from ppl where ppl.first_campaign_id = c.campaign_id),
         (select coalesce(sum(n),0) from ie where ie.cid = c.campaign_id and ie.event_type = 'registration_start')::bigint,
         (select count(*) from r where r.att = c.campaign_id),
         (select count(*) from r where r.att = c.campaign_id and r.status = 'confirmed'),
         (select count(*) from r where r.att = c.campaign_id and r.status = 'cancelled'),
         (select count(*) from r where r.att = c.campaign_id and r.status = 'waitlisted'),
         (select count(*) from r where r.att = c.campaign_id and r.status = 'interested'),
         (select count(*) from a where a.att = c.campaign_id),
         (select coalesce(sum(n),0) from ie where ie.cid = c.campaign_id and ie.event_type = 'opted_out')::bigint,
         (select coalesce(sum(n),0) from ie where ie.cid = c.campaign_id and ie.event_type = 'nurture_email_sent')::bigint,
         (select coalesce(sum(n),0) from ie where ie.cid = c.campaign_id and ie.event_type = 'nurture_email_opened')::bigint,
         (select coalesce(sum(n),0) from ie where ie.cid = c.campaign_id and ie.event_type = 'nurture_email_clicked')::bigint
  from campaigns c
  where c.workspace_id = p_ws
  order by c.campaign_id
$$;

-- Daily new counts (not cumulative) for trend charts.
-- metric: identified, registrations, attendees, spend, sessions, impressions, clicks, registration_start_events, opted_out
create or replace function fn_timeseries(p_ws text, p_as_of date, p_metric text, p_campaign text default null,
                                         p_attribution text default 'registration')
returns table (day date, value numeric)
language sql stable set enable_nestloop = off as $$
  select day, sum(v)::numeric from (
    select activity_date as day,
           case p_metric when 'spend' then marketing_spend_inr when 'sessions' then landing_page_sessions
                         when 'impressions' then impressions when 'clicks' then clicks
                         when 'registration_start_events' then registration_starts else null end as v
    from fn_daily(p_ws, p_as_of)
    where p_metric in ('spend','sessions','impressions','clicks','registration_start_events')
      and (p_campaign is null or campaign_id = p_campaign)
    union all
    select (first_seen_at at time zone 'Asia/Kolkata')::date, 1
    from fn_people(p_ws, p_as_of)
    where p_metric = 'identified' and person_type = 'external' and (p_campaign is null or first_campaign_id = p_campaign)
    union all
    select (registered_at at time zone 'Asia/Kolkata')::date, 1
    from fn_regs(p_ws, p_as_of)
    where p_metric = 'registrations'
      and (p_campaign is null or (case when p_attribution='first_touch' then first_campaign_id else reg_campaign_id end) = p_campaign)
    union all
    select (first_admitted_at at time zone 'Asia/Kolkata')::date, 1
    from fn_attendees(p_ws, p_as_of)
    where p_metric = 'attendees'
      and (p_campaign is null or (case when p_attribution='first_touch' then first_campaign_id else reg_campaign_id end) = p_campaign)
    union all
    select (i.occurred_at at time zone 'Asia/Kolkata')::date, 1
    from (select distinct on (person_id) * from fn_interactions(p_ws, p_as_of)
          where event_type = 'opted_out' and person_type = 'external' order by person_id, occurred_at) i
    where p_metric = 'opted_out' and (p_campaign is null or i.campaign_id = p_campaign)
  ) x
  where day is not null
  group by day
  order by day
$$;

-- Data quality counts used by the analyst and the Method page.
create or replace function fn_data_quality(p_ws text, p_as_of date)
returns jsonb language sql stable set enable_nestloop = off as $$
  select jsonb_build_object(
    'checkin_rows', (select count(*) from checkins where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of)),
    'checkin_unique_ids', (select count(distinct event_id) from checkins where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of)),
    'checkin_denied', (select count(*) from (select distinct on (event_id) * from checkins where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of) order by event_id, row_id) c where result = 'denied'),
    'checkin_pending', (select count(*) from (select distinct on (event_id) * from checkins where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of) order by event_id, row_id) c where result = 'pending'),
    'checkin_admitted_verified', (select count(*) from (select distinct on (event_id) * from checkins where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of) order by event_id, row_id) c where result = 'admitted' and verification = 'verified'),
    'checkin_non_external_admitted', (select count(*) from (select distinct on (event_id) * from checkins where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of) order by event_id, row_id) c
        join (select distinct on (person_id) person_id, person_type from people where workspace_id = p_ws order by person_id, row_id) p using (person_id)
        where c.result = 'admitted' and p.person_type <> 'external'),
    'daily_rows', (select count(*) from daily_marketing where workspace_id = p_ws and activity_date <= p_as_of),
    'daily_unique_ids', (select count(distinct activity_id) from daily_marketing where workspace_id = p_ws and activity_date <= p_as_of),
    'negative_spend_rows', (select count(*) from fn_daily(p_ws, p_as_of) where marketing_spend_inr < 0),
    'negative_spend_total', (select coalesce(sum(marketing_spend_inr),0) from fn_daily(p_ws, p_as_of) where marketing_spend_inr < 0),
    'history_rows', (select count(*) from registration_history where workspace_id = p_ws and effective_at < fn_cutoff(p_as_of)),
    'history_unique_ids', (select count(distinct history_id) from registration_history where workspace_id = p_ws and effective_at < fn_cutoff(p_as_of)),
    'interaction_rows', (select count(*) from interactions where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of)),
    'interaction_unique_ids', (select count(distinct interaction_id) from interactions where workspace_id = p_ws and occurred_at < fn_cutoff(p_as_of)),
    'people_by_type', (select coalesce(jsonb_object_agg(person_type, n), '{}'::jsonb) from (select person_type, count(*) n from fn_people(p_ws, p_as_of) group by 1) x),
    'registrations_non_external', (select count(*) from (select distinct on (registration_id) * from registrations where workspace_id = p_ws and registered_at < fn_cutoff(p_as_of) order by registration_id, row_id) r
        join (select distinct on (person_id) person_id, person_type from people where workspace_id = p_ws order by person_id, row_id) p using (person_id) where p.person_type <> 'external')
  )
$$;

-- Sub-units with live registration counts (people.sub_unit_id links a person to a
-- chapter, fellow or location). Returns a JSON array.
create or replace function fn_subunit_counts(p_ws text, p_as_of date, p_sub_type text)
returns table (sub_unit_id text, regs bigint, confirmed bigint, attended bigint)
language sql stable set enable_nestloop = off as $$
  select p.sub_unit_id, count(r.registration_id), count(*) filter (where r.status = 'confirmed'), count(a.person_id)
  from fn_regs(p_ws, p_as_of) r
  join (select distinct on (person_id) person_id, sub_unit_type, sub_unit_id from people
        where workspace_id = p_ws order by person_id, row_id) p on p.person_id = r.person_id
  left join fn_attendees(p_ws, p_as_of) a on a.person_id = r.person_id
  where p.sub_unit_type = p_sub_type
  group by p.sub_unit_id
$$;

create or replace function fn_subunits(p_ws text, p_as_of date, p_type text)
returns jsonb language plpgsql stable set enable_nestloop = off as $$
declare res jsonb;
begin
  if p_type = 'applications' then
    select coalesce(jsonb_agg(x order by x->>'stage'), '[]'::jsonb) into res from (
      select jsonb_build_object('stage', stage, 'count', count(*)) x
      from startup_applications where workspace_id = p_ws and applied_at < fn_cutoff(p_as_of) group by stage) s;
  elsif p_type = 'chapters' then
    select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('regs', coalesce(s.regs,0), 'confirmed', coalesce(s.confirmed,0), 'attended', coalesce(s.attended,0)) order by c.chapter_id), '[]') into res
    from chapters c left join fn_subunit_counts(p_ws, p_as_of, 'chapter') s on s.sub_unit_id = c.chapter_id where c.workspace_id = p_ws;
  elsif p_type = 'fellows' then
    select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('regs', coalesce(s.regs,0), 'confirmed', coalesce(s.confirmed,0), 'attended', coalesce(s.attended,0)) order by f.fellow_id), '[]') into res
    from fellows f left join fn_subunit_counts(p_ws, p_as_of, 'fellow') s on s.sub_unit_id = f.fellow_id where f.workspace_id = p_ws;
  elsif p_type = 'locations' then
    select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object('regs', coalesce(s.regs,0), 'confirmed', coalesce(s.confirmed,0), 'attended', coalesce(s.attended,0)) order by l.location_id), '[]') into res
    from locations l left join fn_subunit_counts(p_ws, p_as_of, 'location') s on s.sub_unit_id = l.location_id where l.workspace_id = p_ws;
  else
    raise exception 'Unknown sub-unit type %', p_type;
  end if;
  return res;
end $$;

-- Show-up Engine test: confirm rate (and show rate once there are check-ins) for
-- treated vs holdout registrations.
create or replace function fn_showup_test(p_ws text, p_as_of date)
returns jsonb language sql stable set enable_nestloop = off as $$
  with r as (select r.*, g.showup_group from fn_regs(p_ws, p_as_of) r
             join (select distinct on (registration_id) registration_id, showup_group from registrations
                   where workspace_id = p_ws order by registration_id, row_id) g using (registration_id)
             where g.showup_group is not null),
  a as (select person_id from fn_attendees(p_ws, p_as_of))
  select coalesce(jsonb_object_agg(showup_group, jsonb_build_object(
           'registrations', n, 'confirmed', c, 'attended', att,
           'confirm_rate', round(c::numeric / nullif(n,0), 4), 'show_rate', round(att::numeric / nullif(n,0), 4))), '{}'::jsonb)
  from (select showup_group, count(*) n, count(*) filter (where status = 'confirmed') c,
               count(*) filter (where person_id in (select person_id from a)) att
        from r group by showup_group) x
$$;
