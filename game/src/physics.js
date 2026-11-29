// Tinkerfall physics engine — a small original 2D rigid-body engine, no libraries.
// Bodies are circles and oriented boxes. Integration is semi-implicit Euler with
// fixed substeps; collisions resolve with impulses (linear + angular) plus friction
// and positional correction. Springs act as damped Hooke constraints; a spring with a
// fixed anchor and "rope" mode only pulls, never pushes — that is how the wrecking
// ball hangs from its chain.

export const MATERIALS = {
  wood:   { density: 1.0, restitution: 0.15, friction: 0.55, color: '#b07a3e' },
  rubber: { density: 0.9, restitution: 0.78, friction: 0.85, color: '#d84a4a' },
  metal:  { density: 2.6, restitution: 0.30, friction: 0.35, color: '#8fa3b8' },
  stone:  { density: 2.2, restitution: 0.05, friction: 0.70, color: '#7d7a72' },
  gold:   { density: 1.4, restitution: 0.35, friction: 0.40, color: '#f2b544' },
  glass:  { density: 0.8, restitution: 0.45, friction: 0.20, color: '#9fd8e8' },
};

let nextId = 1;

export function makeCircle(x, y, r, material = 'rubber', opts = {}) {
  const m = MATERIALS[material] || MATERIALS.rubber;
  const mass = m.density * Math.PI * r * r / 1000;
  return {
    id: nextId++, kind: 'circle', x, y, vx: 0, vy: 0, angle: 0, va: 0,
    r, w: r * 2, h: r * 2, mass, invMass: opts.static ? 0 : 1 / mass,
    inertia: 0.5 * mass * r * r, invInertia: opts.static ? 0 : 1 / (0.5 * mass * r * r),
    restitution: opts.restitution ?? m.restitution,
    friction: opts.friction ?? m.friction,
    material, static: !!opts.static, label: opts.label || '',
    color: opts.color || m.color, dead: false, sleep: 0, group: opts.group || 0,
  };
}

export function makeBox(x, y, w, h, material = 'wood', opts = {}) {
  const m = MATERIALS[material] || MATERIALS.wood;
  const mass = m.density * w * h / 1000;
  return {
    id: nextId++, kind: 'box', x, y, vx: 0, vy: 0, angle: opts.angle || 0, va: 0,
    r: Math.hypot(w, h) / 2, w, h, mass, invMass: opts.static ? 0 : 1 / mass,
    inertia: mass * (w * w + h * h) / 12, invInertia: opts.static ? 0 : 12 / (mass * (w * w + h * h)),
    restitution: opts.restitution ?? m.restitution,
    friction: opts.friction ?? m.friction,
    material, static: !!opts.static, label: opts.label || '',
    color: opts.color || m.color, dead: false, sleep: 0, group: opts.group || 0,
  };
}

export function createWorld() {
  return {
    bodies: [], springs: [], gravity: 900, wind: 0,
    bounds: { x: 0, y: 0, w: 1280, h: 800 },
    time: 0, impacts: [], // impacts: {x, y, power} filled by step() for particles + sound
  };
}

export function addBody(world, body) { world.bodies.push(body); return body; }
export function removeBody(world, body) { body.dead = true; }
export function addSpring(world, spring) { world.springs.push(spring); return spring; }

/** A spring between two bodies (local anchor offsets) or a body and a fixed point. */
export function makeSpring(a, b, opts = {}) {
  return {
    a, b, // body or null (fixed point)
    ax: opts.ax || 0, ay: opts.ay || 0,
    bx: opts.bx || 0, by: opts.by || 0,
    px: opts.px ?? null, py: opts.py ?? null, // fixed anchor when a is null
    rest: opts.rest ?? 120,
    stiffness: opts.stiffness ?? 0.12,
    damping: opts.damping ?? 0.02,
    rope: !!opts.rope, // only pulls when stretched
    color: opts.color || '#d8c08a',
    dead: false,
  };
}

function bodyPoint(body, lx, ly) {
  const c = Math.cos(body.angle), s = Math.sin(body.angle);
  return { x: body.x + lx * c - ly * s, y: body.y + lx * s + ly * c };
}

function cross2(ax, ay, bx, by) { return ax * by - ay * bx; }

function applyImpulse(body, ix, iy, px, py) {
  if (body.invMass === 0) return;
  body.vx += ix * body.invMass;
  body.vy += iy * body.invMass;
  const rx = px - body.x, ry = py - body.y;
  body.va += body.invInertia * cross2(rx, ry, ix, iy);
}

