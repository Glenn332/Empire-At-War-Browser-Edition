import * as THREE from '../../vendor/three/build/three.module.js';

const vector = (x, y, z) => new THREE.Vector3(x, y, z);
const surfaces = [
  [vector(0, 1, 0), vector(1, 0, 0), vector(0, 0, -1)],
  [vector(1, 0, 0), vector(0, -1, 0), vector(0, 0, -1)],
  [vector(0, 1, 0), vector(0, 0, 1), vector(1, 0, 0)],
  [vector(0, -1, 0), vector(0, 0, 1), vector(-1, 0, 0)]
];

// Orthographic projection of the actual triangles. Keep both depths so a
// painted recess can be opened without cutting through a thin wing.
function project(parts, basis, bounds, length) {
  const transform = new THREE.Matrix4().makeBasis(...basis).transpose();
  const box = bounds.clone().applyMatrix4(transform);
  const step = length / 240;
  const width = Math.ceil((box.max.x - box.min.x) / step) + 2;
  const height = Math.ceil((box.max.y - box.min.y) / step) + 2;
  const front = new Float32Array(width * height).fill(-Infinity);
  const back = new Float32Array(width * height).fill(Infinity);
  for (const { indices, positions, solid } of parts) {
    if (!solid) continue;
    const points = positions.clone().applyMatrix4(transform);
    for (let i = 0; i < points.count; i++) {
      points.setXY(i, (points.getX(i) - box.min.x) / step, (points.getY(i) - box.min.y) / step);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const first = indices[i],
        second = indices[i + 1],
        third = indices[i + 2];
      const x = points.getX(first),
        y = points.getY(first),
        z = points.getZ(first);
      const ax = points.getX(second) - x,
        ay = points.getY(second) - y,
        az = points.getZ(second) - z;
      const bx = points.getX(third) - x,
        by = points.getY(third) - y,
        bz = points.getZ(third) - z;
      const area = ax * by - ay * bx;
      if (Math.abs(area) < 1e-7) continue;
      const left = Math.max(0, Math.ceil(x + Math.min(0, ax, bx)));
      const right = Math.min(width - 1, Math.floor(x + Math.max(0, ax, bx)));
      const bottom = Math.max(0, Math.ceil(y + Math.min(0, ay, by)));
      const top = Math.min(height - 1, Math.floor(y + Math.max(0, ay, by)));
      for (let row = bottom; row <= top; row++)
        for (let column = left; column <= right; column++) {
          const a = ((column - x) * by - (row - y) * bx) / area;
          const b = ((row - y) * ax - (column - x) * ay) / area;
          if (a < -0.00001 || b < -0.00001 || a + b > 1.00001) continue;
          const index = row * width + column;
          const depth = z + a * az + b * bz;
          front[index] = Math.max(front[index], depth);
          back[index] = Math.min(back[index], depth);
        }
    }
  }
  return { width, height, step, front, back, box, transform };
}

function assess(grid, x, y, radius, best, hints, underside) {
  const { width, step, front, back, box } = grid;
  const center = y * width + x;
  const halfHeight = Math.round(radius * 0.46);
  const slopeX = (front[center + radius] - front[center - radius]) / (2 * radius * step);
  const slopeY = (front[center + width * halfHeight] - front[center - width * halfHeight]) / (2 * halfHeight * step);
  if (!(Math.abs(slopeX) < 0.62 && Math.abs(slopeY) < 0.62)) return best;
  const span = radius * step;
  let low = Infinity,
    high = -Infinity,
    inner = -Infinity;
  for (let j = -halfHeight - 1; j <= halfHeight + 1; j++) {
    for (let i = -radius - 1; i <= radius + 1; i++) {
      const index = center + j * width + i;
      const slope = (i * slopeX + j * slopeY) * step;
      low = Math.min(low, front[index] - slope);
      high = Math.max(high, front[index] - slope);
      inner = Math.max(inner, back[index] - slope);
      if (high - low > span * 0.38 || low - inner < span * 0.69) return best;
    }
  }
  const at = vector(box.min.x + x * step, box.min.y + y * step, low);
  for (const point of hints.obstacles) {
    if (Math.abs(point.x - at.x) < span * 1.18 && Math.abs(point.y - at.y) < span * 0.72 && point.z > low - span) return best;
  }
  const middle = box.getCenter(new THREE.Vector3());
  const offset = Math.hypot(at.x - middle.x, at.y - middle.y) / step;
  let distance = Infinity;
  for (const point of hints.bays) distance = Math.min(distance, point.distanceTo(at) / step);
  const score =
    radius -
    ((high - low) / step) * 2.6 -
    offset * 0.055 +
    (underside ? 2 : 0) +
    Math.max(0, 32 - distance * 0.75) -
    (Math.abs(slopeX) + Math.abs(slopeY)) * 3;
  if (best && score <= best.score) return best;
  const inverse = grid.transform.clone().transpose();
  const normal = vector(-slopeX, -slopeY, 1).transformDirection(inverse);
  const across = vector(1, 0, slopeX).transformDirection(inverse);
  const up = new THREE.Vector3().crossVectors(normal, across);
  const pose = new THREE.Matrix4().makeBasis(across, up, normal).setPosition(at.applyMatrix4(inverse));
  return { pose, span: span * 0.94, score, anchored: distance < 35 };
}

