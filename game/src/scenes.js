// Tinkerfall scenes — the preset yards the player can load, and the challenge
// state (Tower Topple / Basket Blitz) with its scoring. Every scene is built from
// the same bodies the player spawns, so nothing here is special-cased physics.

import { makeBox, makeCircle, makeSpring, addBody, addSpring } from './physics.js';

/** The yard itself: floor, walls and ceiling as static bodies, sized to the canvas. */
export function buildYard(world, w, h) {
  world.bodies.length = 0;
  world.springs.length = 0;
  const floor = makeBox(w / 2, h - 8, w + 80, 60, 'stone', { static: true });
  const left = makeBox(-14, h / 2, 28, h * 2, 'stone', { static: true });
  const right = makeBox(w + 14, h / 2, 28, h * 2, 'stone', { static: true });
  const ceil = makeBox(w / 2, -30, w + 80, 40, 'stone', { static: true });
  for (const b of [floor, left, right, ceil]) addBody(world, b);
  return { floor, left, right, ceil };
}

function towerStack(world, cx, baseY, levels, w = 64, h = 64) {
  // Levels alternate two metal crates with one wide wooden beam: every crate's
  // centre of mass stays over its support, so the tower stands on its own
  // until the player knocks it down. (Two narrow crates on one narrow crate
  // would put each upper crate's weight past its support edge — a tower that
  // topples by itself, not a challenge. A thin plank cap between heavy crates
  // proved just as unstable: the light cap gets kicked by the solver, so the
  // wide beams themselves are the tower's shelves.)
  const bodies = [];
  for (let lvl = 0; lvl < levels; lvl++) {
    const y = baseY - h / 2 - lvl * h;
    if (lvl % 2 === 0) {
      for (let i = 0; i < 2; i++) {
        const x = cx + (i - 0.5) * (w + 2);
        const mat = lvl === levels - 1 ? 'gold' : 'metal';
        const b = makeBox(x, y, w, h, mat, { label: lvl === levels - 1 ? 'star' : '' });
        addBody(world, b);
        bodies.push(b);
      }
    } else {
      const beam = makeBox(cx, y, w * 2 + 4, h, 'plank', { label: lvl === levels - 1 ? 'star' : '' });
      addBody(world, beam);
      bodies.push(beam);
    }
  }
  return bodies;
}

/** Challenge 1 — Tower Topple: knock every golden star block off its tower. */
export function sceneTower(world, w, h) {
  buildYard(world, w, h);
  // A wooden platform to lift the tower into the air.
  addBody(world, makeBox(w * 0.62, h - 190, 320, 24, 'plank', { static: true }));
  addBody(world, makeBox(w * 0.62 - 140, h - 120, 24, 130, 'wood', { static: true }));
  addBody(world, makeBox(w * 0.62 + 140, h - 120, 24, 130, 'wood', { static: true }));
  const stars = towerStack(world, w * 0.62, h - 202, 5);
  // A wrecking ball hangs ready on the left, and a few loose balls to throw.
  // Its anchor is close enough that a good swing reaches the tower.
  const anchor = { x: w * 0.38, y: 90 };
  const ball = makeCircle(w * 0.38 + 190, 300, 42, 'metal', { restitution: 0.2 });
  addBody(world, ball);
  addSpring(world, makeSpring(null, ball, {
    px: anchor.x, py: anchor.y, rest: 320, stiffness: 0.35, damping: 0.01, rope: true,
  }));
  for (let i = 0; i < 3; i++) {
    addBody(world, makeCircle(w * 0.12 + i * 70, h - 90 - i * 10, 26 - i * 3, 'rubber'));
  }
  return {
    mode: 'tower',
    label: 'TOWER TOPPLE',
    goal: 'Knock both golden star blocks off the tower!',
    targets: stars.filter((b) => b.label === 'star'),
    targetZone: { y: h - 202 }, // a star counts when it falls below its perch
    score: 0,
  };
}

/** Challenge 2 — Basket Blitz: drop the golden ball into the basket. */
export function sceneBasket(world, w, h) {
  buildYard(world, w, h);
  // The basket: two angled planks and a base, open at the top.
  const bx = w * 0.68, by = h - 120;
  const left = makeBox(bx - 74, by - 46, 18, 110, 'plank', { static: true, angle: 0.22 });
  const right = makeBox(bx + 74, by - 46, 18, 110, 'plank', { static: true, angle: -0.22 });
  const base = makeBox(bx, by + 6, 150, 18, 'wood', { static: true });
  addBody(world, left); addBody(world, right); addBody(world, base);
  // A wobbly plank ramp the player can knock, and the golden ball up high.
  const ramp = makeBox(w * 0.30, h - 330, 260, 18, 'plank', { angle: -0.28 });
  addBody(world, ramp);
  const pivot = makeBox(w * 0.30, h - 300, 22, 22, 'metal', { static: true });
  addBody(world, pivot);
  const ball = makeCircle(w * 0.30, h - 420, 30, 'gold', { label: 'star' });
  addBody(world, ball);
  for (let i = 0; i < 4; i++) {
    addBody(world, makeCircle(w * 0.10 + i * 56, h - 80, 24, 'rubber'));
  }
  return {
    mode: 'basket',
    label: 'BASKET BLITZ',
    goal: 'Land the golden ball inside the basket — build a ramp or give it a shove!',
    targets: [ball],
    basket: { x: bx, y: by - 40, r: 70 },
    score: 0,
  };
}

