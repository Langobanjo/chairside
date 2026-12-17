-- Chairside schema v1.
-- Every table stores the full record as `doc` (validated by the app's TypeScript types) plus
-- indexed scoping keys. Biometric payloads inside `doc` (capture metadata, analysis results)
-- are additionally AES-256-GCM sealed by the application before they reach Postgres.
-- All access goes through the server with the service-role key; RLS denies everything else.

create table if not exists consents       (id text primary key, user_id text not null, consultation_id text, doc jsonb not null, created_at timestamptz not null, updated_at timestamptz not null);
create table if not exists consultations  (id text primary key, user_id text not null, consultation_id text, doc jsonb not null, created_at timestamptz not null, updated_at timestamptz not null);
create table if not exists captures       (id text primary key, user_id text not null, consultation_id text not null, doc jsonb not null, created_at timestamptz not null, updated_at timestamptz not null);
create table if not exists jobs           (id text primary key, user_id text not null, consultation_id text not null, doc jsonb not null, created_at timestamptz not null, updated_at timestamptz not null);
create table if not exists renders        (id text primary key, user_id text not null, consultation_id text not null, doc jsonb not null, created_at timestamptz not null, updated_at timestamptz not null);
create table if not exists shares         (id text primary key, user_id text not null, consultation_id text not null, doc jsonb not null, created_at timestamptz not null, updated_at timestamptz not null);
-- user_id here is a one-way hash: the audit log proves erasure without holding personal data.
create table if not exists deletions      (id text primary key, user_id text not null, consultation_id text, doc jsonb not null, created_at timestamptz not null, updated_at timestamptz not null);

do $$ declare t text; begin
  foreach t in array array['consents','consultations','captures','jobs','renders','shares','deletions'] loop
    execute format('create index if not exists %1$s_user_idx on %1$s (user_id)', t);
    execute format('create index if not exists %1$s_consultation_idx on %1$s (consultation_id)', t);
    execute format('alter table %1$s enable row level security', t);
  end loop;
end $$;

-- Reference data: the cut library (also bundled in @chairside/core; this copy feeds analytics/admin).
create table if not exists cut_library (
  id text primary key,
  vertical text not null default 'mens_hair',
  name text not null,
  length_category text not null,
  strategies text[] not null,
  maintenance smallint not null,
  doc jsonb not null
);
alter table cut_library enable row level security;
create policy "cut library is public" on cut_library for select using (true);

-- Private bucket for app-encrypted blobs.
insert into storage.buckets (id, name, public) values ('consultations', 'consultations', false) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Designed, not built (post-MVP). Kept here as the agreed shape so MVP data fits.
-- ---------------------------------------------------------------------------
-- barbers(id, user_id, shop_name, location geography, bio, verified_at, doc jsonb)
-- barber_portfolio(id, barber_id, cut_id, image_key, created_at)
-- cut_requests(id, user_id, consultation_id, cut_id, location geography, radius_km, status, created_at)  -- user posts a chosen cut
-- quotes(id, cut_request_id, barber_id, price_cents, currency, slots tstzrange[], status, created_at)
-- bookings(id, quote_id, starts_at, status, payment_intent_id)
-- reviews(id, booking_id, rating smallint, body, photo_key, created_at)
-- subscriptions(user_id, plan, status, provider, current_period_end)  -- paywall (see core/platform.ts can())