// In the side projection x is bow/stern, y is height and depth runs
// from port to starboard. Both lips must fit the same straight prism.
function throughSite(grid, overhead, hints, blocked) {
  const { width, height, step, box, front, back } = grid;
  let best = null;
  // Compare each side with the full silhouette at this longitudinal
  // station. A narrower deckhouse or bridge must never qualify as a flank.
  const port = new Float32Array(width).fill(Infinity);
  const starboard = new Float32Array(width).fill(-Infinity);
  let beam = 0;
  for (let index = 0; index < front.length; index++) {
    const column = index % width;
    port[column] = Math.min(port[column], back[index]);
    starboard[column] = Math.max(starboard[column], front[index]);
    beam = Math.max(beam, starboard[column] - port[column]);
  }
  for (const radius of [18, 15, 12, 10, 8, 6, 5, 4]) {
    for (let margin = Math.ceil(0.46 * radius); margin >= Math.max(1, Math.floor(radius * 0.29)); margin--) {
      const verticalScale = Math.min(1, margin / (0.46 * radius));
      if (best && radius + 2.5 * margin + 26 <= best.score) break;
      const span = radius * step;
      for (let y = margin + 1; y < height - margin - 1; y++) {
        candidate: for (let x = radius + 1; x < width - radius - 1; x += 2) {
          const center = y * width + x;
          if (front[center] - back[center] < Math.max(2.7 * span, 0.3 * beam)) continue;
          if (starboard[x] - front[center] > span * 0.28 || back[center] - port[x] > span * 0.28) continue;
          let near = Infinity,
            far = -Infinity,
            outer = -Infinity,
            opposite = Infinity;
          for (let j = -margin; j <= margin; j++) {
            for (let i = -radius; i <= radius; i++) {
              const index = center + j * width + i;
              if (starboard[x + i] - front[index] > span * 0.85 || back[index] - port[x + i] > span * 0.85) continue candidate;
              if (blocked && Number.isFinite(blocked[index])) continue candidate;
              near = Math.min(near, front[index]);
              far = Math.max(far, back[index]);
              outer = Math.max(outer, front[index]);
              opposite = Math.min(opposite, back[index]);
              if (near - far < 2.7 * span || Math.max(outer - near, far - opposite) > span * 1.65) continue candidate;
            }
          }
          const horizontal = box.min.x + x * step;
          const altitude = box.min.y + y * step;
          const depth = (near - far) / span;
          const uneven = (outer - near + far - opposite) / span;
          let distance = Infinity;
          for (const point of hints.bays) distance = Math.min(distance, Math.hypot(point.x - horizontal, point.y - altitude) / step);
          const score =
            radius +
            2.5 * margin -
            uneven * 4 -
            Math.abs(depth - 6) * 0.3 +
            (14 * (near - far)) / beam +
            verticalScale * 5 -
            Math.abs(x - width / 2) * 0.055 -
            Math.abs(y - height / 2) * 0.15 +
            Math.max(0, 7 - distance * 0.25);
          if (best && score <= best.score) continue;
          for (const point of hints.obstacles) {
            if (Math.abs(point.x - horizontal) < span * 1.2 && Math.abs(point.y - altitude) < span * 0.7) continue candidate;
          }
          // Reject separated pods or gaps between wings. In the underside
          // projection the vertical coordinate is ship X and depth is -Z.
          const first = Math.ceil((far - overhead.box.min.y) / step);
          const last = Math.floor((near - overhead.box.min.y) / step);
          for (let row = first; row <= last; row++) {
            for (let column = x - radius; column <= x + radius; column++) {
              const index = row * overhead.width + column;
              if (-overhead.front[index] > altitude - margin * step || -overhead.back[index] < altitude + margin * step) continue candidate;
            }
          }
          const pose = new THREE.Matrix4().makeBasis(...surfaces[2]).setPosition(near, horizontal, altitude);
          best = { pose, span, depth, verticalScale, score, anchored: distance < 18 };
        }
      }
    }
  }
  return best;
}

function locateBay(bounds, markersFound, parts, attachments) {
  const size = bounds.getSize(new THREE.Vector3());
  const length = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(length) || length <= 0) return null;
  let best = null;
  const overhead = project(parts, surfaces[0], bounds, length);
  const side = project(parts, surfaces[2], bounds, length);
  for (const basis of [surfaces[2], surfaces[0], surfaces[1], surfaces[3]]) {
    const grid = basis === surfaces[2] ? side : basis === surfaces[0] ? overhead : project(parts, basis, bounds, length);
    const projectPoint = point => point.clone().applyMatrix4(grid.transform);
    const hints = { bays: markersFound.bays.map(projectPoint), obstacles: markersFound.obstacles.map(projectPoint) };
    if (grid === side) {
      const blocked = attachments.length ? project(attachments, basis, bounds, length).front : null;
      const passage = throughSite(grid, overhead, hints, blocked);
      if (passage) return passage;
    }
    for (const radius of [15, 12, 9, 7]) {
      const margin = Math.round(radius * 0.46) + 1;
      for (const hint of hints.bays) {
        const x = Math.round((hint.x - grid.box.min.x) / grid.step);
        const y = Math.round((hint.y - grid.box.min.y) / grid.step);
        if (x > radius && x < grid.width - radius - 1 && y >= margin && y < grid.height - margin)
          best = assess(grid, x, y, radius, best, hints, basis[2].z < 0);
      }
      for (let y = margin; y < grid.height - margin; y += 3) {
        for (let x = radius + 1; x < grid.width - radius - 1; x += 3) {
          if (!Number.isFinite(grid.front[y * grid.width + x])) continue;
          best = assess(grid, x, y, radius, best, hints, basis[2].z < 0);
        }
      }
    }
  }
  return best;
}

