import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

globalThis.window ??= globalThis;
globalThis.document ??= {
  body: { classList: { contains: () => false } },
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      setTransform() {},
      clearRect() {},
      putImageData() {},
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      drawImage() {},
      fillRect() {},
      createRadialGradient: () => ({ addColorStop() {} })
    })
  })
};
globalThis.ImageData ??= class {
  constructor(w, h) {
    this.width = w;
    this.height = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }
};
globalThis.fetch = async () => new Response(null, { status: 404 });

const { db } = await import('../public/js/gamedata.js');
// Minimal constants table for --without-game execution (no game archives needed).
const constMap = {
  DesiredSpaceFOWCellSize: '100',
  SpaceFOWRegrowTime: '6',
  SpaceFOWHeight: '-80',
  SpaceFOWColor: '255,255,255,255',
  SpaceReinforceFOWColor: '255,0,0,254',
  DesiredLandFOWCellSize: '15',
  LandFOWRegrowTime: '6'
};
db.constants = {
  num: (k, d = 0) => (constMap[k] !== undefined ? Number(constMap[k]) : d),
  str: (k, d = '') => constMap[k] ?? d
};

const { Renderer } = await import('../public/js/game/render.js');
const { LandWorld } = await import('../public/js/game/land.js');

const BENCH = process.env.BENCH === '1';
const VERIFY_ONLY = process.env.BASELINE === '1';

function referenceSpaceClear(state, nx, ny, minX, minY, maxX, maxY, x, y, r) {
  const sx = nx / (maxX - minX),
    sy = ny / (maxY - minY);
  const cx = (x - minX) * sx,
    cy = (y - minY) * sy,
    cr = r * sx;
  const x0 = Math.max(0, Math.floor(cx - cr - 1)),
    x1 = Math.min(nx - 1, Math.ceil(cx + cr + 1));
  const y0 = Math.max(0, Math.floor(cy - cr - 1)),
    y1 = Math.min(ny - 1, Math.ceil(cy + cr + 1));
  if (x0 > x1 || y0 > y1) return;
  const out2 = (cr + 1) * (cr + 1),
    in2 = cr > 1 ? (cr - 1) * (cr - 1) : -1;
  for (let j = y0; j <= y1; j++) {
    const dy = j + 0.5 - cy,
      dy2 = dy * dy,
      row = j * nx;
    for (let i = x0; i <= x1; i++) {
      const dx = i + 0.5 - cx,
        dd = dx * dx + dy2;
      if (dd >= out2) continue;
      const k = row + i;
      if (dd <= in2) {
        state[k] = 0;
        continue;
      }
      const d = Math.sqrt(dd) - cr;
      if (d >= 1) continue;
      const v = d <= -1 ? 0 : (d + 1) * 0.5;
      if (v < state[k]) state[k] = v;
    }
  }
}

function makeFakeRenderer() {
  const r = Object.create(Renderer.prototype);
  r.fog = null;
  r.fogPlacing = false;
  r.planetaryFlight = false;
  r.cameraOverride = false;
  r.scene = { add() {} };
  return r;
}

function makeSpaceWorld(minX, minY, maxX, maxY, units, reveals = [], team = { id: 0 }) {
  return {
    fog: true,
    reveal: false,
    viewer: { id: 0, team },
    min: { x: minX, y: minY },
    max: { x: maxX, y: maxY },
    units,
    reveals
  };
}

function makeStackedSpaceUnits(team0 = { id: 0 }) {
  let seed = 42;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const team1 = { id: 1 };
  const units = [];
  // 12 stacked fighter squadrons of 12 fighters each (144 fighters) + 6 capital ships = 150 friendly units.
  for (let s = 0; s < 12; s++) {
    const bx = -2200 + (s % 4) * 1450;
    const by = -1800 + Math.floor(s / 4) * 1700;
    for (let i = 0; i < 12; i++) {
      units.push({
        dead: false,
        player: { team: team0 },
        x: bx + (rnd() - 0.5) * 40,
        y: by + (rnd() - 0.5) * 40,
        revealRange: 650,
        type: { num: () => 0 }
      });
    }
  }
  for (let c = 0; c < 6; c++) {
    units.push({
      dead: false,
      player: { team: team0 },
      x: -2200 + (c % 3) * 2000,
      y: -1400 + Math.floor(c / 3) * 2600,
      revealRange: 1400 + c * 100,
      type: { num: () => 0 }
    });
  }
  // Put a small fighter right at the same half-cell as a huge capital ship, BEFORE the ship, to verify max-radius retention.
  units.unshift({
    dead: false,
    player: { team: team0 },
    x: 0,
    y: 0,
    revealRange: 250,
    type: { num: () => 0 }
  });
  units.push({
    dead: false,
    player: { team: team0 },
    x: 5,
    y: 5,
    revealRange: 1500,
    type: { num: () => 0 }
  });
  // Add an enemy with a reinforcement prevention radius for placing mode tests.
  units.push({
    dead: false,
    player: { team: team1 },
    x: 1000,
    y: -900,
    revealRange: 0,
    type: { num: (k, d) => (k === 'Reinforcement_Prevention_Radius' ? 600 : d) }
  });
  return units;
}

