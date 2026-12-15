// Renders the PDF report (called by main via executeJavaScript).
window.render = function render(d) {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  document.documentElement.lang = d.lang;
  const L = d.labels;
  const cats = d.categories && d.categories.length ? d.categories : [{ label: '', scores: d.scores || [] }];
  const num = (v) => (d.weighted ? Number(v).toFixed(4) : String(v));
  const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(2)}%`);
  const line = (d.rules || []).find((l) => /equal voice|เสียงเท่าเทียม/.test(l)) || '';
  const turnout = d.turnout || [];
  const showAvg = d.ballotType === 'stars';
  const votedText = d.eligible == null ? String(d.voted)
    : `${d.voted} / ${d.eligible} (${d.eligible ? ((d.voted / d.eligible) * 100).toFixed(1) : 0}%)`;
  document.getElementById('root').innerHTML = `
  <header><img src="assets/kcs-logo-transparent.png" alt="KCS"><div class="t"><div class="muted">${esc(L.page)}</div><h1>${esc(d.title)}</h1>
    ${d.description ? `<div class="muted">${esc(d.description)}</div>` : ''}</div></header>
  <div class="meta">
    <div>${esc(L.voted)}<b>${esc(votedText)}</b></div>
    <div>${esc(L.method)}<b>${esc(d.method)}</b></div>
    <div>${esc(L.status)}<b>${esc(d.status)}</b></div>
  </div>
  ${d.params && d.params.length ? `<div class="muted">${esc(L.params)}: ${d.params.map(([k, v]) => `${esc(k)} <b>${esc(v)}</b>`).join(' · ')}</div>` : ''}
  ${line ? `<div class="results-line">${esc(line)}</div>` : ''}
  ${cats.map((cat) => {
    const scores = cat.scores || [];
    const max = Math.max(...scores.map((s) => Number(s.score)), 1e-9);
    return `<h2>${esc(L.ranking)}${cat.label ? ` · ${esc(cat.label)}` : ''}</h2>
    <table><colgroup>
      <col style="width:7%"><col style="width:29%"><col style="width:11%"><col style="width:8%"><col style="width:9%">
      <col style="width:7%"><col style="width:8%"><col style="width:13%"><col style="width:8%">
    </colgroup><thead><tr>
      <th>${esc(L.rankCols[0])}</th><th>${esc(L.rankCols[2])}</th>
      <th class="n">${esc(L.rankCols[5])}</th><th class="n">${esc(L.rankCols[6])}</th>
      <th class="n">${esc(L.rankCols[7])}</th><th class="n">${esc(L.rankCols[8])}</th>
      <th class="n">${esc(L.rankCols[9])}</th><th>${esc(L.rankCols[4])}</th><th>${esc(L.rankCols[10])}</th>
    </tr></thead><tbody>
    ${scores.map((s) => `<tr class="r${s.rank}">
      <td>${s.rank}${s.is_tie ? `<span class="flag tieword">(${esc(L.tie)})</span>` : ''}</td>
      <td class="opt">${s.image_url ? `<img class="ophoto" src="${esc(s.image_url)}" alt="">` : ''}${s.number ? `<b class="onum">${esc(s.number)}</b> ` : ''}<b>${esc(s.label)}</b>
        ${s.subtitle ? `<div class="pp">${esc(s.subtitle)}</div>` : ''}
        ${s.person ? `<div class="pp">${esc(s.person)}</div>` : ''}
        <div class="obar"><i style="width:${(Number(s.score) / max * 100).toFixed(1)}%"></i></div></td>
      <td class="n">${num(s.score)}</td><td class="n">${pct(s.pct)}</td>
      <td class="n">${s.raw_points ?? ''}</td><td class="n">${s.raw_votes ?? ''}</td>
      <td class="n">${showAvg && s.avg != null ? Number(s.avg).toFixed(2) : '—'}</td>
      <td>${esc(s.group_name || '')}</td>
      <td class="flag">${s.is_tie ? '⚠' : ''}</td>
    </tr>`).join('')}
    </tbody></table>`;
  }).join('')}
  ${turnout.length ? `<h2>${esc(L.turnout)}</h2>
  <table class="turnout"><colgroup><col style="width:28%"><col style="width:14%"><col style="width:14%"><col style="width:14%"><col style="width:16%"><col style="width:14%"></colgroup>
  <thead><tr>${L.turnoutCols.map((c, i) => `<th class="${i > 0 && i < 4 ? 'n' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>
  ${turnout.map((x) => `<tr><td>${esc(x.group_name || x.department || '')}</td><td class="n">${x.headcount}</td><td class="n">${x.voted}</td>
    <td class="n">${x.turnout_pct ?? '—'}%</td><td class="flag">${x.low_turnout ? '⚠' : ''}</td><td class="flag">${x.excluded ? '✕' : ''}</td></tr>`).join('')}
  </tbody></table>` : ''}
  <h2>${esc(d.rulesTitle)}</h2><ol>${d.rules.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>
  <footer><span>KCS Vote · K Casting and Solution Co., Ltd.</span><span>${esc(L.exported)}: ${esc(d.exportedAt)}</span></footer>`;
  return document.fonts.ready.then(() => Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = r; i.onerror = r; }))))).then(() => true);
};
