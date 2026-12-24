// KCS Vote — admin renderer.
import { STR, ERR } from './i18n.js';
import { rulesText } from './rules.js';
import { Bars3D, fmtValue } from './chart3d.js';

const A = {
  lang: localStorage.getItem('kcs-admin-lang') || 'th',
  sb: null, cfg: null, view: 'home',
  topics: [], topicId: localStorage.getItem('kcs-topic') || null, stats: null, depts: [],
  realtime: false, channel: null, pollTimer: null, refreshTimer: null,
  chart: null, display: { open: false, mode: 'idle', nonce: 0 }, qr: null,
  importData: null, editing: null, liveCat: '__all__',
};
const t = (k, ...a) => { const v = STR[A.lang][k] ?? STR.th[k] ?? k; return typeof v === 'function' ? v(...a) : v; };
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const topic = () => A.topics.find((x) => x.id === A.topicId) || null;
const tTitle = (tp) => (tp && ((A.lang === 'en' && tp.title_en) || tp.title)) || '';
const oLabel = (o) => (A.lang === 'en' && o.label_en) || o.label;
// name + position of the person behind an option (from the topic's option list)
const personOf = (tp, optionId) => { const o = tp?.options?.find((x) => x.id === optionId); return { person_name: o?.person_name || null, person_title: o?.person_title || null }; };
const personText = (p) => [p.person_name, p.person_title].filter(Boolean).join(' · ');
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString(A.lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const ICONS = {
  play: '<polygon points="6 4 20 12 6 20"/>', stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
  print: '<path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>', expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  warn: '<path d="M12 3 2 20h20zM12 10v5M12 18h.01"/>', up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  check: '<path d="m5 12 5 5 9-10"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', vote: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', file: '<path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h6M9 17h6"/>',
  qr: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3M21 14v7h-4M14 21h.01"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  home: '<path d="M3 11 12 3l9 8M5 10v10h14V10"/>', more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

// ---------------------------------------------------------------- feedback
function toast(msg, kind = '', action) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = action.fn; el.append(b); }
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'err' || action ? 9000 : 4000);
}
function errText(e) {
  const raw = (e && (e.message || e.error_description || e.msg)) || String(e);
  const code = raw.split(':')[0].replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  return ERR[A.lang][code] ? `${ERR[A.lang][code]}${raw.includes(':') && code !== raw ? ' — ' + raw.split(':').slice(1).join(':') : ''}` : raw;
}
const fail = (e) => { console.error(e); toast(errText(e), 'err'); };

