// Tinkerfall — game shell: rendering, mouse/keyboard tools, challenges, sound,
// particles, and the deterministic ?shot= scenes used for the entry screenshots.
// Plain ES modules, no libraries, no network: everything the page needs is local.

import { createWorld, makeBox, makeCircle, makeSpring, addBody, addSpring, removeBody, stepWorld, explode, bodyAt } from './physics.js';
import { buildTextures, paintBackdrop } from './textures.js';
import { SoundBank } from './audio.js';
import { Particles } from './particles.js';
import { sceneTower, sceneBasket, sceneBridge, sceneDomino, sceneEmpty, scoreChallenge, rememberStarts } from './scenes.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const wrap = document.getElementById('canvasWrap');

const world = createWorld();
const sounds = new SoundBank();
const particles = new Particles();
const textures = buildTextures(ctx);

let W = 1280, H = 800, DPR = 1;
let paused = false;
let tool = 'ball';
let challenge = null;
let score = 0;
let mouse = { x: 0, y: 0, down: false, inside: false };
let grabSpring = null;
let grabbed = null;
let springFirst = null; // first body picked by the spring tool
let bombs = [];
let toastTimer = null;
let bannerTimer = null;
let lastFrame = performance.now();
let fpsAcc = 0, fpsN = 0, fpsShown = 60;
let shotMode = null;

const $ = (id) => document.getElementById(id);
const scoreVal = $('scoreVal'), starsVal = $('starsVal');
const statusLeft = $('statusLeft'), bodyCount = $('bodyCount'), fpsVal = $('fpsVal');

function resize() {
  const rect = wrap.getBoundingClientRect();
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.max(640, Math.floor(rect.width));
  H = Math.max(480, Math.floor(rect.height));
  canvas.width = Math.floor(W * DPR);
  canvas.height = Math.floor(H * DPR);
  world.bounds = { x: 0, y: 0, w: W, h: H };
}
window.addEventListener('resize', resize);

// ---------- scenes & challenges ----------

const SCENES = { tower: sceneTower, basket: sceneBasket, bridge: sceneBridge, domino: sceneDomino, empty: sceneEmpty };
let currentSceneName = 'tower';

function loadScene(name) {
  const build = SCENES[name] || sceneEmpty;
  currentSceneName = name;
  challenge = build(world, W, H);
  rememberStarts(challenge);
  score = 0;
  bombs = [];
  grabSpring = null; grabbed = null; springFirst = null;
  $('challengeLabel').textContent = challenge.label;
  $('challengeGoal').textContent = challenge.goal;
  updateScore();
  setStatus(`Loaded ${challenge.label} — ${challenge.goal}`);
}

function updateScore() {
  scoreVal.textContent = String(score);
  const stars = challenge && challenge.targets ? challenge.targets.filter((t) => t.scored).length : 0;
  const total = challenge && challenge.targets ? challenge.targets.length : 0;
  starsVal.textContent = total ? '★'.repeat(stars) + '☆'.repeat(total - stars) : '';
}

