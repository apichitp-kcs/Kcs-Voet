// Launches Electron with KCS_SMOKE_DIR set; outputs land in desktop/smoke-out/,
// then checks the generated PDF report and Excel workbook for regressions.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import electron from 'electron';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'smoke-out');

const expected = [
  {
    label: 'ปฏิบัติการ',
    rows: [
      { rank: 1, number: '01', label: 'ฝ่ายผลิต', group: 'ฝ่ายผลิต', score: 2.4, pct: 0.32, rawPoints: 40, rawVotes: 40, tie: false },
      { rank: 2, number: '02', label: 'ฝ่ายหล่อ', group: 'ฝ่ายหล่อ', score: 1.95, pct: 0.26, rawPoints: 34, rawVotes: 34, tie: true },
      { rank: 2, number: '03', label: 'ฝ่ายแม่พิมพ์', group: 'ฝ่ายแม่พิมพ์', score: 1.5, pct: 0.2, rawPoints: 28, rawVotes: 28, tie: true },
      { rank: 4, number: '04', label: 'ฝ่ายบัญชี', group: 'ฝ่ายบัญชี', score: 1.05, pct: 0.14, rawPoints: 22, rawVotes: 22, tie: false },
      { rank: 5, number: '05', label: 'ฝ่ายบุคคล', group: 'ฝ่ายบุคคล', score: 0.6, pct: 0.08, rawPoints: 16, rawVotes: 16, tie: false },
    ],
  },
  {
    label: 'สนับสนุน',
    rows: [
      { rank: 1, number: '01', label: 'ฝ่ายขาย', group: 'ฝ่ายขาย', score: 1.8, pct: 0.4, rawPoints: 40, rawVotes: 40, tie: false },
      { rank: 2, number: '02', label: 'ฝ่ายไอที', group: 'ฝ่ายไอที', score: 1.35, pct: 0.3, rawPoints: 34, rawVotes: 34, tie: false },
      { rank: 3, number: '03', label: 'ฝ่ายวิศวกรรม', group: 'ฝ่ายวิศวกรรม', score: 0.9, pct: 0.2, rawPoints: 28, rawVotes: 28, tie: false },
      { rank: 4, number: '04', label: 'ฝ่ายจัดซื้อ', group: 'ฝ่ายจัดซื้อ', score: 0.45, pct: 0.1, rawPoints: 22, rawVotes: 22, tie: false },
    ],
  },
];

async function readPdfText(file) {
  const data = new Uint8Array(fs.readFileSync(file));
  const task = getDocument({ data, verbosity: 0 });
  const pdf = await task.promise;
  try {
    let text = '';
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      text += content.items.map((item) => item.str || '').join('');
    }
    return text;
  } finally {
    await task.destroy();
  }
}

async function checkReportPdf() {
  const norm = (s) => String(s).replace(/\s+/g, '');
  const text = norm(await readPdfText(path.join(out, 'report.pdf')));
  for (const cat of expected) {
    const heading = norm(`อันดับ · ${cat.label}`);
    assert.ok(text.includes(heading), `report.pdf is missing category heading "${heading}"`);
  }
  assert.ok(!/undefined|NaN/.test(text), 'report.pdf contains undefined or NaN');
  assert.ok(!text.includes('1.00'), 'report.pdf shows average 1.00 for a non-stars ballot');
  assert.ok(text.includes('—'), 'report.pdf must show — in the average column for a non-stars ballot');
  console.log(`PDF report OK: ${expected.map((c) => c.label).join(', ')}`);
}

async function checkStarsReportPdf() {
  const text = String(await readPdfText(path.join(out, 'stars-report.pdf'))).replace(/\s+/g, '');
  assert.ok(text.includes('4.25'), 'stars report.pdf must show average 4.25');
  assert.ok(text.includes('3.50'), 'stars report.pdf must show average 3.50');
  assert.ok(!/undefined|NaN/.test(text), 'stars report.pdf contains undefined or NaN');
  console.log('Stars PDF average OK');
}

async function checkStarsResultsXlsx() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(out, 'stars-results.xlsx'));
  const ws = wb.getWorksheet('อันดับ - ปฏิบัติการ');
  assert.ok(ws, 'stars-results.xlsx is missing the ranking sheet');
  assert.equal(Number(ws.getRow(8).getCell(10).value), 4.25, 'stars Excel average for row 1 must be 4.25');
  assert.equal(Number(ws.getRow(9).getCell(10).value), 3.5, 'stars Excel average for row 2 must be 3.5');
  console.log('Stars Excel average OK');
}

async function checkResultsXlsx() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(out, 'results.xlsx'));
  const actualSheets = wb.worksheets.map((ws) => ws.name);
  const expectedSheets = [...expected.map((c) => `อันดับ - ${c.label}`), 'อัตรามาโหวต', 'กติกา'];
  assert.deepEqual(actualSheets, expectedSheets, 'results.xlsx sheets do not match the expected categories and tabs');

  for (const cat of expected) {
    const name = `อันดับ - ${cat.label}`;
    const ws = wb.getWorksheet(name);
    assert.ok(ws, `results.xlsx is missing sheet "${name}"`);
    assert.equal(String(ws.getCell('C2').value), `รางวัลแผนกยอดเยี่ยม 2569 · ${cat.label}`, `${name}: wrong title`);
    assert.match(String(ws.getCell('C4').value), /โหวตแล้ว: 120 \/ 150/, `${name}: wrong voted line`);

    const header = ws.getRow(7).values.slice(1).map((v) => String(v ?? ''));
    assert.deepEqual(header, ['อันดับ', 'หมายเลข', 'ตัวเลือก', 'คำบรรยาย', 'กลุ่ม', 'คะแนน', '%', 'คะแนนดิบ', 'เสียง', 'เฉลี่ย', 'เสมอ', 'รูปภาพ (URL)'],
      `${name}: wrong header row`);

    const rows = cat.rows.map((want, i) => {
      const r = ws.getRow(8 + i);
      const got = {
        rank: Number(r.getCell(1).value),
        number: String(r.getCell(2).value ?? ''),
        label: String(r.getCell(3).value ?? ''),
        group: String(r.getCell(5).value ?? ''),
        score: Number(r.getCell(6).value),
        pct: Number(r.getCell(7).value),
        rawPoints: Number(r.getCell(8).value),
        rawVotes: Number(r.getCell(9).value),
        tie: String(r.getCell(11).value ?? '').trim() === 'เสมอ',
      };
      assert.equal(String(r.getCell(10).value ?? ''), '—', `${name}: average must be — for a non-stars ballot`);
      assert.deepEqual(got, want, `${name}: row ${i + 1} does not match`);
      return got.label;
    });
    assert.equal(new Set(rows).size, rows.length, `${name}: duplicate option rows`);
    assert.equal(ws.getRow(8 + cat.rows.length).getCell(3).value ?? '', '', `${name}: unexpected extra rows`);
  }
  console.log(`Excel OK: ${actualSheets.join(' | ')}`);
}

const r = spawnSync(electron, ['.'], { cwd: root, stdio: 'inherit', env: { ...process.env, KCS_SMOKE_DIR: out } });
if (r.status !== 0) process.exit(r.status ?? 1);

try {
  await checkReportPdf();
  await checkResultsXlsx();
  await checkStarsReportPdf();
  await checkStarsResultsXlsx();
  console.log('SMOKE CHECK OK');
} catch (e) {
  console.error('SMOKE CHECK FAIL', e.message);
  process.exit(1);
}