/** Free-build starter: a plank bridge across two ledges, waiting to be tested.
 *  One long plank spans the whole gap, resting on both ledges — a beam on
 *  two supports, stable by construction, and the cart rolls straight across
 *  it and drops the small step down onto the far ledge. (Two planks met over
 *  a centre pillar, but every meeting of deck and support is a step the
 *  wheels cannot climb: a loaded wheel stalls against any plank end face,
 *  so the deck is one piece and the only steps are down.)
 *  Earlier rope-bridge and short-plank versions failed the same way and
 *  are not kept: spring links let each plank spin, and overlapping planks
 *  at one height split their overlap vertically and flipped off.) */
export function sceneBridge(world, w, h) {
  buildYard(world, w, h);
  const ledgeY = h - 300; // top of the two stone ledges
  addBody(world, makeBox(w * 0.16, h - 200, 180, 200, 'stone', { static: true }));
  addBody(world, makeBox(w * 0.84, h - 200, 180, 200, 'stone', { static: true }));
  addBody(world, makeBox(w * 0.5, ledgeY - 6, 740, 12, 'plank'));
  // A wooden test cart starts ON the deck, rolling right.
  // Cart and wheels share a group: their contact carries the load with no
  // friction, like a bearing, so the wheels roll freely under the cart.
  const cartX = w * 0.30;
  const cart = makeBox(cartX, ledgeY - 94, 90, 60, 'wood', { group: 1 });
  addBody(world, cart);
  // Wheels sit 32 px off-centre: at ±26 with r=26 they touched each other,
  // and their counter-rotating surfaces braked the whole cart to a stop.
  const wheel1 = makeCircle(cartX - 32, ledgeY - 38, 26, 'rubber', { group: 1 });
  const wheel2 = makeCircle(cartX + 32, ledgeY - 38, 26, 'rubber', { group: 1 });
  wheel1.isWheel = true; wheel2.isWheel = true;
  addBody(world, wheel1); addBody(world, wheel2);
  addSpring(world, makeSpring(cart, wheel1, { ax: -32, ay: 26, rest: 12, stiffness: 0.8, damping: 0.05 }));
  addSpring(world, makeSpring(cart, wheel2, { ax: 32, ay: 26, rest: 12, stiffness: 0.8, damping: 0.05 }));
  wheel1.vx = 160; wheel2.vx = 160; cart.vx = 160;
  return {
    mode: 'free', label: 'BRIDGE TEST',
    goal: 'Your plank spans the gap — roll the cart across. Pull it out and watch the cart fall!',
    targets: [], score: 0,
  };
}

/** A domino run: a curved line of planks, one push topples the lot. */
export function sceneDomino(world, w, h) {
  buildYard(world, w, h);
  const y = h - 46;
  for (let i = 0; i < 12; i++) {
    const x = w * 0.14 + i * 62;
    addBody(world, makeBox(x, y - 42, 14, 84, i % 3 === 0 ? 'gold' : 'wood', { label: i === 11 ? 'star' : '' }));
  }
  // A staircase of blocks at the end, and a ball to start the run.
  for (let i = 0; i < 4; i++) {
    addBody(world, makeBox(w * 0.86 + i * 0, y - 32 - i * 64, 64, 64, 'metal'));
  }
  const ball = makeCircle(w * 0.08, y - 30, 26, 'rubber');
  ball.vx = 260;
  addBody(world, ball);
  return {
    mode: 'free', label: 'DOMINO RUN',
    goal: 'The run is rolling — add your own pieces and watch the chain fall.',
    targets: [], score: 0,
  };
}

/** Empty yard for pure free play. */
export function sceneEmpty(world, w, h) {
  buildYard(world, w, h);
  return {
    mode: 'free', label: 'FREE PLAY',
    goal: 'Build anything. Break everything.',
    targets: [], score: 0,
  };
}

/** Score a challenge: returns newly scored targets (for chimes + toasts). */
export function scoreChallenge(challenge, world) {
  if (!challenge || !challenge.targets) return [];
  const scored = [];
  for (const t of challenge.targets) {
    if (t.dead || t.scored) continue;
    let done = false;
    if (challenge.mode === 'tower') {
      // A star is "off the tower" once it has dropped to the platform level
      // or below (the tower's base sits at targetZone.y; its second level is
      // 64 px above that), or been thrown clear sideways. A star that only
      // tumbles onto a lower course of the tower does not count yet.
      done = t.y > challenge.targetZone.y - 64 || Math.abs(t.x - t.startX) > 200;
    } else if (challenge.mode === 'basket') {
      const b = challenge.basket;
      done = Math.hypot(t.x - b.x, t.y - b.y) < b.r && t.vx * t.vx + t.vy * t.vy < 40000;
    }
    if (done) { t.scored = true; challenge.score += 100; scored.push(t); }
  }
  return scored;
}

export function rememberStarts(challenge) {
  if (!challenge || !challenge.targets) return;
  for (const t of challenge.targets) { t.startX = t.x; t.startY = t.y; }
}
