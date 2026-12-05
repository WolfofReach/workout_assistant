(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const app = $('#app');
  const modalRoot = $('#modal-root');
  const toastEl = $('#toast');
  const P = window.StrongerProgram;
  const state = {
    authenticated: false, csrf: '', user: null, household: null, program: null,
    view: 'home', authMode: 'create', authError: '', today: localDate(),
    week: 1, selectedWeek: 0, serverState: null, sessions: [], activities: [],
    activeSession: null, activeEntries: [], progress: null, progressExercise: '',
    toastTimer: null
  };

  function localDate(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  function mondayOf(dateString) {
    const date = new Date(`${dateString}T12:00:00`);
    const day = (date.getDay() + 6) % 7;
    date.setDate(date.getDate() - day);
    return localDate(date);
  }
  function addDays(dateString, days) {
    const date = new Date(`${dateString}T12:00:00`);
    date.setDate(date.getDate() + days);
    return localDate(date);
  }
  function formatDate(dateString, options = { month: 'short', day: 'numeric' }) {
    if (!dateString) return '—';
    const date = new Date(`${String(dateString).slice(0, 10)}T12:00:00`);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, options);
  }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function num(value, digits = 1) {
    if (value === null || value === undefined || value === '') return '—';
    return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits });
  }
  function prettyActivity(type) {
    return ({ run_easy: 'Easy run', run_long: 'Long easy run', run_intervals: 'Run intervals', pilates: 'Pilates', yoga: 'Yoga / mobility', walk: 'Walk', recovery: 'Recovery', other: 'Other activity' })[type] || 'Activity';
  }
  function activityIcon(type) {
    return ({ run_easy: '↗', run_long: '⌁', run_intervals: '⇢', pilates: '◌', yoga: '✧', walk: '⌖', recovery: '☾', other: '•' })[type] || '•';
  }
  function showToast(message, error = false) {
    toastEl.textContent = message;
    toastEl.style.background = error ? '#8e5149' : '#33443a';
    toastEl.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2900);
  }
  async function api(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };
    if (options.body && typeof options.body !== 'string') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }
    if (!['GET', 'HEAD'].includes(method) && state.csrf) headers['x-csrf-token'] = state.csrf;
    const response = await fetch(url, { ...options, method, headers, credentials: 'same-origin' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && state.authenticated) {
        state.authenticated = false;
        renderAuth();
      }
      throw new Error(data.error || `Request failed (${response.status}).`);
    }
    return data;
  }
  async function bootstrap() {
    const data = await api(`/api/bootstrap?today=${encodeURIComponent(state.today)}`);
    if (!data.authenticated) {
      state.authenticated = false;
      renderAuth();
      return;
    }
    state.authenticated = true;
    state.csrf = data.csrfToken;
    state.user = data.user;
    state.household = data.household;
    await refreshData();
  }
  async function refreshData() {
    state.today=localDate();
    const [serverState, activities, sessions] = await Promise.all([
      api(`/api/state?today=${encodeURIComponent(localDate())}`),
      api('/api/activities'),
      api('/api/sessions?limit=60')
    ]);
    state.serverState = serverState;
    state.user = serverState.user;
    state.household = serverState.household;
    state.program = serverState.program;
    state.week = serverState.program.week;
    state.selectedWeek = Math.min(state.selectedWeek || state.week, Math.max(12, state.week));
    state.activities = activities.activities || [];
    state.sessions = sessions.sessions || [];
    if (!state.activeSession && serverState.activeSession) {
      // Keep a resumable session available from the dashboard. It is loaded when opened.
    }
    if (state.view === 'workout' && state.activeSession) await loadSession(state.activeSession.session.id || state.activeSession.id, false);
    renderApp();
  }
  function renderAuth() {
    state.authenticated = false;
    const mode = state.authMode;
    const tab = (key, label) => `<button class="auth-tab ${mode === key ? 'active' : ''}" type="button" data-auth-mode="${key}">${label}</button>`;
    let form = '';
    if (mode === 'login') {
      form = `<form class="form-stack" data-form="login">
        <div class="form-field"><label for="auth-email">Email</label><input id="auth-email" type="email" name="email" required autocomplete="email" placeholder="you@example.com"></div>
        <div class="form-field"><label for="auth-password">Password</label><input id="auth-password" type="password" name="password" required autocomplete="current-password" placeholder="Your password"></div>
        <button class="btn btn-full" type="submit">Sign in to Stronger <span>→</span></button>
      </form>`;
    } else {
      form = `<form class="form-stack" data-form="register">
        <div class="form-field"><label for="auth-name">Your name</label><input id="auth-name" name="displayName" required minlength="2" maxlength="60" autocomplete="name" placeholder="First name"></div>
        <div class="form-field"><label for="auth-email">Email</label><input id="auth-email" name="email" type="email" required autocomplete="email" placeholder="you@example.com"></div>
        <div class="form-field"><label for="auth-password">Password</label><input id="auth-password" name="password" type="password" required minlength="10" autocomplete="new-password" placeholder="At least 10 characters"><span class="form-hint">Use a unique password with at least 10 characters.</span></div>
        ${mode === 'create' ? `<div class="form-field"><label for="household-name">Household name</label><input id="household-name" name="householdName" maxlength="80" value="Our Stronger household" placeholder="e.g. The Smiths"></div>` : `<div class="form-field"><label for="invite-code">Partner invite code</label><input id="invite-code" name="inviteCode" required maxlength="16" autocomplete="off" placeholder="Paste the code you received"></div>`}
        <button class="btn btn-full" type="submit">${mode === 'create' ? 'Create my space' : 'Join household'} <span>→</span></button>
      </form>`;
    }
    app.innerHTML = `<main class="auth-page">
      <section class="auth-aside">
        <a class="brand" href="/"><span class="brand-icon">s</span><span><span class="brand-name">Stronger</span><span class="brand-sub" style="display:block">A personal fitness journal</span></span></a>
        <div class="auth-copy"><p class="eyebrow">A little stronger, over time</p><h1>Build a body that keeps showing up for life.</h1><p>A calm space for strength, running, mobility, and the small habits that add up. Progress at your pace, and keep the story of your effort.</p>
          <div class="auth-values"><div class="auth-value"><strong>Strength that lasts</strong>Track the work, one set at a time.</div><div class="auth-value"><strong>Move in many ways</strong>Running, Pilates, yoga, and rest.</div><div class="auth-value"><strong>Glutes + core</strong>Give your focus areas room to grow.</div><div class="auth-value"><strong>Two separate profiles</strong>Share a household, keep logs personal.</div></div>
        </div><div class="auth-bottom">Made for consistency, not perfection.</div>
      </section>
      <section class="auth-form-side"><div class="auth-box"><div class="brand" style="margin-bottom:24px"><span class="brand-icon">s</span><span class="brand-name">Stronger</span></div><h2>${mode === 'login' ? 'Welcome back' : mode === 'join' ? 'Join your partner' : 'Create your space'}</h2><p>${mode === 'login' ? 'Pick up where you left off.' : mode === 'join' ? 'Create your own login and join the shared household.' : 'Start your private fitness journal and invite your partner.'}</p>
        <div class="auth-tabs">${tab('create', 'Create')}${tab('join', 'Join partner')}${tab('login', 'Sign in')}</div>
        ${state.authError ? `<div class="auth-error">${escapeHtml(state.authError)}</div>` : ''}${form}
        <p class="form-hint" style="margin:17px 0 0;text-align:center">Each person has their own private workout history.</p>
      </div></section>
    </main>`;
  }
  function navButton(view, label, icon) {
    return `<button class="nav-btn ${state.view === view ? 'active' : ''}" type="button" data-view="${view}"><span class="nav-icon">${icon}</span><span>${label}</span></button>`;
  }
  function renderApp() {
    if (!state.authenticated || !state.serverState) return renderAuth();
    const members = state.household.members || [];
    const initials = (state.user.name || 'S').slice(0, 1).toUpperCase();
    app.innerHTML = `<div class="app-shell">
      <header class="app-header"><a class="brand" href="#" data-view="home"><span class="brand-icon">s</span><span><span class="brand-name">Stronger</span><span class="brand-sub" style="display:block">Your fitness journal</span></span></a>
        <div class="header-right"><div class="member-pill"><span class="avatar">${escapeHtml(initials)}</span><span class="member-pill-label">${escapeHtml(state.user.name)}</span><span aria-hidden="true">⌄</span></div></div>
      </header>
      <div class="app-layout"><aside class="sidebar"><div class="nav-label">Your space</div>${navButton('home','Today','⌂')}${navButton('plan','12-week plan','▦')}${navButton('history','Workout history','◷')}${navButton('progress','Progress','↗')}${navButton('settings','Settings','⚙')}<div class="sidebar-note"><strong>Consistency over perfection.</strong>Small sessions, repeated often, are what build strength that lasts.</div></aside>
        <main class="main-content">${renderCurrentView()}</main>
      </div>
      <nav class="mobile-nav">${navButton('home','Today','⌂')}${navButton('plan','Plan','▦')}${navButton('history','History','◷')}${navButton('progress','Progress','↗')}${navButton('settings','More','⚙')}</nav>
    </div>`;
  }
  function renderCurrentView() {
    if (state.view === 'plan') return renderPlan();
    if (state.view === 'history') return renderHistory();
    if (state.view === 'progress') return renderProgress();
    if (state.view === 'settings') return renderSettings();
    if (state.view === 'workout') return renderWorkout();
    return renderHome();
  }
  function startOfProgramWeek(week) {
    return addDays(state.household.programStartDate, (week - 1) * 7);
  }
  function getDayDate(week, dayIndex) {
    return addDays(startOfProgramWeek(week), dayIndex);
  }
  function getDoneForDay(week, dayIndex, planItem) {
    const date = getDayDate(week, dayIndex);
    if (planItem.type === 'strength') return state.sessions.some(s => s.workout_code === planItem.code && s.completed_at && localDate(new Date(s.started_at)) === date);
    const matchingTypes = planItem.activityType === 'run_long' ? ['run_long', 'run_easy'] : [planItem.activityType];
    return state.activities.some(a => String(a.activity_date).slice(0,10) === date && matchingTypes.includes(a.activity_type));
  }
  function weekCompletion(week) {
    const plan = P.getWeekPlan(week);
    let count = 0;
    plan.forEach(day => { if (day.type !== 'activity' || !['recovery'].includes(day.activityType)) { if (getDoneForDay(week, day.dayIndex, day)) count++; } });
    const goal = plan.filter(d => !(d.type === 'activity' && d.activityType === 'recovery')).length;
    return { count, goal };
  }
  function renderHome() {
    const week = state.week;
    const plan = P.getWeekPlan(week);
    const completion = weekCompletion(week);
    const todayIndex = (new Date(`${state.today}T12:00:00`).getDay() + 6) % 7;
    const todayPlan = plan[todayIndex];
    const todayDone = getDoneForDay(week, todayIndex, todayPlan);
    const weekStart = startOfProgramWeek(week);
    const weekEnd = addDays(weekStart, 6);
    const currentActivities = state.activities.filter(a => String(a.activity_date).slice(0,10) >= weekStart && String(a.activity_date).slice(0,10) <= weekEnd);
    const currentSessions = state.sessions.filter(s => s.completed_at && localDate(new Date(s.started_at)) >= weekStart && localDate(new Date(s.started_at)) <= weekEnd);
    const runMiles = currentActivities.filter(a => String(a.activity_type).startsWith('run')).reduce((total, a) => total + Number(a.distance_miles || 0), 0);
    const mindBody = currentActivities.filter(a => ['pilates','yoga'].includes(a.activity_type)).length;
    const progressPct = completion.goal ? Math.round(completion.count / completion.goal * 100) : 0;
    const active = state.serverState.activeSession;
    const recent = buildRecentItems().slice(0, 4);
    const primaryAction = todayPlan.type === 'strength'
      ? `<button class="btn btn-full" data-start-workout="${todayPlan.code}">${todayDone ? 'Log another session' : 'Start workout'} <span>→</span></button>`
      : todayPlan.activityType === 'recovery'
        ? `<div class="callout"><strong>Rest is part of the plan.</strong><br>Take a full rest day or enjoy a gentle walk.</div>`
        : `<button class="btn btn-full" data-log-activity="${todayPlan.activityType}" data-date="${state.today}">Log activity <span>→</span></button>`;
    return `<section class="view">
      <div class="title-row"><div><p class="eyebrow">${formatDate(state.today, { weekday:'long', month:'long', day:'numeric' })}</p><h1 class="page-title">A little stronger, ${escapeHtml(state.user.name.split(' ')[0])}.</h1><p class="page-subtitle">Your week is a collection of small promises kept. Let's see what today holds.</p></div><span class="badge">Week ${Math.min(week,12)} ${week > 12 ? '· maintenance' : 'of 12'}</span></div>
      <div class="dashboard-grid"><div class="hero-card"><p class="eyebrow">Your rhythm this week</p><h2 class="hero-greeting">Keep showing up in ways that feel good.</h2><p class="hero-copy">${escapeHtml(state.program.phase.description)}</p><div class="hero-progress-row"><span>Planned sessions completed</span><strong>${completion.count} / ${completion.goal}</strong></div><div class="progress-track"><div class="progress-fill" style="width:${progressPct}%"></div></div><div class="week-strip">${plan.map((day,i)=>{const done=getDoneForDay(week,i,day);const isToday=i===todayIndex;const mark=done?'✓':day.type==='strength'?'✦':day.activityType==='recovery'?'☾':day.activityType==='pilates'?'◌':day.activityType==='yoga'?'✧':'·';return `<div class="day-chip ${isToday?'today':''} ${done?'done':''}"><div class="day-name">${day.day.slice(0,3)}</div><div class="day-mark">${mark}</div><div class="day-label">${done?'Done':day.type==='strength'?`Workout ${day.code}`:day.activityType==='recovery'?'Rest':day.title.split(' ')[0]}</div></div>`;}).join('')}</div></div>
        <div class="card today-card"><div><div class="today-top"><span class="eyebrow" style="margin:0">Today's intention</span><span class="badge ${todayPlan.type==='strength'?'':'lav'}">${todayDone?'Completed':todayPlan.type==='strength'?'Strength':'Movement'}</span></div><h2 class="today-title">${escapeHtml(todayPlan.title)}</h2><p class="today-desc">${escapeHtml(todayPlan.detail)}</p></div>${active ? `<div class="callout" style="margin-bottom:10px"><strong>You have a workout in progress.</strong><br>Pick up where you left off.</div><button class="btn btn-full" data-resume-session="${active.id}">Resume workout →</button>` : primaryAction}</div></div>
      <div class="stats-grid"><div class="stat-card"><div class="stat-label">Strength sessions</div><div class="stat-value">${currentSessions.length}</div><div class="stat-note">This program week</div></div><div class="stat-card"><div class="stat-label">Running distance</div><div class="stat-value">${num(runMiles,1)} <small style="font:500 12px var(--font);letter-spacing:0">mi</small></div><div class="stat-note">This program week</div></div><div class="stat-card"><div class="stat-label">Pilates + yoga</div><div class="stat-value">${mindBody}</div><div class="stat-note">Sessions this week</div></div></div>
      <div class="section-head"><div><h2 class="section-title">Your recent movement</h2><p class="section-kicker">Every session counts.</p></div><button class="text-link" data-view="history">View history →</button></div>
      <div class="card">${recent.length ? `<div class="activity-list">${recent.map(renderRecentItem).join('')}</div>` : `<div class="empty-state"><div class="empty-icon">✧</div>Your first workout or activity will appear here.</div>`}</div>
    </section>`;
  }
  function buildRecentItems() {
    const strength = state.sessions.map(s=>({kind:'strength',date:localDate(new Date(s.started_at)),name:s.workout_name,code:s.workout_code,done:!!s.completed_at,at:new Date(s.started_at).getTime(),sets:s.logged_set_count||0}));
    const activities = state.activities.map(a=>({kind:'activity',date:String(a.activity_date).slice(0,10),name:prettyActivity(a.activity_type),type:a.activity_type,done:true,at:new Date(`${String(a.activity_date).slice(0,10)}T12:00:00`).getTime(),duration:a.duration_minutes,distance:a.distance_miles}));
    return [...strength,...activities].sort((a,b)=>b.at-a.at);
  }
  function renderRecentItem(item) {
    const icon = item.kind === 'strength' ? '✦' : activityIcon(item.type);
    const detail = item.kind === 'strength' ? `${item.sets} sets logged · ${item.done?'Completed':'In progress'}` : `${item.duration} min${item.distance ? ` · ${num(item.distance,2)} mi` : ''}`;
    return `<div class="activity-row"><div class="activity-icon">${icon}</div><div class="activity-info"><div class="activity-name">${escapeHtml(item.kind==='strength'?`Workout ${item.code} · ${item.name}`:item.name)}</div><div class="activity-meta">${formatDate(item.date,{month:'short',day:'numeric',year:'numeric'})} · ${escapeHtml(detail)}</div></div>${item.done?'<span class="badge">Logged</span>':'<span class="badge peach">Draft</span>'}</div>`;
  }
  function renderPlan() {
    const week = state.selectedWeek;
    const plan = P.getWeekPlan(week);
    const phase = P.phaseForWeek(week);
    const start = startOfProgramWeek(week);
    const end = addDays(start,6);
    return `<section class="view"><div class="title-row"><div><p class="eyebrow">Your training map</p><h1 class="page-title">The 12-week rhythm</h1><p class="page-subtitle">A progressive plan built around lifelong strength, glute and core development, endurance, and recovery.</p></div><div class="week-select"><button class="btn btn-quiet btn-small" data-week-shift="-1" ${week<=1?'disabled':''}>←</button><select class="select" id="week-select">${Array.from({length:Math.max(12,state.week)},(_,i)=>`<option value="${i+1}" ${week===i+1?'selected':''}>Week ${i+1}${i===7?' · recovery':''}${i>=12?' · maintenance':''}</option>`).join('')}</select><button class="btn btn-quiet btn-small" data-week-shift="1" ${week>=Math.max(12,state.week)?'disabled':''}>→</button></div></div>
      <div class="card-soft" style="margin-bottom:18px"><div class="eyebrow">${formatDate(start,{month:'long',day:'numeric'})} – ${formatDate(end,{month:'long',day:'numeric'})}</div><h2 class="section-title" style="font-size:20px;margin-bottom:5px">${escapeHtml(phase.name)}</h2><p class="muted" style="font-size:12px;margin:0">${escapeHtml(phase.description)}</p></div>
      <div class="schedule-list">${plan.map((day,i)=>{
        const date=getDayDate(week,i); const done=getDoneForDay(week,i,day); const today=date===state.today;
        const typeBadge=day.type==='strength'?'<span class="badge">Strength</span>':day.activityType==='recovery'?'<span class="badge peach">Recovery</span>':day.activityType==='pilates'||day.activityType==='yoga'?'<span class="badge lav">Mobility</span>':'<span class="badge blue">Cardio</span>';
        const action=day.type==='strength'?`<button class="btn btn-small" data-start-workout="${day.code}">Start workout</button>`:day.activityType==='recovery'?`<span class="muted small">Room to rest</span>`:`<button class="btn btn-secondary btn-small" data-log-activity="${day.activityType}" data-date="${date}">Log ${day.title.toLowerCase().includes('easy')?'run':day.title.toLowerCase().split(' ')[0]}</button>`;
        return `<div class="schedule-day ${today?'today':''} ${done?'completed':''}"><div><div class="schedule-date">${day.day}</div><div class="schedule-type">${formatDate(date,{month:'short',day:'numeric'})}</div></div><div class="schedule-main"><div class="schedule-name">${escapeHtml(day.title)} ${done?'<span style="color:var(--sage-dark)">✓</span>':''}</div><div class="schedule-detail">${escapeHtml(day.detail)}</div><div style="margin-top:7px">${typeBadge}</div></div><div class="schedule-actions">${action}</div></div>`;
      }).join('')}</div>
      <div class="callout" style="margin-top:16px"><strong>Remember:</strong> The plan is a guide, not a pass/fail test. If energy or recovery is low, keep the habit with a shorter or gentler session.</div>
    </section>`;
  }
  function renderHistory() {
    const items = buildRecentItems();
    return `<section class="view"><div class="title-row"><div><p class="eyebrow">Your effort, saved</p><h1 class="page-title">Workout history</h1><p class="page-subtitle">Strength sessions and movement logs from your own profile.</p></div><div class="inline-actions"><a class="btn btn-secondary" href="/api/export.csv">↓ Export CSV</a><button class="btn btn-secondary" data-log-activity="other" data-date="${state.today}">＋ Log activity</button></div></div><div class="card">${items.length ? items.map(item=>{
      if(item.kind==='strength') return `<div class="history-item"><div class="activity-icon">✦</div><div class="history-date">${formatDate(item.date,{month:'short',day:'numeric'})}</div><div class="history-main"><div class="history-title">Workout ${item.code} · ${escapeHtml(item.name)}</div><div class="history-detail">Week ${state.sessions.find(s=>s.workout_code===item.code && localDate(new Date(s.started_at))===item.date)?.program_week||'—'} · ${item.sets} sets logged</div></div>${item.done?'<span class="history-status">Complete</span>':`<button class="btn btn-small btn-secondary" data-resume-session="${state.sessions.find(s=>localDate(new Date(s.started_at))===item.date && s.workout_code===item.code)?.id||''}">Resume</button>`}</div>`;
      return `<div class="history-item"><div class="activity-icon">${activityIcon(item.type)}</div><div class="history-date">${formatDate(item.date,{month:'short',day:'numeric'})}</div><div class="history-main"><div class="history-title">${escapeHtml(item.name)}</div><div class="history-detail">${item.duration} minutes${item.distance?` · ${num(item.distance,2)} miles`:''}</div></div><span class="history-status">Logged</span></div>`;
    }).join('') : `<div class="empty-state"><div class="empty-icon">◷</div>No entries yet. Your first session will show up here.</div>`}</div></section>`;
  }
  function svgChart(points) {
    if (!points || points.length < 1) return `<div class="chart-empty">Log a few sessions to see your trend.</div>`;
    const w=600,h=220,pad={l:38,r:18,t:18,b:34};
    const vals=points.map(p=>Number(p.value)||0); const min=Math.min(...vals); const max=Math.max(...vals); const span=Math.max(1,max-min); const low=Math.max(0,min-span*.22); const high=max+span*.22||1;
    const x=i=>pad.l+(points.length===1?(w-pad.l-pad.r)/2:i*(w-pad.l-pad.r)/(points.length-1));
    const y=v=>pad.t+(high-v)*(h-pad.t-pad.b)/(high-low);
    const path=points.map((p,i)=>`${i?'L':'M'}${x(i).toFixed(1)},${y(Number(p.value)||0).toFixed(1)}`).join(' ');
    const lines=[0,1,2,3].map(i=>{const val=low+(high-low)*i/3;const yy=y(val);return `<line class="chart-grid" x1="${pad.l}" y1="${yy}" x2="${w-pad.r}" y2="${yy}"/><text class="chart-label" x="${pad.l-8}" y="${yy+3}" text-anchor="end">${num(val,0)}</text>`}).join('');
    const ticks=points.map((p,i)=>i===0||i===points.length-1||i===Math.floor(points.length/2)?`<text class="chart-label" x="${x(i)}" y="${h-9}" text-anchor="middle">${escapeHtml(p.label)}</text>`:'').join('');
    const dots=points.map((p,i)=>`<circle class="chart-point" cx="${x(i)}" cy="${y(Number(p.value)||0)}" r="4"><title>${escapeHtml(p.label)}: ${num(p.value,1)}</title></circle>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Progress chart">${lines}<path class="chart-line" d="${path}"/>${dots}${ticks}</svg>`;
  }
  function renderProgress() {
    const progress=state.progress;
    if(!progress) return `<section class="view"><p class="muted">Loading progress…</p></section>`;
    const strength=progress.strength||[]; const activities=progress.activities||[];
    const exercises=[...new Map(strength.filter(row=>row.best_weight_lb!==null).map(row=>[row.exercise_id,{id:row.exercise_id,name:row.exercise_name}])).values()];
    if(!state.progressExercise || !exercises.some(e=>e.id===state.progressExercise)) state.progressExercise=exercises.some(e=>e.id==='hip-thrust')?'hip-thrust':(exercises[0]?.id||'');
    const series=strength.filter(r=>r.exercise_id===state.progressExercise && r.best_weight_lb!==null).map(r=>({value:r.best_weight_lb,label:formatDate(r.workout_date,{month:'short',day:'numeric'})}));
    const gluteSets=strength.filter(r=>r.glute_focus).reduce((n,r)=>n+Number(r.completed_sets||0),0);
    const coreSets=strength.filter(r=>r.core_focus).reduce((n,r)=>n+Number(r.completed_sets||0),0);
    const runMiles=activities.filter(a=>String(a.activity_type).startsWith('run')).reduce((n,a)=>n+Number(a.distance_miles||0),0);
    const strengthCount=new Set(strength.map(r=>`${r.workout_date}-${r.workout_code}`)).size;
    const best=series.length?Math.max(...series.map(p=>p.value)):0;
    const coreRows=strength.filter(r=>r.core_focus);
    const longestSidePlank=coreRows.filter(r=>r.exercise_id==='side-plank').reduce((n,r)=>Math.max(n,Number(r.best_hold_seconds||0)),0);
    const bestDeadBug=coreRows.filter(r=>r.exercise_id==='dead-bug').reduce((n,r)=>Math.max(n,Number(r.best_reps||0)),0);
    const runSeries=activities.filter(a=>String(a.activity_type).startsWith('run')&&Number(a.distance_miles)>0).map(a=>({value:Number(a.distance_miles),label:formatDate(a.activity_date,{month:'short',day:'numeric'})}));
    return `<section class="view"><div class="title-row"><div><p class="eyebrow">Notice what is changing</p><h1 class="page-title">Your progress</h1><p class="page-subtitle">Strength, glute and core work, and running—tracked over time.</p></div><span class="badge">Your profile only</span></div>
      <div class="stats-grid"><div class="stat-card"><div class="stat-label">Completed strength workouts</div><div class="stat-value">${strengthCount}</div><div class="stat-note">Since your program began</div></div><div class="stat-card"><div class="stat-label">Glute-focused sets logged</div><div class="stat-value">${gluteSets}</div><div class="stat-note">Across completed workouts</div></div><div class="stat-card"><div class="stat-label">Core sets logged</div><div class="stat-value">${coreSets}</div><div class="stat-note">Across completed workouts</div></div></div>
      <div class="progress-grid"><div class="card"><div class="section-head" style="margin:0 0 5px"><div><h2 class="section-title">Strength progression</h2><p class="section-kicker">Heaviest working weight recorded per session</p></div></div><div style="display:flex;align-items:center;gap:10px;margin-top:14px"><select id="progress-exercise" class="select" style="max-width:100%;flex:1">${exercises.map(e=>`<option value="${e.id}" ${e.id===state.progressExercise?'selected':''}>${escapeHtml(e.name)}</option>`).join('')}</select></div><div class="chart-wrap">${svgChart(series)}</div><div class="metric-row"><span>Best recorded weight</span><strong>${series.length?`${num(best,1)} lb`:'—'}</strong></div></div>
        <div class="card"><h2 class="section-title">Your long-term pillars</h2><p class="section-kicker">More than a number on a scale.</p><div class="metric-row"><span>Glute-focused work</span><strong>${gluteSets} sets</strong></div><div class="metric-row"><span>Core-focused work</span><strong>${coreSets} sets</strong></div><div class="metric-row"><span>Longest side plank</span><strong>${longestSidePlank?`${longestSidePlank}s`:'—'}</strong></div><div class="metric-row"><span>Best dead bug set</span><strong>${bestDeadBug?`${bestDeadBug} reps`:'—'}</strong></div><div class="metric-row"><span>Run distance logged</span><strong>${num(runMiles,1)} mi</strong></div><div class="metric-row"><span>Activities recorded</span><strong>${activities.length}</strong></div><div class="callout" style="margin-top:14px">Strength trends are based on the loads and reps you actually log. For bodyweight core work, use the workout history to compare reps and hold duration.</div></div></div><div class="card" style="margin-top:15px"><h2 class="section-title">Running endurance</h2><p class="section-kicker">Distance per run · miles</p><div class="chart-wrap">${svgChart(runSeries)}</div></div>
    </section>`;
  }
  function renderSettings() {
    const members=state.household.members||[];
    return `<section class="view"><div class="title-row"><div><p class="eyebrow">Your personal space</p><h1 class="page-title">Settings</h1><p class="page-subtitle">Manage your profile and the shared household connection.</p></div></div>
      <div class="settings-grid"><div class="card"><h2 class="section-title">Your profile</h2><p class="section-kicker">Your workout history stays attached to your account.</p><form data-form="profile" class="form-stack" style="margin-top:17px"><div class="form-field"><label for="profile-name">Display name</label><input id="profile-name" name="displayName" required minlength="2" maxlength="60" value="${escapeHtml(state.user.name)}"></div><div class="form-field"><label>Email</label><input value="${escapeHtml(state.user.email)}" disabled></div><button class="btn" type="submit">Save profile</button></form><div class="divider"></div><div class="member-row"><div class="avatar">${escapeHtml(state.user.name.slice(0,1).toUpperCase())}</div><div class="member-details"><div class="member-name">${escapeHtml(state.user.name)} <span class="badge">You</span></div><div class="member-email">${escapeHtml(state.user.email)}</div></div></div></div>
      <div class="card"><h2 class="section-title">Your household</h2><p class="section-kicker">Up to two separate accounts can share this household.</p><div class="invite-code">${escapeHtml(state.household.inviteCode)}</div><div class="inline-actions"><button class="btn btn-secondary btn-small" data-copy-invite>Copy invite code</button><button class="btn btn-quiet btn-small" data-copy-invite-message>Copy invite message</button></div><div class="divider"></div><div style="font-weight:700;font-size:12px;margin-bottom:4px">Household members (${members.length}/2)</div>${members.map((m,i)=>`<div class="member-row"><div class="avatar">${escapeHtml(m.name.slice(0,1).toUpperCase())}</div><div class="member-details"><div class="member-name">${escapeHtml(m.name)} ${m.id===state.user.id?'<span class="badge">You</span>':''}</div><div class="member-email">${escapeHtml(m.email)}</div></div></div>`).join('')}<p class="form-hint" style="margin-top:12px">Each person signs in with their own email and password. Workout and activity logs are private to that account; this household connection does not share personal records.</p></div></div>
      <div class="card" style="margin-top:15px"><div class="section-head" style="margin:0 0 10px"><div><h2 class="section-title">Program settings</h2><p class="section-kicker">Your 12-week plan and long-term maintenance schedule.</p></div></div><div class="metric-row"><span>Program start</span><strong>${formatDate(state.household.programStartDate,{month:'long',day:'numeric',year:'numeric'})}</strong></div><div class="metric-row"><span>Current week</span><strong>${state.week>12?'Maintenance':`${state.week} of 12`}</strong></div><div class="metric-row"><span>Units</span><strong>Pounds (lb)</strong></div><div class="metric-row"><span>Long-term focus</span><strong>Longevity · glutes · core</strong></div></div>
      <div style="display:flex;justify-content:flex-end;margin-top:18px"><button class="btn btn-danger" data-logout>Sign out</button></div>
    </section>`;
  }
  function weightMode(exercise) {
    if (['dead-bug','side-plank','incline-push-up'].includes(exercise.id)) return 'bodyweight';
    if (['goblet-squat','single-arm-row','hip-thrust','single-leg-rdl','overhead-triceps-extension'].includes(exercise.id)) return 'one';
    return 'each';
  }
  function renderWorkout() {
    if (!state.activeSession) return `<section class="view"><div class="empty-state">Choose a strength workout from your plan to begin.</div><button class="btn" data-view="plan">Back to plan</button></section>`;
    const session=state.activeSession.session;
    const workout=P.workouts[session.workout_code];
    const entries=state.activeEntries;
    const grouped=new Map();
    entries.forEach(e=>{if(!grouped.has(e.exercise_id))grouped.set(e.exercise_id,[]);grouped.get(e.exercise_id).push(e);});
    const exercises=workout.exercises;
    const total=entries.length;
    const logged=entries.filter(e=>e.reps!==null || e.duration_seconds!==null).length;
    return `<section class="view"><div class="title-row"><div><p class="eyebrow">Week ${session.program_week} · Strength session</p><h1 class="page-title">Workout ${session.workout_code}</h1><p class="page-subtitle">${escapeHtml(workout.name)} · ${escapeHtml(workout.duration)}. Record what you complete, set by set.</p></div><button class="btn btn-quiet btn-small" data-view="home">← Back</button></div>
      <div class="workout-header"><div class="workout-header-top"><span class="badge">${escapeHtml(workout.focus)}</span><span class="small muted">${logged}/${total} sets entered</span></div><h2>${escapeHtml(workout.name)}</h2><p>${escapeHtml(workout.subtitle)}. Use a load that leaves roughly 1–3 good reps in reserve on challenging sets. Warm up first.</p><div class="progress-track" style="margin-top:14px;background:rgba(83,110,93,.13)"><div class="progress-fill" style="width:${total?logged/total*100:0}%"></div></div></div>
      ${exercises.map(ex=>{
        const rows=grouped.get(ex.id)||[]; const mode=weightMode(ex); const isSeconds=ex.unit==='seconds';
        const rangeMatch=ex.reps.match(/(\d+)\s*[–-]\s*(\d+)/); const upperTarget=rangeMatch?Number(rangeMatch[2]):null;
        const hitTopLastTime=mode!=='bodyweight'&&upperTarget&&rows.length>0&&rows.every(e=>e.previous_weight_lb!==null&&e.previous_reps!==null&&Number(e.previous_reps)>=upperTarget&&(e.previous_rir===null||Number(e.previous_rir)>=1));
        return `<article class="exercise-card"><div class="exercise-top"><div><h3 class="exercise-title">${escapeHtml(ex.name)}</h3><div class="exercise-meta">${ex.setsForWeek||rows.length} sets planned · ${escapeHtml(ex.reps)} · ${escapeHtml(ex.muscle)}</div></div><span class="tag">${mode==='bodyweight'?'Bodyweight':mode==='one'?'One dumbbell':'Each dumbbell'}</span></div><p class="exercise-instruction">${escapeHtml(ex.instructions)}</p>${hitTopLastTime?`<div class="callout" style="margin-bottom:12px"><strong>Progression cue:</strong> You reached ${upperTarget} reps on every set last time. Consider the smallest weight increase today if your form stayed steady and you had at least 1–2 reps in reserve; otherwise repeat that load.</div>`:''}<div class="set-head"><span>Set</span><span>${mode==='bodyweight'?'Load':`Weight (${mode==='each'?'each':'total'} lb)`}</span><span>${isSeconds?'Seconds':'Reps'}</span><span>Reps left</span><span>Save</span></div>
          ${rows.map(e=>{
            const weightValue=e.weight_lb!==null?e.weight_lb:(e.previous_weight_lb!==null?e.previous_weight_lb:'');
            const countValue=isSeconds?(e.duration_seconds!==null?e.duration_seconds:''):(e.reps!==null?e.reps:'');
            const previousParts=[]; if(e.previous_weight_lb!==null) previousParts.push(`${num(e.previous_weight_lb,1)} lb`); if(e.previous_reps!==null) previousParts.push(`${e.previous_reps} reps`); if(e.previous_duration_seconds!==null) previousParts.push(`${e.previous_duration_seconds}s hold`); if(e.previous_rir!==null) previousParts.push(`${e.previous_rir} reps left`); const previous=previousParts.length?`Previous: ${previousParts.join(' · ')}`:'No previous log yet';
            return `<div class="set-row" data-entry-row="${e.id}" data-is-seconds="${isSeconds}" data-bodyweight="${mode==='bodyweight'}"><span class="set-number">${e.set_number}</span><input class="field compact" type="number" min="0" max="1000" step="0.5" aria-label="Weight in pounds" data-entry-field="weightLb" value="${mode==='bodyweight'?'':escapeHtml(weightValue)}" placeholder="${mode==='bodyweight'?'BW':'lb'}" ${mode==='bodyweight'?'disabled':''}><input class="field compact" type="number" min="0" max="500" step="1" aria-label="${isSeconds?'Seconds':'Reps'}" data-entry-field="${isSeconds?'durationSeconds':'reps'}" value="${escapeHtml(countValue)}" placeholder="${isSeconds?'sec':'reps'}"><input class="field compact" type="number" min="0" max="10" step="1" aria-label="Reps in reserve" data-entry-field="rir" value="${e.rir===null?'':e.rir}" placeholder="—"><span class="save-state" data-save-state>Not saved</span></div><div class="previous-note">${escapeHtml(previous)}${mode==='each'?' · each hand':''}</div>`;
          }).join('')}</article>`;
      }).join('')}
      <div class="card" style="margin-top:14px"><div class="form-field"><label for="workout-notes">Session notes (optional)</label><textarea id="workout-notes" rows="2" class="exercise-notes" placeholder="Energy, form notes, what to adjust next time…">${escapeHtml(session.notes||'')}</textarea></div><div class="workout-footer"><button class="btn btn-quiet" data-save-note="${session.id}">Save and leave open</button><button class="btn" data-complete-session="${session.id}">Complete workout ✓</button></div><p class="form-hint" style="text-align:right;margin-top:9px">Only the sets you log are included in progress charts.</p></div>
    </section>`;
  }
  function showModal(html) { modalRoot.innerHTML = `<div class="modal-backdrop" data-modal-backdrop><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`; }
  function closeModal() { modalRoot.innerHTML=''; }
  function openActivityModal(type='other', date=state.today) {
    const options=[['run_easy','Easy run'],['run_long','Long easy run'],['run_intervals','Run intervals'],['pilates','Pilates'],['yoga','Yoga / mobility'],['walk','Walk'],['recovery','Recovery'],['other','Other activity']];
    showModal(`<div class="modal-header"><div><p class="eyebrow">Movement log</p><h3>Record an activity</h3></div><button class="icon-btn" type="button" data-close-modal aria-label="Close">×</button></div><form class="form-stack" data-form="activity"><div class="form-field"><label for="activity-type">Activity</label><select id="activity-type" name="activityType">${options.map(([v,l])=>`<option value="${v}" ${v===type?'selected':''}>${l}</option>`).join('')}</select></div><div class="form-field"><label for="activity-date">Date</label><input id="activity-date" name="activityDate" type="date" value="${escapeHtml(date)}" required></div><div class="form-field"><label for="activity-duration">Duration (minutes)</label><input id="activity-duration" name="durationMinutes" type="number" min="1" max="1440" value="25" required></div><div class="form-field" id="distance-field"><label for="activity-distance">Distance (miles, optional)</label><input id="activity-distance" name="distanceMiles" type="number" min="0" max="100" step="0.01" placeholder="e.g. 2.5"></div><div class="form-field"><label for="activity-effort">Effort (1–10, optional)</label><input id="activity-effort" name="perceivedEffort" type="number" min="1" max="10" placeholder="How challenging did it feel?"></div><div class="form-field"><label for="activity-notes">Notes (optional)</label><textarea id="activity-notes" name="notes" rows="2" placeholder="Pace, class, how you felt…"></textarea></div><button class="btn btn-full" type="submit">Save activity</button></form>`);
    updateDistanceVisibility();
  }
  function updateDistanceVisibility() {
    const type=$('#activity-type'); const field=$('#distance-field');
    if(type&&field) field.classList.toggle('hidden',!['run_easy','run_long','run_intervals','walk'].includes(type.value));
  }
  async function loadSession(id, navigate=true) {
    const data=await api(`/api/sessions/${encodeURIComponent(id)}`);
    state.activeSession={session:data.session}; state.activeEntries=data.entries;
    if(navigate) state.view='workout';
    renderApp();
  }
  async function startWorkout(code) {
    try {
      const open=state.serverState.activeSession;
      if(open){await loadSession(open.id,true);showToast('Resumed your open workout.');return;}
      const data=await api('/api/sessions',{method:'POST',body:{workoutCode:code,programWeek:state.week}});
      state.activeSession={session:data.session}; state.activeEntries=data.entries; state.serverState.activeSession={id:data.session.id,workout_code:data.session.workout_code,workout_name:data.session.workout_name,program_week:data.session.program_week,started_at:data.session.started_at}; state.view='workout'; renderApp();
    } catch(err){showToast(err.message,true);}
  }
  async function saveEntry(row) {
    const id=row.dataset.entryRow; const isSeconds=row.dataset.isSeconds==='true'; const bodyweight=row.dataset.bodyweight==='true';
    const weight=$('[data-entry-field="weightLb"]',row); const count=$(isSeconds?'[data-entry-field="durationSeconds"]':'[data-entry-field="reps"]',row); const rir=$('[data-entry-field="rir"]',row); const status=$('[data-save-state]',row);
    const payload={};
    if(!bodyweight) payload.weightLb=weight.value===''?null:Number(weight.value);
    if(isSeconds) payload.durationSeconds=count.value===''?null:Number(count.value); else payload.reps=count.value===''?null:Number(count.value);
    payload.rir=rir.value===''?null:Number(rir.value);
    status.textContent='Saving…';status.className='save-state';
    try { await api(`/api/entries/${id}`,{method:'PATCH',body:payload}); status.textContent='Saved ✓';status.classList.add('saved'); return true; }
    catch(err){status.textContent='Retry';status.classList.add('error');showToast(err.message,true); return false;}
  }
  async function flushWorkoutEntries() {
    const rows=$$('[data-entry-row]');
    const pending=rows.filter(row=>{ const isSeconds=row.dataset.isSeconds==='true'; const field=$(isSeconds?'[data-entry-field="durationSeconds"]':'[data-entry-field="reps"]',row); return field && field.value!==''; });
    const results=await Promise.all(pending.map(saveEntry));
    if(results.some(result=>!result)) throw new Error('One or more sets did not save. Please retry before leaving this workout.');
  }
  function renderRecentActivityForList() { return buildRecentItems().slice(0,10).map(renderRecentItem).join(''); }
  async function loadProgress() {
    try { state.progress=await api('/api/progress'); renderApp(); }
    catch(err){showToast(err.message,true);}
  }
  async function logout() {
    try { await api('/api/auth/logout',{method:'POST',body:{}}); }
    catch(err){ /* session may already have expired */ }
    state.authenticated=false;state.csrf='';state.user=null;state.household=null;state.serverState=null;state.activeSession=null;state.progress=null;state.view='home';state.authMode='login';state.authError='';renderAuth();
  }

  document.addEventListener('click', async (event) => {
    if(event.target.matches('[data-modal-backdrop]')) { closeModal(); return; }
    const target=event.target.closest('button,[data-view],a');
    if(!target) return;
    if(target.matches('[data-reload]')) { location.reload(); return; }
    if(target.matches('[data-auth-mode]')) { state.authMode=target.dataset.authMode;state.authError='';renderAuth();return; }
    if(target.matches('[data-view]')) {
      const view=target.dataset.view;
      if(view==='workout' && state.activeSession){state.view='workout';renderApp();return;}
      state.view=view;
      if(view==='progress'&&!state.progress){renderApp();await loadProgress();return;}
      renderApp();return;
    }
    if(target.matches('[data-start-workout]')) {await startWorkout(target.dataset.startWorkout);return;}
    if(target.matches('[data-resume-session]')) {if(target.dataset.resumeSession) try{await loadSession(target.dataset.resumeSession,true);}catch(err){showToast(err.message,true);}return;}
    if(target.matches('[data-log-activity]')) {openActivityModal(target.dataset.logActivity,target.dataset.date||state.today);return;}
    if(target.matches('[data-close-modal]')||target.matches('[data-modal-backdrop]')) {closeModal();return;}
    if(target.matches('[data-week-shift]')) {state.selectedWeek=Math.max(1,Math.min(Math.max(12,state.week),state.selectedWeek+Number(target.dataset.weekShift)));renderApp();return;}
    if(target.matches('[data-copy-invite]')) {try{await navigator.clipboard.writeText(state.household.inviteCode);showToast('Invite code copied.');}catch(e){showToast(`Invite code: ${state.household.inviteCode}`);}return;}
    if(target.matches('[data-copy-invite-message]')) {const msg=`Join my Stronger household at ${location.origin}. Choose “Join partner” and enter invite code ${state.household.inviteCode}.`;try{await navigator.clipboard.writeText(msg);showToast('Invite message copied.');}catch(e){showToast(`Invite code: ${state.household.inviteCode}`);}return;}
    if(target.matches('[data-logout]')) {await logout();return;}
    if(target.matches('[data-save-note]')) {
      try { const id=target.dataset.saveNote; await flushWorkoutEntries(); const notes=$('#workout-notes')?.value||''; await api(`/api/sessions/${id}`,{method:'PATCH',body:{notes}}); state.view='home'; await refreshData(); showToast('Notes saved. Your workout is still open.'); } catch(err){showToast(err.message,true);} return;
    }
    if(target.matches('[data-complete-session]')) {
      const id=target.dataset.completeSession;
      try {
        await flushWorkoutEntries();
        const notes=$('#workout-notes')?.value||'';
        if(notes) await api(`/api/sessions/${id}`,{method:'PATCH',body:{notes}});
        await api(`/api/sessions/${id}/complete`,{method:'POST',body:{}});
        state.activeSession=null;state.activeEntries=[];state.serverState.activeSession=null;state.view='home';state.progress=null;
        await refreshData();showToast('Workout saved. Nice work showing up.');
      } catch(err){showToast(err.message,true);}return;
    }
  });

  document.addEventListener('change', async (event) => {
    const target=event.target;
    if(target.matches('#week-select')) {state.selectedWeek=Number(target.value);renderApp();return;}
    if(target.matches('#progress-exercise')) {state.progressExercise=target.value;renderApp();return;}
    if(target.matches('#activity-type')) {updateDistanceVisibility();return;}
    if(target.matches('[data-entry-field]')) {const row=target.closest('[data-entry-row]');if(row) await saveEntry(row);return;}
  });
  document.addEventListener('focusout', async (event) => {
    const target=event.target;
    if(target.matches('[data-entry-field]')) {const row=target.closest('[data-entry-row]');if(row){const status=$('[data-save-state]',row);if(status&&status.textContent==='Not saved') await saveEntry(row);} }
  });
  document.addEventListener('submit', async (event) => {
    const form=event.target.closest('form[data-form]');
    if(!form)return;
    event.preventDefault();
    const formData=new FormData(form);const data=Object.fromEntries(formData.entries());
    const type=form.dataset.form;
    const submit=$('button[type="submit"]',form);if(submit){submit.disabled=true;submit.textContent='Saving…';}
    try {
      if(type==='login') {
        const result=await api('/api/auth/login',{method:'POST',body:data});state.csrf=result.csrfToken;state.authenticated=true;state.view='home';await bootstrap();showToast('Welcome back.');
      } else if(type==='register') {
        data.mode=state.authMode;data.programStartDate=mondayOf(localDate());
        const result=await api('/api/auth/register',{method:'POST',body:data});state.csrf=result.csrfToken;state.authenticated=true;state.view='home';await bootstrap();
        if(result.inviteCode) { showInviteModal(result.inviteCode); }
        showToast('Your Stronger space is ready.');
      } else if(type==='activity') {
        await api('/api/activities',{method:'POST',body:data});state.progress=null;closeModal();await refreshData();showToast('Activity added to your journal.');
      } else if(type==='profile') {
        const result=await api('/api/profile',{method:'PATCH',body:data});state.user=result.user;await refreshData();showToast('Profile updated.');
      }
    } catch(err) {
      if(type==='login'||type==='register'){state.authError=err.message;renderAuth();}
      else showToast(err.message,true);
    } finally { if(submit&&submit.isConnected)submit.disabled=false; }
  });
  function showInviteModal(code) {
    showModal(`<div class="modal-header"><div><p class="eyebrow">Invite your partner</p><h3>Your household is ready</h3></div><button class="icon-btn" data-close-modal>×</button></div><p class="muted" style="font-size:13px">Share this code with your partner. They can create their own account and join your household. Your workout histories remain separate and private.</p><div class="invite-code">${escapeHtml(code)}</div><button class="btn btn-full" data-copy-invite>Copy invite code</button><button class="btn btn-quiet btn-full" style="margin-top:8px" data-close-modal>Continue to Stronger</button>`);
  }

  async function init() {
    try { await bootstrap(); }
    catch(err) { app.innerHTML=`<div class="boot-screen"><div class="brand-mark">s</div><p>${escapeHtml(err.message)}</p><button class="btn" data-reload>Try again</button></div>`; }
  }
  init();
})();
