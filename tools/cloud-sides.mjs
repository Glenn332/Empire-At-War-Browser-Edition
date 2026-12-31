// One view of the clouds as the shader finds them, without their light, and how square the lower corners in it are.
// block: { data, side, across, wide } of heaps; map: 1024 dots each way; heights: where the lowest foot is, how much higher the
// highest, how tall the flattest and how much taller the tallest. What the shader does about its sides: isHome: a heap hangs as
// high as its own cloud; lift: how much of its height a cloud's foot rises towards its edge; narrow: how much less its heaps
// push out at the foot.
const clamp = value => Math.max(0, Math.min(1, value)),
  eased = (from, to, value) => {
    const part = clamp((value - from) / (to - from));
    return part * part * (3 - 2 * part);
  },
  share = value => value - Math.floor(value);

export function drawClouds(
  block,
  map,
  { heights: [lowest, feet, flattest, tallest], isHome, lift, narrow = 0 },
  { eye, way, rows, columns },
  wide = 860
) {
  const last = Math.sqrt(map.length / 4) - 1,
    here = [0, 0, 0, 0],
    home = [0, 0, 0, 0],
    heaps = [0, 0],
    torn = [0, 0],
    mapAt = (out, x, y) => {
      const u = share(x / 21000) * (last + 1) - 0.5,
        v = share(y / 21000) * (last + 1) - 0.5,
        i = Math.floor(u),
        j = Math.floor(v);
      for (let k = 0; k < 4; k++) {
        const at = (a, b) => map[(((j + b) & last) * (last + 1) + ((i + a) & last)) * 4 + k],
          top = at(0, 0) + (at(1, 0) - at(0, 0)) * (u - i),
          low = at(0, 1) + (at(1, 1) - at(0, 1)) * (u - i);
        out[k] = (top + (low - top) * (v - j)) / 255;
      }
    },
    cell = block.wide / block.across,
    heapsAt = (out, x, y, z) => {
      const slice = share(z) * block.side,
        whole = Math.floor(slice),
        u = share(x) * block.side + 0.5 + (whole % block.across) * cell,
        v = share(y) * block.side + 0.5 + Math.floor(whole / block.across) * cell,
        i = Math.floor(u),
        j = Math.floor(v);
      for (let k = 0; k < 2; k++) {
        const at = (a, b) => {
            const dot = ((j + b) * block.wide + i + a) * 4 + k;
            return block.data[dot] + (block.data[dot + 2] - block.data[dot]) * (slice - whole);
          },
          top = at(0, 0) + (at(1, 0) - at(0, 0)) * (u - i),
          low = at(0, 1) + (at(1, 1) - at(0, 1)) * (u - i);
        out[k] = (top + (low - top) * (v - j)) / 255;
      }
    },
    coverOf = red => clamp((red - 0.03) * 1.12);
  const thickAt = (x, y, z) => {
    const u = x + 22 * Math.sin(z / 150 + y / 390),
      v = y + 22 * Math.sin(z / 190 + x / 430);
    mapAt(here, u, v);
    let much = coverOf(here[0]),
      above = z - lowest - here[1] * feet - 45 * Math.sin(x / 170 + 1.3 * Math.sin(y / 230)),
      tall = flattest + here[2] * tallest;
    const reach = Math.max(0, Math.min(540, tall * 0.65 - 60)) * (1 - narrow * (1 - eased(0, 0.45, above / tall))),
      rough = Math.max(0.4, Math.min(1.3, 720 / tall));
    if (much <= 0 && here[3] * 2000 > 0.7 * reach) return -1;
    if (isHome ? above < -60 - 0.08 * feet || above > 1.7 * tall + 0.08 * feet : above < -60 || above > 1.7 * tall) return -1;
    heapsAt(heaps, x / 900, y / 900, z / 900);
    if (reach > 40) {
      const side = heaps[0] - 0.6,
        across = side * Math.cos(z / 260) * 0.6 + (heaps[1] - 0.6) * 0.4;
      if (much <= 0 && here[3] * 1840 > (Math.hypot(side, across) + 0.14) * reach) return -1;
      heapsAt(torn, y / 212.4, z / 212.4, x / 212.4);
      mapAt(home, u + (side + 0.2 * (torn[0] - 0.5)) * reach, v + (across + 0.2 * (torn[1] - 0.5)) * reach);
      much = coverOf(home[0]);
      if (isHome) {
        above += (here[1] - home[1]) * feet;
        tall = flattest + home[2] * tallest;
      }
    }
    above -= lift * Math.min(tall, 900) * (1 - eased(0.1, 0.9, much));
    const high = above / tall;
    if (much <= 0 || above < -60 || high > 1.7) return -1;
    let thick = 1.25 * much ** 0.65 - high - 0.1 - 0.3 * (1 - eased(0, 0.25, much)) - 0.16 * (1 - eased(0, 0.3, high));
    if (thick < -0.45) return thick;
    thick = Math.min(thick, above / 85) + (heaps[0] - 0.62) * 0.62 * rough;
    if (thick <= -0.2) return thick;
    if (reach <= 40) heapsAt(torn, y / 212.4, z / 212.4, x / 212.4);
    return thick + (torn[1] - 0.6) * 0.26 * rough;
  };
  const [turnX, turnY] = [Math.cos(way), Math.sin(way)],
    drawn = [];
  for (let row = rows[0]; row < rows[1]; row++) {
    const line = new Float32Array(columns[1] - columns[0]);
    for (let column = columns[0]; column < columns[1]; column++) {
      const right = (column / wide - 0.5) * 2.228,
        up = (0.5 - (row * 2.389) / wide) * 0.9326;
      let left = 1;
      for (let far = 400; far < 8000 && left > 0.05; far += 25) {
        const thick = thickAt(eye[0] + (turnX + turnY * right) * far, eye[1] + (turnY - turnX * right) * far, eye[2] + up * far);
        if (thick > 0) left *= Math.exp(-0.325 * eased(0, 0.24, thick));
      }
      line[column - columns[0]] = 1 - left;
    }
    drawn.push(line);
  }
  return drawn;
}

