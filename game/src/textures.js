// Tinkerfall textures — every material is painted once onto a small offscreen canvas
// at load time (procedural wood grain, brushed metal, speckled rubber, cracked stone,
// polished gold) and then used as a canvas pattern, so bodies look built, not flat.
// No image files are loaded; everything is drawn by code.

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Deterministic speckles so the pattern is stable between runs.
function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function woodTile(base, dark, light, seed) {
  const c = canvas(128, 128), g = c.getContext('2d');
  const rnd = seededRand(seed);
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  // Planks: horizontal boards with grain lines and knots.
  for (let y = 0; y < 128; y += 32) {
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, y, 128, 2);
    g.fillStyle = light; g.fillRect(0, y + 2, 128, 1);
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = `rgba(60,35,10,${0.10 + rnd() * 0.16})`;
      g.lineWidth = 1 + rnd() * 1.5;
      g.beginPath();
      const gy = y + 4 + rnd() * 26;
      g.moveTo(0, gy);
      g.bezierCurveTo(40, gy + rnd() * 4 - 2, 90, gy + rnd() * 4 - 2, 128, gy + rnd() * 3 - 1.5);
      g.stroke();
    }
    if (rnd() > 0.5) { // a knot
      const kx = 20 + rnd() * 88, ky = y + 8 + rnd() * 16;
      g.strokeStyle = dark; g.lineWidth = 2;
      g.beginPath(); g.ellipse(kx, ky, 5 + rnd() * 3, 3 + rnd() * 2, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.ellipse(kx, ky, 2.5, 1.5, 0, 0, Math.PI * 2); g.stroke();
    }
  }
  return c;
}

function metalTile(base, streak, seed) {
  const c = canvas(128, 128), g = c.getContext('2d');
  const rnd = seededRand(seed);
  const grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, base); grad.addColorStop(0.5, '#aebccb'); grad.addColorStop(1, base);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 26; i++) { // brushed streaks
    g.strokeStyle = `rgba(255,255,255,${0.05 + rnd() * 0.10})`;
    g.lineWidth = 1;
    const y = rnd() * 128;
    g.beginPath(); g.moveTo(0, y); g.lineTo(128, y + rnd() * 6 - 3); g.stroke();
  }
  g.strokeStyle = streak; g.lineWidth = 2;
  for (let i = 0; i < 5; i++) { // rivets
    const x = 8 + (i % 2) * 112, y = 8 + Math.floor(i / 2) * 56;
    g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath(); g.arc(x - 1, y - 1, 1, 0, Math.PI * 2); g.fill();
  }
  return c;
}

function speckleTile(base, dots, seed, size = 128) {
  const c = canvas(size, size), g = c.getContext('2d');
  const rnd = seededRand(seed);
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 240; i++) {
    g.fillStyle = dots[Math.floor(rnd() * dots.length)];
    g.globalAlpha = 0.15 + rnd() * 0.35;
    g.beginPath();
    g.arc(rnd() * size, rnd() * size, 0.6 + rnd() * 1.8, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  return c;
}

function goldTile(seed) {
  const c = canvas(128, 128), g = c.getContext('2d');
  const rnd = seededRand(seed);
  const grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, '#ffe08a'); grad.addColorStop(0.5, '#f2b544'); grad.addColorStop(1, '#d99a1f');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(255,255,255,${0.12 + rnd() * 0.25})`;
    g.beginPath(); g.arc(rnd() * 128, rnd() * 128, 0.8 + rnd() * 2, 0, Math.PI * 2); g.fill();
  }
  // A star embossed in the middle, so golden blocks read as prizes at a glance.
  g.strokeStyle = 'rgba(120,70,0,0.55)'; g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 26 : 11;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath(); g.stroke();
  return c;
}

export function buildTextures(ctx) {
  const tiles = {
    wood: woodTile('#a9743a', '#5d3a14', '#d9a55e', 1234),
    plank: woodTile('#c08a45', '#6b4420', '#e0aa62', 777),
    metal: metalTile('#8fa3b8', '#5d6f82', 42),
    rubber: speckleTile('#c93b3b', ['#7d1f1f', '#ff7a6a', '#5d1414'], 99),
    stone: speckleTile('#8a8578', ['#5d594f', '#b0ab9c', '#6e6a5e'], 7),
    gold: goldTile(2026),
    glass: speckleTile('#a8d8e8', ['#e8f8ff', '#6fb8d0'], 55),
  };
  const patterns = {};
  for (const [k, tile] of Object.entries(tiles)) patterns[k] = ctx.createPattern(tile, 'repeat');
  return patterns;
}

/** Paint a soft radial sky + distant workshop silhouette behind the playfield. */
export function paintBackdrop(ctx, w, h, time) {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1c2942');
  sky.addColorStop(0.55, '#27395c');
  sky.addColorStop(1, '#3a2f22');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // Distant hills / rooftops silhouette.
  ctx.fillStyle = 'rgba(10,14,24,0.55)';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.72);
  for (let x = 0; x <= w; x += 80) ctx.lineTo(x, h * 0.72 - Math.sin(x * 0.004 + 1.2) * 26 - 12);
  ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
  // Drifting dust motes catch the light.
  ctx.fillStyle = 'rgba(255,220,150,0.10)';
  for (let i = 0; i < 14; i++) {
    const x = ((i * 173 + time * 12) % (w + 40)) - 20;
    const y = (i * 97) % h + Math.sin(time * 0.5 + i) * 8;
    ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  // The yard floor: warm boards at the bottom.
  ctx.fillStyle = '#3d2f1d';
  ctx.fillRect(0, h - 46, w, 46);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 0; x < w; x += 96) ctx.fillRect(x, h - 46, 2, 46);
  ctx.fillStyle = 'rgba(255,200,110,0.25)';
  ctx.fillRect(0, h - 46, w, 2);
}