// Subtract a chamfered aperture from the triangles. Keep interpolation
// weights for the original UVs, normal map basis and faction colour mask.
const recessPlanes = [
  [0, 0, 1, 0.65],
  [0, 0, -1, 0.61],
  [1, 0, 0, 1],
  [-1, 0, 0, 1],
  [0, 1, 0, 0.46],
  [0, -1, 0, 0.46],
  [1, 1, 0, 1.34],
  [1, -1, 0, 1.34],
  [-1, 1, 0, 1.34],
  [-1, -1, 0, 1.34]
];
const gap = (point, plane) => point.x * plane[0] + point.y * plane[1] + point.z * plane[2] - plane[3];

function cutPart(part, inverse, seams, depth) {
  const planes = depth ? recessPlanes.slice(2) : recessPlanes;
  const { indices, positions, solid } = part;
  const local = positions.applyMatrix4(inverse);
  const added = [];
  const output = [];
  const triangle = [vector(), vector(), vector()];
  let changed = false;
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) triangle[j].fromBufferAttribute(local, indices[i + j]);
    if (planes.some(plane => triangle.every(point => gap(point, plane) >= 0))) {
      output.push(indices[i], indices[i + 1], indices[i + 2]);
      continue;
    }
    const original = [indices[i], indices[i + 1], indices[i + 2]];
    let polygon = triangle.map((point, index) => ({ point, index: original[index], weights: vector().setComponent(index, 1) }));
    const remaining = [];
    for (const plane of planes) {
      const outside = [],
        inside = [];
      let previous = polygon.at(-1);
      for (const vertex of polygon) {
        const first = gap(previous.point, plane),
          second = gap(vertex.point, plane);
        if (first > 0 !== second > 0) {
          const fraction = first / (first - second);
          const edge = {
            point: previous.point.clone().lerp(vertex.point, fraction),
            weights: previous.weights.clone().lerp(vertex.weights, fraction)
          };
          outside.push(edge);
          inside.push(edge);
        }
        (second > 0 ? outside : inside).push(vertex);
        previous = vertex;
      }
      if (outside.length >= 3) remaining.push(outside);
      polygon = inside;
      if (polygon.length < 3) break;
    }
    if (polygon.length < 3) {
      output.push(...original);
      continue;
    }
    changed = true;
    for (const face of remaining) {
      for (const vertex of face) {
        if (vertex.index !== undefined) continue;
        vertex.index = local.count + added.length / 6;
        added.push(...original, ...vertex.weights.toArray());
      }
      for (let j = 2; j < face.length; j++) output.push(face[0].index, face[j - 1].index, face[j].index);
    }
    if (!solid) continue;
    for (let j = 0; j < polygon.length; j++) {
      const first = polygon[j].point,
        second = polygon[(j + 1) % polygon.length].point;
      if (Math.min(first.z, second.z) < -0.15 && (!depth || Math.max(first.z, second.z) > -depth + 0.15)) continue;
      if (planes.some((plane, index) => (depth || index >= 2) && Math.abs(gap(first, plane)) < 1e-5 && Math.abs(gap(second, plane)) < 1e-5))
        seams.push(...first.toArray(), ...second.toArray());
    }
  }
  return changed ? { indices: new Uint32Array(output), added: new Float32Array(added) } : null;
}

export function prepareBay({ parts, bounds, bays, obstacles, hullCount = parts.length }) {
  const point = values => vector().fromArray(values);
  const geometry = parts.map(part => ({ ...part, positions: new THREE.BufferAttribute(part.positions, 3) }));
  const box = new THREE.Box3(point(bounds[0]), point(bounds[1]));
  const attachments = geometry.splice(hullCount);
  const site = locateBay(box, { bays: bays.map(point), obstacles: obstacles.map(point) }, geometry, attachments);
  if (!site) return null;
  const inverse = site.pose
    .clone()
    .scale(vector(site.span, site.span * (site.verticalScale || 1), site.span))
    .invert();
  const seams = [];
  const cuts = geometry.map(part => cutPart(part, inverse, seams, site.depth));
  if (seams.length < 6 * 8) return null;
  return {
    verticalScale: site.verticalScale,
    depth: site.depth,
    pose: site.pose.elements,
    span: site.span,
    anchored: site.anchored,
    seams,
    cuts
  };
}