function boxCorners(b) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  const hw = b.w / 2, hh = b.h / 2;
  return [
    { x: b.x + (-hw * c - -hh * s), y: b.y + (-hw * s + -hh * c) },
    { x: b.x + (hw * c - -hh * s), y: b.y + (hw * s + -hh * c) },
    { x: b.x + (hw * c - hh * s), y: b.y + (hw * s + hh * c) },
    { x: b.x + (-hw * c - hh * s), y: b.y + (-hw * s + hh * c) },
  ];
}

function boxAxes(b) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  return [{ x: c, y: s }, { x: -s, y: c }];
}

function projectBox(corners, ax, ay) {
  let min = Infinity, max = -Infinity;
  for (const p of corners) {
    const d = p.x * ax + p.y * ay;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return { min, max };
}

/** Resolve one contact: impulse with restitution + Coulomb friction + de-penetration. */
function resolveContact(a, b, px, py, nx, ny, pen, world, correct = true) {
  const rxA = px - a.x, ryA = py - a.y;
  const rxB = px - b.x, ryB = py - b.y;
  const rvx = (b.vx + -b.va * ryB) - (a.vx + -a.va * ryA);
  const rvy = (b.vy + b.va * rxB) - (a.vy + a.va * rxA);
  const vn = rvx * nx + rvy * ny;
  const rnA = cross2(rxA, ryA, nx, ny);
  const rnB = cross2(rxB, ryB, nx, ny);
  const kn = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
  if (kn === 0) return;
  const restitution = Math.min(a.restitution, b.restitution);
  const impactSpeed = -vn;
  if (vn < 0) {
    const j = -(vn * (1 + (impactSpeed > 60 ? restitution : 0))) / kn;
    applyImpulse(a, -j * nx, -j * ny, px, py);
    applyImpulse(b, j * nx, j * ny, px, py);
    if (impactSpeed > 90) {
      world.impacts.push({ x: px, y: py, power: Math.min(1, impactSpeed / 700) });
    }
    // Friction: tangent impulse clamped by Coulomb's law.
    const tx = -ny, ty = nx;
    const rvx2 = (b.vx + -b.va * ryB) - (a.vx + -a.va * ryA);
    const rvy2 = (b.vy + b.va * rxB) - (a.vy + a.va * rxA);
    const vt = rvx2 * tx + rvy2 * ty;
    const rtA = cross2(rxA, ryA, tx, ty);
    const rtB = cross2(rxB, ryB, tx, ty);
    const kt = a.invMass + b.invMass + a.invInertia * rtA * rtA + b.invInertia * rtB * rtB;
    // Bodies that share a group (a cart and its wheels) roll on a bearing,
    // not a brake: the normal impulse still carries the load, but no
    // tangential friction is exchanged, so the wheel spins freely under
    // the body it carries.
    const mu = (a.group && a.group === b.group) ? 0 : Math.sqrt(a.friction * b.friction);
    let jt = -vt / kt;
    jt = Math.max(-mu * j, Math.min(mu * j, jt));
    applyImpulse(a, -jt * tx, -jt * ty, px, py);
    applyImpulse(b, jt * tx, jt * ty, px, py);
  }
  // Positional correction (Baumgarte-lite, split by inverse mass). It runs only
  // once per pair per substep: the penetration is measured before the pass, so
  // correcting it again at the second contact point (or second pass) would push
  // the bodies apart by more than they overlap and pump energy into the stack.
  if (!correct) return;
  const percent = 0.4, slop = 0.5;
  const corr = Math.max(pen - slop, 0) * percent / (a.invMass + b.invMass || 1);
  a.x -= nx * corr * a.invMass; a.y -= ny * corr * a.invMass;
  b.x += nx * corr * b.invMass; b.y += ny * corr * b.invMass;
}

function collideCircleCircle(a, b, world, correct = true) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const distSq = dx * dx + dy * dy;
  const rSum = a.r + b.r;
  if (distSq >= rSum * rSum || distSq === 0) return;
  const dist = Math.sqrt(distSq);
  const nx = dx / dist, ny = dy / dist;
  resolveContact(a, b, a.x + nx * a.r, a.y + ny * a.r, nx, ny, rSum - dist, world, correct);
}