function toast(msg, ms = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function banner(title, sub, ms = 3200) {
  const el = $('banner');
  el.innerHTML = `${title}<small>${sub}</small>`;
  el.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function setStatus(msg) { statusLeft.textContent = msg; }

// ---------- spawning ----------

function spawnAt(kind, x, y) {
  let body = null;
  switch (kind) {
    case 'ball':
      body = makeCircle(x, y, 24 + Math.random() * 10, 'rubber');
      sounds.pop();
      break;
    case 'crate':
      body = makeBox(x, y, 64, 64, 'wood');
      sounds.clack();
      break;
    case 'plank':
      body = makeBox(x, y, 130, 18, 'plank');
      sounds.clack();
      break;
    case 'wheel':
      body = makeCircle(x, y, 30, 'rubber', { friction: 0.95, restitution: 0.5 });
      body.isWheel = true;
      sounds.pop();
      break;
    case 'wrecker': {
      const ball = makeCircle(x, y + 150, 44, 'metal', { restitution: 0.15 });
      ball.isWrecker = true;
      addBody(world, ball);
      addSpring(world, makeSpring(null, ball, {
        px: x, py: y, rest: 170, stiffness: 0.4, damping: 0.01, rope: true,
      }));
      sounds.springBoing();
      toast('Wrecking ball hung — drag it back and let go!');
      return ball;
    }
    case 'bomb': {
      body = makeCircle(x, y, 22, 'metal', { restitution: 0.2 });
      body.isBomb = true;
      bombs.push({ body, fuse: 1.1 });
      sounds.pop();
      break;
    }
  }
  if (body) addBody(world, body);
  return body;
}

function detonate(bomb) {
  if (!bomb || bomb.body.dead) return;
  const { x, y } = bomb.body;
  explode(world, x, y, 260, 1.6);
  particles.burst(x, y, 42, { color: '#ffb347', speed: 520, size: 5, shape: 'spark', gravity: 200 });
  particles.burst(x, y, 26, { color: '#5a4a3a', speed: 180, size: 7, shape: 'puff', gravity: -40 });
  particles.ring(x, y);
  sounds.explosion();
  removeBody(world, bomb.body);
  bombs = bombs.filter((b) => b !== bomb);
}

// ---------- input ----------

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return { x: (e.clientX - rect.left) * (W / rect.width), y: (e.clientY - rect.top) * (H / rect.height) };
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  sounds.ensure();
  const p = canvasPos(e);
  mouse.x = p.x; mouse.y = p.y; mouse.down = true;
  const hit = bodyAt(world, p.x, p.y);
  if (e.button === 2) { // right-click deletes
    if (hit && !hit.static) { removeBody(world, hit); sounds.clack(); setStatus('Deleted a body.'); }
    return;
  }
  if (tool === 'grab') {
    if (hit) {
      grabbed = hit;
      grabSpring = makeSpring(null, hit, { px: p.x, py: p.y, rest: 0, stiffness: 0.35, damping: 0.08 });
      addSpring(world, grabSpring);
    }
    return;
  }
  if (tool === 'erase') {
    if (hit && !hit.static) { removeBody(world, hit); sounds.clack(); }
    return;
  }
  if (tool === 'spring') {
    if (hit && !hit.static) {
      if (!springFirst) {
        springFirst = hit;
        toast('Spring: now click a second body (or empty space for a fixed anchor).');
      } else if (hit !== springFirst) {
        addSpring(world, makeSpring(springFirst, hit, { rest: 140, stiffness: 0.15, damping: 0.03 }));
        sounds.springBoing();
        setStatus('Spring linked two bodies.');
        springFirst = null;
      }
    } else if (springFirst) {
      addSpring(world, makeSpring(springFirst, null, { px: p.x, py: p.y, rest: 140, stiffness: 0.15, damping: 0.03 }));
      sounds.springBoing();
      setStatus('Spring anchored to the world.');
      springFirst = null;
    }
    return;
  }
  if (hit && (tool === 'ball' || tool === 'crate' || tool === 'plank' || tool === 'wheel' || tool === 'bomb')) {
    // Clicking a body with a spawn tool grabs it for a throw instead of stacking.
    grabbed = hit;
    grabSpring = makeSpring(null, hit, { px: p.x, py: p.y, rest: 0, stiffness: 0.35, damping: 0.08 });
    addSpring(world, grabSpring);
    return;
  }
  spawnAt(tool, p.x, p.y);
});

canvas.addEventListener('pointermove', (e) => {
  const p = canvasPos(e);
  mouse.x = p.x; mouse.y = p.y; mouse.inside = true;
  if (grabSpring) { grabSpring.px = p.x; grabSpring.py = p.y; }
});

canvas.addEventListener('pointerup', () => {
  mouse.down = false;
  if (grabSpring) { grabSpring.dead = true; grabSpring = null; }
  if (grabbed) {
    // A flick on release throws the body: the spring already gave it velocity.
    grabbed = null;
  }
});
canvas.addEventListener('pointerleave', () => { mouse.inside = false; });

function selectTool(name) {
  tool = name;
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('selected', b.dataset.tool === name));
  springFirst = null;
  const names = { ball: 'Ball', crate: 'Crate', plank: 'Plank', wheel: 'Wheel', spring: 'Spring', wrecker: 'Wrecking ball', bomb: 'Bomb', grab: 'Grab', erase: 'Erase' };
  setStatus(`${names[name] || name} tool — click the yard to use it.`);
}
document.querySelectorAll('.tool').forEach((b) => b.addEventListener('click', () => selectTool(b.dataset.tool)));
document.querySelectorAll('.scene').forEach((b) => b.addEventListener('click', () => { loadScene(b.dataset.scene); sounds.pop(); }));