// --- Space Fog Tests ---
{
  // Use a non-multiple-of-4 grid (63 x 63) to verify RedFormat + unpackAlignment === 1 safety.
  const renderer = makeFakeRenderer();
  const team0 = { id: 0 };
  const units = makeStackedSpaceUnits(team0);
  const reveals = [
    { x: -1200, y: 1200, r: 900, team: { id: 0 } },
    { x: -4200, y: 0, r: 1500, team: { id: 0 } } // off-map reveal straddling left edge
  ];
  const world = makeSpaceWorld(-3150, -3150, 3150, 3150, units, reveals, team0);

  // Track texture upload count.
  let uploads = 0;
  renderer.updateFog(world, 0.2);
  const f = renderer.fog;
  assert.equal(f.nx, 63, 'test grid uses non-multiple-of-4 width');
  assert.equal(f.ny, 63, 'test grid uses non-multiple-of-4 height');

  // Verify exactness for isolated circles (zero dedup collisions): span-based clear must be bit-for-bit identical.
  {
    const isoR = makeFakeRenderer();
    const isoTeam = { id: 0 };
    const isoUnits = [
      { dead: false, player: { team: isoTeam }, x: -1800, y: -1500, revealRange: 733, type: { num: () => 0 } },
      { dead: false, player: { team: isoTeam }, x: 1400, y: 900, revealRange: 1277, type: { num: () => 0 } },
      { dead: false, player: { team: isoTeam }, x: 3100, y: 3100, revealRange: 500, type: { num: () => 0 } },
      { dead: false, player: { team: isoTeam }, x: 500, y: -2100, revealRange: 0, type: { num: () => 0 } },
      { dead: false, player: { team: isoTeam }, x: -3500, y: 200, revealRange: 900, type: { num: () => 0 } }
    ];
    const isoW = { ...makeSpaceWorld(-3150, -3150, 3150, 3150, isoUnits, []), viewer: { id: 0, team: isoTeam } };
    isoR.updateFog(isoW, 0.2);
    const ref = new Float32Array(63 * 63).fill(1);
    for (const u of isoUnits) referenceSpaceClear(ref, 63, 63, -3150, -3150, 3150, 3150, u.x, u.y, u.revealRange);
    let maxDiff = 0;
    for (let i = 0; i < ref.length; i++) maxDiff = Math.max(maxDiff, Math.abs(isoR.fog.state[i] - ref[i]));
    assert.equal(maxDiff, 0, `isolated span-based clear must be bit-for-bit exact (got maxDiff=${maxDiff})`);
  }

  // Verify Infinity reveal radius doesn't hang or corrupt state.
  {
    const infR = makeFakeRenderer();
    const infW = makeSpaceWorld(-3150, -3150, 3150, 3150, [], [{ x: 0, y: 0, r: Infinity, team: { id: 0 } }]);
    infR.updateFog(infW, 0.2);
    assert.ok(
      infR.fog.state.every(v => v === 0),
      'infinite reveal clears every cell'
    );
  }

  // Verify stacked fleet matches brute force within half-cell feather tolerance (max radius retained).
  {
    const ref = new Float32Array(f.nx * f.ny).fill(1);
    for (const u of units)
      if (!u.dead && u.player.team === world.viewer.team)
        referenceSpaceClear(ref, f.nx, f.ny, world.min.x, world.min.y, world.max.x, world.max.y, u.x, u.y, u.revealRange);
    for (const rev of reveals)
      referenceSpaceClear(ref, f.nx, f.ny, world.min.x, world.min.y, world.max.x, world.max.y, rev.x, rev.y, rev.r);
    // Max shift inside one half-cell bucket is <= 0.5*sqrt(2) ~= 0.707 cells; feather slope is 0.5/cell => <= 0.36 max diff on boundary ring.
    let maxDiff = 0;
    let diffCells = 0;
    for (let i = 0; i < ref.length; i++) {
      const d = Math.abs(f.state[i] - ref[i]);
      if (d > 1e-6) diffCells++;
      if (d > maxDiff) maxDiff = d;
    }
    assert.ok(maxDiff <= 0.36, `stacked space fog maxDiff=${maxDiff.toFixed(4)} exceeds half-cell feather tolerance`);
    // Center cell (0,0) with stacked r=250 and r=1500 must clear the full r=1500 disk.
    const cx = Math.floor((0 - world.min.x) * (f.nx / (world.max.x - world.min.x)) + 12);
    const cy = Math.floor((0 - world.min.y) * (f.ny / (world.max.y - world.min.y)));
    assert.equal(f.state[cy * f.nx + cx], 0, 'max radius per half-cell bucket clears outer ring of larger ship');
  }

  if (!VERIFY_ONLY) {
    // Verify RedFormat, unpackAlignment, gpu/renderer.js row math, and dead canvas removal.
    assert.equal(f.texture.format, THREE.RedFormat, 'space fog texture uses THREE.RedFormat');
    assert.equal(f.bytes.length, f.nx * f.ny, 'space fog byte buffer is 1 byte per cell');
    assert.equal(f.texture.unpackAlignment, 1, 'RedFormat DataTexture has unpackAlignment 1');
    const bpp = f.texture.format === THREE.RedFormat ? 1 : 4;
    const align = f.texture.unpackAlignment || 4;
    const tight = f.nx * bpp;
    const row = Math.ceil(tight / align) * align;
    assert.ok(f.bytes.byteLength >= row * (f.ny - 1) + tight, 'gpu/renderer.js byteLength check passes for non-multiple-of-4 grid');
    assert.equal(f.canvas, undefined, 'dead space fog offscreen canvas removed');
    assert.equal(f.ctx, undefined, 'dead space fog 2D context removed');
    assert.equal(f.image, undefined, 'dead space fog ImageData removed');

    // Verify GLSL and WGSL shaders only read `.r` from state.
    const renderSrc = readFileSync(fileURLToPath(new URL('../public/js/game/render.js', import.meta.url)), 'utf8');
    const wgslSrc = readFileSync(fileURLToPath(new URL('../public/js/gpu/programs-space.js', import.meta.url)), 'utf8');
    assert.match(renderSrc, /texture2D\(state,\s*clamp\(m,\s*0\.0,\s*1\.0\)\)\.r/, 'GLSL space fog reads .r');
    assert.match(
      wgslSrc,
      /textureSample\(stateT,\s*stateS,\s*clamp\(m,\s*vec2f\(0\.0\),\s*vec2f\(1\.0\)\)\)\.r/,
      'WGSL space fog reads .r'
    );

    // Verify dirty upload gating: stationary fog does NOT re-upload to GPU.
    let needVersion = f.texture.version;
    const origDesc = Object.getOwnPropertyDescriptor(THREE.Texture.prototype, 'needsUpdate');
    Object.defineProperty(f.texture, 'needsUpdate', {
      configurable: true,
      get() {
        return false;
      },
      set(v) {
        if (v) uploads++;
        origDesc.set.call(this, v);
      }
    });
    // Regrow settles right after a fresh update because cleared cells are pinned to 0 and all others are 1.
    uploads = 0;
    renderer.updateFog(world, 0.2);
    // Once all partially feathered cells finish regrowing (or settle after 1 tick of same units), subsequent ticks upload 0 times.
    renderer.updateFog(world, 10.0); // let any transient cells settle
    uploads = 0;
    renderer.updateFog(world, 0.2);
    assert.equal(uploads, 0, 'stationary space fog skips GPU texture upload');
    // Toggling placing changes barred cells => triggers upload.
    renderer.fogPlacing = true;
    renderer.updateFog(world, 0.2);
    assert.equal(uploads, 1, 'placing toggle triggers GPU texture upload');
    assert.ok(f.texture.version >= needVersion);
  }

  // Space fog benchmark
  if (BENCH) {
    const bR = makeFakeRenderer();
    const bTeam = { id: 0 };
    const bW = makeSpaceWorld(-3150, -3150, 3150, 3150, makeStackedSpaceUnits(bTeam), reveals, bTeam);
    bR.updateFog(bW, 0.2);
    const N = 500;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) bR.updateFog(bW, 0.15);
    const dt = performance.now() - t0;
    console.log(`BENCH space updateFog (${N} ticks, 152 units, 63x63): ${dt.toFixed(2)} ms total, ${(dt / N).toFixed(4)} ms/tick`);
  }
}