/** Modal dialog. Resolves to true / input string, or null when cancelled. */
function ask({ title, body = '', input = null, ok = t('save'), danger = false, placeholder = '', secret = false, multiline = false, cancel = true }) {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-card ${danger ? 'danger' : ''}" role="dialog" aria-modal="true">
      <h2>${esc(title)}</h2>${body ? `<div class="muted">${body}</div>` : ''}
      ${multiline ? `<textarea id="mIn" rows="10" aria-label="${esc(title)}" placeholder="${esc(placeholder)}">${esc(input)}</textarea>` : input !== null ? `<input id="mIn" type="${secret ? 'password' : 'text'}" ${secret ? 'autocomplete="off"' : ''} value="${esc(input)}" placeholder="${esc(placeholder)}">` : ''}
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" id="mNo" ${cancel ? '' : 'hidden'}>${t('cancel')}</button>
      <button class="btn ${danger ? 'warn' : ''}" id="mOk">${esc(ok)}</button></div></div>`;
    m.hidden = false;
    const done = (v) => { m.hidden = true; m.innerHTML = ''; resolve(v); };
    $('#mNo').onclick = () => done(null);
    $('#mOk').onclick = () => done(input !== null ? $('#mIn').value : true);
    m.onkeydown = (e) => { if (e.key === 'Escape') done(null); if (e.key === 'Enter' && !danger && !['BUTTON', 'TEXTAREA'].includes(e.target.tagName)) $('#mOk').click(); };
    ($('#mIn') || (danger ? $('#mNo') : $('#mOk'))).focus();
  });
}

// ---------------------------------------------------------------- supabase
async function rpc(fn, args = {}) {
  const { data, error } = await A.sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}
async function connect(cfg, password) {
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });
  const { error } = await sb.auth.signInWithPassword({ email: cfg.adminEmail, password });
  if (error) throw new Error(`${t('errLogin')}: ${error.message}`);
  const { data, error: e2 } = await sb.rpc('admin_whoami');
  if (e2) throw new Error(e2.message);
  if (!data.is_admin) { await sb.auth.signOut(); throw new Error(`${t('errNotAdmin')} (user_id ${data.user_id})`); }
  return sb;
}

// ---------------------------------------------------------------- gate
async function showGate() {
  $('#shell').hidden = true;
  const st = await window.kcs.cfg.status();
  const g = $('#gate'); g.hidden = false;
  if (st.configured) {
    g.innerHTML = `<form class="gate-card" id="unlockForm">
      <img src="assets/kcs-logo-transparent.png" alt="KCS"><h1>${t('unlockTitle')}</h1>
      <p class="muted small">${t('unlockHint')}</p>
      <div class="form"><label class="f">${t('appPassword')}<input id="pw" type="password" autocomplete="current-password" required></label>
      <div id="gErr" class="err" role="alert" hidden></div>
      <button class="btn big" id="goBtn">${t('unlock')}</button></div>
      <p class="small muted" style="margin-top:18px">${esc(st.adminEmail)} · ${esc(st.supabaseUrl)}<br>${t('configAt')}: <span class="mono">${esc(st.path)}</span></p>
      <div class="row" style="justify-content:center"><button type="button" class="btn ghost sm" id="langG">${A.lang === 'th' ? 'English' : 'ภาษาไทย'}</button>
      <button type="button" class="linkbtn danger" id="resetCfg">${t('resetConfig')}</button></div></form>`;
    $('#pw').focus();
    $('#langG').onclick = () => { setLang(A.lang === 'th' ? 'en' : 'th'); showGate(); };
    $('#resetCfg').onclick = async () => { if (await ask({ title: t('resetConfig'), body: esc(t('confirmResetCfg')), ok: t('resetConfig'), danger: true })) { await window.kcs.cfg.reset(); showGate(); } };
    $('#unlockForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#goBtn'); btn.disabled = true; btn.textContent = t('connecting');
      try {
        const cfg = await window.kcs.cfg.unlock($('#pw').value);
        A.sb = await connect(cfg, cfg.supabasePassword);
        A.cfg = { ...cfg, supabasePassword: undefined };
        await enterApp();
      } catch (err) {
        const m = String(err.message || err);
        $('#gErr').hidden = false;
        $('#gErr').textContent = m.includes('BAD_PASSWORD') ? t('errBadPassword') : m.includes('LOCKED:') ? t('errLocked', m.split('LOCKED:')[1]) : errText(err);
        btn.disabled = false; btn.textContent = t('unlock'); $('#pw').select();
      }
    };
  } else {
    g.innerHTML = `<form class="gate-card" id="setupForm" novalidate>
      <img src="assets/kcs-logo-transparent.png" alt="KCS"><h1>${t('setupTitle')}</h1>
      <div class="row" style="justify-content:center;margin-top:6px"><span class="small muted">${t('haveFile')}</span><button type="button" class="btn ghost sm" id="impCfg">${ic('upload')}${t('importConfig')}</button></div>
      <div class="gate-steps" aria-hidden="true"><i class="on"></i><i></i><i></i></div>
      <div class="form">
        <div class="gstep grid" data-s="1" style="gap:12px"><p class="gate-step-h">${t('gs1')}</p><div class="hint" style="text-align:center">${t('gs1Hint')}</div>
          <label class="f">${t('supabaseUrl')}<input id="sUrl" type="url" placeholder="https://xxxx.supabase.co"></label>
          <label class="f">${t('anonKey')}<input id="sKey" type="text"></label>
          <label class="f">${t('voterUrl')}<input id="sVoter" type="url" placeholder="https://kcs-vote.pages.dev"><span class="hint">${t('voterUrlHint')}</span></label></div>
        <div class="gstep grid" data-s="2" style="gap:12px" hidden><p class="gate-step-h">${t('gs2')}</p><div class="hint" style="text-align:center">${t('gs2Hint')}</div>
          <label class="f">${t('adminEmail')}<input id="sEmail" type="email"></label>
          <label class="f">${t('adminPassword')}<input id="sPw" type="password"></label></div>
        <div class="gstep grid" data-s="3" style="gap:12px" hidden><p class="gate-step-h">${t('gs3')}</p><div class="hint" style="text-align:center">${t('gs3Hint')}</div>
          <label class="f">${t('newAppPassword')}<input id="aPw" type="password" minlength="8"></label>
          <label class="f">${t('confirmPassword')}<input id="aPw2" type="password" minlength="8"></label></div>
        <div id="gErr" class="err" role="alert" hidden></div>
        <div class="row"><button type="button" class="btn ghost" id="gBack" hidden>${t('back')}</button><span class="spacer"></span><button class="btn big" id="goBtn">${t('next')}</button></div>
        <div class="row" style="justify-content:center"><button type="button" class="btn ghost sm" id="langG">${A.lang === 'th' ? 'English' : 'ภาษาไทย'}</button></div>
      </div></form>`;
    $('#langG').onclick = () => { setLang(A.lang === 'th' ? 'en' : 'th'); showGate(); };
    $('#impCfg').onclick = async () => { try { if (await window.kcs.cfg.importFile()) showGate(); } catch (e) { fail(e); } };
    let gs = 1;
    const goStep = (n) => {
      gs = n; $('#gErr').hidden = true;
      $$('.gstep').forEach((p) => { p.hidden = Number(p.dataset.s) !== n; });
      $$('.gate-steps i').forEach((d, i) => d.classList.toggle('on', i < n));
      $('#gBack').hidden = n === 1; $('#goBtn').textContent = n === 3 ? t('testAndSave') : t('next');
      $(`.gstep[data-s="${n}"] input`).focus();
    };
    $('#gBack').onclick = () => goStep(gs - 1);
    $('#sUrl').focus();
    $('#setupForm').onsubmit = async (e) => {
      e.preventDefault();
      const errEl = $('#gErr'); errEl.hidden = true;
      const stop = (k) => { errEl.hidden = false; errEl.textContent = t(k); };
      const vu = $('#sVoter').value.trim();
      if (gs === 1) { if (!/^https:\/\/\S+$/.test($('#sUrl').value.trim()) || !$('#sKey').value.trim() || (vu && !/^https?:\/\/\S+$/.test(vu))) return stop('errUrl'); return goStep(2); }
      if (gs === 2) { if (!/^\S+@\S+$/.test($('#sEmail').value.trim()) || !$('#sPw').value) return stop('errEmail'); return goStep(3); }
      const input = { supabaseUrl: $('#sUrl').value.trim().replace(/\/+$/, ''), anonKey: $('#sKey').value.trim(), adminEmail: $('#sEmail').value.trim(),
        supabasePassword: $('#sPw').value, voterUrl: $('#sVoter').value.trim(), appPassword: $('#aPw').value };
      if (input.appPassword !== $('#aPw2').value) { errEl.hidden = false; errEl.textContent = t('errMismatch'); return; }
      if (input.appPassword.length < 8) { errEl.hidden = false; errEl.textContent = t('errWeak'); return; }
      const btn = $('#goBtn'); btn.disabled = true; btn.textContent = t('connecting');
      try {
        A.sb = await connect(input, input.supabasePassword);
        await window.kcs.cfg.setup(input);
        A.cfg = { ...input, supabasePassword: undefined, appPassword: undefined };
        await enterApp();
      } catch (err) { errEl.hidden = false; errEl.textContent = errText(err); btn.disabled = false; btn.textContent = t('testAndSave'); }
    };
  }
}

async function enterApp() {
  $('#gate').hidden = true; $('#gate').innerHTML = '';
  $('#shell').hidden = false;
  applyStaticText();
  await loadTopics();
  subscribeRealtime();
  startPolling();
  keepAliveStart();
  A.display.open = await window.kcs.display.isOpen();
  show(A.view);
}

async function lockApp() {
  stopPolling();
  clearInterval(A.kaTimer); A.kaTimer = null;
  if (A.channel) { await A.sb.removeChannel(A.channel); A.channel = null; }
  if (A.chart) { A.chart.dispose(); A.chart = null; }
  try { await A.sb.auth.signOut(); } catch { /* offline */ }
  A.sb = null; A.cfg = null;
  showGate();
}

function setLang(l) {
  A.lang = l; localStorage.setItem('kcs-admin-lang', l);
  document.documentElement.lang = l;
}
function applyStaticText() {
  $$('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  $('#langBtn').textContent = A.lang === 'th' ? 'EN' : 'ไทย';
  const groups = [[null, [['home', 'home', 'navHome']]],
    ['grpPrepare', [['employees', 'users', 'navEmployees'], ['topics', 'vote', 'navTopics'], ['qr', 'qr', 'navQr']]],
    ['grpEvent', [['live', 'chart', 'navLive']]],
    ['grpMore', [['rules', 'file', 'navRules'], ['voters', 'users', 'navVoters'], ['undo', 'undo', 'navUndo'], ['audit', 'list', 'navAudit'], ['settings', 'gear', 'navSettings']]]];
  $('#nav').innerHTML = groups.map(([g, items]) => (g ? `<div class="grp">${t(g)}</div>` : '') + items.map(([id, ico, k], i) =>
    `<button data-view="${id}" class="${A.view === id ? 'on' : ''}"><span class="ico">${ic(ico)}</span>${t(k)}${g === 'grpPrepare' ? `<span class="nn">${i + 1}</span>` : ''}</button>`).join('')).join('');
  $$('#nav button').forEach((b) => { b.onclick = () => show(b.dataset.view); });
}

// ---------------------------------------------------------------- data + realtime
async function loadTopics() {
  A.topics = await rpc('admin_list_topics');
  if (!topic()) A.topicId = (A.topics.find((x) => x.status === 'open') || A.topics[0] || {}).id || null;
  if (A.topicId) localStorage.setItem('kcs-topic', A.topicId);
}
async function refreshStats() {
  const id = A.topicId; const seq = (A.statsSeq = (A.statsSeq || 0) + 1);
  if (!A.sb || !id) { A.stats = null; return; }
  try {
    const s = await rpc('admin_live_stats', { p_topic: id });
    // drop answers that are stale (topic switched, or a newer refresh was started meanwhile)
    if (id !== A.topicId || seq !== A.statsSeq) return;
    A.stats = s;
    const i = A.topics.findIndex((x) => x.id === id);
    if (i >= 0) A.topics[i] = { ...A.topics[i], ...A.stats.topic, votes: A.stats.voted, accepting: A.stats.accepting };
    if (A.view === 'live') updateLive();
    pushDisplay();
  } catch (e) { console.warn('stats', e); }
}
const scheduleRefresh = () => { clearTimeout(A.refreshTimer); A.refreshTimer = setTimeout(refreshStats, 150); };
function subscribeRealtime() {
  A.channel = A.sb.channel('kcs-admin-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'topic_counters' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'topics' }, async () => { await loadTopics(); scheduleRefresh(); })
    .subscribe((status) => { A.realtime = status === 'SUBSCRIBED'; const el = $('#rt'); if (el) setRt(el); });
}
const setRt = (el) => { el.className = `pill-dot ${A.realtime ? 'on' : ''}`; el.textContent = A.realtime ? t('realtimeOn') : t('realtimePoll'); };
function startPolling() {
  stopPolling();
  let n = 0;
  // Fallback polling every 2 s; with realtime connected only a safety refresh every 10 s.
  A.pollTimer = setInterval(() => { n++; if (!A.realtime || n % 5 === 0) refreshStats(); }, 2000);
  refreshStats();
}
function stopPolling() { clearInterval(A.pollTimer); A.pollTimer = null; }

// ---------------------------------------------------------------- keep-alive (anti-pause)
// Every app start and every 6 h while open: a real DB read+write via keep_alive().
const KA_STALE_MS = 3 * 24 * 3600e3;
const kaAge = (s) => (s && s.last_ping ? Date.now() - new Date(s.last_ping).getTime() : Infinity);
async function keepAlivePing() {
  try { await rpc('keep_alive', { source: 'desktop' }); } catch (e) { console.warn('keep_alive', e); }
}
async function keepAliveStart() {
  // read the status BEFORE pinging, so a silent Worker/GitHub job is still noticed
  try { A.kaBefore = await rpc('get_keep_alive_status'); } catch (e) { A.kaBefore = null; console.warn(e); }
  await keepAlivePing();
  clearInterval(A.kaTimer);
  A.kaTimer = setInterval(keepAlivePing, 6 * 3600e3);
  if (A.kaBefore && kaAge(A.kaBefore) > KA_STALE_MS) toast(t('kaStaleBefore', fmtDate(A.kaBefore.last_ping) || t('kaNever')), 'err');
}

// ---------------------------------------------------------------- display relay
async function pushDisplay() {
  const tp = topic();
  const s = A.stats;
  const revealed = tp && tp.status === 'revealed';
  let mode = A.display.mode;
  if (!revealed && ['reveal', 'ranking'].includes(mode)) mode = tp && tp.status === 'open' ? 'voting' : 'idle';
  if (A.cfg?.voterUrl && !A.qr) { try { A.qr = await window.kcs.qr.dataUrl(A.cfg.voterUrl); } catch { /* ignore */ } }
  const state = {
    lang: A.lang, mode, nonce: A.display.nonce,
    topic: tp && { id: tp.id, title: tp.title, title_en: tp.title_en, description: tp.description, description_en: tp.description_en, status: tp.status,
      ballot_type: tp.ballot_type, ballot_config: tp.ballot_config, scoring_mode: tp.scoring_mode,
      block_self_group: tp.block_self_group, voter_mode: tp.voter_mode, preset: tp.preset,
      min_turnout_pct: tp.min_turnout_pct, exclude_low_turnout: tp.exclude_low_turnout, allow_undo: tp.allow_undo, trace_votes: tp.trace_votes },
    voted: s ? s.voted : 0, eligible: s && tp && tp.voter_mode !== 'open' ? s.eligible : null,
    voterUrl: A.cfg?.voterUrl || '', qr: A.qr,
    categories: s?.categories || [],
    // results leave this window ONLY after the topic is revealed
    results: revealed && s ? s.scores.map((x) => ({ id: x.option_id, label: x.label, label_en: x.label_en,
      number: x.number, subtitle: x.subtitle, subtitle_en: x.subtitle_en, image_url: x.image_url,
      category: x.category, group_name: x.group_name, ...personOf(tp, x.option_id),
      score: x.score, pct: x.pct, avg: x.avg, raw: x.raw_votes, raw_votes: x.raw_votes, raw_points: x.raw_points,
      rank: x.rank, tie: x.is_tie && Number(x.score) > 0, position: x.position })) : null,
    weighted: tp ? tp.scoring_mode === 'group_weighted' : false,
  };
  window.kcs.display.send(state);
}
async function setDisplayMode(mode) {
  if (!A.display.open) { await window.kcs.display.open(); A.display.open = true; }
  A.display.mode = mode;
  if (mode === 'reveal') A.display.nonce++;
  pushDisplay();
  if (A.view === 'live') updateLive();
}
window.kcs.display.onClosed(() => { A.display.open = false; if (A.view === 'live') updateLive(); });

// ---------------------------------------------------------------- views
function show(view) {
  A.view = view;
  if (A.chart && view !== 'live') { A.chart.dispose(); A.chart = null; }
  $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  const v = $('#view');
  v.scrollTop = 0;
  ({ home: viewHome, live: viewLive, topics: viewTopics, employees: viewEmployees, undo: viewUndo, voters: viewVoters, rules: viewRules, qr: viewQr, audit: viewAudit, settings: viewSettings })[view]();
}

function selectTopic(id) { A.topicId = id; localStorage.setItem('kcs-topic', id); A.stats = null; }
// a new topic becomes the event's topic, unless another topic is live right now
const adoptTopic = (id) => { if (topic()?.status !== 'open') selectTopic(id); };
function topicSelect(id = 'topicSel', filter = () => true) {
  const list = A.topics.filter(filter);
  return `<select id="${id}" style="min-width:320px;max-width:520px">${list.map((x) => `<option value="${x.id}" ${x.id === A.topicId ? 'selected' : ''}>${esc(tTitle(x))} · ${t('st_' + x.status)}</option>`).join('')}</select>`;
}
function bindTopicSelect(cb) {
  const sel = $('#topicSel');
  if (sel) sel.onchange = async () => { selectTopic(sel.value); await refreshStats(); cb && cb(); };
}

const pageHead = (title, lead, extra = '') => `<div class="head"><div><h1>${t(title)}</h1><p class="lead">${t(lead)}</p></div><span class="spacer"></span>${extra}</div>`;
const emptyTopics = () => `<div class="card empty"><h2>${t('emptyTopicsTitle')}</h2><p>${t('emptyTopicsDesc')}</p><button class="btn" id="goTopics">${t('goCreateTopic')}</button></div>`;
const bindEmptyTopics = () => { const b = $('#goTopics'); if (b) b.onclick = () => { A.editing = null; show('topics'); }; };

// ---- Home (checklist)
async function viewHome() {
  const v = $('#view');
  v.innerHTML = `${pageHead('homeTitle', 'homeLead')}<div class="steps-list" id="hSteps"></div>`;
  let heads = 0;
  try { heads = (await rpc('admin_departments')).reduce((a, d) => a + d.headcount, 0); } catch (e) { fail(e); }
  if (A.view !== 'home' || !$('#hSteps')) return;
  const allOpen = A.topics.length > 0 && A.topics.every((x) => x.voter_mode === 'open');
  const ready = A.topics.filter((x) => (x.options || []).length >= 2 || x.ballot_type === 'yes_no').length;
  const steps = [
    { id: 'employees', done: heads > 0 || allOpen, title: t('hsEmpTitle'), desc: t('hsEmpDesc'), ok: heads > 0 ? t('hsEmpDone', heads) : t('hsEmpSkip'), btn: t('hsEmpBtn') },
    { id: 'topics', done: ready > 0, title: t('hsTopTitle'), desc: t('hsTopDesc'), ok: t('hsTopDone', ready), btn: t('hsTopBtn') },
    { id: 'qr', done: !!A.cfg.voterUrl, title: t('hsQrTitle'), desc: t('hsQrDesc'), ok: t('hsQrDone'), btn: t('hsQrBtn') },
    { id: 'live', done: A.topics.some((x) => x.status !== 'draft'), title: t('hsLiveTitle'), desc: t('hsLiveDesc'), ok: t('hsLiveDone'), btn: t('hsLiveBtn') },
  ];
  const next = steps.findIndex((s) => !s.done);
  $('#hSteps').innerHTML = steps.map((s, i) => `<div class="step-card ${s.done ? 'done' : i === next ? 'next' : ''}">
    <span class="step-no">${s.done ? ic('check') : i + 1}</span>
    <div><b>${s.title}</b><p>${s.desc}</p>${s.done ? `<span class="ok-text">${s.ok}</span>` : ''}</div>
    <button class="btn ${i === next ? '' : 'ghost'}" data-go="${s.id}">${s.btn}</button></div>`).join('');
  $$('#hSteps [data-go]').forEach((b) => { b.onclick = () => show(b.dataset.go); });
}

// ---- Live & control
function viewLive() {
  const v = $('#view');
  if (!A.topics.length) { v.innerHTML = `${pageHead('navLive', 'leadLive')}${emptyTopics()}`; bindEmptyTopics(); return; }
  v.innerHTML = `
  <div class="live-top"><div class="head"><div><h1>${t('navLive')}</h1><p class="lead">${t('leadLive')}</p></div>${topicSelect()}<span id="stBadge"></span><span id="rt"></span><span class="spacer"></span></div>
  <div class="card"><ol class="stepper" id="stepper"></ol>
    <div class="main-act"><div id="mainBtn"></div><div><div class="why" id="nextMsg"></div><div class="small muted" id="window"></div></div></div>
    <div class="row" style="margin-top:12px"><span class="spacer"></span><div class="more-menu"><button class="btn ghost sm" id="moreBtn" type="button" aria-haspopup="true" aria-expanded="false">${ic('more')}${t('moreActions')}</button>
      <div id="moreList" hidden>
        <button class="btn" data-a="open" type="button">${ic('play')}${t('openVoting')}</button>
        <button class="btn" data-a="hide" type="button">${t('hideResults')}</button>
        <button class="btn" data-a="xlsx" type="button">${ic('download')}${t('exportXlsx')}</button>
        <button class="btn" data-a="pdf" type="button">${ic('download')}${t('exportPdf')}</button>
        <button class="btn danger-i" data-a="reset" type="button">${ic('reset')}${t('resetTopic')}</button>
      </div></div></div></div></div>
  <div class="kpis">
    <div class="card kpi"><h3>${t('voted')}</h3><div class="big" id="kVoted">0</div><div class="bar"><i id="kBar" style="width:0"></i></div></div>
    <div class="card kpi"><h3>${t('turnout')}</h3><div class="big" id="kPct">0%</div><div class="small muted" id="kTurnoutHint"></div></div>
  </div>
  <div class="card display-ctl" style="margin-bottom:16px"><div class="row"><div><h2 style="margin:0">${t('display')}</h2><div class="small muted">${t('projectorLead')}</div></div><span class="small muted" id="dispHint"></span><span class="spacer"></span><span class="row" id="dispBtns"></span></div><div class="modes" id="modes"></div></div>
  <div class="grid g-live">
    <div class="card"><h2 id="chartTitle"></h2><div class="row small" id="liveCats" style="gap:6px;flex-wrap:wrap;margin-bottom:8px"></div><div class="chart" id="chart"><div class="chart-empty" id="chartEmpty">—</div></div></div>
    <div class="card"><div class="row"><h2 style="margin:0">${t('ranking')}</h2><span class="small muted" id="tieHint"></span></div>
      <div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>${t('rank')}</th><th>${t('option')}</th><th class="num">${t('score')}</th><th class="num" id="pctHead">${t('pct')}</th><th class="num" id="rawHead">${t('rawPoints')}</th><th class="num" id="votesHead">${t('rawVotes')}</th><th class="num" id="avgHead">${t('avgStars')}</th><th></th></tr></thead><tbody id="rankBody"></tbody></table></div></div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>${t('turnout')}</h2><div class="tablewrap"><table><thead><tr><th>${t('group')}</th><th class="num">${t('headcount')}</th><th class="num">${t('votedCol')}</th><th class="num">%</th><th></th><th></th></tr></thead><tbody id="toBody"></tbody></table></div></div>
    <details class="fold rules" id="rulesCard"></details>
  </div>`;
  const moreBtn = $('#moreBtn'); const moreList = $('#moreList');
  const closeMore = () => { moreList.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); };
  moreBtn.onclick = (e) => { e.stopPropagation(); moreList.hidden = !moreList.hidden; moreBtn.setAttribute('aria-expanded', String(!moreList.hidden)); };
  moreList.onclick = (e) => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { closeMore(); control(b.dataset.a); } };
  $('#view').onclick = (e) => { if (A.view === 'live' && !e.target.closest('.more-menu')) closeMore(); };
  setRt($('#rt'));
  bindTopicSelect(() => { if (A.chart) { A.chart.dispose(); A.chart = null; } viewLive(); });
  A.chart = new Bars3D($('#chart'), { theme: 'light' });
  updateLive();
}

const put = (el, html) => { if (el._h === html) return false; el._h = html; el.innerHTML = html; return true; };
function updateLive() {
  const tp = topic(); const s = A.stats;
  if (!tp || !$('#mainBtn')) return;
  const st = tp.status;
  const opt = $(`#topicSel option[value="${tp.id}"]`);
  if (opt) opt.textContent = `${tTitle(tp)} · ${t('st_' + st)}`;
  put($('#stBadge'), `<span class="badge ${st}">${t('st_' + st)}</span>${st === 'open' && s && !s.accepting ? ` <span class="badge warn">${t('notAccepting')}</span>` : ''}`);
  $('#window').textContent = [tp.open_at && `${t('scheduledAt')}: ${fmtDate(tp.open_at)}`, tp.close_at && `${t('endsAt')}: ${fmtDate(tp.close_at)}`].filter(Boolean).join(' · ');
  const step = { draft: 0, open: 1, closed: 2, revealed: 3 }[st] ?? 0;
  put($('#stepper'), ['stepDraft', 'stepOpen', 'stepClosed', 'stepRevealed'].map((k, i) => `<li data-n="${i + 1}" class="${i < step ? 'done' : i === step ? 'now' : ''}">${t(k)}</li>`).join(''));
  const main = { draft: ['open', 'ok', 'play', 'openVoting'], open: ['close', 'warn', 'stop', 'closeVoting'], closed: ['reveal', 'gold', 'trophy', 'reveal'] }[st];
  if (put($('#mainBtn'), main ? `<button class="btn big ${main[1]}" data-a="${main[0]}">${ic(main[2])}${t(main[3])}</button>` : `<span class="badge revealed">${ic('check')}${t('st_revealed')}</span>`)) {
    $$('#mainBtn [data-a]').forEach((b) => { b.onclick = () => control(b.dataset.a); });
  }
  $('#nextMsg').textContent = t({ draft: 'nextDraft', open: 'nextOpen', closed: 'nextClosed', revealed: 'nextRevealed' }[st] || 'nextDraft');
  const mi = (a) => $(`#moreList [data-a="${a}"]`);
  mi('open').hidden = st !== 'closed'; mi('hide').hidden = st !== 'revealed';
  mi('xlsx').disabled = !s; mi('pdf').disabled = !s; mi('reset').disabled = st === 'open';
  mi('xlsx').title = s ? '' : t('whyNoData'); mi('pdf').title = s ? '' : t('whyNoData'); mi('reset').title = st === 'open' ? t('whyReset') : '';

  if (put($('#dispBtns'), A.display.open
    ? `<button class="btn ghost sm" id="dFs">${ic('expand')}${t('fullscreen')}</button><button class="btn danger sm" id="dClose">${t('closeDisplay')}</button>`
    : `<button class="btn" id="dOpen">${ic('monitor')}${t('openDisplay')}</button>`)) {
  if ($('#dOpen')) $('#dOpen').onclick = async () => { await window.kcs.display.open(); A.display.open = true; if (A.display.mode === 'idle' && topic()?.status === 'open') A.display.mode = 'voting'; pushDisplay(); updateLive(); };
  if ($('#dFs')) $('#dFs').onclick = () => window.kcs.display.fullscreen();
  if ($('#dClose')) $('#dClose').onclick = async () => { await window.kcs.display.close(); A.display.open = false; updateLive(); };
  }
  const modes = ['idle', 'voting', 'reveal', 'ranking', 'rules'];
  if (put($('#modes'), modes.map((m) => `<button class="btn ghost ${A.display.mode === m ? 'active' : ''}" data-m="${m}" ${['reveal', 'ranking'].includes(m) && st !== 'revealed' ? 'disabled' : ''}><b>${t('dm_' + m)}</b><span class="mode-desc">${t('dmd_' + m)}</span></button>`).join(''))) $$('#modes button').forEach((b) => { b.onclick = () => setDisplayMode(b.dataset.m); });
  $('#dispHint').textContent = st !== 'revealed' ? t('revealOnlyAfter') : '';

  if (!s) return;
  const openPoll = tp.voter_mode === 'open';
  $('#kVoted').innerHTML = openPoll ? `${s.voted}` : `${s.voted} <small>/ ${s.eligible}</small>`;
  const pct = !openPoll && s.eligible ? (s.voted / s.eligible) * 100 : 0;
  $('#kBar').style.width = `${pct.toFixed(1)}%`;
  $('#kPct').textContent = openPoll ? '—' : `${pct.toFixed(1)}%`;
  $('#kTurnoutHint').textContent = openPoll ? t('openNoTurnout') : '';

  const catKey = (c) => (c == null || c === '' ? '__default__' : c);
  const catLabel = (c) => c || t('general');
  const weighted = tp.scoring_mode === 'group_weighted';
  const type = tp.ballot_type || 'single';
  const cats = s.categories && s.categories.length ? s.categories : [{ name: null }];
  if (!cats.some((c) => catKey(c.name) === A.liveCat)) A.liveCat = catKey(cats[0].name);
  const curCat = cats.find((c) => catKey(c.name) === A.liveCat) || cats[0];
  const curScores = s.scores.filter((x) => catKey(x.category) === catKey(curCat.name));
  if (put($('#liveCats'), cats.length > 1 ? cats.map((c) => `<button class="btn ghost sm ${catKey(c.name) === catKey(curCat.name) ? 'active' : ''}" data-cat="${esc(catKey(c.name))}">${esc(catLabel(c.name))}</button>`).join('') : '')) {
    $$('#liveCats [data-cat]').forEach((b) => { b.onclick = () => { A.liveCat = b.dataset.cat; updateLive(); }; });
  }
  $('#chartTitle').textContent = `${weighted ? t('liveChart') : t('liveChartRaw')}${cats.length > 1 || curCat.name ? ` · ${catLabel(curCat.name)}` : ''}`;
  const items = curScores.map((x) => {
    const grp = x.group_name ? ` · ${t('groupVoted')} ${x.group_voted}/${x.group_headcount}` : '';
    return { id: x.option_id, label: x.number ? `${x.number}. ${oLabel(x)}` : oLabel(x), value: Number(x.score),
      tie: x.is_tie && Number(x.score) > 0,
      sub: `${x.pct == null ? '—' : Number(x.pct).toFixed(1) + '%'}${weighted ? grp : ''}` };
  });
  $('#chartEmpty').hidden = items.length > 0;
  if (A.chart) A.chart.setData(items);

  $('#pctHead').textContent = t('pct');
  $('#rawHead').textContent = t('rawPoints');
  $('#votesHead').textContent = t('rawVotes');
  $('#avgHead').textContent = type === 'stars' ? t('avgStars') : t('avg');
  const anyTie = curScores.some((x) => x.is_tie && Number(x.score) > 0);
  $('#tieHint').textContent = anyTie ? `⚠ ${t('tieHint')}` : '';
  const isTie = (x) => x.is_tie && Number(x.score) > 0;
  const localIndex = (x) => curScores.indexOf(x);
  if (put($('#rankBody'), curScores.map((x, i) => {
    const gi = s.scores.indexOf(x);
    const grp = x.group_name ? `<div class="small muted">${ic('users')} ${esc(x.group_name)} · ${t('groupVoted')} ${x.group_voted}/${x.group_headcount}</div>` : '';
    const rawVal = ['ranked', 'stars'].includes(type) ? x.raw_points : x.raw_votes;
    const avgVal = type === 'stars' && x.avg != null ? Number(x.avg).toFixed(2) : '—';
    return `<tr class="${isTie(x) ? 'tie' : ''} ${i === 0 ? 'first' : ''}">
    <td><span class="rankno r${x.rank}">${x.rank}</span></td><td>${x.number ? `<span class="mono muted">${esc(x.number)}</span> ` : ''}${esc(oLabel(x))}${isTie(x) ? ` <span class="badge warn">${t('tie')}</span>` : ''}${x.subtitle ? `<div class="small muted">${esc((A.lang === 'en' && x.subtitle_en) || x.subtitle)}</div>` : ''}${grp}${personText(personOf(tp, x.option_id)) ? `<div class="small muted">${ic('user')} ${esc(personText(personOf(tp, x.option_id)))}</div>` : ''}</td>
    <td class="num">${weighted ? Number(x.score).toFixed(4) : x.score}</td><td class="num">${x.pct == null ? '—' : Number(x.pct).toFixed(2) + '%'}</td><td class="num">${rawVal}</td><td class="num">${x.raw_votes}</td><td class="num">${avgVal}</td>
    <td>${isTie(x) ? `<button class="btn ghost icon" data-mv="-1" data-i="${gi}" ${localIndex(x) === 0 ? 'disabled' : ''} aria-label="up">${ic('up')}</button><button class="btn ghost icon" data-mv="1" data-i="${gi}" ${localIndex(x) === curScores.length - 1 ? 'disabled' : ''} aria-label="down">${ic('down')}</button>` : ''}</td></tr>`;
  }).join(''))) $$('#rankBody [data-mv]').forEach((b) => { b.onclick = () => moveTie(Number(b.dataset.i), Number(b.dataset.mv)); });

  const turnoutRows = s.turnout.length ? s.turnout.map((d) => `<tr class="${d.low_turnout ? 'low' : ''}">
    <td>${esc(d.group_name)}</td><td class="num">${d.headcount}</td><td class="num">${d.voted}</td><td class="num">${d.turnout_pct ?? '—'}</td>
    <td>${d.low_turnout ? `<span class="badge warn">${ic('warn')}${t('lowTurnout')}</span>` : ''}</td>
    <td>${d.low_turnout && weighted && tp.exclude_low_turnout
      ? (st === 'open'
          ? `<span class="small muted" title="${t('whyToggleLocked')}">${d.excluded ? t('excluded') : t('included')}</span>`
          : `<button class="btn ${d.excluded ? 'ghost' : 'danger'} sm" data-group="${esc(d.group_name)}">${d.excluded ? t('include') : t('exclude')}</button> <span class="small muted">${d.excluded ? t('excluded') : t('included')}</span>`)
      : ''}</td></tr>`).join('')
    : `<tr><td colspan="6" class="muted">${openPoll ? t('openNoTurnout') : '—'}</td></tr>`;
  if (put($('#toBody'), turnoutRows)) $$('#toBody button[data-group]').forEach((b) => { b.onclick = () => toggleInclude(b.dataset.group); });

  const r = rulesText(tp, A.lang);
  put($('#rulesCard'), `<summary>${esc(r.title)}</summary><div class="fold-body"><ol>${r.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ol></div>`);
}