// How square the squarest lower corner is, from 0 to 1: a straight upright side and a straight foot, `long` dots each, with cloud
// all along the inside of both and none along the outside.
export function squarestCorner(drawn, long = 20) {
  const [high, wide] = [drawn.length, drawn[0].length],
    sums = new Float64Array((high + 1) * (wide + 1)),
    [NEAR, OFF] = [2, 5]; // (the strips beside the outline: it frays by a dot or two)
  for (let y = 0; y < high; y++)
    for (let x = 0, sum = 0; x < wide; x++) {
      sum += drawn[y][x];
      sums[(y + 1) * (wide + 1) + x + 1] = sums[y * (wide + 1) + x + 1] + sum;
    }
  const sumAt = (x, y) => sums[y * (wide + 1) + x],
    meanOf = (left, top, right, low) =>
      (sumAt(right, low) - sumAt(left, low) - sumAt(right, top) + sumAt(left, top)) / ((right - left) * (low - top));
  let squarest = 0;
  for (let y = long; y < high - OFF; y++)
    for (let x = long; x < wide - long; x++)
      for (const side of [1, -1]) {
        const strip = (from, to, top, low) =>
            meanOf(x + Math.min(side * from, side * to), y + top, x + Math.max(side * from, side * to), y + low),
          inside = Math.min(strip(NEAR, OFF, -long, -NEAR), strip(NEAR, long, -OFF, -NEAR)),
          outside = Math.max(strip(-OFF, -NEAR, -long, 0), strip(0, long, NEAR, OFF));
        squarest = Math.max(squarest, inside - outside);
      }
  return squarest;
}
