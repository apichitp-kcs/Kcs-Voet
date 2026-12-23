// Plain-language rules (Thai / English), generated from the topic's real settings.
// Shown in the admin rules panel, on the display and in exports.

export function resultsLine(topic, lang = 'th') {
  if (!topic || topic.scoring_mode !== 'group_weighted') return '';
  if (topic.preset === 'dept_presentation') {
    return lang === 'en'
      ? 'Every department has equal voice; votes for your own department count half.'
      : 'ทุกแผนกมีเสียงเท่าเทียมกัน เสียงที่โหวตให้แผนกของตัวเองนับครึ่งหนึ่ง';
  }
  return lang === 'en'
    ? 'Every group has equal voice; votes for your own group count half.'
    : 'ทุกกลุ่มมีเสียงเท่าเทียมกัน เสียงที่โหวตให้กลุ่มของตัวเองนับครึ่งหนึ่ง';
}

export function rulesText(topic, lang = 'th') {
  const tp = topic || {};
  const type = tp.ballot_type || 'single';
  const cfg = tp.ballot_config || {};
  const weighted = tp.scoring_mode === 'group_weighted';
  const block = !!tp.block_self_group;
  const traceable = tp.voter_mode === 'roster' && !!tp.allow_undo && !!tp.trace_votes; // admin can see who voted for what
  const pct = Number(tp.min_turnout_pct ?? 30);
  const exclude = tp.exclude_low_turnout !== false;
  const th = lang !== 'en';
  const maxChoices = Math.max(1, Number(cfg.max_choices) || 3);
  const rankPoints = Array.isArray(cfg.rank_points) && cfg.rank_points.length ? cfg.rank_points : [3, 2, 1];
  const maxStars = Math.max(1, Number(cfg.max_stars) || 5);
  const lines = [];

  if (th) {
    if (type === 'multi') lines.push(`บัตรแบบเลือกหลายตัวเลือก: เลือกได้ไม่เกิน ${maxChoices} ตัวเลือกในแต่ละหมวด`);
    else if (type === 'ranked') lines.push(`บัตรแบบจัดอันดับ: เรียงได้ไม่เกิน ${rankPoints.length} อันดับในแต่ละหมวด ได้คะแนน ${rankPoints.join('/')} ตามลำดับ`);
    else if (type === 'yes_no') lines.push('บัตรแบบใช่ / ไม่ใช่ / งดออกเสียง: เลือกอย่างใดอย่างหนึ่งต่อหมวด จำนวน "งดออกเสียง" แสดงแยก แต่ไม่รวมในเปอร์เซ็นต์ใช่/ไม่ใช่');
    else if (type === 'stars') lines.push(`บัตรแบบให้ดาว: ให้ ${1}–${maxStars} ดาวต่อตัวเลือก แสดงคะแนนรวมและค่าเฉลี่ย`);
    else lines.push('บัตรแบบเลือก 1 ตัวเลือก: เลือกได้หนึ่งตัวเลือกในแต่ละหมวด');

    lines.push('แต่ละหมวดเป็นโพลย่อยแยกกัน คิดคะแนนและจัดอันดับแยกกัน และเปอร์เซ็นต์คิดจากคะแนนรวมภายในหมวดเดียวกัน (ถ้ารวมเป็น 0 จะแสดง 0%)');

    if (!weighted) {
      lines.push('โหมดนับเสียงดิบ: 1 คน 1 เสียง คะแนนของตัวเลือกคือผลรวมแต้มที่ได้รับ ไม่มีการถ่วงน้ำหนักกลุ่ม');
    } else {
      lines.push('โหมดถ่วงน้ำหนักกลุ่ม: ใช้เมื่อมีตัวเลือกที่กำหนดกลุ่มและผู้โหวตมีกลุ่ม ถ้าไม่มีข้อมูลกลุ่มจะกลับไปนับเสียงดิบ');
      lines.push('น้ำหนักเสียงของผู้โหวตในกลุ่ม = 1 / max(จำนวนคนในกลุ่มที่มาโหวต, ceil(0.5 × จำนวนคนทั้งหมดในกลุ่ม), ceil(0.5 × ขนาดกลุ่มมัธยฐาน)) เช่น กลุ่ม 10 คน มาโหวต 2 คน น้ำหนัก = 1/max(2,5) = 0.2 กลุ่มที่มาโหวตน้อยจึงมีน้ำหนักน้อยจริง');
      lines.push('ไม่มีใครมีน้ำหนักเสียงมากกว่าคนในกลุ่มขนาดกลาง (ตัวหารไม่น้อยกว่าครึ่งหนึ่งของขนาดกลุ่มมัธยฐาน) กลุ่มที่เล็กมาก เช่น 1–2 คน จึงไม่สามารถชนะได้ด้วยเสียงเดียว');
      if (block) lines.push('การโหวตให้กลุ่มของตัวเองถูกห้ามในหัวข้อนี้');
      else lines.push('คะแนนที่โหวตให้ตัวเลือกของกลุ่มตัวเองจะถูกคูณ 0.5 (ครึ่งหนึ่ง) โดยค่าคงที่นี้กำหนดตายตัวในระบบ');
      lines.push(`ถ้ากลุ่มไหนมีคนมาโหวตน้อยกว่า ${pct}% ของสมาชิกกลุ่ม จะถูกระบุว่ามาโหวตน้อย${exclude ? ' และไม่ถูกนำมาคิดคะแนน เว้นแต่ผู้ดูแลจะนำกลับมานับหลังปิดโหวต' : ' แต่ยังนับคะแนนตามปกติ'}`);
    }
    lines.push('คะแนนมากที่สุดได้อันดับ 1 หากเท่ากันถือว่าเสมอและผู้จัดงานเป็นผู้ตัดสินลำดับ');
    const line = resultsLine(tp, 'th');
    if (line) lines.push(line);
    lines.push(traceable ? 'ผู้ดูแลระบบสามารถตรวจสอบได้ว่าใครโหวตให้ใคร' : 'การโหวตเป็นความลับ ระบบไม่บันทึกว่าใครเลือกอะไร');
    return { title: 'วิธีคิดคะแนน', lines };
  }

  if (type === 'multi') lines.push(`Multi-choice ballot: pick up to ${maxChoices} options in each category.`);
  else if (type === 'ranked') lines.push(`Ranked ballot: rank up to ${rankPoints.length} options in each category for ${rankPoints.join('/')} points in order.`);
  else if (type === 'yes_no') lines.push('Yes / No / Abstain ballot: choose one per category. Abstain is counted but left out of the yes/no percentage.');
  else if (type === 'stars') lines.push(`Star ballot: rate each option from 1 to ${maxStars} stars. The total score and average are shown.`);
  else lines.push('Single-choice ballot: pick one option in each category.');

  lines.push('Each category is a separate poll with its own score, ranking and percentages (a zero total shows 0%).');

  if (!weighted) {
    lines.push('Raw mode: one person, one vote. An option’s score is the sum of points it received; there is no group weighting.');
  } else {
    lines.push('Group-weighted mode: used only when an option has a group and the voter has a group. Without group data it falls back to raw counting.');
    lines.push('A voter’s weight = 1 / max(voted in their group, ceil(0.5 × group size), ceil(0.5 × median group size)). Example: a group of 10 with 2 voters gives weight 1/max(2,5) = 0.2, so a group with fewer voters really has less weight.');
    lines.push('Nobody weighs more than a voter in a median-size group (the divisor is at least half the median group size), so a tiny group of 1–2 people cannot win on a single vote.');
    lines.push(block ? 'Voting for your own group is blocked in this topic.' : 'A vote for an option of the voter’s own group is multiplied by 0.5 (half). This constant is fixed in the system.');
    lines.push(`A group with turnout below ${pct}% is marked low turnout${exclude ? ' and left out of the score unless the organiser re-includes it after voting closes' : ', but its score is still counted'}.`);
  }
  lines.push('The highest score ranks first. Equal scores are shown as a tie and the organiser decides their order.');
  const line = resultsLine(tp, 'en');
  if (line) lines.push(line);
  lines.push(traceable ? 'Administrators can see who voted for whom.' : 'Voting is secret. The system never records who picked what.');
  return { title: 'How the score is calculated', lines };
}
