// Plain-language scoring rules (Thai / English), generated from the topic's
// parameters. Shown in the admin rules panel, on the display and in exports.
const fmt = (n) => String(Number(n)).replace(/\.0+$/, '');
const r2 = (n) => String(Math.round(n * 100) / 100);

export function rulesText(topic, lang = 'th') {
  const sn = Number(topic?.self_vote_weight ?? 0.5);
  const s = fmt(sn);
  const p = fmt(topic?.min_turnout_pct ?? 30);
  const m = Math.max(1, Math.round(Number(topic?.min_dept_voters ?? 1)));
  const weighted = topic?.weighting_enabled !== false;
  const exclude = topic?.exclude_low_turnout !== false;
  // worked example for the own-department discount: 2 votes for others + 1 for own department
  const tot = 2 + sn;
  const exSelf = sn < 1 ? { normal: r2(1 / tot), own: r2(sn / tot) } : null;
  if (lang === 'en') {
    if (!weighted) {
      return { title: 'How the score is calculated', lines: [
        'One person, one vote: each option’s score is its number of votes.',
        'Highest score ranks first. Equal scores are shown as a tie and the organiser decides their order.',
        'Voting is secret: the system never stores who chose what.',
      ] };
    }
    return { title: 'How the score is calculated', lines: [
      'Every department counts equally. Each department has exactly 1 point to give out, whether it has 5 people or 50.',
      'A department’s 1 point is split evenly among the people from that department who voted. If 10 people vote, each vote is worth 1/10 of a point. If 4 of them pick option A and 6 pick option B, A gets 0.4 and B gets 0.6.',
      exSelf
        ? `Voting for your own department counts a bit less (×${s}) than voting for another one. Example: 3 people vote, 2 for other departments and 1 for their own. The two normal votes are worth ${exSelf.normal} each and the own-department vote is worth ${exSelf.own}. The department still gives out 1 point in total.`
        : 'Voting for your own department counts the same as any other vote.',
      m > 1
        ? `A department needs at least ${m} voters to give its full 1 point. With fewer voters it gives a proportional share: k voters give k/${m} of a point (for example 1 voter gives 1/${m}). This stops a single vote from carrying a whole department.`
        : 'There is no minimum number of voters per department for a full point.',
      `If fewer than ${p}% of a department’s staff vote, the department is marked “low turnout”${exclude ? '. Its point is set aside and not counted, unless the organiser decides to count it after voting has closed.' : ', but its point is still counted.'}`,
      'An option’s final score is the sum of the points it received from every department. The highest score wins. If two options have the same score, the organiser decides the order.',
      'Voting is secret. The system never records who picked what.',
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
    'ทุกแผนกมีน้ำหนักเท่ากัน แต่ละแผนกมี 1 คะแนนให้แจกให้ตัวเลือกต่างๆ ไม่ว่าแผนกนั้นจะมีพนักงาน 5 คนหรือ 50 คน',
    '1 คะแนนของแผนกจะถูกแบ่งเท่าๆ กันให้คนในแผนกที่มาโหวตจริง เช่น มาโหวต 10 คน แต่ละเสียงมีค่า 1/10 คะแนน ถ้า 4 คนเลือก ก. และ 6 คนเลือก ข. ตัวเลือก ก. ได้ 0.4 และ ข. ได้ 0.6',
    exSelf
      ? `ถ้าโหวตให้แผนกตัวเอง เสียงนั้นมีค่าน้อยกว่าปกติ (×${s}) เช่น มาโหวต 3 คน เลือกแผนกอื่น 2 คนและเลือกแผนกตัวเอง 1 คน เสียงปกติมีค่าเสียงละ ${exSelf.normal} ส่วนเสียงที่เลือกแผนกตัวเองมีค่า ${exSelf.own} รวมแล้วแผนกยังแจกได้ 1 คะแนนเท่าเดิม`
      : 'การโหวตให้แผนกตัวเองนับเท่ากับเสียงปกติ',
    m > 1
      ? `แผนกต้องมีผู้มาโหวตอย่างน้อย ${m} คน จึงจะแจกคะแนนได้เต็ม 1 คะแนน ถ้ามาน้อยกว่านั้นจะได้ตามสัดส่วน คือมา k คน แจกได้ k/${m} คะแนน (เช่น มา 1 คน แจกได้ 1/${m} คะแนน) เพื่อไม่ให้เสียงเดียวมีอิทธิพลเท่าทั้งแผนก`
      : 'ไม่ได้กำหนดจำนวนผู้โหวตขั้นต่ำของแผนก',
    `ถ้าแผนกไหนมีคนมาโหวตน้อยกว่า ${p}% ของพนักงานทั้งแผนก จะถูกระบุว่า "มาโหวตน้อย"${exclude ? ' คะแนนของแผนกนั้นจะพักไว้ไม่นับ เว้นแต่ผู้จัดงานจะให้นับหลังปิดโหวตแล้ว' : ' แต่คะแนนของแผนกนั้นยังนับตามปกติ'}`,
    'คะแนนสุดท้ายของแต่ละตัวเลือก คือผลรวมคะแนนที่ได้จากทุกแผนก ใครคะแนนมากสุดชนะ ถ้าเท่ากันผู้จัดงานเป็นผู้ตัดสินลำดับ',
    'การโหวตเป็นความลับ ระบบไม่บันทึกว่าใครเลือกอะไร',
  ] };
}