function collideCircleBox(circle, box, world, correct = true) {
  // Circle centre in the box's local frame, clamped to the box, back to world.
  const c = Math.cos(-box.angle), s = Math.sin(-box.angle);
  const dx = circle.x - box.x, dy = circle.y - box.y;
  const lx = dx * c - dy * s, ly = dx * s + dy * c;
  const hw = box.w / 2, hh = box.h / 2;
  const cx = Math.max(-hw, Math.min(hw, lx));
  const cy = Math.max(-hh, Math.min(hh, ly));
  const ddx = lx - cx, ddy = ly - cy;
  const distSq = ddx * ddx + ddy * ddy;
  if (distSq >= circle.r * circle.r) return;
  let nx, ny, pen, px, py;
  const cw = Math.cos(box.angle), sw = Math.sin(box.angle);
  if (distSq > 0.0001) {
    // Closest point is on an edge: normal points from the box out to the circle.
    const dist = Math.sqrt(distSq);
    const lnx = ddx / dist, lny = ddy / dist;
    nx = lnx * cw - lny * sw; ny = lnx * sw + lny * cw;
    pen = circle.r - dist;
    px = box.x + cx * cw - cy * sw; py = box.y + cx * sw + cy * cw;
  } else {
    // Circle centre is inside the box: push out along the shallowest axis.
    const ox = hw - Math.abs(lx), oy = hh - Math.abs(ly);
    if (ox < oy) {
      const sgn = lx >= 0 ? 1 : -1;
      nx = sgn * cw; ny = sgn * sw; pen = ox + circle.r;
      px = box.x + sgn * hw * cw; py = box.y + sgn * hw * sw;
    } else {
      const sgn = ly >= 0 ? 1 : -1;
      nx = -sgn * sw; ny = sgn * cw; pen = oy + circle.r;
      px = box.x - sgn * hh * sw; py = box.y + sgn * hh * cw;
    }
  }
  // resolveContact expects (a=box, b=circle) with the normal from a to b.
  resolveContact(box, circle, px, py, nx, ny, pen, world, correct);
}

function collideBoxBox(a, b, world, correct = true) {
  const ca = boxCorners(a), cb = boxCorners(b);
  const axes = [...boxAxes(a), ...boxAxes(b)];
  let minOverlap = Infinity, bestAxis = null;
  for (const ax of axes) {
    const pa = projectBox(ca, ax.x, ax.y);
    const pb = projectBox(cb, ax.x, ax.y);
    const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    if (overlap <= 0) return;
    if (overlap < minOverlap) { minOverlap = overlap; bestAxis = ax; }
  }
  // Orient the axis from a toward b.
  let nx = bestAxis.x, ny = bestAxis.y;
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  // Contact points: the candidate vertices (each box's vertices inside the other)
  // projected onto the contact tangent, keeping the two extremes. A stack's
  // contact is a face segment, not a point: resolving both ends of the segment
  // keeps the impulse balanced, where a single averaged point sits off-centre
  // (a vertex exactly on a shared edge counts from one side only) and pumps
  // rotation into the stack until it topples on its own.
  const inside = (p, corners) => {
    // Point-in-convex-quad test via cross-product signs.
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const p1 = corners[i], p2 = corners[(i + 1) % 4];
      const cr = cross2(p2.x - p1.x, p2.y - p1.y, p.x - p1.x, p.y - p1.y);
      if (cr !== 0) {
        const s = Math.sign(cr);
        if (sign === 0) sign = s;
        else if (s !== sign) return false;
      }
    }
    return true;
  };
  const candidates = [];
  for (const p of ca) if (inside(p, cb)) candidates.push(p);
  for (const p of cb) if (inside(p, ca)) candidates.push(p);
  if (candidates.length === 0) {
    resolveContact(a, b, (a.x + b.x) / 2, (a.y + b.y) / 2, nx, ny, minOverlap, world, correct);
    return;
  }
  const tx = -ny, ty = nx;
  candidates.sort((p, q) => (p.x * tx + p.y * ty) - (q.x * tx + q.y * ty));
  const first = candidates[0];
  const last = candidates[candidates.length - 1];
  resolveContact(a, b, first.x, first.y, nx, ny, minOverlap, world, correct);
  if (last !== first) resolveContact(a, b, last.x, last.y, nx, ny, minOverlap, world, false);
}

function collidePair(a, b, world, correct = true) {
  if (a.invMass === 0 && b.invMass === 0) return;
  // Broad phase: bounding circles.
  const dx = b.x - a.x, dy = b.y - a.y;
  const rSum = a.r + b.r;
  if (dx * dx + dy * dy > rSum * rSum) return;
  if (a.kind === 'circle' && b.kind === 'circle') collideCircleCircle(a, b, world, correct);
  else if (a.kind === 'circle') collideCircleBox(a, b, world, correct);
  else if (b.kind === 'circle') collideCircleBox(b, a, world, correct);
  else collideBoxBox(a, b, world, correct);
}

