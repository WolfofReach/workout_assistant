require('dotenv').config();
const express = require('express');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const crypto = require('node:crypto');
const path = require('node:path');
const { pool, initDb } = require('./lib/db');
const Program = require('./lib/program');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const production = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required. See .env.example.');
if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  if (production) throw new Error('SESSION_SECRET must be set to a random string of at least 32 characters.');
  console.warn('WARNING: SESSION_SECRET is missing or short. Set a random 32+ character value before deploying.');
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: production ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: '30kb' }));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));

const PgSession = connectPgSimple(session);
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  name: 'stronger.sid',
  secret: SESSION_SECRET || 'local-development-secret-change-before-deploying',
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    maxAge: 14 * 24 * 60 * 60 * 1000
  }
}));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Please wait a little and try again.' } });
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const uuid = () => crypto.randomUUID();
const clean = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const inviteCode = () => crypto.randomBytes(8).toString('hex').toUpperCase();

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}
function requireCsrf(req, res, next) {
  const supplied = req.get('x-csrf-token');
  if (!supplied || !req.session.csrfToken || supplied !== req.session.csrfToken) {
    return res.status(403).json({ error: 'Your session token expired. Refresh the page and try again.' });
  }
  next();
}
function setCsrf(req) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
}
function localDateFallback() {
  const now = new Date();
  return now.toISOString().slice(0, 10);
}
function getEntriesForSession(sessionId, userId) {
  return pool.query(
    `SELECT e.*,
      p.weight_lb AS previous_weight_lb,
      p.reps AS previous_reps,
      p.duration_seconds AS previous_duration_seconds,
      p.rir AS previous_rir
     FROM exercise_entries e
     LEFT JOIN LATERAL (
       SELECT pe.weight_lb, pe.reps, pe.duration_seconds, pe.rir
       FROM exercise_entries pe
       JOIN workout_sessions ps ON ps.id = pe.session_id
       WHERE pe.user_id = e.user_id
         AND pe.exercise_id = e.exercise_id
         AND pe.set_number = e.set_number
         AND ps.completed_at IS NOT NULL
         AND pe.weight_lb IS NOT NULL
         AND (pe.reps IS NOT NULL OR pe.duration_seconds IS NOT NULL)
       ORDER BY ps.started_at DESC, pe.set_number ASC
       LIMIT 1
     ) p ON TRUE
     WHERE e.session_id = $1 AND e.user_id = $2
     ORDER BY e.position, e.set_number`, [sessionId, userId]
  );
}

app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/healthz', (req, res) => res.status(200).json({ status: 'ok', app: 'Stronger' }));
app.get('/api/bootstrap', asyncRoute(async (req, res) => {
  if (!req.session.userId) return res.json({ authenticated: false });
  const { rows } = await pool.query(
    `SELECT u.id, u.display_name, u.email, u.household_id,
            h.name AS household_name, h.invite_code, h.program_start_date::text AS program_start_date
     FROM users u JOIN households h ON h.id = u.household_id WHERE u.id = $1`, [req.session.userId]
  );
  if (!rows[0]) {
    req.session.destroy(() => {});
    return res.json({ authenticated: false });
  }
  const memberResult = await pool.query('SELECT id, display_name, email, created_at FROM users WHERE household_id = $1 ORDER BY created_at', [rows[0].household_id]);
  setCsrf(req);
  res.json({ authenticated: true, csrfToken: req.session.csrfToken, user: { id: rows[0].id, name: rows[0].display_name, email: rows[0].email }, household: { id: rows[0].household_id, name: rows[0].household_name, inviteCode: rows[0].invite_code, programStartDate: rows[0].program_start_date, members: memberResult.rows.map(m => ({ id: m.id, name: m.display_name, email: m.email })) } });
}));

