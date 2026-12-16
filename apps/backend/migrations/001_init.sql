-- Initial schema: events, waitlist entries, holds, bookings, seats, hold seats and idempotency keys. Creation order matters: each table references the ones above it.

CREATE TABLE events (
  id         uuid PRIMARY KEY,
  name       varchar(200) NOT NULL,
  starts_at  timestamptz  NOT NULL,           -- UTC; seed: TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman' (= 17:00Z; without TIMESTAMP you get 23:00)
  timezone   varchar(64)  NOT NULL,           -- IANA, e.g. 'Asia/Amman'
  created_at timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE waitlist_entries (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                  bigserial NOT NULL UNIQUE,   -- join order (allocation order, see PLAN.md note)
  event_id             uuid NOT NULL REFERENCES events(id),
  user_id              varchar(50) NOT NULL,
  section              char(1) NOT NULL CHECK (section IN ('A','B','C','D','E')),
  requested_seat_count smallint NOT NULL CHECK (requested_seat_count BETWEEN 1 AND 6),
  status               varchar(10) NOT NULL DEFAULT 'waiting'
                       CHECK (status IN ('waiting','offered','cancelled')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  offered_at           timestamptz,
  cancelled_at         timestamptz,
  UNIQUE (event_id, id, user_id)                    -- target for the offer FK on holds
);
CREATE UNIQUE INDEX waitlist_one_waiting_per_section
  ON waitlist_entries (event_id, user_id, section) WHERE status = 'waiting';
CREATE INDEX waitlist_queue
  ON waitlist_entries (event_id, section, seq) WHERE status = 'waiting';

CREATE TABLE holds (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          uuid NOT NULL REFERENCES events(id),
  user_id           varchar(50) NOT NULL,
  status            varchar(10) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','confirmed','expired','cancelled')),
  waitlist_entry_id uuid UNIQUE,                    -- R7: at most one offer per entry
  -- Both set from one clock_timestamp() at insert, not now() (transaction start):
  --   INSERT INTO holds (event_id, user_id, created_at, expires_at)
  --   SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
  created_at        timestamptz NOT NULL,
  expires_at        timestamptz NOT NULL,
  released_at       timestamptz,                    -- set by the release transaction
  CHECK (expires_at = created_at + interval '10 minutes'),   -- R4 as a constraint
  UNIQUE (event_id, id),                            -- targets for same-event FKs
  UNIQUE (event_id, id, user_id),
  FOREIGN KEY (event_id, waitlist_entry_id, user_id)          -- offer belongs to the entry's event and user
    REFERENCES waitlist_entries (event_id, id, user_id)
);
CREATE UNIQUE INDEX holds_one_active_per_user
  ON holds (event_id, user_id) WHERE status = 'active';      -- R2
CREATE INDEX holds_to_expire  ON holds (expires_at) WHERE status = 'active';
CREATE INDEX holds_to_release ON holds (id)
  WHERE status IN ('expired','cancelled') AND released_at IS NULL;

CREATE TABLE bookings (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES events(id),
  hold_id    uuid NOT NULL UNIQUE,                  -- a hold becomes at most one booking
  user_id    varchar(50) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  FOREIGN KEY (event_id, hold_id, user_id)          -- same event and same user as the hold
    REFERENCES holds (event_id, id, user_id)
);
CREATE INDEX bookings_by_user ON bookings (event_id, user_id);

CREATE TABLE seats (
  event_id           uuid     NOT NULL REFERENCES events(id),
  section            char(1)  NOT NULL CHECK (section IN ('A','B','C','D','E')),
  row_number         smallint NOT NULL CHECK (row_number BETWEEN 1 AND 10),
  seat_number        smallint NOT NULL CHECK (seat_number BETWEEN 1 AND 10),
  -- explicit ::text casts: a generated column needs an immutable expression, and text || smallint is only stable
  seat_id            text GENERATED ALWAYS AS
                     (section::text || '-' || row_number::text || '-' || seat_number::text) STORED,
  current_hold_id    uuid,
  current_booking_id uuid,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, section, row_number, seat_number),
  UNIQUE (event_id, seat_id),
  CHECK (current_hold_id IS NULL OR current_booking_id IS NULL),             -- R1
  FOREIGN KEY (event_id, current_hold_id)    REFERENCES holds (event_id, id),    -- same event
  FOREIGN KEY (event_id, current_booking_id) REFERENCES bookings (event_id, id)
);
CREATE INDEX seats_by_hold    ON seats (current_hold_id)    WHERE current_hold_id IS NOT NULL;
CREATE INDEX seats_by_booking ON seats (current_booking_id) WHERE current_booking_id IS NOT NULL;

CREATE TABLE hold_seats (
  hold_id  uuid NOT NULL,
  event_id uuid NOT NULL,
  seat_id  text NOT NULL,
  PRIMARY KEY (hold_id, seat_id),
  FOREIGN KEY (event_id, hold_id) REFERENCES holds (event_id, id),          -- same event
  FOREIGN KEY (event_id, seat_id) REFERENCES seats (event_id, seat_id)
);
CREATE INDEX hold_seats_by_seat ON hold_seats (event_id, seat_id);

CREATE TABLE idempotency_keys (
  user_id         varchar(50)  NOT NULL,
  key             varchar(255) NOT NULL,
  request_hash    varchar(64)  NOT NULL,
  response_status smallint,                         -- NULL until the response is stored (savepoint flow)
  response_body   jsonb,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