function applySprings(world, dt) {
  for (const s of world.springs) {
    if (s.dead) continue;
    const pa = s.a ? bodyPoint(s.a, s.ax, s.ay) : { x: s.px, y: s.py };
    const pb = s.b ? bodyPoint(s.b, s.bx, s.by) : { x: s.px, y: s.py };
    let dx = pb.x - pa.x, dy = pb.y - pa.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    dx /= dist; dy /= dist;
    const stretch = dist - s.rest;
    if (s.rope && stretch <= 0) continue; // a rope never pushes
    // Relative velocity along the spring, for damping.
    const va = s.a ? { x: s.a.vx, y: s.a.vy } : { x: 0, y: 0 };
    const vb = s.b ? { x: s.b.vx, y: s.b.vy } : { x: 0, y: 0 };
    const relV = (vb.x - va.x) * dx + (vb.y - va.y) * dy;
    const force = stretch * s.stiffness * 60 + relV * s.damping * 60;
    const fx = dx * force, fy = dy * force;
    if (s.a && s.a.invMass) { s.a.vx += fx * s.a.invMass * dt * 60; s.a.vy += fy * s.a.invMass * dt * 60; }
    if (s.b && s.b.invMass) { s.b.vx -= fx * s.b.invMass * dt * 60; s.b.vy -= fy * s.b.invMass * dt * 60; }
  }
}

/** Advance the world by dt seconds (fixed substeps keep stacks stable). */
export function stepWorld(world, dt) {
  world.impacts.length = 0;
  const sub = 4;
  const h = dt / sub;
  for (let i = 0; i < sub; i++) {
    for (const b of world.bodies) {
      if (b.dead || b.invMass === 0) continue;
      b.vy += world.gravity * h;
      b.vx += world.wind * h;
      // Mild air drag keeps chaos fair and balls from rolling forever.
      // (The factors are per-second decay rates: 0.15/s on vx is gentle —
      // an earlier 0.02-per-substep factor decayed velocity 70% a second
      // and stopped the test cart dead in its tracks.)
      b.vx *= (1 - 0.15 * h);
      b.vy *= (1 - 0.02 * h);
      b.va *= (1 - 0.5 * h);
      // Settle damping: a body that is barely moving is probably resting in a
      // stack — bleed its jitter off instead of letting it feed a slow topple.
      // Real motion (a thrown ball, a falling plank) is far above these thresholds.
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < 15 && Math.abs(b.va) < 0.12) {
        b.vx *= 0.85; b.vy *= 0.85; b.va *= 0.7;
      }
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.angle += b.va * h;
      // Speed cap: nothing should tunnel through the floor.
      const sp2 = Math.hypot(b.vx, b.vy);
      if (sp2 > 2400) { b.vx *= 2400 / sp2; b.vy *= 2400 / sp2; }
    }
    applySprings(world, h);
    const list = world.bodies;
    // Several solver passes per substep: one pass leaves a stack's impulses
    // unconverged, and the pair order then ratchets a lean into the tower.
    // Passes alternate direction so no pair is always resolved first.
    // Positional correction runs only on the first pass (its penetration is
    // measured before the pass; correcting stale penetrations again would
    // push bodies apart by more than they overlap).
    const passes = 8;
    for (let pass = 0; pass < passes; pass++) {
      if (pass % 2 === 0) {
        for (let a = 0; a < list.length; a++) {
          if (list[a].dead) continue;
          for (let b = a + 1; b < list.length; b++) {
            if (list[b].dead) continue;
            collidePair(list[a], list[b], world, pass === 0);
          }
        }
      } else {
        for (let a = list.length - 1; a >= 0; a--) {
          if (list[a].dead) continue;
          for (let b = a - 1; b >= 0; b--) {
            if (list[b].dead) continue;
            collidePair(list[b], list[a], world, pass === 0);
          }
        }
      }
    }
    // Sweep the dead.
    world.bodies = world.bodies.filter((b) => !b.dead);
    world.springs = world.springs.filter((s) => !s.dead);
  }
  world.time += dt;
}

/** Radial explosion: shove everything nearby, returns the bodies it hit. */
export function explode(world, x, y, radius, power) {
  const hit = [];
  for (const b of world.bodies) {
    if (b.invMass === 0 || b.dead) continue;
    const dx = b.x - x, dy = b.y - y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist > radius + b.r) continue;
    const fall = 1 - dist / (radius + b.r);
    const imp = power * fall * 900;
    b.vx += (dx / dist) * imp * b.invMass * 30;
    b.vy += (dy / dist) * imp * b.invMass * 30 - 220 * fall;
    b.va += (Math.random() - 0.5) * 8 * fall;
    hit.push(b);
  }
  world.impacts.push({ x, y, power: 1, boom: true });
  return hit;
}

export function bodyAt(world, x, y) {
  for (let i = world.bodies.length - 1; i >= 0; i--) {
    const b = world.bodies[i];
    if (b.static || b.dead) continue;
    if (b.kind === 'circle') {
      if (Math.hypot(x - b.x, y - b.y) <= b.r) return b;
    } else {
      const c = Math.cos(-b.angle), s = Math.sin(-b.angle);
      const lx = (x - b.x) * c - (y - b.y) * s;
      const ly = (x - b.x) * s + (y - b.y) * c;
      if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return b;
    }
  }
  return null;
}