app.post('/api/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const displayName = clean(req.body.displayName, 60);
  const email = clean(req.body.email, 254).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const mode = req.body.mode === 'join' ? 'join' : 'create';
  const householdName = clean(req.body.householdName, 80) || 'Our Stronger household';
  const code = clean(req.body.inviteCode, 16).toUpperCase();
  const startDate = validDate(req.body.programStartDate) ? req.body.programStartDate : localDateFallback();
  if (displayName.length < 2) return res.status(400).json({ error: 'Please enter a name with at least two characters.' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (password.length < 10) return res.status(400).json({ error: 'Use a password with at least 10 characters.' });
  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();
  let userId;
  let createdCode = null;
  try {
    await client.query('BEGIN');
    let householdId;
    if (mode === 'create') {
      householdId = uuid();
      createdCode = inviteCode();
      await client.query('INSERT INTO households (id, name, invite_code, program_start_date) VALUES ($1, $2, $3, $4)', [householdId, householdName, createdCode, startDate]);
    } else {
      if (!code) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Enter the household invite code.' });
      }
      const householdResult = await client.query('SELECT id FROM households WHERE invite_code = $1 FOR UPDATE', [code]);
      if (!householdResult.rows[0]) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'That invite code was not found. Check the code and try again.' });
      }
      householdId = householdResult.rows[0].id;
      const countResult = await client.query('SELECT COUNT(*)::int AS count FROM users WHERE household_id = $1', [householdId]);
      if (countResult.rows[0].count >= 2) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This household already has two accounts.' });
      }
    }
    userId = uuid();
    await client.query('INSERT INTO users (id, household_id, display_name, email, password_hash) VALUES ($1, $2, $3, $4, $5)', [userId, householdId, displayName, email, passwordHash]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(409).json({ error: 'An account with that email already exists.' });
    throw err;
  } finally {
    client.release();
  }
  await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
  req.session.userId = userId;
  setCsrf(req);
  res.status(201).json({ ok: true, inviteCode: createdCode, csrfToken: req.session.csrfToken });
}));

app.post('/api/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const email = clean(req.body.email, 254).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const result = await pool.query('SELECT id, password_hash FROM users WHERE email = $1', [email]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
  await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
  req.session.userId = user.id;
  setCsrf(req);
  res.json({ ok: true, csrfToken: req.session.csrfToken });
}));

app.post('/api/auth/logout', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ error: 'Could not sign out. Please try again.' });
    res.clearCookie('stronger.sid', { httpOnly: true, sameSite: 'lax', secure: production });
    res.json({ ok: true });
  });
}));