async function moveTie(gi, dir) {
  const scores = A.stats.scores;
  const order = scores.map((x) => x.option_id);
  const cat = scores[gi].category;
  const same = order.map((_, idx) => idx).filter((idx) => scores[idx].category === cat);
  const pos = same.indexOf(gi);
  const other = same[pos + dir];
  if (pos < 0 || other == null) return;
  [order[gi], order[other]] = [order[other], order[gi]];
  try { await rpc('admin_set_tiebreak', { p_topic: A.topicId, p_order: order }); await refreshStats(); } catch (e) { fail(e); }
}
async function toggleInclude(group) {
  const tp = topic();
  const set = new Set(tp.low_turnout_included || []);
  set.has(group) ? set.delete(group) : set.add(group);
  try { await rpc('admin_set_low_turnout_included', { p_topic: A.topicId, p_departments: [...set] }); await loadTopics(); await refreshStats(); } catch (e) { fail(e); }
}

async function control(action) {
  const tp = topic(); if (!tp) return;
  try {
    if (action === 'open') {
      if (!await ask({ title: t('openVoting'), body: esc(t('confirmOpen')) + `<br><b>${esc(tTitle(tp))}</b>`, ok: t('openVoting') })) return;
      await rpc('admin_set_status', { p_topic: tp.id, p_status: 'open' });
      if (A.display.open) A.display.mode = 'voting';
    } else if (action === 'close') {
      if (!await ask({ title: t('closeVoting'), body: esc(t('confirmClose')), ok: t('closeVoting'), danger: true })) return;
      await rpc('admin_set_status', { p_topic: tp.id, p_status: 'closed' });
    } else if (action === 'reveal') {
      if (!await ask({ title: t('reveal'), body: esc(t('confirmReveal')), ok: t('reveal') })) return;
      await rpc('admin_set_status', { p_topic: tp.id, p_status: 'revealed' });
      await loadTopics(); await refreshStats();
      await setDisplayMode('reveal');
    } else if (action === 'hide') {
      await rpc('admin_set_status', { p_topic: tp.id, p_status: 'closed' });
      A.display.mode = 'idle';
    } else if (action === 'reset') {
      if (!await ask({ title: t('resetTopic'), body: esc(t('confirmReset1')), ok: t('resetTopic'), danger: true })) return;
      const typed = await ask({ title: t('resetTopic'), body: esc(t('confirmReset2')), input: '', placeholder: 'RESET', ok: t('resetTopic'), danger: true });
      if (typed === null) return;
      if (typed.trim() !== 'RESET') { toast('RESET ≠ ' + typed, 'err'); return; }
      await rpc('admin_reset_topic', { p_topic: tp.id, p_confirm: 'RESET' });
      A.display.mode = 'idle';
    } else if (action === 'xlsx' || action === 'pdf') {
      const data = exportData();
      const file = action === 'xlsx' ? await window.kcs.exportXlsx(data) : await window.kcs.exportPdf(data);
      if (file) toast(`${t('exported')}: ${file}`, 'ok', { label: t('showInFolder'), fn: () => window.kcs.showFile(file) });
      return;
    }
    await loadTopics(); await refreshStats(); updateLive();
  } catch (e) { fail(e); }
}

