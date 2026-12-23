/* KCS Vote — voter page (no build step, no framework).
 * Talks to Supabase PostgREST RPCs with the public anon key only:
 *   get_open_topics(), voter_names(topic), submit_ballot(topic, employee, selections, request)
 * Add ?demo=1 to the URL to try the UI with fake data (no network).
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------ i18n
  const T = {
    th: {
      loading: 'กำลังโหลด…',
      noTopic: 'ขณะนี้ยังไม่มีหัวข้อที่เปิดโหวต',
      noTopicHint: 'โปรดรอประกาศจากผู้จัดงาน แล้วลองใหม่อีกครั้ง',
      retry: 'ลองใหม่',
      chooseTopic: 'เลือกหัวข้อที่ต้องการโหวต',
      scheduled: 'เปิดโหวตเวลา',
      ended: 'หมดเวลาโหวตแล้ว',
      closesAt: 'ปิดรับโหวตเวลา',
      step1: 'ขั้นที่ 1/3 · เลือกชื่อของคุณ',
      searchPh: 'พิมพ์ชื่อหรือนามสกุล…',
      allDepts: 'ทุกกลุ่ม',
      voted: 'โหวตแล้ว',
      noMatch: 'ไม่พบชื่อ ลองพิมพ์เฉพาะชื่อจริง หรือเลือก "ทุกแผนก"',
      countNames: (n) => `${n} รายชื่อ`,
      youAre: 'คุณคือ',
      department: 'กลุ่ม',
      isThisYou: 'ใช่คุณหรือไม่?',
      yesMe: 'ใช่ ฉันเอง',
      notMe: 'ไม่ใช่ฉัน',
      step2: 'ขั้นที่ 2/3 · เลือกคำตอบ',
      next: 'ถัดไป',
      back: 'ย้อนกลับ',
      step3: 'ขั้นที่ 3/3 · ยืนยันการโหวต',
      reviewName: 'ผู้โหวต',
      generalVoter: 'ผู้โหวตทั่วไป',
      reviewChoice: 'คำตอบของคุณ',
      reviewNote: 'เมื่อยืนยันแล้วจะแก้ไขไม่ได้ และการโหวตเป็นความลับ',
      reviewNoteTrace: 'เมื่อยืนยันแล้วจะแก้ไขไม่ได้ ผู้ดูแลระบบสามารถตรวจสอบได้ว่าใครเลือกอะไร',
      confirm: 'ยืนยันการโหวต',
      sending: 'กำลังส่ง…',
      thanks: 'ขอบคุณที่ร่วมโหวต!',
      thanksSub: 'บันทึกการโหวตแล้ว ปิดหน้านี้ได้เลย ผลจะประกาศบนจอหลัก',
      again: 'กลับหน้าแรก (สำหรับผู้โหวตคนถัดไป)',
      anonymity: 'การโหวตเป็นความลับ — ระบบไม่บันทึกว่าใครเลือกอะไร',
      anonymityTrace: 'ผู้ดูแลระบบสามารถตรวจสอบได้ว่าใครโหวตให้ใคร',
      general: 'ทั่วไป',
      categoryOf: (a, b) => `หมวด ${a} จาก ${b}`,
      pickUpTo: (n) => `เลือกได้ไม่เกิน ${n} ตัวเลือก`,
      rankUpTo: (n) => `จัดอันดับได้ไม่เกิน ${n} อันดับ (คลิกเพื่อเรียงลำดับ)`,
      starsHint: (n) => `ให้คะแนน 1–${n} ดาวต่อตัวเลือก (อย่างน้อย 1 ตัวเลือก)`,
      yesNoHint: 'เลือกเห็นด้วย ไม่เห็นด้วย หรืองดออกเสียง',
      yourGroupTag: 'กลุ่มของคุณ',
      blockedSelf: 'ไม่สามารถเลือกกลุ่มของคุณเองได้',
      points: (n) => `${n} คะแนน`,
      stars: (n) => `${n} ดาว`,
      notRated: 'ยังไม่ให้คะแนน',
      errors: {
        ALREADY_VOTED: 'ชื่อนี้โหวตไปแล้ว หากไม่ใช่คุณ โปรดแจ้งผู้ดูแลระบบ',
        TOPIC_CLOSED: 'หัวข้อนี้ปิดรับโหวตแล้ว',
        NO_VOTERS: 'เปิดโหวตแล้ว แต่ยังไม่มีรายชื่อพนักงานในระบบ โปรดแจ้งผู้ดูแล',
        TIME_ENDED: 'หมดเวลาโหวตแล้ว',
        NOT_STARTED: 'ยังไม่ถึงเวลาเปิดโหวต',
        TOPIC_NOT_FOUND: 'ไม่พบหัวข้อนี้',
        UNKNOWN_VOTER: 'ไม่พบรายชื่อนี้ในระบบ',
        BAD_OPTION: 'ตัวเลือกไม่ถูกต้อง โปรดเลือกใหม่',
        BAD_BALLOT: 'คำตอบยังไม่ครบหรือไม่ถูกต้อง โปรดตรวจสอบอีกครั้ง',
        SELF_VOTE_BLOCKED: 'หัวข้อนี้ไม่อนุญาตให้เลือกกลุ่มของคุณเอง',
        BAD_REQUEST: 'ข้อมูลไม่ครบ โปรดลองใหม่',
        RATE_LIMITED: 'มีการส่งข้อมูลถี่เกินไป โปรดรอสักครู่แล้วลองใหม่',
        NETWORK: 'เชื่อมต่อไม่ได้ โปรดตรวจสอบอินเทอร์เน็ตแล้วลองใหม่',
        CONFIG: 'ระบบยังไม่ได้ตั้งค่า (config.js)',
        UNKNOWN: 'เกิดข้อผิดพลาด โปรดลองใหม่',
      },
    },
    en: {
      loading: 'Loading…',
      noTopic: 'No voting topic is open right now',
      noTopicHint: 'Please wait for the organiser’s announcement and try again.',
      retry: 'Try again',
      chooseTopic: 'Choose a topic to vote on',
      scheduled: 'Opens at',
      ended: 'Voting time has ended',
      closesAt: 'Closes at',
      step1: 'Step 1/3 · Find your name',
      searchPh: 'Type first or last name…',
      allDepts: 'All groups',
      voted: 'Voted',
      noMatch: 'No match. Try another spelling or group.',
      countNames: (n) => `${n} names`,
      youAre: 'You are',
      department: 'Group',
      isThisYou: 'Is this you?',
      yesMe: 'Yes, that’s me',
      notMe: 'Not me',
      step2: 'Step 2/3 · Make your choice',
      next: 'Next',
      back: 'Back',
      step3: 'Step 3/3 · Confirm your vote',
      reviewName: 'Voter',
      generalVoter: 'General voter',
      reviewChoice: 'Your choices',
      reviewNote: 'Votes cannot be changed after confirming. Your vote is secret.',
      reviewNoteTrace: 'Votes cannot be changed after confirming. Administrators can see who voted for what.',
      confirm: 'Confirm vote',
      sending: 'Sending…',
      thanks: 'Thank you for voting!',
      thanksSub: 'Your vote is saved. You can close this page now. Results will be shown on the main screen.',
      again: 'Back to start (for the next voter)',
      anonymity: 'Secret ballot — the system never stores who chose what.',
      anonymityTrace: 'Administrators can see who voted for whom.',
      general: 'General',
      categoryOf: (a, b) => `Category ${a} of ${b}`,
      pickUpTo: (n) => `Pick up to ${n} options`,
      rankUpTo: (n) => `Rank up to ${n} options (click to set order)`,
      starsHint: (n) => `Rate each option from 1 to ${n} stars (at least one option)`,
      yesNoHint: 'Choose yes, no, or abstain',
      yourGroupTag: 'Your group',
      blockedSelf: 'You cannot choose your own group',
      points: (n) => `${n} points`,
      stars: (n) => `${n} stars`,
      notRated: 'Not rated',
      errors: {
        ALREADY_VOTED: 'This name has already voted. If it was not you, please tell the administrator.',
        TOPIC_CLOSED: 'Voting for this topic is closed.',
        NO_VOTERS: 'Voting is open, but the employee list is empty. Please tell the administrator.',
        TIME_ENDED: 'Voting time has ended.',
        NOT_STARTED: 'Voting has not started yet.',
        TOPIC_NOT_FOUND: 'Topic not found.',
        UNKNOWN_VOTER: 'This name is not in the list.',
        BAD_OPTION: 'Invalid option, please choose again.',
        BAD_BALLOT: 'Your answers are incomplete or invalid. Please check again.',
        SELF_VOTE_BLOCKED: 'This topic does not allow voting for your own group.',
        BAD_REQUEST: 'Missing data, please try again.',
        RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
        NETWORK: 'Cannot connect. Check your internet connection and try again.',
        CONFIG: 'The system is not configured yet (config.js).',
        UNKNOWN: 'Something went wrong. Please try again.',
      },
    },
  };

  const params = new URLSearchParams(location.search);
  const DEMO = params.get('demo') === '1';
  const S = {
    lang: (params.get('lang') || localStorage.getItem('kcs-lang') || 'th') === 'en' ? 'en' : 'th',
    step: 'loading', topics: [], topic: null, voters: [], me: null,
    answers: {}, catIndex: 0, optQuery: '', query: '', dept: '', requestId: null, error: null, busy: false,
  };
  const t = (k) => T[S.lang][k];
  const app = document.getElementById('app');

  // ------------------------------------------------------------------ utils
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  const norm = (s) => String(s || '').normalize('NFC').toLowerCase()
    .replace(/[ัิ-ฺ็-๎̀-ͯ]/g, '').replace(/\s+/g, '');
  const fullName = (v) => `${v.first_name} ${v.last_name || ''}`.trim();
  const label = (o) => (S.lang === 'en' && o.label_en) || o.label;
  const subtitle = (o) => (S.lang === 'en' && o.subtitle_en) || o.subtitle || '';
  const personHtml = (o) => (o.person_name || o.person_title
    ? `<span class="opt-person">${o.person_name ? `<span class="pn">${esc(o.person_name)}</span>` : ''}${o.person_title ? `<span class="pt">${esc(o.person_title)}</span>` : ''}</span>`
    : '');
  const title = (tp) => (S.lang === 'en' && tp.title_en) || tp.title;
  const desc = (tp) => (S.lang === 'en' && tp.description_en) || tp.description || '';
  const fmtTime = (iso) => new Date(iso).toLocaleString(S.lang === 'th' ? 'th-TH' : 'en-GB',
    { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const typeOf = () => (S.topic && S.topic.ballot_type) || 'single';
  const configOf = () => (S.topic && S.topic.ballot_config) || {};
  const maxChoices = () => Math.max(1, Number(configOf().max_choices) || 3);
  const rankPoints = () => (Array.isArray(configOf().rank_points) && configOf().rank_points.length ? configOf().rank_points : [3, 2, 1]);
  const maxStars = () => Math.max(1, Number(configOf().max_stars) || 5);
  const catKey = (c) => (c == null || c === '' ? '__default__' : c);
  const categories = () => {
    const seen = new Set();
    const out = [];
    (S.topic?.options || []).forEach((o) => {
      const key = catKey(o.category);
      if (!seen.has(key)) { seen.add(key); out.push({ key, name: o.category || '' }); }
    });
    return out.length ? out : [{ key: '__default__', name: '' }];
  };
  const optionsOf = (key) => (S.topic?.options || []).filter((o) => catKey(o.category) === key);
  const catLabel = (name) => name || t('general');
  const currentCat = () => categories()[Math.min(S.catIndex, categories().length - 1)];
  const optionById = (id) => (S.topic?.options || []).find((o) => o.id === id);

  function resetAnswers() {
    S.answers = {}; S.catIndex = 0; S.optQuery = '';
    categories().forEach((c) => {
      const type = typeOf();
      S.answers[c.key] = type === 'multi' || type === 'ranked' ? [] : type === 'stars' ? {} : null;
    });
  }
  function validCategory(key) {
    const a = S.answers[key]; const type = typeOf();
    if (type === 'multi') return Array.isArray(a) && a.length >= 1 && a.length <= maxChoices();
    if (type === 'ranked') return Array.isArray(a) && a.length >= 1 && a.length <= rankPoints().length;
    if (type === 'stars') return a && Object.values(a).length >= 1;
    return !!a;
  }
  function allValid() { return categories().every((c) => validCategory(c.key)); }

  function buildSelections() {
    const type = typeOf(); const out = [];
    categories().forEach((c) => {
      const a = S.answers[c.key];
      if (type === 'single' || type === 'yes_no') {
        if (a) out.push({ option_id: a, value: 1 });
      } else if (type === 'multi') {
        (a || []).forEach((id) => out.push({ option_id: id, value: 1 }));
      } else if (type === 'ranked') {
        (a || []).forEach((id, i) => out.push({ option_id: id, value: rankPoints()[i] || 1 }));
      } else {
        Object.entries(a || {}).forEach(([option_id, value]) => out.push({ option_id, value }));
      }
    });
    return out;
  }

  // ------------------------------------------------------------------ API
  class ApiError extends Error { constructor(code) { super(code); this.code = code; } }
  const cfg = window.KCS_CONFIG || {};

  async function rpc(fn, args) {
    if (DEMO) return demoRpc(fn, args);
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_URL.includes('YOUR-PROJECT')) throw new ApiError('CONFIG');
    const headers = { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY };
    if (cfg.SUPABASE_ANON_KEY.startsWith('eyJ')) headers.Authorization = 'Bearer ' + cfg.SUPABASE_ANON_KEY;
    let res;
    try {
      res = await fetch(`${cfg.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args || {}), cache: 'no-store' });
    } catch (e) { throw new ApiError('NETWORK'); }
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (body && body.message) || '';
      throw new ApiError(T.th.errors[msg] ? msg : res.status === 429 ? 'RATE_LIMITED' : 'UNKNOWN');
    }
    return body;
  }

  async function submitWithRetry() {
    const args = {
      p_topic: S.topic.id,
      p_employee: S.me ? S.me.id : null,
      p_selections: buildSelections(),
      p_request: S.requestId,
    };
    let last;
    for (let i = 0; i < 4; i++) {
      try {
        const r = await rpc('submit_ballot', args);
        if (r && r.ok) return r;
        throw new ApiError((r && r.code) || 'UNKNOWN');
      } catch (e) {
        last = e;
        if (e.code !== 'NETWORK') throw e;
        await new Promise((ok) => setTimeout(ok, 800 * (i + 1)));
      }
    }
    throw last;
  }

  // ------------------------------------------------------------------ data
  async function loadTopics() {
    S.step = 'loading'; render();
    try {
      S.topics = await rpc('get_open_topics', {});
      if (S.topic) S.topic = S.topics.find((x) => x.id === S.topic.id) || null;
      if (!S.topics.length) S.step = 'none';
      else if (S.topics.length === 1) await pickTopic(S.topics[0].id);
      else S.step = 'topics';
    } catch (e) { fail(e); }
    render();
  }

  async function pickTopic(id) {
    S.topic = S.topics.find((x) => x.id === id);
    S.me = null; S.query = ''; S.dept = ''; S.error = null;
    if (!S.topic || S.topic.state !== 'open') { S.step = 'topics'; return; }
    resetAnswers();
    if (S.topic.voter_mode === 'open') {
      S.step = 'choose';
      return;
    }
    await loadNames();
    S.step = 'names';
  }

  async function loadNames() {
    S.voters = await rpc('voter_names', { p_topic: S.topic.id });
    if (S.voters.length) return;
    // an empty list means either "not accepting" or "no employees imported": ask which
    const open = (await rpc('get_open_topics', {})).some((x) => x.id === S.topic.id && x.state === 'open');
    throw new ApiError(open ? 'NO_VOTERS' : 'TOPIC_CLOSED');
  }

  function fail(e) {
    S.error = (e && e.code) || 'UNKNOWN';
    S.step = 'error';
    if (!(e instanceof ApiError)) console.error(e);
  }

  // ------------------------------------------------------------------ render
  const svg = (d, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICO = {
    check: '<path d="m5 12 5 5 9-10"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    ballot: '<rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V5h8v6M10 8h4"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  };
  function stepHeader(text) {
    const n = { names: 1, me: 1, choose: 2, review: 3 }[S.step] || 1;
    return `<div class="topic-head">
      <h1>${esc(title(S.topic))}</h1>
      ${desc(S.topic) ? `<p class="muted">${esc(desc(S.topic))}</p>` : ''}
      ${S.topic.close_at ? `<p class="pill">${t('closesAt')} ${esc(fmtTime(S.topic.close_at))}</p>` : ''}
    </div><div class="progress" aria-hidden="true">${[1, 2, 3].map((i) => `<span class="${i < n ? 'done' : i === n ? 'now' : ''}"></span>`).join('')}</div><p class="step">${text}</p>`;
  }

  function optionBody(o) {
    const sub = subtitle(o);
    return `${o.image_url ? `<img class="opt-img" src="${esc(o.image_url)}" alt="" loading="lazy">` : ''}
      ${o.number ? `<span class="opt-number">${esc(o.number)}</span>` : ''}
      <span class="opt-label">${esc(label(o))}</span>
      ${sub ? `<span class="opt-sub">${esc(sub)}</span>` : ''}
      ${personHtml(o)}`;
  }

  function selfInfo(o) {
    if (!S.me || !o.group_name) return { self: false, blocked: false };
    const self = o.group_name === S.me.department;
    return { self, blocked: self && !!S.topic.block_self_group };
  }

  function renderOptions() {
    const cat = currentCat(); const key = cat.key; const opts = optionsOf(key); const type = typeOf(); const ans = S.answers[key];
    if (type === 'stars') {
      const max = maxStars();
      return `<div class="hint-line">${t('starsHint')(max)}</div><div class="option-list">${opts.map((o) => {
        const si = selfInfo(o); const val = (ans && ans[o.id]) || 0;
        return `<div class="option star-option ${si.blocked ? 'blocked' : ''}" data-id="${o.id}">
          <div class="star-opt-head">${optionBody(o)}${si.self ? `<span class="tag">${t('yourGroupTag')}</span>` : ''}${si.blocked ? `<span class="tag warn-tag">${t('blockedSelf')}</span>` : ''}</div>
          <div class="stars" role="group" aria-label="${esc(label(o))}">
            ${Array.from({ length: max }, (_, i) => i + 1).map((v) => `<button type="button" class="star ${v <= val ? 'on' : ''}" data-act="star" data-id="${o.id}" data-v="${v}" ${si.blocked ? 'disabled' : ''} aria-label="${t('stars')(v)}">${svg(ICO.star)}</button>`).join('')}
            <span class="star-val">${val ? t('stars')(val) : t('notRated')}</span>
          </div>
        </div>`;
      }).join('')}</div>`;
    }
    if (type === 'ranked') {
      const max = rankPoints().length;
      return `<div class="hint-line">${t('rankUpTo')(max)}</div><div class="options">${opts.map((o) => {
        const idx = ans.indexOf(o.id); const on = idx >= 0; const si = selfInfo(o);
        const full = ans.length >= max && !on;
        return `<button type="button" class="option ${on ? 'selected' : ''} ${si.blocked ? 'blocked' : ''}" data-act="rank" data-id="${o.id}" ${si.blocked || full ? 'disabled' : ''} aria-pressed="${on}">
          ${on ? `<span class="rank-badge">${idx + 1}<small>${t('points')(rankPoints()[idx] || 0)}</small></span>` : ''}
          ${optionBody(o)}
          ${si.self ? `<span class="tag">${t('yourGroupTag')}</span>` : ''}
          ${si.blocked ? `<span class="tag warn-tag">${t('blockedSelf')}</span>` : ''}
          <span class="check" aria-hidden="true">${svg(ICO.check)}</span>
        </button>`;
      }).join('')}</div>`;
    }
    const multi = type === 'multi';
    const selected = multi ? (ans || []) : (ans ? [ans] : []);
    const full = multi && selected.length >= maxChoices();
    return `${multi ? `<div class="hint-line">${t('pickUpTo')(maxChoices())}</div>` : type === 'yes_no' ? `<div class="hint-line">${t('yesNoHint')}</div>` : ''}
      <div class="options">${opts.map((o) => {
        const on = selected.includes(o.id); const si = selfInfo(o);
        const disabled = si.blocked || (full && !on);
        return `<button type="button" class="option ${on ? 'selected' : ''} ${si.blocked ? 'blocked' : ''}" data-act="${multi ? 'multi' : 'pick'}" data-id="${o.id}" ${disabled ? 'disabled' : ''} aria-pressed="${on}">
          ${optionBody(o)}
          ${si.self ? `<span class="tag">${t('yourGroupTag')}</span>` : ''}
          ${si.blocked ? `<span class="tag warn-tag">${t('blockedSelf')}</span>` : ''}
          <span class="check" aria-hidden="true">${svg(ICO.check)}</span>
        </button>`;
      }).join('')}</div>`;
  }

  function reviewHtml() {
    return categories().map((c) => {
      const opts = optionsOf(c.key); const type = typeOf(); const a = S.answers[c.key];
      let rows = '';
      if (type === 'single' || type === 'yes_no') {
        const o = optionById(a);
        rows = o ? `<div class="choice">${esc(label(o))}${o.number ? ` <small class="muted">${esc(o.number)}</small>` : ''}</div>` : `<div class="muted">—</div>`;
      } else if (type === 'multi') {
        rows = (a || []).map((id) => optionById(id)).filter(Boolean)
          .map((o) => `<div class="choice small-choice">${svg(ICO.check)} ${esc(label(o))}</div>`).join('') || `<div class="muted">—</div>`;
      } else if (type === 'ranked') {
        rows = (a || []).map((id, i) => {
          const o = optionById(id);
          return o ? `<div class="choice small-choice"><b>${i + 1}</b> ${esc(label(o))} <span class="muted">· ${t('points')(rankPoints()[i] || 0)}</span></div>` : '';
        }).join('') || `<div class="muted">—</div>`;
      } else {
        rows = Object.entries(a || {}).map(([id, v]) => {
          const o = optionById(id);
          return o ? `<div class="choice small-choice">${esc(label(o))} <span class="muted">· ${t('stars')(v)}</span></div>` : '';
        }).join('') || `<div class="muted">—</div>`;
      }
      return `<div class="review-cat"><p class="muted small">${esc(catLabel(c.name))}</p>${rows}</div>`;
    }).join('');
  }

  const views = {
    loading: () => `<div class="center"><div class="spinner"></div><p class="muted">${t('loading')}</p></div>`,
    none: () => `<div class="card center">
        <div class="big-icon">${svg(ICO.ballot)}</div><h2>${t('noTopic')}</h2><p class="muted">${t('noTopicHint')}</p>
        <button class="btn primary" data-act="reload">${t('retry')}</button></div>`,
    error: () => `<div class="card center">
        <div class="big-icon warn">${svg(ICO.alert)}</div><h2>${esc(T[S.lang].errors[S.error] || T[S.lang].errors.UNKNOWN)}</h2>
        <button class="btn primary" data-act="reload">${t('retry')}</button></div>`,
    topics: () => `<h2 class="h2">${t('chooseTopic')}</h2><div class="list">${S.topics.map((tp) => `
        <button class="topic-card" data-act="topic" data-id="${tp.id}" ${tp.state !== 'open' ? 'disabled' : ''}>
          <strong>${esc(title(tp))}</strong>
          ${desc(tp) ? `<span class="muted">${esc(desc(tp))}</span>` : ''}
          ${tp.state === 'scheduled' ? `<span class="pill">${t('scheduled')} ${esc(fmtTime(tp.open_at))}</span>` : ''}
          ${tp.state === 'ended' ? `<span class="pill warn">${t('ended')}</span>` : ''}
        </button>`).join('')}</div>`,
    names: () => {
      const depts = [...new Set(S.voters.map((v) => v.department))].sort((a, b) => a.localeCompare(b, 'th'));
      return `${S.topics.length > 1 ? `<button class="link" data-act="topics">‹ ${t('back')}</button>` : ''}
        ${stepHeader(t('step1'))}
        <div class="search">
          <input id="q" type="search" inputmode="search" autocomplete="off" autocorrect="off" spellcheck="false"
                 placeholder="${t('searchPh')}" value="${esc(S.query)}" aria-label="${t('searchPh')}">
          <select id="dept" aria-label="${t('department')}">
            <option value="">${t('allDepts')}</option>
            ${depts.map((d) => `<option ${d === S.dept ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </div>
        <p class="muted small" id="count"></p>
        <ul class="names" id="names" role="listbox"></ul>`;
    },
    me: () => `${stepHeader(t('step1'))}
      <div class="card who">
        <p class="muted">${t('youAre')}</p>
        <p class="who-name">${esc(fullName(S.me))}</p>
        <p class="who-dept"><span class="muted">${t('department')}</span> <strong>${esc(S.me.department)}</strong></p>
        <p class="muted">${t('isThisYou')}</p>
        <div class="row">
          <button class="btn ghost" data-act="notme">${t('notMe')}</button>
          <button class="btn primary" data-act="isme">${t('yesMe')}</button>
        </div>
      </div>`,
    choose: () => {
      const cats = categories(); const cat = currentCat(); const key = cat.key;
      const isLast = S.catIndex >= cats.length - 1;
      const backAct = S.catIndex > 0 ? 'prevCat' : (S.me ? 'toMe' : 'topics');
      const nextAct = isLast ? 'review' : 'nextCat';
      return `${stepHeader(t('step2'))}
        ${cats.length > 1 ? `<div class="cat-bar"><span class="pill">${esc(t('categoryOf')(S.catIndex + 1, cats.length))}</span><strong>${esc(catLabel(cat.name))}</strong></div>` : ''}
        ${optionsOf(key).length > 12 ? `<div class="search"><input id="oq" type="search" inputmode="search" autocomplete="off" spellcheck="false" placeholder="${t('searchPh')}" value="${esc(S.optQuery)}" aria-label="${t('searchPh')}"></div>` : ''}
        ${renderOptions()}
        <div class="sticky-actions">
          <button class="btn ghost" data-act="${backAct}">${t('back')}</button>
          <button class="btn primary" data-act="${nextAct}" ${validCategory(key) ? '' : 'disabled'}>${t('next')}</button>
        </div>`;
    },
    review: () => `${stepHeader(t('step3'))}
      <div class="card review">
        <p class="muted">${t('reviewName')}</p>
        <p class="strong">${S.me ? `${esc(fullName(S.me))} · ${esc(S.me.department)}` : esc(t('generalVoter'))}</p>
        <p class="muted">${t('reviewChoice')}</p>
        ${reviewHtml()}
        <p class="note">${t(S.topic?.traceable ? 'reviewNoteTrace' : 'reviewNote')}</p>
        ${S.error ? `<p class="err" role="alert">${esc(T[S.lang].errors[S.error] || T[S.lang].errors.UNKNOWN)}</p>` : ''}
        <div class="row">
          <button class="btn ghost" data-act="toChoose" ${S.busy ? 'disabled' : ''}>${t('back')}</button>
          <button class="btn primary" data-act="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? t('sending') : t('confirm')}</button>
        </div>
      </div>`,
    done: () => `<div class="card center done">
        <div class="tick" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M14 27l8 8 16-17"/></svg></div>
        <h2>${t('thanks')}</h2><p class="muted">${t('thanksSub')}</p>
        <button class="btn ghost" data-act="restart">${t('again')}</button></div>`,
  };

  function render(preserveScroll = false) {
    document.documentElement.lang = S.lang;
    document.getElementById('lang').textContent = S.lang === 'th' ? 'EN' : 'ไทย';
    document.getElementById('foot').innerHTML = `${svg(ICO.lock)}${t((S.topic ? S.topic.traceable : S.topics.some((x) => x.traceable)) ? 'anonymityTrace' : 'anonymity')}`;
    const y = window.scrollY;
    const v = views[S.step] || views.loading;
    app.innerHTML = v();
    app.querySelectorAll('[data-act]').forEach((el) => el.addEventListener('click', onAction));
    if (S.step === 'names') bindNames();
    if (S.step === 'choose') bindOptSearch();
    if (preserveScroll) window.scrollTo({ top: y }); else window.scrollTo({ top: 0 });
  }

  // Many options (e.g. a roster contest): filter the buttons already on screen, so selections are untouched.
  function bindOptSearch() {
    const q = document.getElementById('oq');
    if (!q) return;
    const apply = () => {
      const nq = norm(S.optQuery);
      app.querySelectorAll('.option[data-id]').forEach((el) => { el.hidden = !!nq && !norm(el.textContent).includes(nq); });
    };
    q.addEventListener('input', () => { S.optQuery = q.value; apply(); });
    apply();
  }

  function bindNames() {
    const q = document.getElementById('q');
    const sel = document.getElementById('dept');
    const list = document.getElementById('names');
    const count = document.getElementById('count');
    const draw = () => {
      const nq = norm(S.query);
      const rows = S.voters.filter((v) => (!S.dept || v.department === S.dept)
        && (!nq || norm(fullName(v)).includes(nq) || norm(v.last_name + v.first_name).includes(nq)));
      count.textContent = T[S.lang].countNames(rows.length);
      list.innerHTML = rows.length ? rows.slice(0, 200).map((v) => `
        <li><button class="name ${v.voted ? 'is-voted' : ''}" data-id="${v.id}" ${v.voted ? 'disabled aria-disabled="true"' : ''}>
          <span><strong>${esc(fullName(v))}</strong><small>${esc(v.department)}</small></span>
          ${v.voted ? `<em>${t('voted')}</em>` : '<b aria-hidden="true">›</b>'}
        </button></li>`).join('') : `<li class="muted empty">${t('noMatch')}</li>`;
    };
    q.addEventListener('input', () => { S.query = q.value; draw(); });
    sel.addEventListener('change', () => { S.dept = sel.value; draw(); });
    list.addEventListener('click', (ev) => {
      const b = ev.target.closest('button.name');
      if (!b || b.disabled) return;
      S.me = S.voters.find((v) => v.id === b.dataset.id);
      S.error = null;
      S.step = 'me'; render();
    });
    draw();
  }

  async function onAction(ev) {
    const el = ev.currentTarget;
    const key = currentCat().key;
    switch (el.dataset.act) {
      case 'reload': S.error = null; S.topic = null; return loadTopics();
      case 'topics': S.step = 'topics'; return render();
      case 'topic':
        try { await pickTopic(el.dataset.id); } catch (e) { fail(e); }
        return render();
      case 'notme': S.me = null; S.step = 'names'; return render();
      case 'isme': resetAnswers(); S.step = 'choose'; return render();
      case 'toMe': S.step = 'me'; return render();
      case 'pick':
        S.answers[key] = el.dataset.id;
        return render(true);
      case 'multi': {
        const arr = Array.isArray(S.answers[key]) ? S.answers[key].slice() : [];
        const i = arr.indexOf(el.dataset.id);
        if (i >= 0) arr.splice(i, 1);
        else if (arr.length < maxChoices()) arr.push(el.dataset.id);
        S.answers[key] = arr;
        return render(true);
      }
      case 'rank': {
        const arr = Array.isArray(S.answers[key]) ? S.answers[key].slice() : [];
        const i = arr.indexOf(el.dataset.id);
        if (i >= 0) arr.splice(i, 1);
        else if (arr.length < rankPoints().length) arr.push(el.dataset.id);
        S.answers[key] = arr;
        return render(true);
      }
      case 'star': {
        const obj = { ...(S.answers[key] || {}) };
        const v = Number(el.dataset.v);
        if (obj[el.dataset.id] === v) delete obj[el.dataset.id];
        else obj[el.dataset.id] = v;
        S.answers[key] = obj;
        return render(true);
      }
      case 'nextCat':
        if (!validCategory(key)) return;
        S.catIndex = Math.min(S.catIndex + 1, categories().length - 1); S.optQuery = '';
        return render();
      case 'prevCat':
        S.catIndex = Math.max(S.catIndex - 1, 0); S.optQuery = '';
        return render();
      case 'toChoose':
        S.step = S.error === 'ALREADY_VOTED' ? 'names' : 'choose'; S.error = null;
        if (S.step === 'names') { S.me = null; try { await loadNames(); } catch (e) { fail(e); } }
        return render();
      case 'review':
        if (!allValid()) return;
        S.requestId = uuid(); S.error = null; S.step = 'review'; return render();
      case 'submit':
        S.busy = true; S.error = null; render();
        try {
          await submitWithRetry();
          S.step = 'done';
        } catch (e) {
          S.error = e.code || 'UNKNOWN';
          if (['TOPIC_CLOSED', 'TIME_ENDED', 'TOPIC_NOT_FOUND'].includes(S.error)) S.step = 'error';
        }
        S.busy = false; return render();
      case 'restart':
        S.me = null; S.answers = {}; S.query = ''; S.dept = ''; S.error = null;
        return loadTopics();
    }
  }

  document.getElementById('lang').addEventListener('click', () => {
    S.lang = S.lang === 'th' ? 'en' : 'th';
    localStorage.setItem('kcs-lang', S.lang);
    render();
  });

  setInterval(async () => {
    if (S.step !== 'names' || document.hidden || S.topic?.voter_mode === 'open') return;
    try {
      const fresh = await rpc('voter_names', { p_topic: S.topic.id });
      if (!fresh.length) return loadTopics();
      S.voters = fresh;
      const q = document.getElementById('q');
      if (q) q.dispatchEvent(new Event('input'));
    } catch (_) { /* ignore background errors */ }
  }, 20000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ['none', 'topics', 'error'].includes(S.step)) loadTopics();
  });

  // ------------------------------------------------------------------ demo mode
  const demo = (() => {
    const depts = ['ฝ่ายผลิต', 'ฝ่ายหล่อ', 'ฝ่ายแม่พิมพ์', 'ฝ่ายควบคุมคุณภาพ', 'ฝ่ายซ่อมบำรุง', 'ฝ่ายคลังสินค้า',
      'ฝ่ายจัดซื้อ', 'ฝ่ายบัญชี', 'ฝ่ายบุคคล', 'ฝ่ายขาย', 'ฝ่ายไอที', 'ฝ่ายวิศวกรรม'];
    const firsts = ['สมชาย', 'สมหญิง', 'วิชัย', 'อรุณี', 'ประเสริฐ', 'กาญจนา', 'ธนพล', 'นภา', 'ศักดิ์ชัย', 'มาลี', 'John', 'Somsak'];
    const lasts = ['ใจดี', 'รักงาน', 'ศรีสุข', 'มั่นคง', 'บุญมา', 'แก้วใส', 'ทองดี', 'Smith'];
    const voters = Array.from({ length: 60 }, (_, i) => ({
      id: 'demo-' + i, first_name: firsts[i % firsts.length], last_name: lasts[(i * 7) % lasts.length] + (i > 20 ? ' ' + i : ''),
      department: depts[i % depts.length], voted: i % 9 === 0,
    }));
    const topic = {
      id: 'demo-topic', title: 'รางวัลแผนกยอดเยี่ยมประจำปี 2569', title_en: 'Best Department Award 2026',
      description: 'เลือกแผนกที่คุณคิดว่าทำผลงานได้ดีที่สุดในปีนี้', description_en: 'Choose the department that performed best this year',
      state: 'open', open_at: null, close_at: new Date(Date.now() + 3 * 3600e3).toISOString(),
      ballot_type: 'single', ballot_config: {}, scoring_mode: 'group_weighted', block_self_group: false, voter_mode: 'roster',
      options: depts.map((d, i) => ({
        id: 'opt-' + i, label: d, label_en: null, group_name: d, category: null,
        number: String(i + 1).padStart(2, '0'), subtitle: null, image_url: null,
        person_name: i % 4 === 3 ? null : firsts[i % firsts.length] + ' ' + lasts[i % lasts.length],
        person_title: i % 4 === 2 ? null : 'ผู้จัดการแผนก' + d,
      })),
    };
    // ?demo=1&gender=1 → male/female roster contest (options are staff, ชาย first)
    if (params.get('gender') === '1') {
      topic.title = 'โหวต ชาย / หญิง ยอดนิยม'; topic.title_en = 'Most popular — male / female'; topic.scoring_mode = 'raw';
      topic.options = ['ชาย', 'หญิง'].flatMap((cat, c) => voters.filter((_, i) => i % 2 === c).map((v) => ({
        id: 'g-' + v.id, label: fullName(v), category: cat, subtitle: v.department, group_name: v.department })));
    }
    return { voters, topic };
  })();
  async function demoRpc(fn, args) {
    await new Promise((ok) => setTimeout(ok, 250));
    if (fn === 'get_open_topics') return [demo.topic];
    if (fn === 'voter_names') return demo.voters.map((v) => ({ ...v }));
    if (fn === 'submit_ballot') {
      const v = demo.voters.find((x) => x.id === args.p_employee);
      if (v && v.voted) return { ok: false, code: 'ALREADY_VOTED' };
      if (v) v.voted = true; return { ok: true };
    }
    throw new ApiError('UNKNOWN');
  }

  loadTopics();
})();
