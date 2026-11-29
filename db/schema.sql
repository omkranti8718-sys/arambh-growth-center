-- Arambh Growth Center schema.
-- Source tables stay close to the provided xlsx. Every row has a workspace_id.
-- Raw tables keep import copies (duplicate source IDs). Each raw table has its own
-- surrogate row_id so duplicates can be stored; analytics dedupe on the source ID.

create table if not exists workspaces (
  id text primary key,
  name text not null,
  kind text not null,                 -- 'provided' or 'simulated'
  simulated boolean not null default false,
  description text,
  event_name text,
  history_start date,
  history_end date,
  event_starts_at timestamptz,
  event_ends_at timestamptz,
  campaign_start date,                -- start of the acquisition window (for pacing)
  default_as_of date,
  timezone text not null default 'Asia/Kolkata',
  currency text not null default 'INR',
  fictional boolean not null default true,
  budget_note text
);

create table if not exists targets (
  row_id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  effective_at timestamptz not null,
  identified_external_people_goal integer,
  registration_goal integer,
  unique_external_visitors_goal integer,
  marketing_budget_inr bigint,
  target_version text not null,
  scenario text not null default 'base'  -- 'base' or 'stretch'
);

create table if not exists campaigns (
  workspace_id text not null references workspaces(id) on delete cascade,
  campaign_id text not null,
  campaign_name text not null,
  channel text,
  target_audience text,
  objective text,
  owner_name text,
  owner_id text,
  created_at timestamptz,
  planned_start_at timestamptz,
  planned_end_at timestamptz,
  bet text,                           -- e.g. 'Bet 1', 'Test', 'Support'
  status text not null default 'active', -- planned, active, paused, stopped, done
  budget_inr bigint,                  -- campaign budget, null when the source has none
  notes text,
  primary key (workspace_id, campaign_id)
);

create table if not exists daily_marketing (
  row_id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  activity_id text not null,
  campaign_id text,
  campaign_name text,
  owner_name text,
  owner_id text,
  activity_date date not null,
  impressions bigint,
  clicks bigint,
  reported_reach bigint,
  landing_page_sessions bigint,
  registration_starts bigint,
  marketing_spend_inr bigint,
  platform text
);
create index if not exists daily_marketing_ws on daily_marketing(workspace_id, activity_date);

create table if not exists people (
  row_id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  person_id text not null,
  person_name text,
  person_type text not null,          -- external, internal, staff, test
  first_seen_at timestamptz,
  first_touch_source text,
  first_campaign_id text,
  first_campaign_name text,
  owner_name text,
  owner_id text,
  sub_unit_type text,                 -- simulated data only: chapter, fellow, location
  sub_unit_id text
);
create index if not exists people_ws on people(workspace_id, person_id);

create table if not exists interactions (
  row_id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  interaction_id text not null,
  person_id text,
  person_name text,
  campaign_id text,
  campaign_name text,
  owner_name text,
  owner_id text,
  occurred_at timestamptz not null,
  event_type text not null,
  detail text
);
create index if not exists interactions_ws on interactions(workspace_id, occurred_at);

create table if not exists registrations (
  row_id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  registration_id text not null,
  person_id text not null,
  person_name text,
  campaign_id text,
  campaign_name text,
  owner_name text,
  owner_id text,
  registered_at timestamptz not null
);
create index if not exists registrations_ws on registrations(workspace_id, registration_id);

create table if not exists registration_history (
  row_id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  history_id text not null,
  registration_id text not null,
  person_id text,
  person_name text,
  campaign_id text,
  campaign_name text,
  owner_name text,
  owner_id text,
  effective_at timestamptz not null,
  status text not null                -- interested, confirmed, cancelled, waitlisted
);
create index if not exists reg_hist_ws on registration_history(workspace_id, registration_id);