function exportData() {
  const tp = topic(); const s = A.stats;
  const r = rulesText(tp, A.lang);
  const weighted = tp.scoring_mode === 'group_weighted';
  const type = tp.ballot_type || 'single';
  const cats = s.categories && s.categories.length ? s.categories : [{ name: null }];
  const catLabel = (c) => c || t('general');
  const L = A.lang === 'th'
    ? { ranking: 'อันดับ', turnout: 'อัตรามาโหวต', rules: 'กติกา', exported: 'ส่งออกเมื่อ', voted: 'โหวตแล้ว', method: 'วิธีคิดคะแนน', tie: 'เสมอ',
      rankCols: ['อันดับ', 'หมายเลข', 'ตัวเลือก', 'คำบรรยาย', 'กลุ่ม', 'คะแนน', '%', 'คะแนนดิบ', 'เสียง', 'เฉลี่ย', 'เสมอ'],
      turnoutCols: ['กลุ่ม', 'พนักงาน', 'มาโหวต', 'อัตรา', 'มาโหวตน้อย', 'ไม่นับ'],
      weightedName: 'ถ่วงน้ำหนักตามกลุ่ม', rawName: '1 คน 1 เสียง', params: 'พารามิเตอร์',
      voteType: 'ประเภทบัตร', methodL: 'วิธีคิดคะแนน', blockSelf: 'ห้ามเลือกกลุ่มตัวเอง', minT: 'อัตรามาโหวตขั้นต่ำ', excl: 'ไม่นับกลุ่มที่มาโหวตน้อย',
      yes: 'ใช่', no: 'ไม่', status: 'สถานะ', page: 'รายงานผลการโหวต' }
    : { ranking: 'Ranking', turnout: 'Turnout', rules: 'Rules', exported: 'Exported', voted: 'Voted', method: 'Method', tie: 'Tie',
      rankCols: ['Rank', 'No.', 'Option', 'Subtitle', 'Group', 'Score', '%', 'Raw points', 'Votes', 'Average', 'Tie'],
      turnoutCols: ['Group', 'Staff', 'Voted', 'Rate', 'Low turnout', 'Excluded'],
      weightedName: 'Group-weighted', rawName: 'One person one vote', params: 'Parameters',
      voteType: 'Ballot type', methodL: 'Scoring method', blockSelf: 'Block own group', minT: 'Minimum turnout', excl: 'Exclude low turnout',
      yes: 'Yes', no: 'No', status: 'Status', page: 'Voting results report' };
  const mapScore = (x) => ({
    rank: x.rank, number: x.number || '', label: oLabel(x), subtitle: (A.lang === 'en' && x.subtitle_en) || x.subtitle || '',
    person: personText(personOf(tp, x.option_id)), group_name: x.group_name || '', image_url: x.image_url || '',
    category: x.category || '', score: x.score, pct: x.pct, raw_votes: x.raw_votes, raw_points: x.raw_points,
    avg: type === 'stars' ? x.avg : null, is_tie: x.is_tie && Number(x.score) > 0,
  });
  const categories = cats.map((c) => ({
    name: c.name || '', label: catLabel(c.name),
    scores: s.scores.filter((x) => (x.category || '') === (c.name || '')).map(mapScore),
  }));
  const params = [[L.voteType, type], [L.methodL, weighted ? L.weightedName : L.rawName],
    [L.blockSelf, tp.block_self_group ? L.yes : L.no]];
  if (weighted) params.push([L.minT, `${Number(tp.min_turnout_pct)}%`], [L.excl, tp.exclude_low_turnout ? L.yes : L.no]);
  return {
    lang: A.lang, title: tTitle(tp), description: (A.lang === 'en' && tp.description_en) || tp.description || '',
    status: t('st_' + tp.status), exportedAt: new Date().toLocaleString(A.lang === 'th' ? 'th-TH' : 'en-GB'),
    voted: s.voted, eligible: tp.voter_mode === 'open' ? null : s.eligible, weighted, ballotType: type,
    method: weighted ? L.weightedName : L.rawName, categories,
    scores: s.scores.map(mapScore),
    turnout: s.turnout.map((x) => ({ ...x, group_name: x.group_name || x.department || '' })),
    rulesTitle: r.title, rules: r.lines, rulesLines: [r.title, ...r.lines.map((l, i) => `${i + 1}. ${l}`)], labels: L,
  };
}

