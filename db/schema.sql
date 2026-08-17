CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE vehicle_type AS ENUM ('auto', 'bike');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE ride_status AS ENUM ('open', 'accepted', 'driver_arrived', 'in_progress', 'completed', 'cancelled', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE kyc_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text UNIQUE NOT NULL,
  display_name text,
  mode text NOT NULL DEFAULT 'rider',
  photo_url text,
  rating numeric(3,2) NOT NULL DEFAULT 5,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS driver_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  vehicle_type vehicle_type NOT NULL,
  vehicle_number text,
  linked_upi_id text,
  kyc_status kyc_status NOT NULL DEFAULT 'pending',
  is_online boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kyc_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  document_type text NOT NULL,
  storage_url text NOT NULL,
  status kyc_status NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS regions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  center geography(Point, 4326),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS region_vehicle_flags (
  region_code text NOT NULL REFERENCES regions(code),
  vehicle_type vehicle_type NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  board_radius_km numeric(5,2) NOT NULL,
  PRIMARY KEY (region_code, vehicle_type)
);

CREATE TABLE IF NOT EXISTS pricing_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  region_code text NOT NULL REFERENCES regions(code),
  vehicle_type vehicle_type NOT NULL,
  base_fare numeric(10,2) NOT NULL,
  per_km_rate numeric(10,2) NOT NULL,
  per_min_rate numeric(10,2) NOT NULL,
  platform_fee numeric(10,2) NOT NULL,
  active_from timestamptz NOT NULL DEFAULT now(),
  active_to timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ride_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL REFERENCES users(id),
  driver_id uuid REFERENCES users(id),
  pickup_lat numeric(10,7) NOT NULL,
  pickup_lng numeric(10,7) NOT NULL,
  pickup_address text NOT NULL,
  destination_lat numeric(10,7) NOT NULL,
  destination_lng numeric(10,7) NOT NULL,
  destination_address text NOT NULL,
  pickup_geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(pickup_lng, pickup_lat), 4326)::geography) STORED,
  vehicle_type vehicle_type NOT NULL,
  region_code text NOT NULL REFERENCES regions(code),
  suggested_min_fare numeric(10,2) NOT NULL,
  offered_fare numeric(10,2) NOT NULL,
  distance_km numeric(8,2) NOT NULL,
  duration_min numeric(8,2) NOT NULL,
  status ride_status NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS ride_requests_open_pickup_geo_idx ON ride_requests USING gist (pickup_geog) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS ride_requests_status_created_idx ON ride_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS ride_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES ride_requests(id),
  sender_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ride_location_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES ride_requests(id),
  user_id uuid NOT NULL REFERENCES users(id),
  lat numeric(10,7) NOT NULL,
  lng numeric(10,7) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES ride_requests(id),
  rider_id uuid NOT NULL REFERENCES users(id),
  driver_id uuid NOT NULL REFERENCES users(id),
  offered_fare numeric(10,2) NOT NULL,
  platform_fee numeric(10,2) NOT NULL,
  aggregator text NOT NULL,
  aggregator_payment_id text,
  status text NOT NULL DEFAULT 'created',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES ride_requests(id),
  reviewer_id uuid NOT NULL REFERENCES users(id),
  reviewee_id uuid NOT NULL REFERENCES users(id),
  stars integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ride_id, reviewer_id)
);

INSERT INTO regions (code, name) VALUES ('hyd', 'Hyderabad')
ON CONFLICT (code) DO NOTHING;

INSERT INTO region_vehicle_flags (region_code, vehicle_type, enabled, board_radius_km)
VALUES ('hyd', 'auto', true, 3), ('hyd', 'bike', true, 5)
ON CONFLICT (region_code, vehicle_type) DO NOTHING;

INSERT INTO pricing_config (region_code, vehicle_type, base_fare, per_km_rate, per_min_rate, platform_fee)
VALUES
  ('hyd', 'auto', 25, 13, 1, 5),
  ('hyd', 'bike', 15, 6, 0.5, 5);