create table if not exists checkins (
  row_id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  event_id text not null,
  person_id text,
  person_name text,
  registration_id text,
  campaign_id text,
  campaign_name text,
  owner_name text,
  owner_id text,
  occurred_at timestamptz not null,
  result text not null,               -- admitted, denied, pending
  verification text not null,         -- verified, unverified
  source text                         -- scanner, manual
);
create index if not exists checkins_ws on checkins(workspace_id, occurred_at);

-- Sub-units used for drill-downs (simulated Arambh data).
alter table targets add column if not exists scenario text not null default 'base';
alter table campaigns add column if not exists target_regs integer;      -- plan from the strategy model
alter table campaigns add column if not exists target_attendees integer;
alter table registrations add column if not exists showup_group text; -- treated, holdout (Show-up Engine test)

create table if not exists chapters (
  workspace_id text not null references workspaces(id) on delete cascade,
  chapter_id text not null,
  campaign_id text,
  college_name text,
  chapter_lead text,
  events_held integer,
  regs integer,
  grant_inr bigint,
  cycles_below_30 integer default 0,
  primary key (workspace_id, chapter_id)
);

create table if not exists fellows (
  workspace_id text not null references workspaces(id) on delete cascade,
  fellow_id text not null,
  campaign_id text,
  name text,
  college text,
  cohort text,
  weeks_active integer,
  regs integer,
  duplicate_signups integer,
  primary key (workspace_id, fellow_id)
);

create table if not exists locations (
  workspace_id text not null references workspaces(id) on delete cascade,
  location_id text not null,
  campaign_id text,
  area text,                          -- BKC, Powai, Andheri, Ghatkopar
  site_name text,
  qr_scans integer,
  regs integer,
  spend_inr bigint,
  primary key (workspace_id, location_id)
);

create table if not exists startup_applications (
  workspace_id text not null references workspaces(id) on delete cascade,
  application_id text not null,
  campaign_id text,
  startup_name text,
  college text,
  stage text,                         -- applied, screened, pitched_online, finalist
  applied_at timestamptz,
  primary key (workspace_id, application_id)
);

create table if not exists tasks (
  id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  title text not null,
  description text,
  campaign_id text,
  owner_name text,
  due_date date,
  status text not null default 'todo',   -- todo, in_progress, done, blocked
  priority text not null default 'medium', -- low, medium, high
  source text not null default 'manual', -- manual, ai
  linked_insight text,
  evidence text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists threshold_rules (
  id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  rule_key text not null,             -- which evaluator to use
  label text not null,
  applies_to text not null,           -- campaign_id, or '*' for all
  metric text not null,
  direction text not null,            -- 'higher_better' or 'lower_better'
  scale_at numeric,                   -- scale when metric is past this value (in the good direction)
  stop_at numeric,                    -- stop when metric is past this value (in the bad direction)
  min_sample integer default 30,
  scale_action text,
  change_action text,
  stop_action text,
  enabled boolean not null default true,
  unique (workspace_id, rule_key, applies_to)
);

create table if not exists rice_bets (
  id serial primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  rank integer,
  bet text not null,
  reach numeric,
  impact numeric,
  confidence numeric,
  effort numeric,
  attendees integer,
  budget_inr bigint,
  decision text
);

create table if not exists audit_log (
  id serial primary key,
  workspace_id text,
  at timestamptz not null default now(),
  actor text not null default 'user',  -- user, ai, system
  action text not null,                -- insert, update, delete, reset
  table_name text not null,
  row_key text,
  before jsonb,
  after jsonb
);

create table if not exists chat_sessions (
  id text primary key,
  workspace_id text,
  created_at timestamptz not null default now()
);

create table if not exists chat_messages (
  id serial primary key,
  session_id text not null references chat_sessions(id) on delete cascade,
  role text not null,
  content jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists task_drafts (
  id text primary key,
  workspace_id text not null,
  kind text not null default 'create_task', -- create_task, update_task, update_campaign_status
  payload jsonb not null,
  created_at timestamptz not null default now(),
  used boolean not null default false
);
