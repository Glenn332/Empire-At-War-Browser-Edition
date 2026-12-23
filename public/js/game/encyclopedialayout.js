export function encyclopediaLines(text, count) {
  const lines = [];
  if (text.length > 1024) return lines;
  const limit = Math.max(1, Math.trunc(count) - 1);
  let line = String(text);
  while (line.length > limit) {
    let end = line.lastIndexOf(' ', limit - 1);
    if (end <= 0) end = limit;
    lines.push(line.slice(0, end));
    line = line.slice(end + (line[end] === ' ' ? 1 : 0));
  }
  if (line) lines.push(line);
  return lines;
}

// Header coordinates start at the panel edge. Only the body text uses the horizontal padding.
export function encyclopediaHeader(constants, population, hasPortrait) {
  const badge = constants.num('Encyclopedia_Population_Offset', 11),
    portrait = constants.num('Encyclopedia_Icon_X_Offset', 39),
    title = constants.num('Encyclopedia_Name_Offset', 68);
  return {
    badge,
    icon: population ? portrait : portrait - badge,
    iconY: constants.num('Encyclopedia_Icon_Y_Offset', -12),
    name: hasPortrait ? (population ? title : title - badge) : population ? title + badge - portrait : badge,
    classY: constants.num('Encyclopedia_Class_Y_Offset', 5),
    bar: population ? 'e_topbar.tga' : 'e_topbar2.tga'
  };
}

export function classColumns(abilityCount) {
  return Math.max(1, (8 - abilityCount) * 4);
}