$('resetBtn').addEventListener('click', () => {
  loadScene(currentSceneName);
  toast('Scene reset.');
});

$('clearBtn').addEventListener('click', () => {
  loadScene('empty');
  toast('Yard cleared — free play.');
});

$('pauseBtn').addEventListener('click', togglePause);
function togglePause() {
  paused = !paused;
  $('pauseBtn').textContent = paused ? '▶ Resume' : '⏸ Pause';
  setStatus(paused ? 'Paused — press Space to resume.' : 'Running.');
}

$('soundBtn').addEventListener('click', () => {
  sounds.setEnabled(!sounds.enabled);
  $('soundBtn').classList.toggle('off', !sounds.enabled);
  $('soundBtn').textContent = sounds.enabled ? '🔊 Sound' : '🔇 Muted';
});

$('gravitySlider').addEventListener('input', (e) => {
  const v = Number(e.target.value) / 100;
  world.gravity = 900 * v;
  $('gravityVal').textContent = `${v.toFixed(1)}×`;
});
$('windSlider').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  world.wind = v * 2.4;
  $('windVal').textContent = String(v);
});

window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT')) return;
  const keys = { b: 'ball', c: 'crate', p: 'plank', w: 'wheel', s: 'spring', k: 'wrecker', x: 'bomb', g: 'grab', e: 'erase' };
  const k = e.key.toLowerCase();
  if (keys[k]) selectTool(keys[k]);
  else if (k === ' ') { e.preventDefault(); togglePause(); }
  else if (k === 'r') loadScene(currentSceneName);
});

// ---------- rendering ----------

function drawBody(b) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  const pattern = textures[b.material] || textures.wood;
  if (b.kind === 'circle') {
    ctx.fillStyle = pattern;
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.stroke();
    // Gloss highlight so balls read as round.
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.ellipse(-b.r * 0.35, -b.r * 0.4, b.r * 0.42, b.r * 0.26, -0.5, 0, Math.PI * 2); ctx.fill();
    if (b.isWheel || b.material === 'rubber' && b.r >= 28) {
      // Hub + spokes for wheels and big balls.
      ctx.fillStyle = '#2c2f36';
      ctx.beginPath(); ctx.arc(0, 0, b.r * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#2c2f36'; ctx.lineWidth = 4;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * b.r * 0.9, Math.sin(a) * b.r * 0.9); ctx.stroke();
      }
    }
    if (b.isBomb) {
      // Fuse + sparking tip.
      ctx.strokeStyle = '#3a2c1c'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, -b.r); ctx.quadraticCurveTo(8, -b.r - 12, 2, -b.r - 18); ctx.stroke();
      ctx.fillStyle = '#ffb347';
      ctx.beginPath(); ctx.arc(2, -b.r - 20, 3 + Math.random() * 2.5, 0, Math.PI * 2); ctx.fill();
    }
    if (b.label === 'star') {
      ctx.fillStyle = '#fff3c4';
      ctx.font = `bold ${Math.floor(b.r)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 1);
    }
  } else {
    const hw = b.w / 2, hh = b.h / 2;
    ctx.fillStyle = pattern;
    ctx.fillRect(-hw, -hh, b.w, b.h);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeRect(-hw, -hh, b.w, b.h);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(-hw, -hh, b.w, 4);
    if (b.label === 'star') {
      ctx.fillStyle = '#fff3c4';
      ctx.font = `bold ${Math.floor(Math.min(b.w, b.h) * 0.6)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 1);
    }
  }
  ctx.restore();
}

