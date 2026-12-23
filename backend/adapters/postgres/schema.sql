-- PostgreSQL schema for SMS Gateway
-- Matches the Mongoose models in backend/models/ and the port contract in backend/ports/index.js.

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT DEFAULT NULL,
  google_id TEXT UNIQUE,
  api_key TEXT NOT NULL UNIQUE,
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verification_token TEXT DEFAULT NULL,
  email_verification_expiry TIMESTAMPTZ DEFAULT NULL,
  email_verification_count INTEGER NOT NULL DEFAULT 0,
  email_verification_date TEXT DEFAULT NULL,
  password_reset_token TEXT DEFAULT NULL,
  password_reset_expiry TIMESTAMPTZ DEFAULT NULL,
  password_reset_count INTEGER NOT NULL DEFAULT 0,
  password_reset_date TEXT DEFAULT NULL,
  email_daily_limit INTEGER NOT NULL DEFAULT 5,
  daily_sms_limit INTEGER NOT NULL DEFAULT 1000,
  minute_sms_limit INTEGER NOT NULL DEFAULT 30,
  hourly_phone_limit INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fcm_token TEXT NOT NULL,
  device_name VARCHAR(100) NOT NULL DEFAULT 'Unnamed Device',
  device_secret_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices (user_id);
CREATE INDEX IF NOT EXISTS idx_devices_fcm_token ON devices (fcm_token);

CREATE TABLE IF NOT EXISTS pairing_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pairing_token TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pairing_sessions_token ON pairing_sessions (pairing_token);

CREATE TABLE IF NOT EXISTS sms_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  "to" TEXT NOT NULL,
  message VARCHAR(1600) NOT NULL,
  type TEXT NOT NULL DEFAULT 'custom' CHECK (type IN ('otp', 'welcome', 'forgot-password', 'custom')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  idempotency_key TEXT UNIQUE,
  webhook_url TEXT DEFAULT NULL,
  retries INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ DEFAULT NULL,
  error TEXT DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sms_queue_user_status_created ON sms_queue (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sms_queue_device_status ON sms_queue (device_id, status);
CREATE INDEX IF NOT EXISTS idx_sms_queue_device_status_updated ON sms_queue (device_id, status, updated_at);