// ---- Topics
async function viewTopics() {
  const v = $('#view');
  try { A.depts = await rpc('admin_departments'); } catch (e) { fail(e); }
  v.innerHTML = `${pageHead('navTopics', 'leadTopics', `<button class="btn" id="newT">＋ ${t('newTopic')}</button>`)}
    <div class="grid g-topics"><div class="grid" id="tList"></div><div id="tEdit"></div></div>`;
  $('#newT').onclick = () => editTopic(null);
  drawTopicList();
  editTopic(A.editing && A.topics.find((x) => x.id === A.editing) ? A.editing : (A.topicId || null));
}
function drawTopicList() {
  $('#tList').innerHTML = A.topics.map((x) => `<div class="topic-item ${x.id === A.editing ? 'on' : ''}" data-id="${x.id}">
    <b>${esc(tTitle(x))}</b><div class="row small"><span class="badge ${x.status}">${t('st_' + x.status)}</span><span class="muted">${x.votes} ${t('votesCount')} · ${x.options.length} ${t('options')}</span></div></div>`).join('')
    || `<div class="muted">${t('noTopics')}</div>`;
  $$('#tList .topic-item').forEach((el) => { el.onclick = () => editTopic(el.dataset.id); });
}
const PRESET_VALUES = {
  dept_presentation: { ballot_type: 'single', scoring_mode: 'group_weighted', voter_mode: 'roster', block_self_group: false },
  costume_contest: { ballot_type: 'single', scoring_mode: 'raw', voter_mode: 'open', block_self_group: false },
  yes_no: { ballot_type: 'yes_no', scoring_mode: 'raw', voter_mode: 'open', block_self_group: false },
  free_poll: { ballot_type: 'single', scoring_mode: 'raw', voter_mode: 'open', block_self_group: false },
  gender_contest: { ballot_type: 'single', scoring_mode: 'raw', voter_mode: 'roster', block_self_group: false },
  pick_many: { ballot_type: 'multi', scoring_mode: 'raw', voter_mode: 'open', block_self_group: false },
  ranking: { ballot_type: 'ranked', scoring_mode: 'raw', voter_mode: 'open', block_self_group: false },
  star_rating: { ballot_type: 'stars', scoring_mode: 'raw', voter_mode: 'open', block_self_group: false },
};
// Option fields each template uses (label is always shown). A field that already holds a value is never hidden.
const PRESET_FIELDS = {
  dept_presentation: ['num', 'en', 'sub', 'group', 'person'],
  costume_contest: ['num', 'en', 'sub', 'img', 'cat'],
  gender_contest: ['sub', 'group', 'cat'],
  yes_no: ['en'],
  free_poll: ['num', 'en', 'sub', 'img'],
  pick_many: ['num', 'en', 'sub', 'img'],
  ranking: ['num', 'en', 'sub', 'img'],
  star_rating: ['num', 'en', 'sub', 'img'],
};
const MALE_RX = /^(m|male|ชาย)$/i, FEMALE_RX = /^(f|female|หญิง)$/i;
const CONTESTS = ['costume_contest', 'gender_contest'];
// Read-only copy of the voter page's "choose" step (voter/app.js renderOptions); keep the two looking alike.
function previewHtml(tp) {
  const L = (o, k) => (A.lang === 'en' && o[k + '_en']) || o[k] || '';
  const type = tp.ballot_type, cfg = tp.ballot_config;
  const hint = type === 'multi' ? t('pvMulti', cfg.max_choices) : type === 'ranked' ? t('pvRanked', cfg.rank_points.length)
    : type === 'stars' ? t('pvStars', cfg.max_stars) : type === 'yes_no' ? t('pvYesNo') : '';
  const cats = [...new Set(tp.options.map((o) => o.category || ''))];
  const card = (o) => `<div class="pv-opt">
      ${o.image_url ? `<span class="pv-img">${t('pvImage')}</span>` : ''}${o.number ? `<span class="pv-num">${esc(o.number)}</span>` : ''}
      <b>${esc(L(o, 'label'))}</b>${L(o, 'subtitle') ? `<small>${esc(L(o, 'subtitle'))}</small>` : ''}
      ${personText(o) ? `<small>${ic('user')} ${esc(personText(o))}</small>` : ''}
      ${type === 'stars' ? `<span class="pv-stars" aria-hidden="true">${'★'.repeat(cfg.max_stars)}</span>` : ''}</div>`;
  return `<div class="pv" tabindex="0" role="region" aria-label="${t('pvTitle')}">
    <h3>${esc(L(tp, 'title') || t('pvNoTitle'))}</h3>${L(tp, 'description') ? `<p>${esc(L(tp, 'description'))}</p>` : ''}
    ${tp.close_at ? `<p>${t('closeAt')} ${esc(fmtDate(tp.close_at))}</p>` : ''}
    ${tp.options.length ? cats.map((c, i) => `${cats.length > 1 ? `<div class="pv-cat"><span class="badge">${t('pvCat', i + 1, cats.length)}</span><b>${esc(c || t('general'))}</b></div>` : ''}
      ${hint ? `<p>${hint}</p>` : ''}<div class="pv-opts ${type === 'stars' ? 'one' : ''}">${tp.options.filter((o) => (o.category || '') === c).map(card).join('')}</div>`).join('')
    : `<p>${t('pvEmpty')}</p>`}</div><p class="hint">${t('pvNote')}</p>`;
}
const rowFilled = (r) => $$('input:not([type=checkbox]), textarea', r).some((i) => i.value.trim());
function editTopic(id) {
  A.editing = id;
  drawTopicList();
  const base = { title: '', title_en: '', description: '', description_en: '', options: [], ballot_type: 'single',
    ballot_config: {}, scoring_mode: 'raw', voter_mode: 'roster', block_self_group: false, preset: '',
    min_turnout_pct: 30, exclude_low_turnout: true, allow_undo: true, votes: 0, status: 'draft', open_at: null, close_at: null };
  const found = id ? A.topics.find((x) => x.id === id) : null;
  const tp = found ? { ...base, ...found, ballot_config: found.ballot_config || {} } : base;
  const locked = tp.votes > 0;
  const cfg = tp.ballot_config || {};
  const groups = [...new Set([...(A.depts || []).map((d) => d.department), ...tp.options.map((o) => o.group_name).filter(Boolean)])].sort();
  const cats = [...new Set(tp.options.map((o) => o.category).filter(Boolean))];
  // keep the spelling a saved topic already uses (e.g. M / F), so one side never splits into two categories
  const MALE = cats.find((c) => MALE_RX.test(c)) || 'ชาย', FEMALE = cats.find((c) => FEMALE_RX.test(c)) || 'หญิง';
  const groupOpts = (sel) => `<option value="">${t('none')}</option>${groups.map((g) => `<option value="${esc(g)}" ${g === sel ? 'selected' : ''}>${esc(g)}</option>`).join('')}`;
  const optFilled = (o) => [o.label_en, o.subtitle, o.subtitle_en, o.group_name, o.person_name, o.person_title].some(Boolean);
  const optRow = (o, i) => `<div class="opt-card" data-id="${o.id || ''}">
    <div class="opt-card-head">
      <span class="n" aria-hidden="true">${i + 1}</span>
      <span class="opt-card-head-label">${t('optionLabel')} ${i + 1}</span>
      <input type="text" data-f="num" class="oNum" maxlength="20" value="${esc(o.number || '')}" placeholder="${t('number')}" aria-label="${t('number')}" style="width:96px;flex:none">
      <input type="text" class="oTh" value="${esc(o.label || '')}" placeholder="${t('labelTh')}" aria-label="${t('labelTh')}">
      <button type="button" class="btn ghost icon" data-up aria-label="up">${ic('up')}</button>
      <button type="button" class="btn ghost icon" data-down aria-label="down">${ic('down')}</button>
      ${locked ? '' : `<button type="button" class="btn danger icon" data-del aria-label="delete">${ic('x')}</button>`}</div>
    <div class="opt-card-body">
    <div class="opt-card-grid">
      <label class="f" data-f="img">${t('imageUrl')}<input type="url" class="oImg" value="${esc(o.image_url || '')}" placeholder="https://…"></label>
      <div class="opt-cat" data-f="cat"><label class="f">${t('category')}<input type="text" class="oCat" list="catList" value="${esc(o.category || '')}" ${locked ? 'disabled' : ''} placeholder="${t('categoryPh')}"></label>
        ${locked ? '' : `<div class="row">${[MALE, FEMALE].map((c) => `<button type="button" class="btn ghost sm" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>`}</div>
    </div>
    <details class="fold" ${optFilled(o) ? 'open' : ''}><summary>${t('optMore')}</summary><div class="fold-body">
      <div class="opt-subhead">${t('optGroupDisplay')}</div>
      <div class="opt-card-grid">
        <label class="f" data-f="en">${t('labelEn')}<input type="text" class="oEn" value="${esc(o.label_en || '')}"></label>
        <label class="f" data-f="sub">${t('subtitleTh')}<input type="text" class="oSub" value="${esc(o.subtitle || '')}"></label>
        <label class="f" data-f="sub">${t('subtitleEn')}<input type="text" class="oSubEn" value="${esc(o.subtitle_en || '')}"></label>
      </div>
      <div class="opt-subhead" data-grp>${t('optGroupPresenter')}</div>
      <div class="opt-card-grid" data-grp>
        <label class="f" data-f="group">${t('groupName')}<select class="oGroup" ${locked ? 'disabled' : ''}>${groupOpts(o.group_name || '')}</select></label>
      </div>
      <div class="opt-person" data-f="person"><span class="pi" aria-hidden="true">${ic('user')}</span><input type="text" class="oName" maxlength="120" value="${esc(o.person_name || '')}" placeholder="${t('personName')}"><input type="text" class="oPos" maxlength="120" value="${esc(o.person_title || '')}" placeholder="${t('personTitle')}"></div>
    </div></details>
    </div></div>`;
  const presetCard = (v) => `<button type="button" class="preset-card ${(tp.preset || '') === v ? 'on' : ''}" data-preset="${v}" ${locked ? 'disabled' : ''} aria-pressed="${(tp.preset || '') === v}"><b>${t('pc_' + (v || 'custom'))}</b><span>${t('pcd_' + (v || 'custom'))}</span></button>`;
  const selOpts = (list, cur, p) => list.map((v) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${t(p + v)}</option>`).join('');
  $('#tEdit').innerHTML = `<form class="card grid" id="tForm">
    <datalist id="catList">${cats.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
    <div class="row"><h2 style="margin:0">${id ? t('edit') : t('newTopic')}</h2><span class="spacer"></span>
      ${id ? `<button type="button" class="btn ghost sm" id="dupT">${t('duplicate')}</button><button type="button" class="btn danger sm" id="delT" ${tp.status === 'open' ? 'disabled' : ''}>${t('delete')}</button>` : ''}</div>
    <div class="grid" style="gap:10px"><h3 style="margin:0">${t('pickPreset')}</h3>
      <input type="hidden" id="fPreset" value="${esc(tp.preset || '')}">
      <div class="preset-cards">${['dept_presentation', 'costume_contest', 'gender_contest', 'free_poll', 'pick_many', 'ranking', 'star_rating', 'yes_no', ''].map(presetCard).join('')}</div>
      <div class="hint">${t('presetHint')}</div>
      <label class="f" data-cfg="multi">${t('maxChoices')}<input id="fMaxC" type="number" min="1" max="50" value="${Number(cfg.max_choices || 3)}"></label>
      <label class="f" data-cfg="ranked">${t('rankPoints')}<input id="fRankP" type="text" value="${esc((cfg.rank_points || [3, 2, 1]).join(','))}"></label>
      <label class="f" data-cfg="stars">${t('maxStars')}<input id="fMaxS" type="number" min="1" max="10" value="${Number(cfg.max_stars || 5)}"></label></div>
    <div class="grid" style="gap:10px"><h3 style="margin:0">${t('secName')}</h3>
      <label class="f">${t('titleTh')}<input id="fTitle" type="text" value="${esc(tp.title)}" required></label>
      <label class="f">${t('descTh')}<textarea id="fDesc">${esc(tp.description || '')}</textarea></label>
      <details class="fold"><summary>${t('addEnglish')}</summary><div class="fold-body">
        <label class="f">${t('titleEn')}<input id="fTitleEn" type="text" value="${esc(tp.title_en || '')}"></label>
        <label class="f">${t('descEn')}<textarea id="fDescEn">${esc(tp.description_en || '')}</textarea></label></div></details></div>
    <div class="grid" style="gap:10px"><h3 style="margin:0">${t('secOptions')}</h3>
      ${locked ? `<div class="badge warn">${t('optionsLocked')}</div>` : ''}
      <div class="hint" id="ynNote" hidden></div>
      <div id="optEdit" class="grid" style="gap:10px">
      <div class="hint" id="personHint">${ic('user')} ${t('personHint')}</div>
      <label class="check"><input type="checkbox" id="showAllF">${t('showAllFields')}</label>
      <div id="opts" class="grid" style="gap:10px">${tp.options.map(optRow).join('')}</div>
      ${locked ? '' : `<div class="row"><button type="button" class="btn ghost sm" id="addO">＋ ${t('addOption')}</button><button type="button" class="btn ghost sm" id="pasteO">${ic('list')}${t('pasteNames')}</button><button type="button" class="btn ghost sm" id="fillD" ${tp.preset === 'gender_contest' ? 'hidden' : ''}>${ic('users')}${t('fillGroups')} (${A.depts.length})</button><button type="button" class="btn ghost sm" id="genG" ${tp.preset === 'gender_contest' ? '' : 'hidden'}>${ic('users')}${t('genFromRoster')}</button></div>`}</div></div>
    <details class="fold"><summary>${t('secAdvanced')}</summary><div class="fold-body">
    <fieldset><legend>${t('ballot')}</legend>
      <div class="grid g3">
        <label class="f">${t('ballotType')}<select id="fType" ${locked ? 'disabled' : ''}>${selOpts(['single', 'multi', 'ranked', 'yes_no', 'stars'], tp.ballot_type, 'bt_')}</select><span class="sel-hint" id="hType"></span></label>
        <label class="f">${t('voterMode')}<select id="fVoter" ${locked ? 'disabled' : ''}>${selOpts(['roster', 'open'], tp.voter_mode, 'vm_')}</select><span class="sel-hint" id="hVoter"></span></label>
        <label class="f">${t('scoringMode')}<select id="fScoring" ${locked ? 'disabled' : ''}>${selOpts(['raw', 'group_weighted'], tp.scoring_mode, 'sm_')}</select><span class="sel-hint" id="hScore"></span></label>
      </div>
      <label class="check"><input type="checkbox" id="fBlock" ${tp.block_self_group ? 'checked' : ''} ${locked ? 'disabled' : ''}>${t('blockSelf')}</label>
      </fieldset>
    <fieldset><legend>${t('schedule')}</legend><div class="grid g2">
      <label class="f">${t('openAt')}<input id="fOpen" type="datetime-local" value="${toLocalInput(tp.open_at)}"></label>
      <label class="f">${t('closeAt')}<input id="fClose" type="datetime-local" value="${toLocalInput(tp.close_at)}"></label></div>
      <div class="hint">${t('manualHint')}</div></fieldset>
    <fieldset><legend>${t('scoring')}</legend>
      <div class="grid g2"><label class="f">${t('minTurnout')}<input id="fMin" type="number" min="0" max="100" step="1" value="${Number(tp.min_turnout_pct)}"></label></div>
      <label class="check"><input type="checkbox" id="fEx" ${tp.exclude_low_turnout ? 'checked' : ''}>${t('excludeLow')}</label>
      <div class="hint">${t('turnoutHint')}</div>
      <label class="check"><input type="checkbox" id="fUndo" ${tp.allow_undo ? 'checked' : ''}>${t('allowUndo')}</label>
      <div class="hint">${ic('lock')} ${t('allowUndoHint')}</div></fieldset></div></details>
    <div class="save-bar"><span class="small" id="saveNote" style="color:var(--warn)"></span><span class="spacer"></span><button type="button" class="btn ghost" id="pvT">${t('pvTitle')}</button><button class="btn" id="saveT">${t('saveTopic')}</button></div></form>`;

  const optsEl = $('#opts');
  const renumber = () => $$('.opt-card .n', optsEl).forEach((n, i) => { n.textContent = i + 1; });
  const bindRows = () => $$('.opt-card', optsEl).forEach((row) => {
    const up = $('[data-up]', row), down = $('[data-down]', row), del = $('[data-del]', row);
    up.onclick = () => { if (row.previousElementSibling) optsEl.insertBefore(row, row.previousElementSibling); renumber(); };
    down.onclick = () => { if (row.nextElementSibling) optsEl.insertBefore(row.nextElementSibling, row); renumber(); };
    if (del) del.onclick = () => { row.remove(); renumber(); };
    const cat = $('.oCat', row);
    $$('[data-cat]', row).forEach((b) => { b.onclick = () => { cat.value = b.dataset.cat; }; });
    // only in the contests: elsewhere "M" may mean something else, such as a shirt size
    cat.onchange = () => { if (!CONTESTS.includes($('#fPreset').value)) return; const v = cat.value.trim(); cat.value = MALE_RX.test(v) ? MALE : FEMALE_RX.test(v) ? FEMALE : v; };
  });
  bindRows();
  const applyFields = () => {
    const set = PRESET_FIELDS[$('#fPreset').value];
    const all = !set || $('#showAllF').checked;
    $$('.opt-card', optsEl).forEach((row) => {
      $$('[data-f]', row).forEach((el) => {
        const filled = $$('input, select', el).concat(el.matches('input') ? [el] : []).some((i) => i.value && i.value.trim());
        el.hidden = !(all || set.includes(el.dataset.f) || filled);
      });
      $$('.opt-card-grid', row).forEach((g) => { g.hidden = $$('[data-f]', g).every((e) => e.hidden); });
      $('.opt-subhead[data-grp]', row).hidden = $('.opt-card-grid[data-grp]', row).hidden;
    });
    $('#personHint').hidden = !(all || set.includes('person'));
  };
  $('#showAllF').onchange = applyFields;
  if ($('#addO')) $('#addO').onclick = () => { optsEl.insertAdjacentHTML('beforeend', optRow({ label: '' }, optsEl.children.length)); bindRows(); $$('.oTh', optsEl).at(-1).focus(); };
  const dropBlank = () => $$('.opt-card', optsEl).forEach((r) => { if (!r.dataset.id && !rowFilled(r)) r.remove(); });
  // one name per line; in a contest a line that only says ชาย / หญิง sets the category of the names below it
  if ($('#pasteO')) $('#pasteO').onclick = async () => {
    const contest = CONTESTS.includes($('#fPreset').value);
    const text = await ask({ title: t('pasteNames'), body: t(contest ? 'pasteHintContest' : 'pasteHint'), input: '', multiline: true, ok: t('addOption'), placeholder: t(contest ? 'pastePhContest' : 'pastePh') });
    if (!text || !text.trim() || !form.isConnected) return;
    dropBlank();
    const key = (cat, name) => `${cat}|${name}`;
    const have = new Set($$('.opt-card', optsEl).map((r) => key($('.oCat', r).value.trim(), $('.oTh', r).value.trim())));
    let cat = '', added = 0, skipped = 0;
    text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).forEach((line) => {
      const head = line.replace(/\s*:$/, '');
      if (contest && MALE_RX.test(head)) { cat = MALE; return; }
      if (contest && FEMALE_RX.test(head)) { cat = FEMALE; return; }
      if (have.has(key(cat, line))) { skipped++; return; }
      have.add(key(cat, line)); added++;
      optsEl.insertAdjacentHTML('beforeend', optRow({ label: line, category: cat }, optsEl.children.length));
    });
    renumber(); bindRows(); syncAll();
    toast(t('pasteDone', added, skipped), 'ok');
  };
  const fillGroups = () => {
    const have = new Set($$('.oGroup', optsEl).map((s) => s.value).filter(Boolean));
    groups.filter((g) => !have.has(g)).forEach((g) => optsEl.insertAdjacentHTML('beforeend', optRow({ label: g, group_name: g }, optsEl.children.length)));
    dropBlank();
    renumber(); bindRows();
  };
  if ($('#fillD')) $('#fillD').onclick = fillGroups;
  // gender contest: one option per active employee whose title was recognised at import, split into ชาย / หญิง
  if ($('#genG')) $('#genG').onclick = async () => {
    try {
      const emps = (await rpc('admin_list_employees')).filter((e) => e.gender);
      if (!emps.length) { toast(t('genNone'), 'err'); return; }
      // keep typed rows; drop only blank unsaved ones, and skip people already listed (re-click must not duplicate)
      dropBlank();
      const have = new Set($$('.opt-card', optsEl).map((r) => `${$('.oCat', r).value.trim()}|${$('.oTh', r).value.trim()}|${$('.oGroup', r).value}`));
      const sorted = [...emps].sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, 'th'));
      let n = optsEl.children.length;
      const make = (g, cat) => sorted.filter((e) => e.gender === g && !have.has(`${cat}|${`${e.first_name} ${e.last_name}`.trim()}|${e.department}`)).map((e) => optRow({ label: `${e.first_name} ${e.last_name}`.trim(), subtitle: e.department, group_name: e.department, category: cat }, n++)).join('');
      optsEl.insertAdjacentHTML('beforeend', make('M', MALE) + make('F', FEMALE));
      renumber(); bindRows(); syncAll();
      toast(t('genDone', emps.filter((e) => e.gender === 'M').length, emps.filter((e) => e.gender === 'F').length), 'ok');
    } catch (e) { fail(e); }
  };
  const syncHints = () => {
    $('#hType').textContent = t('bth_' + $('#fType').value); $('#hVoter').textContent = t('vmh_' + $('#fVoter').value);
    $('#hScore').textContent = t('smh_' + $('#fScoring').value);
    const filled = $$('.oTh', optsEl).filter((i) => i.value.trim()).length;
    const type = $('#fType').value;
    // hidden numbers are disabled too, so a stale value cannot block saving
    $$('#tForm [data-cfg]').forEach((l) => { l.hidden = l.dataset.cfg !== type; $('input', l).disabled = locked || l.hidden; });
    // admin_save_topic adds the yes / no / abstain options itself, but only for a new topic saved with none
    const newYesNo = type === 'yes_no' && !id;
    const auto = newYesNo && !$$('.opt-card', optsEl).some(rowFilled);
    $('#optEdit').hidden = auto && $('#fPreset').value === 'yes_no'; $('#ynNote').hidden = !newYesNo; $('#ynNote').textContent = t(auto ? 'ynAuto' : 'ynTyped');
    $('#saveNote').textContent = !$('#fTitle').value.trim() ? t('needTitle') : !auto && filled < 2 ? t('needTwoOptions') : '';
  };
  const form = $('#tForm');
  // the delayed click handler can fire after saving has already drawn the next form
  const syncAll = () => { if (!form.isConnected) return; syncHints(); applyFields(); };
  $('#tForm').addEventListener('input', syncHints); $('#tForm').addEventListener('change', syncHints); $('#tForm').addEventListener('click', () => setTimeout(syncAll));
  $$('.preset-card').forEach((c) => { c.onclick = () => {
    const v = c.dataset.preset; $('#fPreset').value = v;
    $$('.preset-card').forEach((x) => { x.classList.toggle('on', x === c); x.setAttribute('aria-pressed', String(x === c)); });
    const p = PRESET_VALUES[v];
    if (p) {
      $('#fType').value = p.ballot_type; $('#fScoring').value = p.scoring_mode;
      $('#fVoter').value = p.voter_mode; $('#fBlock').checked = p.block_self_group;
      if ($('#genG')) $('#genG').hidden = v !== 'gender_contest';
      if ($('#fillD')) $('#fillD').hidden = v === 'gender_contest';
      if (v === 'dept_presentation' && !$$('.opt-card', optsEl).some((r) => $('.oTh', r).value.trim())) fillGroups();
    }
    syncHints(); applyFields();
  }; });
  syncHints(); applyFields();
  if ($('#dupT')) $('#dupT').onclick = async () => { try { const nid = await rpc('admin_duplicate_topic', { p_topic: id }); adoptTopic(nid); await loadTopics(); A.editing = nid; viewTopics(); } catch (e) { fail(e); } };
  if ($('#delT')) $('#delT').onclick = async () => {
    if (!await ask({ title: t('delete'), body: esc(t('confirmDelete')) + `<br><b>${esc(tTitle(tp))}</b>`, ok: t('delete'), danger: true })) return;
    try { await rpc('admin_delete_topic', { p_topic: id }); A.editing = null; if (A.topicId === id) A.topicId = null; await loadTopics(); viewTopics(); } catch (e) { fail(e); }
  };
  const readConfig = (type) => {
    const bcfg = {};
    if (type === 'multi') bcfg.max_choices = Math.min(50, Math.max(1, Math.round(Number($('#fMaxC').value) || 3)));
    if (type === 'ranked') {
      const pts = $('#fRankP').value.split(',').map((x) => Number(x.trim())).filter((x) => Number.isFinite(x) && x > 0);
      bcfg.rank_points = pts.length ? pts : [3, 2, 1];
    }
    if (type === 'stars') bcfg.max_stars = Math.min(10, Math.max(1, Math.round(Number($('#fMaxS').value) || 5)));
    return bcfg;
  };
  const readOptions = () => $$('.opt-card[data-id]', optsEl).map((r) => ({
    id: r.dataset.id || undefined, label: $('.oTh', r).value.trim(), label_en: $('.oEn', r).value.trim(),
    number: $('.oNum', r).value.trim(), subtitle: $('.oSub', r).value.trim(), subtitle_en: $('.oSubEn', r).value.trim(),
    image_url: $('.oImg', r).value.trim(), group_name: $('.oGroup', r).value, category: $('.oCat', r).value.trim(),
    person_name: $('.oName', r).value.trim(), person_title: $('.oPos', r).value.trim(),
  })).filter((o) => o.label);
  $('#pvT').onclick = () => {
    const type = $('#fType').value;
    let options = readOptions();
    // same three options admin_save_topic creates for a new yes / no topic
    if (type === 'yes_no' && !id && !options.length) options = [['เห็นด้วย', 'Yes'], ['ไม่เห็นด้วย', 'No'], ['งดออกเสียง', 'Abstain']].map(([label, label_en]) => ({ label, label_en }));
    ask({ title: t('pvTitle'), ok: t('pvClose'), cancel: false, body: previewHtml({
      title: $('#fTitle').value.trim(), title_en: $('#fTitleEn').value.trim(), description: $('#fDesc').value.trim(), description_en: $('#fDescEn').value.trim(),
      close_at: $('#fClose').value, ballot_type: type, ballot_config: readConfig(type), options }) });
  };
  $('#tForm').onsubmit = async (e) => {
    e.preventDefault();
    const noTh = $$('.opt-card', optsEl).find((r) => !$('.oTh', r).value.trim() && $$('input', r).some((i) => i.value.trim()));
    if (noTh) { toast(t('needLabelTh'), 'err'); $('.oTh', noTh).focus(); return; }
    const iso = (v) => (v ? new Date(v).toISOString() : null);
    const type = $('#fType').value;
    const payload = {
      id: id || undefined, title: $('#fTitle').value, title_en: $('#fTitleEn').value, description: $('#fDesc').value, description_en: $('#fDescEn').value,
      open_at: iso($('#fOpen').value), close_at: iso($('#fClose').value),
      preset: $('#fPreset').value || null, ballot_type: type, ballot_config: readConfig(type),
      scoring_mode: $('#fScoring').value, voter_mode: $('#fVoter').value, block_self_group: $('#fBlock').checked,
      min_turnout_pct: Math.min(100, Math.max(0, Number($('#fMin').value) || 0)),
      exclude_low_turnout: $('#fEx').checked, allow_undo: $('#fUndo').checked,
      options: readOptions(),
    };
    if (tp.allow_undo && !payload.allow_undo && tp.votes > 0
        && !await ask({ title: t('allowUndo'), body: esc(t('allowUndoHint')), ok: t('save'), danger: true })) return;
    try {
      const nid = await rpc('admin_save_topic', { p: payload });
      A.editing = nid; if (!id || !A.topicId) adoptTopic(nid);
      await loadTopics(); toast(t('saved'), 'ok'); viewTopics();
    } catch (err) { fail(err); }
  };
}

