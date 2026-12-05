const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err.message);
});

async function initDb() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS households (
      id UUID PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      invite_code VARCHAR(16) NOT NULL UNIQUE,
      program_start_date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      display_name VARCHAR(60) NOT NULL,
      email VARCHAR(254) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS users_household_idx ON users(household_id)`,
    `CREATE TABLE IF NOT EXISTS workout_sessions (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workout_code CHAR(1) NOT NULL,
      workout_name VARCHAR(120) NOT NULL,
      program_week INTEGER NOT NULL DEFAULT 1,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      notes TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS workout_sessions_user_date_idx ON workout_sessions(user_id, started_at DESC)`,
    `CREATE TABLE IF NOT EXISTS exercise_entries (
      id UUID PRIMARY KEY,
      session_id UUID NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      exercise_id VARCHAR(80) NOT NULL,
      exercise_name VARCHAR(120) NOT NULL,
      muscle_group VARCHAR(100) NOT NULL,
      tags TEXT[] NOT NULL DEFAULT '{}',
      instructions TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL,
      set_number INTEGER NOT NULL,
      target_reps INTEGER NOT NULL DEFAULT 10,
      target_seconds INTEGER,
      weight_lb NUMERIC(7,2),
      reps INTEGER,
      duration_seconds INTEGER,
      rir INTEGER,
      notes TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(session_id, exercise_id, set_number)
    )`,
    `CREATE INDEX IF NOT EXISTS exercise_entries_user_exercise_idx ON exercise_entries(user_id, exercise_id)`,
    `CREATE INDEX IF NOT EXISTS exercise_entries_session_idx ON exercise_entries(session_id, position, set_number)`,
    `CREATE TABLE IF NOT EXISTS activities (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      activity_type VARCHAR(32) NOT NULL,
      activity_date DATE NOT NULL,
      duration_minutes INTEGER NOT NULL,
      distance_miles NUMERIC(7,2),
      perceived_effort INTEGER,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS activities_user_date_idx ON activities(user_id, activity_date DESC)`
  ];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const statement of statements) await client.query(statement);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, initDb };