// --- Land markViewCells Tests ---
function referenceMarkViewCells(w) {
  const M = w.map,
    C = w.fowCell,
    x0 = Math.floor(M.playMin[0] / C) - 1,
    y0 = Math.floor(M.playMin[1] / C) - 1,
    wG = Math.floor(M.playMax[0] / C) + 2 - x0,
    hG = Math.floor(M.playMax[1] / C) + 2 - y0;
  const at = new Float64Array(wG * hG).fill(-Infinity);
  const now = w.time;
  if (!w.eyes) return { x0, y0, w: wG, h: hG, at };
  for (const [x, y, r] of w.eyes) {
    const n = Math.ceil(r / C),
      cx = Math.floor(x / C) - x0,
      cy = Math.floor(y / C) - y0,
      r2 = (r / C + 0.5) ** 2,
      i0 = Math.max(-n, -cx),
      i1 = Math.min(n, wG - 1 - cx),
      j0 = Math.max(-n, -cy),
      j1 = Math.min(n, hG - 1 - cy);
    for (let j = j0; j <= j1; j++) {
      const row = (cy + j) * wG + cx;
      for (let i = i0; i <= i1; i++) if (i * i + j * j <= r2) at[row + i] = now;
    }
  }
  for (const u of w.units)
    if (!u.dead && u.spotted)
      for (const s of u.spotted)
        if (s.until > now && w.ally(s.side, w.viewSide))
          for (let j = -s.n; j <= s.n; j++)
            for (let i = -s.n; i <= s.n; i++) {
              const cx = s.cx + i - x0,
                cy = s.cy + j - y0;
              if (i * i + j * j <= s.n * s.n && cx >= 0 && cy >= 0 && cx < wG && cy < hG) at[cy * wG + cx] = now;
            }
  return { x0, y0, w: wG, h: hG, at };
}