// ---- Employees
const HEAD_RX = {
  emp_code: /^(emp_?code|employee\s*(id|code|no\.?)|code|id|no\.?|รหัส.*)$/i,
  first_name: /^(first\s*_?name|given\s*name|name|ชื่อ|ชื่อจริง)$/i,
  last_name: /^(last\s*_?name|surname|family\s*name|นามสกุล)$/i,
  full_name: /^(full\s*_?name|ชื่อ\s*-?\s*นามสกุล|ชื่อ-สกุล|ชื่อสกุล)$/i,
  department: /^(dept|department|section|แผนก|ฝ่าย|หน่วยงาน|ส่วนงาน)$/i,
  title: /^(title|prefix|gender|sex|คำนำหน้า|คำนำหน้าชื่อ|เพศ)$/i,
};
// short titles need a space after them, so names like นายิกา / นางนวล are not cut
const PREFIX_RX = /^(?:(นางสาว|น\.ส\.|ดร\.|Mr\.|Mrs\.|Ms\.|Dr\.)\s*|(นาง|นาย|คุณ|Mr|Mrs|Ms|Miss|Dr)\s+)/i;
// นาย / Mr / M → 'M'; นางสาว / นาง / น.ส. / Mrs / Ms / Miss / F → 'F'; anything else → '' (not in gender contests)
const genderOf = (p) => {
  const x = String(p || '').trim().replace(/\.$/, '').toLowerCase();
  if (['นาย', 'mr', 'm', 'ชาย', 'male'].includes(x)) return 'M';
  if (['นางสาว', 'นาง', 'น.ส', 'mrs', 'ms', 'miss', 'f', 'หญิง', 'female'].includes(x)) return 'F';
  return '';
};
async function viewEmployees() {
  const v = $('#view');
  v.innerHTML = `${pageHead('navEmployees', 'leadEmployees', `<button class="btn ghost" id="tpl">${ic('download')}${t('template')}</button><button class="btn" id="imp">${ic('upload')}${t('importXlsx')}</button>`)}
    ${A.topics.some((x) => x.status === 'open') ? `<div class="card" style="margin-bottom:16px"><span class="badge warn">${ic('warn')}${t('openTopicWarn')}</span></div>` : ''}
    <div id="impBox"></div>
    <div class="grid g2" style="margin-top:16px"><div class="card"><h2>${t('departments')}</h2><div class="tablewrap"><table><thead><tr><th>${t('department')}</th><th class="num">${t('people')}</th></tr></thead><tbody id="dBody"></tbody></table></div></div>
    <div class="card"><div class="row"><h2 style="margin:0">${t('current')}</h2><input type="search" id="eSearch" placeholder="${t('search')}" style="max-width:260px;margin-left:auto"></div>
    <div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>${t('empCode')}</th><th>${t('firstName')}</th><th>${t('lastName')}</th><th>${t('department')}</th><th>${t('gender')}</th></tr></thead><tbody id="eBody"></tbody></table></div></div></div>`;
  $('#tpl').onclick = async () => {
    try {
      const f = await window.kcs.xlsx.template();
      if (f) toast(`${t('exported')}: ${f}`, 'ok', { label: t('showInFolder'), fn: () => window.kcs.showFile(f) });
    } catch (e) { fail(e); }
  };
  $('#imp').onclick = async () => { try { const d = await window.kcs.xlsx.open(); if (d) { A.importData = d; drawImport(true); } } catch (e) { fail(e); } };
  try {
    const [depts, emps] = await Promise.all([rpc('admin_departments'), rpc('admin_list_employees')]);
    if (!$('#dBody')) return;
    $('#dBody').innerHTML = depts.map((d) => `<tr><td>${esc(d.department)}</td><td class="num">${d.headcount}</td></tr>`).join('')
      + `<tr class="first"><td>Σ</td><td class="num">${depts.reduce((a, d) => a + d.headcount, 0)}</td></tr>`;
    const draw = () => {
      const q = $('#eSearch').value.trim().toLowerCase();
      $('#eBody').innerHTML = emps.filter((e) => !q || `${e.emp_code} ${e.first_name} ${e.last_name} ${e.department}`.toLowerCase().includes(q)).slice(0, 500)
        .map((e) => `<tr><td class="mono">${esc(e.emp_code)}</td><td>${esc(e.first_name)}</td><td>${esc(e.last_name)}</td><td>${esc(e.department)}</td><td>${e.gender ? t('gender_' + e.gender) : '<span class="muted">—</span>'}</td></tr>`).join('');
    };
    $('#eSearch').oninput = draw; draw();
  } catch (e) { fail(e); }
  if (A.importData) drawImport(false);
}
function drawImport(autoMap) {
  const d = A.importData; const box = $('#impBox');
  if (!box) return;
  if (autoMap) {
    const head = d.rows[0] || [];
    d.hasHeader = head.some((h) => Object.values(HEAD_RX).some((rx) => rx.test(h)));
    d.map = {};
    for (const [k, rx] of Object.entries(HEAD_RX)) { const i = head.findIndex((h) => rx.test(h)); d.map[k] = d.hasHeader && i >= 0 ? i : -1; }
    if (!d.hasHeader) Object.assign(d.map, { emp_code: 0, first_name: 1, last_name: 2, department: 3, full_name: -1 });
  }
  const cols = Math.max(...d.rows.map((r) => r.length));
  const colName = (i) => (d.hasHeader ? d.rows[0][i] : '') || `#${i + 1}`;
  const sel = (k) => `<label class="f">${t({ emp_code: 'empCode', first_name: 'firstName', last_name: 'lastName', full_name: 'fullName', department: 'department', title: 'titlePrefix' }[k])}
    <select data-map="${k}"><option value="-1">${t('notUsed')}</option>${Array.from({ length: cols }, (_, i) => `<option value="${i}" ${d.map[k] === i ? 'selected' : ''}>${esc(colName(i))}</option>`).join('')}</select></label>`;
  const rows = parseImport();
  const bad = rows.filter((r) => r.err).length;
  box.innerHTML = `<div class="card grid"><div class="row"><h2 style="margin:0">${t('preview')} — ${esc(d.file)} (${esc(d.sheet)})</h2><span class="spacer"></span>
    <label class="check"><input type="checkbox" id="hdr" ${d.hasHeader ? 'checked' : ''}>${t('headerRow')}</label></div>
    <div><h3>${t('colMap')}</h3><div class="grid" style="grid-template-columns:repeat(3,1fr)">${['emp_code', 'title', 'first_name', 'last_name', 'full_name', 'department'].map(sel).join('')}</div></div>
    <div class="row"><span class="badge open">${rows.length - bad} ${t('rowsOk')}</span>${bad ? `<span class="badge warn">${bad} ${t('rowsErr')}</span>` : ''}<span class="badge">${t('genderCount', rows.filter((r) => r.gender === 'M').length, rows.filter((r) => r.gender === 'F').length, rows.filter((r) => !r.gender).length)}</span><span class="spacer"></span>
      <span class="small muted">${t('replaceHint')}</span>
      <button class="btn ghost" id="doMerge" ${bad || !rows.length ? 'disabled' : ''}>${t('merge')}</button><button class="btn warn" id="doReplace" ${bad || !rows.length ? 'disabled' : ''}>${t('replace')}</button>
      <button class="btn ghost" id="impCancel">${t('cancel')}</button></div>
    ${bad ? `<div class="err">${t('fixErrors')}</div>` : ''}
    <div class="tablewrap"><table><thead><tr><th>#</th><th>${t('empCode')}</th><th>${t('firstName')}</th><th>${t('lastName')}</th><th>${t('department')}</th><th>${t('gender')}</th><th></th></tr></thead>
    <tbody>${rows.sort((a, b) => (b.err ? 1 : 0) - (a.err ? 1 : 0)).slice(0, 400).map((r) => `<tr class="${r.err ? 'bad' : ''}"><td class="muted">${r.line}</td><td class="mono">${esc(r.emp_code)}</td><td>${esc(r.first_name)}</td><td>${esc(r.last_name)}</td><td>${esc(r.department)}</td><td>${r.gender ? t('gender_' + r.gender) : '<span class="muted">—</span>'}</td><td>${r.err ? `<b style="color:var(--danger)">${esc(r.err)}</b>` : '✓'}</td></tr>`).join('')}</tbody></table></div></div>`;
  $$('[data-map]', box).forEach((s) => { s.onchange = () => { d.map[s.dataset.map] = Number(s.value); drawImport(false); }; });
  $('#hdr').onchange = (e) => { d.hasHeader = e.target.checked; drawImport(false); };
  $('#impCancel').onclick = () => { A.importData = null; box.innerHTML = ''; };
  const run = async (mode) => {
    if (mode === 'replace' && !await ask({ title: t('replace'), body: esc(t('confirmReplace', rows.length)), ok: t('replace'), danger: true })) return;
    try {
      const r = await rpc('admin_import_employees', { p_rows: rows.map(({ emp_code, first_name, last_name, department, gender }) => ({ emp_code, first_name, last_name, department, gender })), p_mode: mode });
      toast(t('imported', r), 'ok'); A.importData = null; viewEmployees();
    } catch (e) { fail(e); }
  };
  $('#doMerge').onclick = () => run('merge');
  $('#doReplace').onclick = () => run('replace');
}
function parseImport() {
  const d = A.importData; const m = d.map;
  const body = d.hasHeader ? d.rows.slice(1) : d.rows;
  const get = (r, k) => (m[k] >= 0 ? String(r[m[k]] ?? '').trim() : '');
  const out = body.map((r, i) => {
    let first = get(r, 'first_name'); let last = get(r, 'last_name');
    let prefix = get(r, 'title');
    if (!first && m.full_name >= 0) {
      let full = get(r, 'full_name');
      const pm = full.match(PREFIX_RX);
      if (pm) { if (!prefix) prefix = pm[1] || pm[2]; full = full.slice(pm[0].length); }
      const sp = full.search(/\s/); first = sp > 0 ? full.slice(0, sp) : full; last = sp > 0 ? full.slice(sp + 1).trim() : '';
    }
    // "นาย สมชาย" in the first-name column: only strip when a space follows, so real names starting with นาย… stay intact
    const fm = first.match(/^(นางสาว|นาง|นาย|น\.ส\.)\s+/);
    if (fm) { if (!prefix) prefix = fm[1]; first = first.slice(fm[0].length); }
    return { line: i + (d.hasHeader ? 2 : 1), emp_code: get(r, 'emp_code'), first_name: first, last_name: last, department: get(r, 'department'), gender: genderOf(prefix) };
  });
  const seen = new Map();
  out.forEach((r) => seen.set(r.emp_code, (seen.get(r.emp_code) || 0) + 1));
  out.forEach((r) => {
    if (!r.emp_code || !r.first_name || !r.department) r.err = t('errBlank');
    else if (seen.get(r.emp_code) > 1) r.err = t('errDup');
  });
  return out;
}