app.get('/api/state', requireAuth, asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.display_name, u.email, h.id AS household_id, h.name AS household_name,
            h.invite_code, h.program_start_date::text AS program_start_date
     FROM users u JOIN households h ON h.id = u.household_id WHERE u.id = $1`, [req.session.userId]
  );
  if (!rows[0]) return res.status(401).json({ error: 'Please sign in again.' });
  const members = await pool.query('SELECT id, display_name, email FROM users WHERE household_id = $1 ORDER BY created_at', [rows[0].household_id]);
  const recent = await pool.query(
    `SELECT s.id, s.workout_code, s.workout_name, s.program_week, s.started_at, s.completed_at,
            COUNT(e.id)::int AS set_count,
            COUNT(e.id) FILTER (WHERE e.reps IS NOT NULL OR e.duration_seconds IS NOT NULL)::int AS logged_set_count
     FROM workout_sessions s LEFT JOIN exercise_entries e ON e.session_id = s.id
     WHERE s.user_id = $1 GROUP BY s.id ORDER BY s.started_at DESC LIMIT 8`, [req.session.userId]
  );
  const active = await pool.query(
    `SELECT id, workout_code, workout_name, program_week, started_at FROM workout_sessions
     WHERE user_id = $1 AND completed_at IS NULL ORDER BY started_at DESC LIMIT 1`, [req.session.userId]
  );
  const today = validDate(req.query.today) ? req.query.today : localDateFallback();
  const week = Program.getProgramWeek(rows[0].program_start_date, today);
  res.json({
    user: { id: rows[0].id, name: rows[0].display_name, email: rows[0].email },
    household: { id: rows[0].household_id, name: rows[0].household_name, inviteCode: rows[0].invite_code, programStartDate: rows[0].program_start_date, members: members.rows.map(m => ({ id: m.id, name: m.display_name, email: m.email })) },
    program: { week, phase: Program.phaseForWeek(week) },
    recentSessions: recent.rows,
    activeSession: active.rows[0] || null
  });
}));

app.get('/api/sessions', requireAuth, asyncRoute(async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
  const result = await pool.query(
    `SELECT s.id, s.workout_code, s.workout_name, s.program_week, s.started_at, s.completed_at,
            COUNT(e.id)::int AS set_count,
            COUNT(e.id) FILTER (WHERE e.reps IS NOT NULL OR e.duration_seconds IS NOT NULL)::int AS logged_set_count
     FROM workout_sessions s LEFT JOIN exercise_entries e ON e.session_id = s.id
     WHERE s.user_id = $1 GROUP BY s.id ORDER BY s.started_at DESC LIMIT $2`, [req.session.userId, limit]
  );
  res.json({ sessions: result.rows });
}));

app.get('/api/sessions/:id', requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM workout_sessions WHERE id = $1 AND user_id = $2', [req.params.id, req.session.userId]);
  if (!result.rows[0]) return res.status(404).json({ error: 'Workout not found.' });
  const entries = await getEntriesForSession(req.params.id, req.session.userId);
  res.json({ session: result.rows[0], entries: entries.rows });
}));

app.post('/api/sessions', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  const code = clean(req.body.workoutCode, 1).toUpperCase();
  const week = Math.max(1, Math.min(99, Number.parseInt(req.body.programWeek, 10) || 1));
  const workout = Program.workouts[code];
  if (!workout) return res.status(400).json({ error: 'Choose a valid workout.' });
  const sessionId = uuid();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO workout_sessions (id, user_id, workout_code, workout_name, program_week) VALUES ($1, $2, $3, $4, $5)', [sessionId, req.session.userId, code, workout.name, week]);
    let position = 0;
    for (const exercise of workout.exercises) {
      position += 1;
      const setCount = Program.setsForWeek(exercise, week);
      for (let set = 1; set <= setCount; set += 1) {
        await client.query(
          `INSERT INTO exercise_entries (id, session_id, user_id, exercise_id, exercise_name, muscle_group, tags, instructions, position, set_number, target_reps, target_seconds)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [uuid(), sessionId, req.session.userId, exercise.id, exercise.name, exercise.muscle, exercise.tags, exercise.instructions, position, set, exercise.target, exercise.unit === 'seconds' ? exercise.target : null]
        );
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  const entries = await getEntriesForSession(sessionId, req.session.userId);
  const sessionResult = await pool.query('SELECT * FROM workout_sessions WHERE id = $1', [sessionId]);
  res.status(201).json({ session: sessionResult.rows[0], entries: entries.rows });
}));

app.patch('/api/entries/:id', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  const found = await pool.query(
    `SELECT e.id FROM exercise_entries e JOIN workout_sessions s ON s.id = e.session_id
     WHERE e.id = $1 AND e.user_id = $2 AND s.completed_at IS NULL`, [req.params.id, req.session.userId]
  );
  if (!found.rows[0]) return res.status(404).json({ error: 'This set was not found or its workout is already complete.' });
  const allowed = ['weightLb', 'reps', 'durationSeconds', 'rir', 'notes'];
  const updates = [];
  const values = [];
  const mapping = { weightLb: 'weight_lb', reps: 'reps', durationSeconds: 'duration_seconds', rir: 'rir', notes: 'notes' };
  for (const field of allowed) {
    if (!Object.prototype.hasOwnProperty.call(req.body, field)) continue;
    let value = req.body[field];
    if (field === 'notes') value = value == null ? null : clean(value, 250);
    else if (value === '' || value === null) value = null;
    else {
      value = Number(value);
      if (!Number.isFinite(value)) return res.status(400).json({ error: `Invalid value for ${field}.` });
      if (field === 'weightLb' && (value < 0 || value > 1000)) return res.status(400).json({ error: 'Weight must be between 0 and 1,000 lb.' });
      if (field === 'reps' && (!Number.isInteger(value) || value < 0 || value > 500)) return res.status(400).json({ error: 'Reps must be a whole number between 0 and 500.' });
      if (field === 'durationSeconds' && (!Number.isInteger(value) || value < 0 || value > 7200)) return res.status(400).json({ error: 'Duration must be between 0 and 7,200 seconds.' });
      if (field === 'rir' && (!Number.isInteger(value) || value < 0 || value > 10)) return res.status(400).json({ error: 'Reps in reserve must be between 0 and 10.' });
    }
    values.push(value);
    updates.push(`${mapping[field]} = $${values.length}`);
  }
  if (!updates.length) return res.status(400).json({ error: 'There are no set changes to save.' });
  values.push(req.params.id, req.session.userId);
  const result = await pool.query(`UPDATE exercise_entries SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length - 1} AND user_id = $${values.length} RETURNING *`, values);
  res.json({ entry: result.rows[0] });
}));

