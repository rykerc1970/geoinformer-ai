create table if not exists public.scale_calibrations (
  id text primary key,
  station_id text not null default 'pi-bench-01',
  version integer not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  active boolean not null,
  operator_note text,
  load_cell_capacity_g double precision not null,
  hx711_channel text not null,
  hx711_gain integer not null,
  hx711_rate_sps integer not null,
  zero_offset_counts double precision not null,
  scale_factor_counts_per_g double precision not null,
  calibration_method text not null,
  driver_version text not null,
  reference_points_json jsonb not null,
  repeatability_g double precision,
  linearity_error_g double precision,
  synced_at timestamptz not null default now()
);

create table if not exists public.scans (
  id text primary key,
  station_id text not null default 'pi-bench-01',
  idempotency_key text not null unique,
  created_at timestamptz not null,
  source text not null check (source in ('pi-camera', 'browser-upload')),
  predicted_specimen_id text,
  predicted_name text,
  top1_score double precision,
  runner_up_specimen_id text,
  runner_up_name text,
  runner_up_score double precision,
  decision_status text not null,
  rejection_reason text,
  all_scores_json jsonb,
  model_version text not null,
  preprocessing_version text not null,
  calibration_version text not null,
  capture_ms double precision not null default 0.0,
  quality_check_ms double precision not null default 0.0,
  preprocess_ms double precision not null default 0.0,
  inference_ms double precision not null default 0.0,
  lookup_ms double precision not null default 0.0,
  persistence_ms double precision not null default 0.0,
  total_pipeline_ms double precision not null default 0.0,
  blur_score double precision,
  exposure_status text,
  framing_status text,
  captured_image_path text,
  thumbnail_path text,
  image_storage_path text,
  image_public_url text,
  thumbnail_storage_path text,
  thumbnail_public_url text,
  media_status text not null default 'ok',
  sample_mass_g double precision,
  mass_status text not null,
  mass_source text not null,
  mass_measured_at timestamptz,
  mass_snapshot_age_ms double precision,
  mass_raw_mean double precision,
  mass_raw_stddev double precision,
  mass_stddev_g double precision,
  mass_sample_count integer,
  mass_tare_offset_counts double precision,
  mass_calibration_id text references public.scale_calibrations(id),
  mass_calibration_version integer,
  mass_unit text not null default 'g',
  user_verification_status text not null default 'unverified',
  corrected_specimen_id text,
  verified_at timestamptz,
  notes text,
  synced_at timestamptz not null default now()
);

create index if not exists idx_scans_created_at on public.scans (created_at desc);
create index if not exists idx_scans_decision_status on public.scans (decision_status);

alter table public.scale_calibrations enable row level security;
alter table public.scans enable row level security;

create policy "Allow public read calibrations"
  on public.scale_calibrations for select
  to anon, authenticated
  using (true);

create policy "Allow public read scans"
  on public.scans for select
  to anon, authenticated
  using (true);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.scale_calibrations, public.scans to anon, authenticated;
grant all on public.scale_calibrations, public.scans to service_role;