// ---- Undo
function viewUndo() {
  const v = $('#view');
  const eligible = (x) => ['open', 'closed'].includes(x.status);
  if (!A.topics.some(eligible)) { v.innerHTML = `${pageHead('undoTitle', 'leadUndo')}<div class="card muted">${t('noTopics')}</div>`; return; }
  if (!eligible(topic() || {})) selectTopic(A.topics.find(eligible).id);
  v.innerHTML = `${pageHead('undoTitle', 'leadUndo', topicSelect('topicSel', eligible))}
    <div class="card grid"><div class="muted">${t('undoHint')}</div><input type="search" id="uq" placeholder="${t('search')}">
    <div class="tablewrap"><table><thead><tr><th>${t('firstName')}</th><th>${t('lastName')}</th><th>${t('department')}</th><th>${t('status')}</th><th></th></tr></thead><tbody id="uBody"></tbody></table></div></div>`;
  bindTopicSelect(load);
  let timer; let seq = 0;
  $('#uq').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  async function load() {
    const my = ++seq;
    try {
      const rows = await rpc('admin_voter_status', { p_topic: A.topicId, p_search: $('#uq').value.trim() });
      if (my !== seq || !$('#uBody')) return; // a newer search already answered
      $('#uBody').innerHTML = rows.map((r) => `<tr><td>${esc(r.first_name)}</td><td>${esc(r.last_name)}</td><td>${esc(r.department)}</td>
        <td>${r.voted ? `<span class="badge open">${t('hasVoted')}</span>` : `<span class="muted small">${t('notVoted')}</span>`}</td>
        <td>${r.voted ? `<button class="btn danger sm" data-id="${r.id}" data-n="${esc(r.first_name + ' ' + r.last_name)}">↩ ${t('undo')}</button>` : ''}</td></tr>`).join('');
      $$('#uBody [data-id]').forEach((b) => { b.onclick = () => undo(b.dataset.id, b.dataset.n); });
    } catch (e) { fail(e); }
  }
  async function undo(id, name) {
    const reason = await ask({ title: t('confirmUndo', name), body: esc(t('undoHint')), input: '', placeholder: t('undoReason'), ok: t('undo'), danger: true });
    if (reason === null) return;
    try { await rpc('admin_undo_vote', { p_topic: A.topicId, p_employee: id, p_reason: reason }); toast(t('undone'), 'ok'); load(); refreshStats(); } catch (e) { fail(e); }
  }
  load();
}

// ---- Who voted for what (asks for the app unlock password again; the data is never kept after leaving the page)
function viewVoters() {
  const v = $('#view');
  const eligible = (x) => x.voter_mode === 'roster' && ['open', 'closed', 'revealed'].includes(x.status);
  if (!A.topics.some(eligible)) { v.innerHTML = `${pageHead('navVoters', 'leadVoters')}<div class="card muted">${t('noRosterTopics')}</div>`; return; }
  if (!eligible(topic() || {})) selectTopic(A.topics.find(eligible).id);
  v.innerHTML = `${pageHead('navVoters', 'leadVoters', topicSelect('topicSel', eligible))}<div class="card grid" id="vBox"></div>`;
  bindTopicSelect(viewVoters);
  const box = $('#vBox');
  if (!topic().allow_undo || !topic().trace_votes) { box.innerHTML = `<span class="badge warn">${ic('lock')}${t('notTraceable')}</span>`; return; }
  box.innerHTML = `<div class="muted">${t('votersHint')}</div><div><button class="btn" id="vOpen">${ic('lock')}${t('showVoters')}</button></div>`;
  $('#vOpen').onclick = async () => {
    const pw = await ask({ title: t('showVoters'), body: esc(t('enterPw')), input: '', secret: true, ok: t('showVoters') });
    if (pw === null) return;
    try { await window.kcs.cfg.unlock(pw); } catch (e) { const m = String(e.message); toast(m.includes('BAD_PASSWORD') ? t('errBadPassword') : m.includes('LOCKED:') ? t('errLocked', m.split('LOCKED:')[1]) : errText(e), 'err'); return; }
    if (!box.isConnected) return; // page or topic changed meanwhile
    let rows;
    try { rows = await rpc('admin_vote_details', { p_topic: A.topicId }); } catch (e) { fail(e); return; }
    if (!box.isConnected) return;
    const choiceHtml = (c) => `<span class="badge">${c.category ? `${esc(c.category)}: ` : ''}${c.number ? `${esc(c.number)} ` : ''}${esc(c.label)}${c.group_name ? ` · ${esc(c.group_name)}` : ''}${['ranked', 'stars'].includes(topic().ballot_type) ? ` (${Number(c.value)})` : ''}</span>`;
    const draw = () => {
      const q = $('#vq').value.trim().toLowerCase();
      const shown = rows.filter((r) => !q || `${r.first_name} ${r.last_name} ${r.department} ${r.choices.map((c) => c.label).join(' ')}`.toLowerCase().includes(q));
      $('#vBody').innerHTML = shown.map((r) => `<tr><td>${esc(r.first_name)} ${esc(r.last_name)}</td><td>${esc(r.department)}</td><td class="muted small">${esc(new Date(r.voted_at).toLocaleString(A.lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }))}</td><td><div class="row" style="gap:6px;flex-wrap:wrap">${r.choices.map(choiceHtml).join('')}</div></td></tr>`).join('')
        || `<tr><td colspan="4" class="muted">${t('noVotesYet')}</td></tr>`;
      $('#vCount').textContent = t('votersCount', shown.length, rows.length);
    };
    box.innerHTML = `<div class="row"><span class="badge warn">${ic('lock')}${t('votersSecret')}</span><span class="spacer"></span><span class="muted small" id="vCount"></span><input type="search" id="vq" placeholder="${t('search')}" style="max-width:260px"></div>
      <div class="tablewrap"><table><thead><tr><th>${t('name')}</th><th>${t('department')}</th><th>${t('votedAt')}</th><th>${t('votedFor')}</th></tr></thead><tbody id="vBody"></tbody></table></div>`;
    $('#vq').oninput = draw; draw();
  };
}

