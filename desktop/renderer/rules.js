// Plain-language scoring rules (Thai / English), generated from the topic's
// parameters. Shown in the admin rules panel, on the display and in exports.
const fmt = (n) => String(Number(n)).replace(/\.0+$/, '');

export function rulesText(topic, lang = 'th') {
  const s = fmt(topic?.self_vote_weight ?? 0.5);
  const p = fmt(topic?.min_turnout_pct ?? 30);
  const weighted = topic?.weighting_enabled !== false;
  const exclude = topic?.exclude_low_turnout !== false;
  if (lang === 'en') {
    if (!weighted) {
      return { title: 'How the score is calculated', lines: [
        'One person, one vote: each option’s score is its number of votes.',
        'Highest score ranks first. Equal scores are shown as a tie and the organiser decides their order.',
        'Voting is secret: the system never stores who chose what.',
      ] };
    }
    return { title: 'How the score is calculated', lines: [
      'Every department gets the same 1 point to give out, whether it has 5 people or 50.',
      'That 1 point is split evenly among the people from that department who voted. 10 voters → each vote is worth 1/10 of a point.',
      `Voting for your own department counts a bit less (×${s}) than voting for another one.`,
      `If fewer than ${p}% of a department's staff vote, that department is marked "low turnout"${exclude ? ' and its point is set aside unless the organiser decides to count it.' : '.'}`,
      'An option’s final score is the points it got added up from every department. Highest score wins; a tie is settled by the organiser.',
      'Voting is secret — the system never records who picked what.',
    ] };
  }
  if (!weighted) {
    return { title: 'วิธีคิดคะแนน', lines: [
      'นับแบบ 1 คน 1 เสียง: คะแนนของแต่ละตัวเลือกคือจำนวนเสียงที่ได้รับ',
      'คะแนนมากที่สุดได้อันดับ 1 หากคะแนนเท่ากันถือว่าเสมอ และผู้จัดงานเป็นผู้ตัดสินลำดับ',
      'การโหวตเป็นความลับ ระบบไม่บันทึกว่าใครเลือกอะไร',
    ] };
  }
  return { title: 'วิธีคิดคะแนน', lines: [
    'ทุกแผนกมีคะแนนให้แจกเท่ากัน 1 คะแนน ไม่ว่าแผนกนั้นจะมีคน 5 คนหรือ 50 คน',
    '1 คะแนนนี้ถูกแบ่งเท่าๆ กันให้คนในแผนกที่มาโหวต เช่น มาโหวต 10 คน แต่ละเสียงมีค่า 1/10 คะแนน',
    `ถ้าโหวตให้แผนกตัวเอง เสียงนั้นจะมีค่าน้อยกว่าปกตินิดหน่อย (×${s})`,
    `ถ้าแผนกไหนมีคนมาโหวตน้อยกว่า ${p}% ของพนักงานทั้งแผนก จะถูกระบุว่า "มาโหวตน้อย"${exclude ? ' และคะแนนของแผนกนั้นจะพักไว้ก่อน เว้นแต่ผู้จัดงานจะให้นับ' : ''}`,
    'คะแนนสุดท้ายของแต่ละตัวเลือก คือผลรวมคะแนนที่ได้จากทุกแผนก ใครคะแนนมากสุดชนะ ถ้าเท่ากันผู้จัดงานเป็นผู้ตัดสิน',
    'การโหวตเป็นความลับ ระบบไม่บันทึกว่าใครเลือกอะไร',
  ] };
}