function drawSpring(s) {
  const pa = s.a ? { x: s.a.x, y: s.a.y } : { x: s.px, y: s.py };
  const pb = s.b ? { x: s.b.x, y: s.b.y } : { x: s.px, y: s.py };
  // Anchor points use the bodies' local offsets when present.
  const aPt = s.a && (s.ax || s.ay) ? { x: s.a.x + s.ax, y: s.a.y + s.ay } : pa;
  const bPt = s.b && (s.bx || s.by) ? { x: s.b.x + s.bx, y: s.b.y + s.by } : pb;
  ctx.save();
  if (s.rope) {
    // A chain: dashed dark line with a ring at the anchor.
    ctx.strokeStyle = '#3d3a33'; ctx.lineWidth = 4; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(aPt.x, aPt.y); ctx.lineTo(bPt.x, bPt.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(aPt.x, aPt.y, 6, 0, Math.PI * 2); ctx.stroke();
  } else {
    // A coil spring: zig-zag between the two points.
    const dx = bPt.x - aPt.x, dy = bPt.y - aPt.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const coils = 7;
    ctx.strokeStyle = s.color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(aPt.x, aPt.y);
    for (let i = 1; i < coils; i++) {
      const t = i / coils;
      const off = (i % 2 === 0 ? 1 : -1) * 9;
      ctx.lineTo(aPt.x + dx * t + nx * off, aPt.y + dy * t + ny * off);
    }
    ctx.lineTo(bPt.x, bPt.y); ctx.stroke();
  }
  ctx.restore();
}

function drawGhost() {
  if (!mouse.inside || mouse.down) return;
  if (!['ball', 'crate', 'plank', 'wheel', 'bomb'].includes(tool)) return;
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
  if (tool === 'ball' || tool === 'wheel' || tool === 'bomb') {
    ctx.beginPath(); ctx.arc(mouse.x, mouse.y, tool === 'bomb' ? 22 : 28, 0, Math.PI * 2); ctx.stroke();
  } else if (tool === 'crate') {
    ctx.strokeRect(mouse.x - 32, mouse.y - 32, 64, 64);
  } else {
    ctx.strokeRect(mouse.x - 65, mouse.y - 9, 130, 18);
  }
  ctx.restore();
}

function render(now) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  paintBackdrop(ctx, W, H, now / 1000);
  // Wind streaks.
  if (Math.abs(world.wind) > 12) {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const y = (i * 97 + 40) % H;
      const x = ((i * 211 + now * 0.12 * world.wind) % (W + 120)) - 60;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + world.wind * 0.25, y); ctx.stroke();
    }
  }
  for (const s of world.springs) if (!s.dead) drawSpring(s);
  for (const b of world.bodies) if (!b.dead) drawBody(b);
  particles.draw(ctx);
  drawGhost();
  // Spring-tool first pick highlight.
  if (springFirst) {
    ctx.save();
    ctx.strokeStyle = '#7dff9a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(springFirst.x, springFirst.y, springFirst.r + 8, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

// ---------- main loop ----------

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - lastFrame) / 1000, 1 / 20);
  lastFrame = now;
  fpsAcc += 1 / Math.max(dt, 1e-4); fpsN++;
  if (fpsN >= 30) { fpsShown = Math.round(fpsAcc / fpsN); fpsVal.textContent = String(fpsShown); fpsAcc = 0; fpsN = 0; }

  if (!paused) {
    stepWorld(world, dt);
    particles.update(dt);
    // Bombs tick down and blow on hard impact nearby.
    for (const bomb of [...bombs]) {
      bomb.fuse -= dt;
      if (bomb.fuse <= 0) { detonate(bomb); continue; }
      for (const imp of world.impacts) {
        if (Math.hypot(imp.x - bomb.body.x, imp.y - bomb.body.y) < 60 && imp.power > 0.5) { detonate(bomb); break; }
      }
    }
    // Impact feedback: dust + sound, scaled by strength. Only hard hits
    // make dust, and the particle count stays bounded, so a big collapse
    // reads as debris, not a beige cloud swallowing the scene.
    for (const imp of world.impacts) {
      if (imp.boom) continue;
      sounds.thud(imp.power);
      if (imp.power > 0.45) particles.dust(imp.x, imp.y, Math.floor(imp.power * 6));
      if (imp.power > 0.6) particles.burst(imp.x, imp.y, 5, { color: '#ffd75e', speed: 200, size: 3, shape: 'spark' });
    }
    // Challenge scoring.
    if (challenge && challenge.targets && challenge.targets.length) {
      const scored = scoreChallenge(challenge, world);
      for (const t of scored) {
        score += 100;
        sounds.chime();
        particles.burst(t.x, t.y, 24, { color: '#ffd75e', speed: 300, size: 4, shape: 'spark' });
        updateScore();
        toast(`★ Star down! +100 — ${challenge.targets.filter((x) => x.scored).length}/${challenge.targets.length} collected`);
      }
      if (challenge.targets.every((t) => t.scored) && !challenge.won) {
        challenge.won = true;
        score += 250;
        updateScore();
        sounds.win();
        banner('🏆 CHALLENGE CLEAR!', `+250 bonus — total score ${score}. Build something new!`);
      }
    }
  }
  bodyCount.textContent = String(world.bodies.length);
  render(now);
}

// ---------- deterministic screenshot scenes ----------

