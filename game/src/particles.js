// Tinkerfall particles — dust puffs, wood shards, sparks and explosion rings.
// Pure canvas shapes, no images; each particle carries its own life and spin.

export class Particles {
  constructor() { this.list = []; }

  burst(x, y, n, opts = {}) {
    const { color = '#d8c08a', speed = 260, size = 4, life = 0.7, gravity = 500, shape = 'shard' } = opts;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.7);
      this.list.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.25,
        angle: Math.random() * Math.PI, va: (Math.random() - 0.5) * 14,
        size: size * (0.6 + Math.random() * 0.8), life: life * (0.6 + Math.random() * 0.8),
        age: 0, color, gravity, shape,
      });
    }
  }

  dust(x, y, n = 6) {
    for (let i = 0; i < n; i++) {
      this.list.push({
        x: x + (Math.random() - 0.5) * 18, y: y + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 60, vy: -20 - Math.random() * 40,
        angle: 0, va: 0, size: 5 + Math.random() * 7, life: 0.5 + Math.random() * 0.4,
        age: 0, color: '#cbb98f', gravity: -60, shape: 'puff',
      });
    }
  }

  ring(x, y, color = '#ffb347') {
    this.list.push({
      x, y, vx: 0, vy: 0, angle: 0, va: 0, size: 10, life: 0.45, age: 0,
      color, gravity: 0, shape: 'ring',
    });
  }

  update(dt) {
    for (const p of this.list) {
      p.age += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.angle += p.va * dt;
      p.vx *= (1 - 1.2 * dt);
    }
    this.list = this.list.filter((p) => p.age < p.life);
    // Bound the list: in a big collapse the oldest puffs drop first.
    if (this.list.length > 250) this.list.splice(0, this.list.length - 250);
  }

  draw(ctx) {
    for (const p of this.list) {
      const t = 1 - p.age / p.life; // 1 → 0
      ctx.save();
      ctx.globalAlpha = Math.max(0, t);
      ctx.translate(p.x, p.y);
      if (p.shape === 'puff') {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(0, 0, p.size * (1.6 - t * 0.6), 0, Math.PI * 2); ctx.fill();
      } else if (p.shape === 'ring') {
        ctx.strokeStyle = p.color; ctx.lineWidth = 4 * t + 1;
        ctx.beginPath(); ctx.arc(0, 0, p.size + (1 - t) * 130, 0, Math.PI * 2); ctx.stroke();
      } else if (p.shape === 'spark') {
        ctx.strokeStyle = p.color; ctx.lineWidth = 2;
        ctx.rotate(p.angle);
        ctx.beginPath(); ctx.moveTo(-p.size, 0); ctx.lineTo(p.size, 0); ctx.stroke();
      } else { // shard: a spinning splinter
        ctx.fillStyle = p.color;
        ctx.rotate(p.angle);
        ctx.fillRect(-p.size, -p.size * 0.4, p.size * 2, p.size * 0.8);
      }
      ctx.restore();
    }
  }
}