function makeLandWorld() {
  let seed = 99;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const C = 15;
  const eyes = [];
  // 19 tight squads of 10 soldiers each = 190 eyes.
  for (let s = 0; s < 19; s++) {
    const bx = 400 + (s % 5) * 900;
    const by = 400 + Math.floor(s / 5) * 1000;
    for (let i = 0; i < 10; i++) {
      eyes.push([bx + (rnd() - 0.5) * 28, by + (rnd() - 0.5) * 28, 280 + (i === 0 ? 120 : 0)]);
    }
  }
  // Same-cell max-r test (small first, large second, AND edge/off-map eyes, r=0).
  eyes.push([1501, 1501, 120], [1508, 1509, 450], [-40, 200, 300], [5030, 5030, 250], [2500, 2500, 0]);
  const units = [];
  for (let k = 0; k < 20; k++) {
    units.push({
      dead: false,
      spotted: [
        { side: 0, until: 100, cx: k % 4 === 0 ? -2 : 20 + k * 10, cy: k % 5 === 0 ? 333 : 30 + k * 8, n: 6 + (k % 5) },
        { side: 1, until: 100, cx: 100, cy: 100, n: 10 }, // enemy spot, ignored
        { side: 0, until: 1, cx: 150, cy: 150, n: 12 } // expired spot, ignored
      ]
    });
  }
  const w = Object.create(LandWorld.prototype);
  Object.assign(w, {
    map: { playMin: [0, 0], playMax: [5000, 5000] },
    fowCell: C,
    time: 10,
    viewSide: 0,
    team: [0, 1],
    eyes,
    units
  });
  return w;
}

{
  const lw = makeLandWorld();
  lw.markViewCells();
  const ref = referenceMarkViewCells(lw);
  assert.equal(lw.viewCells.w, ref.w);
  assert.equal(lw.viewCells.h, ref.h);
  for (let i = 0; i < ref.at.length; i++) {
    assert.equal(lw.viewCells.at[i], ref.at[i], `land viewCells cell ${i} mismatch: got ${lw.viewCells.at[i]} want ${ref.at[i]}`);
  }

  // Test r = Infinity edge case (must not hang and must reveal all cells).
  const infLand = makeLandWorld();
  infLand.eyes = [[1000, 1000, Infinity]];
  infLand.units = [];
  infLand.markViewCells();
  assert.ok(
    infLand.viewCells.at.every(v => v === infLand.time),
    'land Infinity eye reveals entire grid'
  );

  if (BENCH) {
    const bw = makeLandWorld();
    bw.markViewCells();
    const N = 200;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      bw.time += 1;
      bw.markViewCells();
    }
    const dt = performance.now() - t0;
    console.log(
      `BENCH land markViewCells (${N} ticks, ${bw.eyes.length} eyes, ${bw.viewCells.w}x${bw.viewCells.h}): ${dt.toFixed(2)} ms total, ${(dt / N).toFixed(4)} ms/tick`
    );
  }
}

console.log(VERIFY_ONLY ? 'baseline checks ok' : 'fog sight dedup ok');