function prestep(seconds) {
  const h = 1 / 60;
  const n = Math.round(seconds / h);
  for (let i = 0; i < n; i++) {
    stepWorld(world, h);
    particles.update(h);
  }
}

/** ?shot=cover|collapse|build|impact (or #demo) builds a staged scene for screenshots. */
function setupShot(shot) {
  if (shot === 'cover' || shot === 'demo') {
    loadScene('tower');
    // Extra balls arcing through the air + a plank bridge for a busy yard.
    const b1 = makeCircle(W * 0.42, H * 0.42, 26, 'rubber'); b1.vx = 160; b1.vy = -120;
    const b2 = makeCircle(W * 0.52, H * 0.30, 20, 'gold'); b2.vx = -90;
    const b3 = makeCircle(W * 0.35, H * 0.55, 30, 'rubber'); b3.vx = 200;
    addBody(world, b1); addBody(world, b2); addBody(world, b3);
    prestep(0.9);
  } else if (shot === 'collapse') {
    loadScene('tower');
    prestep(0.5);
    // A bomb at the tower's foot: the tower is mid-collapse when the shot lands.
    const tx = W * 0.62;
    explode(world, tx - 40, H - 210, 300, 2.2);
    particles.burst(tx - 40, H - 210, 40, { color: '#ffb347', speed: 480, size: 5, shape: 'spark', gravity: 200 });
    particles.ring(tx - 40, H - 210);
    prestep(0.6);
  } else if (shot === 'build') {
    loadScene('empty');
    // A player-style construction, built on the flat yard floor (its top is
    // at H-38): a little house, a pyramid tower, a spring catapult and a
    // wheel — the sort of thing a player builds, standing, not collapsing.
    const floorY = H - 38;
    const hx = W * 0.24;
    addBody(world, makeBox(hx - 40, floorY - 32, 64, 64, 'wood'));
    addBody(world, makeBox(hx + 40, floorY - 32, 64, 64, 'wood'));
    addBody(world, makeBox(hx, floorY - 73, 150, 18, 'plank'));
    addBody(world, makeBox(hx - 28, floorY - 114, 110, 18, 'plank', { angle: 0.35 }));
    addBody(world, makeBox(hx + 28, floorY - 114, 110, 18, 'plank', { angle: -0.35 }));
    // Pyramid tower, centre.
    const px = W * 0.52;
    for (let i = 0; i < 3; i++) addBody(world, makeBox(px - 66 + i * 66, floorY - 32, 64, 64, i === 1 ? 'metal' : 'wood'));
    for (let i = 0; i < 2; i++) addBody(world, makeBox(px - 33 + i * 66, floorY - 96, 64, 64, 'metal'));
    addBody(world, makeBox(px, floorY - 160, 64, 64, 'gold', { label: 'star' }));
    // Spring catapult on the right, ball loaded.
    const cat = makeBox(W * 0.80, floorY - 24, 150, 16, 'plank', { angle: -0.2 });
    addBody(world, cat);
    addBody(world, makeCircle(W * 0.80 - 50, floorY - 60, 24, 'rubber'));
    addSpring(world, makeSpring(null, cat, { px: W * 0.80 + 60, py: floorY - 8, rest: 60, stiffness: 0.2, damping: 0.02 }));
    const wheel = makeCircle(W * 0.68, floorY - 30, 30, 'rubber');
    wheel.isWheel = true;
    addBody(world, wheel);
    prestep(0.5);
  } else if (shot === 'impact') {
    loadScene('basket');
    prestep(0.4);
    const bx = W * 0.68;
    explode(world, bx - 60, H - 260, 280, 1.5);
    particles.burst(bx - 60, H - 260, 46, { color: '#ffb347', speed: 520, size: 5, shape: 'spark', gravity: 200 });
    particles.burst(bx - 60, H - 260, 20, { color: '#5a4a3a', speed: 160, size: 7, shape: 'puff', gravity: -40 });
    particles.ring(bx - 60, H - 260);
    prestep(0.18);
  }
}

// ---------- boot ----------

resize();
const params = new URLSearchParams(window.location.search);
shotMode = params.get('shot') || (window.location.hash === '#demo' ? 'demo' : null);
if (shotMode) {
  setupShot(shotMode);
  document.title = `Tinkerfall — shot: ${shotMode}`;
} else {
  loadScene('tower');
}
updateScore();
requestAnimationFrame(frame);
