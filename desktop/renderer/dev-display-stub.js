// DEV ONLY (excluded from the build): fakes the IPC bridge so display.html can
// be previewed in a normal browser:  dev-display.html?mode=reveal&lang=th
(function () {
  const q = new URLSearchParams(location.search);
  const depts = ['ฝ่ายผลิต', 'ฝ่ายหล่อ', 'ฝ่ายแม่พิมพ์', 'ฝ่ายควบคุมคุณภาพ', 'ฝ่ายซ่อมบำรุง', 'ฝ่ายคลังสินค้า', 'ฝ่ายจัดซื้อ', 'ฝ่ายบัญชี', 'ฝ่ายบุคคล', 'ฝ่ายขาย', 'ฝ่ายไอที', 'ฝ่ายวิศวกรรม'];
  const scores = [2.41, 2.05, 1.62, 1.1, 0.95, 0.9, 0.62, 0.55, 0.4, 0.2, 0.15, 0.05];
  const results = depts.map((d, i) => ({ id: 'o' + i, label: d, label_en: null, number: String(i + 1).padStart(2, '0'), subtitle: null, category: null,
    group_name: d, person_name: i % 3 === 2 ? null : 'คุณสมชาย ใจดี ' + (i + 1), person_title: 'ผู้จัดการ' + d,
    score: scores[i], pct: scores[i] / 10.4 * 100, raw: 30 - i * 2, raw_votes: 30 - i * 2, raw_points: 30 - i * 2, rank: i + 1, tie: false, position: i + 1 }));
  // ?one=1 → only the first option has a vote (rest 0 votes, all tied at rank 2)
  if (q.get('one')) results.forEach((r, i) => { if (i) Object.assign(r, { score: 0, pct: 0, raw: 0, raw_votes: 0, raw_points: 0, rank: 2, tie: true }); });
  if (q.get('gender')) results.forEach((r, i) => { r.category = i % 2 ? 'หญิง' : 'ชาย'; });
  const state = {
    lang: q.get('lang') || 'th', mode: q.get('mode') || 'voting', nonce: 1,
    topic: { id: 't', title: 'รางวัลแผนกยอดเยี่ยมประจำปี 2569', title_en: 'Best Department Award 2026', description: 'เลือกแผนกที่ทำผลงานได้ดีที่สุดในปีนี้', ballot_type: 'single', ballot_config: {}, scoring_mode: 'group_weighted', block_self_group: false, voter_mode: 'roster', preset: 'dept_presentation', min_turnout_pct: 30, exclude_low_turnout: true },
    voted: 87, eligible: 150, voterUrl: 'https://kcs-vote.pages.dev', qr: null, results, weighted: true,
    categories: [{ name: null, ballot_type: 'single' }],
  };
  let cb = null;
  window.kcs = { display: { onState: (fn) => { cb = fn; setTimeout(() => fn(state), 0); }, onClosed() {} } };
  window.__setState = (patch) => cb && cb(Object.assign(state, patch));
})();