app.patch('/api/sessions/:id', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  const notes = clean(req.body.notes, 2000);
  const result = await pool.query('UPDATE workout_sessions SET notes = $1 WHERE id = $2 AND user_id = $3 AND completed_at IS NULL RETURNING id, notes', [notes || null, req.params.id, req.session.userId]);
  if (!result.rows[0]) return res.status(404).json({ error: 'Workout not found or already completed.' });
  res.json({ session: result.rows[0] });
}));

app.post('/api/sessions/:id/complete', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  const result = await pool.query(
    `UPDATE workout_sessions SET completed_at = NOW()
     WHERE id = $1 AND user_id = $2 AND completed_at IS NULL RETURNING id, completed_at`, [req.params.id, req.session.userId]
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'Workout not found or already completed.' });
  res.json({ ok: true, session: result.rows[0] });
}));

const activityTypes = new Set(['run_easy', 'run_long', 'run_intervals', 'pilates', 'yoga', 'walk', 'recovery', 'other']);
app.get('/api/activities', requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM activities WHERE user_id = $1 ORDER BY activity_date DESC, created_at DESC LIMIT 200', [req.session.userId]);
  res.json({ activities: result.rows });
}));
app.post('/api/activities', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  const type = clean(req.body.activityType, 32);
  const date = validDate(req.body.activityDate) ? req.body.activityDate : localDateFallback();
  const duration = Number(req.body.durationMinutes);
  const distance = req.body.distanceMiles === '' || req.body.distanceMiles == null ? null : Number(req.body.distanceMiles);
  const effort = req.body.perceivedEffort === '' || req.body.perceivedEffort == null ? null : Number(req.body.perceivedEffort);
  const notes = clean(req.body.notes, 1000);
  if (!activityTypes.has(type)) return res.status(400).json({ error: 'Choose a valid activity type.' });
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) return res.status(400).json({ error: 'Duration must be between 1 and 1,440 minutes.' });
  if (distance !== null && (!Number.isFinite(distance) || distance < 0 || distance > 100)) return res.status(400).json({ error: 'Distance must be between 0 and 100 miles.' });
  if (effort !== null && (!Number.isInteger(effort) || effort < 1 || effort > 10)) return res.status(400).json({ error: 'Effort must be between 1 and 10.' });
  const id = uuid();
  const result = await pool.query(
    `INSERT INTO activities (id, user_id, activity_type, activity_date, duration_minutes, distance_miles, perceived_effort, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [id, req.session.userId, type, date, duration, distance, effort, notes || null]
  );
  res.status(201).json({ activity: result.rows[0] });
}));
app.delete('/api/activities/:id', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  const result = await pool.query('DELETE FROM activities WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, req.session.userId]);
  if (!result.rows[0]) return res.status(404).json({ error: 'Activity not found.' });
  res.json({ ok: true });
}));

app.get('/api/progress', requireAuth, asyncRoute(async (req, res) => {
  const strength = await pool.query(
    `SELECT e.exercise_id, e.exercise_name, s.workout_code, s.program_week,
            s.started_at::date::text AS workout_date,
            MAX(e.weight_lb)::float AS best_weight_lb,
            MAX(e.reps)::int AS best_reps,
            MAX(e.duration_seconds)::int AS best_hold_seconds,
            SUM(CASE WHEN e.weight_lb IS NOT NULL AND e.reps IS NOT NULL THEN e.weight_lb * e.reps ELSE 0 END)::float AS volume_lb_reps,
            COUNT(*) FILTER (WHERE e.reps IS NOT NULL OR e.duration_seconds IS NOT NULL)::int AS completed_sets,
            BOOL_OR('glutes' = ANY(e.tags)) AS glute_focus,
            BOOL_OR('core' = ANY(e.tags)) AS core_focus
     FROM exercise_entries e JOIN workout_sessions s ON s.id = e.session_id
     WHERE e.user_id = $1 AND s.completed_at IS NOT NULL
       AND (e.reps IS NOT NULL OR e.duration_seconds IS NOT NULL)
     GROUP BY e.exercise_id, e.exercise_name, s.id, s.workout_code, s.program_week, s.started_at
     ORDER BY s.started_at ASC`, [req.session.userId]
  );
  const activities = await pool.query(
    `SELECT activity_type, activity_date::text AS activity_date, duration_minutes,
            distance_miles::float AS distance_miles, perceived_effort, notes
     FROM activities WHERE user_id = $1 ORDER BY activity_date ASC`, [req.session.userId]
  );
  res.json({ strength: strength.rows, activities: activities.rows });
}));

app.patch('/api/profile', requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  const name = clean(req.body.displayName, 60);
  if (name.length < 2) return res.status(400).json({ error: 'Name must contain at least two characters.' });
  const result = await pool.query('UPDATE users SET display_name = $1 WHERE id = $2 RETURNING id, display_name, email', [name, req.session.userId]);
  res.json({ user: { id: result.rows[0].id, name: result.rows[0].display_name, email: result.rows[0].email } });
}));

app.get('/program.js', (req, res) => res.type('application/javascript').sendFile(path.join(__dirname, 'lib', 'program.js')));

app.get('/api/export.csv', requireAuth, asyncRoute(async (req, res) => {
  const [sets, activities] = await Promise.all([
    pool.query(`SELECT s.started_at::date::text AS date, s.workout_code, s.workout_name, s.program_week,
                       e.exercise_name, e.set_number, e.weight_lb::float AS weight_lb, e.reps, e.duration_seconds, e.rir, e.notes, s.notes AS workout_notes
                FROM workout_sessions s LEFT JOIN exercise_entries e ON e.session_id = s.id
                WHERE s.user_id = $1 ORDER BY s.started_at, e.position, e.set_number`, [req.session.userId]),
    pool.query(`SELECT activity_date::text AS date, activity_type, duration_minutes, distance_miles::float AS distance_miles, perceived_effort, notes
                FROM activities WHERE user_id = $1 ORDER BY activity_date`, [req.session.userId])
  ]);
  const csvCell = value => { const text = value === null || value === undefined ? '' : String(value); return `"${text.replace(/"/g, '""')}"`; };
  const header = ['date','record_type','workout_code','workout_name','program_week','exercise','set_number','weight_lb','reps','duration_seconds','reps_in_reserve','activity_type','duration_minutes','distance_miles','perceived_effort','notes','workout_notes'];
  const lines = [header.map(csvCell).join(',')];
  for (const row of sets.rows) lines.push([row.date,'strength',row.workout_code,row.workout_name,row.program_week,row.exercise_name,row.set_number,row.weight_lb,row.reps,row.duration_seconds,row.rir,'','','','',row.notes,row.workout_notes].map(csvCell).join(','));
  for (const row of activities.rows) lines.push([row.date,'activity','','','','','','','','','',row.activity_type,row.duration_minutes,row.distance_miles,row.perceived_effort,row.notes,''].map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename=stronger-export-${new Date().toISOString().slice(0,10)}.csv`);
  res.send(lines.join('\n'));
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'That API endpoint does not exist.' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], maxAge: production ? '1h' : 0 }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use((err, req, res, next) => {
  console.error(err.stack || err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: production ? 'Something went wrong. Please try again.' : (err.message || 'Internal server error.') });
});

async function initializeDatabaseWithRetry(attempts = 12) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await initDb();
      return;
    } catch (err) {
      lastError = err;
      if (attempt === attempts) break;
      console.warn(`Database is not ready yet (attempt ${attempt}/${attempts}). Retrying shortly.`);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
  throw lastError;
}

async function start() {
  await initializeDatabaseWithRetry();
  const server = app.listen(PORT, '0.0.0.0', () => console.log(`Stronger is listening on 0.0.0.0:${PORT}`));
  const shutdown = () => server.close(() => pool.end().finally(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
start().catch(err => {
  console.error('Failed to start Stronger:', err);
  process.exit(1);
});