// ---- Rules
function viewRules() {
  const v = $('#view');
  const tp = topic();
  if (!tp) { v.innerHTML = `${pageHead('navRules', 'leadRules')}${emptyTopics()}`; bindEmptyTopics(); return; }
  const th = rulesText(tp, 'th'); const en = rulesText(tp, 'en');
  v.innerHTML = `${pageHead('navRules', 'leadRules', `${topicSelect()}<button class="btn" id="showRules">${ic('monitor')}${t('dm_rules')}</button>`)}
    <div class="grid g2"><div class="card rules"><h2>🇹🇭 ${esc(th.title)}</h2><ol>${th.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ol></div>
    <div class="card rules"><h2>🇬🇧 ${esc(en.title)}</h2><ol>${en.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ol></div></div>`;
  bindTopicSelect(viewRules);
  $('#showRules').onclick = () => setDisplayMode('rules');
}

// ---- QR
async function viewQr() {
  const v = $('#view');
  const url = A.cfg.voterUrl || '';
  v.innerHTML = `${pageHead('qrTitle', 'leadQr')}
    <div class="card grid" style="grid-template-columns:auto 1fr;gap:28px;align-items:start">
      <div>${url ? `<img class="qr-img" id="qrImg" alt="QR">` : `<div class="qr-img" style="display:grid;place-items:center;color:var(--muted)">${t('noVoterUrl')}</div>`}</div>
      <div class="grid"><p class="muted">${t('qrHint')}</p>
        <label class="f">${t('voterUrl')}<div class="row" style="flex-wrap:nowrap"><input id="vUrl" type="url" value="${esc(url)}" placeholder="https://kcs-vote.pages.dev"><button class="btn ghost" id="saveUrl">${t('setVoterUrl')}</button></div></label>
        <div class="row"><button class="btn" id="qPng" ${url ? '' : 'disabled'}>${ic('download')}${t('savePng')}</button><button class="btn ghost" id="qPdf" ${url ? '' : 'disabled'}>${ic('download')}${t('posterPdf')}</button><button class="btn ghost" id="qPrint" ${url ? '' : 'disabled'}>${ic('print')}${t('print')}</button></div>
        ${url ? `<a class="mono" href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>` : ''}</div></div>`;
  if (url) { const src = await window.kcs.qr.dataUrl(url); if ($('#qrImg')) $('#qrImg').src = src; }
  const poster = () => ({ url, title: tTitle(topic()) || 'KCS Vote', head: t('posterTitle'), sub: t('posterSub') });
  $('#saveUrl').onclick = async () => {
    const u = $('#vUrl').value.trim();
    if (u && !/^https?:\/\//.test(u)) { toast('URL must start with https://', 'err'); return; }
    await window.kcs.cfg.setVoterUrl(u); A.cfg.voterUrl = u; A.qr = null; toast(t('saved'), 'ok'); viewQr(); pushDisplay();
  };
  if (url) {
    $('#qPng').onclick = async () => { const f = await window.kcs.qr.savePng(url); if (f) toast(`${t('exported')}: ${f}`, 'ok', { label: t('showInFolder'), fn: () => window.kcs.showFile(f) }); };
    $('#qPdf').onclick = async () => { const f = await window.kcs.qr.posterPdf(poster()); if (f) toast(`${t('exported')}: ${f}`, 'ok', { label: t('showInFolder'), fn: () => window.kcs.showFile(f) }); };
    $('#qPrint').onclick = () => window.kcs.qr.print(poster());
  }
}

// ---- Audit
function auditDetails(d) {
  if (d == null || typeof d !== 'object') return d == null ? '' : esc(d);
  const short = (x) => { const v = typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x ?? '—'); return v.length > 70 ? v.slice(0, 70) + '…' : v; };
  return Object.entries(d).map(([k, x]) => `<span class="kv"><i>${esc(k)}</i> ${esc(short(x))}</span>`).join('');
}
async function viewAudit() {
  const v = $('#view');
  v.innerHTML = `${pageHead('navAudit', 'leadAudit', `<button class="btn ghost" id="ref">${ic('reset')}${t('refresh')}</button>`)}
    <div class="card"><div class="tablewrap" style="max-height:none"><table class="audit"><thead><tr><th>${t('time')}</th><th>${t('action')}</th><th>${t('topic')}</th><th>${t('details')}</th></tr></thead><tbody id="aBody"></tbody></table></div></div>`;
  $('#ref').onclick = viewAudit;
  try {
    const rows = await rpc('admin_audit', { p_limit: 300 });
    if (!$('#aBody')) return;
    const name = (id) => tTitle(A.topics.find((x) => x.id === id)) || (id ? id.slice(0, 8) : '');
    $('#aBody').innerHTML = rows.map((r) => `<tr><td class="small nowrap">${fmtDate(r.at)}</td><td><b>${esc(r.action)}</b></td><td>${esc(name(r.topic_id))}</td><td>${auditDetails(r.details)}</td></tr>`).join('');
  } catch (e) { fail(e); }
}

// ---- Settings
async function viewSettings() {
  const v = $('#view');
  const st = await window.kcs.cfg.status();
  let ka = null; try { ka = await rpc('get_keep_alive_status'); } catch (e) { console.warn(e); }
  const kaStale = kaAge(ka) > KA_STALE_MS; const beforeStale = A.kaBefore && kaAge(A.kaBefore) > KA_STALE_MS;
  v.innerHTML = `${pageHead('navSettings', 'leadSettings')}
    <div class="card grid" style="margin-bottom:16px"><div class="row"><h2 style="margin:0">${t('kaTitle')}</h2><span class="spacer"></span><button class="btn ghost sm" id="kaPing">⟳ ${t('kaPingNow')}</button></div>
      ${kaStale || beforeStale ? `<div class="err">${ic('warn')}${esc(kaStale ? t('kaStale') : t('kaStaleBefore', fmtDate(A.kaBefore.last_ping) || t('kaNever')))}</div>` : ''}
      <div>${t('kaLast')}: <b>${ka && ka.last_ping ? esc(fmtDate(ka.last_ping)) : t('kaNever')}</b>${ka && ka.source ? ` <span class="badge">${esc(ka.source)}</span>` : ''}</div>
      ${A.kaBefore ? `<div class="small muted">${t('kaBeforeLabel')}: ${A.kaBefore.last_ping ? esc(fmtDate(A.kaBefore.last_ping)) + ' (' + esc(A.kaBefore.source || '') + ')' : t('kaNever')}</div>` : ''}
      <div class="hint">${t('kaHint')}</div></div>
    <div class="card grid" style="margin-bottom:16px"><div class="row"><h2 style="margin:0">${t('updTitle')}</h2><span class="spacer"></span>
      <button class="btn ghost sm" id="updCheck">⟳ ${t('updCheck')}</button>${A.upd && ['ready', 'portable-new'].includes(A.upd.state) ? `<button class="btn sm" id="updGo2">${A.upd.state === 'ready' ? t('updRestart') : t('updDownload')}</button>` : ''}</div>
      <div>${t('updVersion')}: <b>v${esc(st.version)}</b> · <span id="updState">${esc(updText(A.upd))}</span></div>
      <div class="hint">${t('updHint')}</div></div>
    <div class="grid g2">
    <div class="card grid"><h2>${t('language')}</h2><div class="row"><button class="btn ${A.lang === 'th' ? '' : 'ghost'}" data-l="th">ภาษาไทย</button><button class="btn ${A.lang === 'en' ? '' : 'ghost'}" data-l="en">English</button></div>
      <h2 style="margin-top:12px">${t('configAt')}</h2><div class="mono">${esc(st.path)}</div><div class="small muted">${esc(st.supabaseUrl)} · ${esc(st.adminEmail)} · v${esc(st.version)}</div>
      <div class="row"><button class="btn ghost" id="expCfg">${ic('download')}${t('exportConfig')}</button></div><div class="hint">${t('exportConfigHint')}</div>
      <div class="row"><button class="btn danger" id="rstCfg">${t('resetConfig')}</button></div></div>
    <form class="card grid" id="pwForm"><h2>${t('changePassword')}</h2>
      <label class="f">${t('currentPassword')}<input type="password" id="pOld" required></label>
      <label class="f">${t('newPassword')}<input type="password" id="pNew" minlength="8" required></label>
      <label class="f">${t('confirmPassword')}<input type="password" id="pNew2" minlength="8" required></label>
      <div class="row"><button class="btn">${t('save')}</button></div></form></div>`;
  $$('[data-l]').forEach((b) => { b.onclick = () => { setLang(b.dataset.l); applyStaticText(); pushDisplay(); viewSettings(); }; });
  $('#kaPing').onclick = async () => { await keepAlivePing(); viewSettings(); };
  $('#updCheck').onclick = () => window.kcs.update.check();
  if ($('#updGo2')) $('#updGo2').onclick = updAction;
  $('#expCfg').onclick = async () => { const f = await window.kcs.cfg.exportFile(); if (f) toast(`${t('exported')}: ${f}`, 'ok', { label: t('showInFolder'), fn: () => window.kcs.showFile(f) }); };
  $('#rstCfg').onclick = async () => { if (await ask({ title: t('resetConfig'), body: esc(t('confirmResetCfg')), ok: t('resetConfig'), danger: true })) { await window.kcs.cfg.reset(); lockApp(); } };
  $('#pwForm').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#pNew').value !== $('#pNew2').value) { toast(t('errMismatch'), 'err'); return; }
    try { await window.kcs.cfg.changePassword($('#pOld').value, $('#pNew').value); toast(t('done'), 'ok'); e.target.reset(); }
    catch (err) { toast(String(err.message).includes('BAD_PASSWORD') ? t('errBadPassword') : errText(err), 'err'); }
  };
}

// ---------------------------------------------------------------- auto-update
A.upd = null;
function updText(s) {
  if (!s) return '';
  return ({ ready: t('updReady', s.version), downloading: t('updDownloading', s.version, s.percent || 0), 'portable-new': t('updPortable', s.version),
    installing: t('updInstalling'), latest: t('updLatest'), checking: t('updChecking'), error: `${t('updError')}${s.message ? ': ' + ({ NOT_READY: t('updNotReady'), OFFLINE: t('updOffline') }[s.message] || s.message) : ''}`, dev: t('updDev') })[s.state] || '';
}
async function updAction() {
  if (!A.upd) return;
  if (A.upd.state === 'portable-new') return window.kcs.update.releases();
  if (A.upd.state === 'ready') window.kcs.update.install();
}
function renderUpdate(s) {
  A.upd = s;
  const bar = $('#updBar');
  const show = s && ['ready', 'downloading', 'portable-new'].includes(s.state);
  bar.hidden = !show;
  bar.innerHTML = show ? `<span>${ic(s.state === 'downloading' ? 'download' : 'bell')} ${esc(updText(s))}</span>${s.state === 'downloading' ? ''
    : `<button class="btn sm" id="updGo">${s.state === 'ready' ? t('updRestart') : t('updDownload')}</button>`}` : '';
  if ($('#updGo')) $('#updGo').onclick = updAction;
  if (A.view === 'settings' && $('#updState')) $('#updState').textContent = updText(s);
}
window.kcs.update.onStatus(renderUpdate);
window.kcs.update.status().then(renderUpdate).catch(() => {});

// ---------------------------------------------------------------- boot
$('#langBtn').onclick = () => { setLang(A.lang === 'th' ? 'en' : 'th'); applyStaticText(); pushDisplay(); show(A.view); };
$('#lockBtn').onclick = lockApp;
setLang(A.lang);
showGate();
