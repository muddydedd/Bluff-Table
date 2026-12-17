// Procedural textures for the bar, table, cards and signage. Everything is
// painted on 2D canvases at load time, so there are no image assets to fetch.
import * as THREE from '/vendor/three/three.module.js';
import { stampEmblem } from './emblems.js';

function makeCanvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  return c;
}

function toTexture(canvas, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

// Deterministic pseudo-random helper so the room looks the same every load.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function speckle(ctx, w, h, count, colors, seed, alpha = 0.25) {
  const r = rng(seed);
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    ctx.globalAlpha = alpha * (0.35 + r() * 0.65);
    const s = 1 + r() * 2.2;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
  ctx.globalAlpha = 1;
}

function vignette(ctx, w, h, strength = 0.55, color = '0,0,0') {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, `rgba(${color},0)`);
  g.addColorStop(1, `rgba(${color},${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// ------------------------------------------------------------------ felt

export function makeFeltTexture() {
  const size = 1024;
  return toTexture(makeCanvas(size, size, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy, 40, cx, cy, 520);
    g.addColorStop(0, '#3c7d59');
    g.addColorStop(0.55, '#2a5c42');
    g.addColorStop(1, '#17382a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // felt weave
    const r = rng(11);
    for (let i = 0; i < 9000; i += 1) {
      ctx.fillStyle = r() > 0.5 ? '#5a9a74' : '#102a1e';
      ctx.globalAlpha = 0.05 + r() * 0.07;
      ctx.fillRect(r() * w, r() * h, 1 + r() * 9, 1);
    }
    ctx.globalAlpha = 1;

    // worn patches
    for (let i = 0; i < 22; i += 1) {
      const x = cx + (r() - 0.5) * 800;
      const y = cy + (r() - 0.5) * 800;
      const rad = 30 + r() * 110;
      const pg = ctx.createRadialGradient(x, y, 0, x, y, rad);
      pg.addColorStop(0, r() > 0.5 ? 'rgba(120,160,120,0.10)' : 'rgba(5,20,12,0.12)');
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pg;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // inlaid rings
    ctx.strokeStyle = 'rgba(214,170,92,0.5)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, 478, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(12,26,18,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 463, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(214,170,92,0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 425, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      const x = cx + Math.cos(a) * 444;
      const y = cy + Math.sin(a) * 444;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a + Math.PI / 4);
      ctx.fillStyle = 'rgba(224,182,102,0.55)';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.restore();
    }

    // centre crest, mostly hidden under the cards
    ctx.globalAlpha = 0.55;
    stampEmblem(ctx, 'King', 400, 560, 250);
    ctx.globalAlpha = 0.22;
    stampEmblem(ctx, 'Queen', 340, 580, 110);
    stampEmblem(ctx, 'Ace', 470, 480, 110);
    ctx.globalAlpha = 0.34;
    stampEmblem(ctx, 'Joker', 512, 392, 130);
    ctx.globalAlpha = 1;

    // lettering along the rim
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(232,196,120,0.5)';
    ctx.font = '700 30px "Special Elite", "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const phrase = 'BLUFF TABLE  ·  TRUST NO ONE  ·  ';
    const chars = (phrase + phrase).split('');
    const total = Math.floor(360 / 6.6);
    for (let i = 0; i < total; i += 1) {
      const a = (i / total) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.translate(0, -402);
      ctx.fillText(chars[i % chars.length], 0, 0);
      ctx.restore();
    }
    ctx.restore();

    vignette(ctx, w, h, 0.42);
  }));
}

// ------------------------------------------------------------------ wood

export function makeWallTexture(repeat = [2, 1]) {
  const canvas = makeCanvas(1024, 512, (ctx, w, h) => {
    const r = rng(23);
    ctx.fillStyle = '#1c120d';
    ctx.fillRect(0, 0, w, h);
    const planks = 8;
    const pw = w / planks;
    for (let i = 0; i < planks; i += 1) {
      const x = i * pw;
      const shade = 0.72 + r() * 0.5;
      const base = ctx.createLinearGradient(x, 0, x + pw, 0);
      base.addColorStop(0, `rgba(${Math.round(38 * shade)},${Math.round(24 * shade)},${Math.round(16 * shade)},1)`);
      base.addColorStop(0.5, `rgba(${Math.round(52 * shade)},${Math.round(33 * shade)},${Math.round(21 * shade)},1)`);
      base.addColorStop(1, `rgba(${Math.round(34 * shade)},${Math.round(21 * shade)},${Math.round(14 * shade)},1)`);
      ctx.fillStyle = base;
      ctx.fillRect(x + 2, 0, pw - 4, h);
      // grain
      for (let k = 0; k < 34; k += 1) {
        const gx = x + 5 + r() * (pw - 10);
        ctx.strokeStyle = r() > 0.5 ? 'rgba(10,6,4,0.34)' : 'rgba(120,78,48,0.16)';
        ctx.lineWidth = 0.8 + r() * 2;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.bezierCurveTo(gx + (r() - 0.5) * 16, h * 0.33, gx + (r() - 0.5) * 16, h * 0.66, gx + (r() - 0.5) * 8, h);
        ctx.stroke();
      }
      // knot
      if (r() > 0.45) {
        const kx = x + pw * (0.3 + r() * 0.4);
        const ky = 40 + r() * (h - 80);
        for (let ring = 0; ring < 4; ring += 1) {
          ctx.strokeStyle = 'rgba(14,8,5,0.42)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(kx, ky, 5 + ring * 4.5, 9 + ring * 7, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // gap shadow
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillRect(x - 2, 0, 4, h);
      ctx.fillStyle = 'rgba(160,110,70,0.10)';
      ctx.fillRect(x + 2, 0, 2, h);
      // nails
      ctx.fillStyle = 'rgba(10,8,6,0.8)';
      ctx.beginPath(); ctx.arc(x + pw * 0.25, 26, 3, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + pw * 0.75, h - 26, 3, 0, 7); ctx.fill();
    }
    // grime gradient (darker towards the floor)
    const grime = ctx.createLinearGradient(0, 0, 0, h);
    grime.addColorStop(0, 'rgba(0,0,0,0.35)');
    grime.addColorStop(0.5, 'rgba(0,0,0,0)');
    grime.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = grime;
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 2400, ['#000', '#5a3a24'], 7, 0.25);
  });
  return toTexture(canvas, { repeat });
}

export function makeFloorTexture() {
  const canvas = makeCanvas(1024, 1024, (ctx, w, h) => {
    const r = rng(41);
    ctx.fillStyle = '#160d09';
    ctx.fillRect(0, 0, w, h);
    const rows = 9;
    const ph = h / rows;
    for (let row = 0; row < rows; row += 1) {
      const y = row * ph;
      const offset = (row % 2) * 140;
      for (let x = -offset; x < w; x += 300) {
        const seg = 280 + r() * 0;
        const tone = 0.72 + r() * 0.42;
        const g = ctx.createLinearGradient(0, y, 0, y + ph);
        g.addColorStop(0, `rgba(${Math.round(58 * tone)},${Math.round(37 * tone)},${Math.round(24 * tone)},1)`);
        g.addColorStop(1, `rgba(${Math.round(38 * tone)},${Math.round(24 * tone)},${Math.round(15 * tone)},1)`);
        ctx.fillStyle = g;
        ctx.fillRect(x + 2, y + 2, seg - 4, ph - 4);
        for (let k = 0; k < 14; k += 1) {
          ctx.strokeStyle = r() > 0.5 ? 'rgba(8,5,3,0.3)' : 'rgba(130,90,56,0.13)';
          ctx.lineWidth = 1 + r() * 2;
          const gy = y + 6 + r() * (ph - 12);
          ctx.beginPath();
          ctx.moveTo(x + 6, gy);
          ctx.bezierCurveTo(x + seg * 0.33, gy + (r() - 0.5) * 10, x + seg * 0.66, gy + (r() - 0.5) * 10, x + seg - 6, gy);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(0,0,0,0.8)';
        ctx.fillRect(x - 1, y, 3, ph);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillRect(0, y - 1.5, w, 3.5);
    }
    speckle(ctx, w, h, 3000, ['#000', '#6a4a30'], 3, 0.3);
    vignette(ctx, w, h, 0.35);
  });
  return toTexture(canvas, { repeat: [1.6, 1.6] });
}

export function makePanelTexture() {
  // Dark panelled wainscot for the lower third of the walls.
  const canvas = makeCanvas(1024, 256, (ctx, w, h) => {
    const r = rng(77);
    ctx.fillStyle = '#1a100b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i += 1) {
      const x = i * 256 + 22;
      const g = ctx.createLinearGradient(0, 14, 0, h - 14);
      g.addColorStop(0, '#3a2417');
      g.addColorStop(0.5, '#2c1b11');
      g.addColorStop(1, '#1f120c');
      ctx.fillStyle = g;
      ctx.fillRect(x, 18, 212, h - 36);
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 6;
      ctx.strokeRect(x, 18, 212, h - 36);
      ctx.strokeStyle = 'rgba(196,142,76,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 14, 32, 184, h - 64);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 22, 40, 168, h - 80);
      for (let k = 0; k < 8; k += 1) {
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.lineWidth = 1 + r() * 1.5;
        const gx = x + 12 + r() * 188;
        ctx.beginPath();
        ctx.moveTo(gx, 20);
        ctx.bezierCurveTo(gx + (r() - 0.5) * 10, 100, gx + (r() - 0.5) * 10, 170, gx, h - 20);
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, 0, w, 10);
    ctx.fillStyle = '#4a2f1c';
    ctx.fillRect(0, 10, w, 12);
    ctx.fillStyle = 'rgba(214,164,92,0.35)';
    ctx.fillRect(0, 11, w, 3);
  });
  return toTexture(canvas, { repeat: [2, 1] });
}

export function makeBarFrontTexture() {
  const canvas = makeCanvas(1024, 256, (ctx, w, h) => {
    const r = rng(9);
    ctx.fillStyle = '#180f0b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i += 1) {
      const x = i * 204 + 16;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#4a2c19');
      g.addColorStop(0.5, '#38200f');
      g.addColorStop(1, '#22130a');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x, 26, 176, h - 52, [22, 22, 4, 4]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(214,164,92,0.34)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x + 13, 42, 150, h - 84, [16, 16, 3, 3]);
      ctx.stroke();
      for (let k = 0; k < 5; k += 1) {
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = 1.4;
        const gx = x + 24 + r() * 130;
        ctx.beginPath();
        ctx.moveTo(gx, 30);
        ctx.bezierCurveTo(gx + (r() - 0.5) * 12, 100, gx + (r() - 0.5) * 12, 180, gx, h - 30);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#5a351d';
    ctx.fillRect(0, 0, w, 24);
    ctx.fillStyle = 'rgba(236,190,110,0.5)';
    ctx.fillRect(0, 7, w, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 22, w, 5);
    ctx.fillStyle = '#b8862f';
    ctx.fillRect(0, h - 18, w, 10);
    ctx.fillStyle = 'rgba(255,230,170,0.35)';
    ctx.fillRect(0, h - 18, w, 3);
  });
  return toTexture(canvas);
}

// ------------------------------------------------------------------ paper

function paperBase(ctx, w, h, seed) {
  const r = rng(seed);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#e8d6ae');
  g.addColorStop(0.5, '#d8c094');
  g.addColorStop(1, '#b89866');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i += 1) {
    const x = r() * w;
    const y = r() * h;
    const rad = 20 + r() * 90;
    const pg = ctx.createRadialGradient(x, y, 0, x, y, rad);
    pg.addColorStop(0, r() > 0.5 ? 'rgba(90,60,25,0.10)' : 'rgba(255,246,220,0.14)');
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pg;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  speckle(ctx, w, h, 1400, ['#4a3318', '#fff1d0'], seed + 1, 0.2);
}

export function makePosterTexture(title, tagline, rank, seed = 5) {
  const canvas = makeCanvas(512, 680, (ctx, w, h) => {
    paperBase(ctx, w, h, seed);
    const r = rng(seed + 9);
    // edge darkening and torn corner
    ctx.strokeStyle = 'rgba(40,22,10,0.85)';
    ctx.lineWidth = 14;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = 'rgba(140,32,30,0.85)';
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, w - 72, h - 72);
    ctx.strokeStyle = 'rgba(40,22,10,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, w - 96, h - 96);
    vignette(ctx, w, h, 0.45, '30,15,5');

    ctx.fillStyle = '#2a180d';
    ctx.textAlign = 'center';
    ctx.font = '700 26px "Special Elite", "Courier New", monospace';
    ctx.fillText('— HOUSE RULES —', w / 2, 112);
    ctx.font = '700 68px Rye, Georgia, serif';
    const words = title.split(' ');
    let y = 200;
    for (const word of words) {
      ctx.fillText(word, w / 2, y);
      y += 70;
    }
    stampEmblem(ctx, rank, w / 2, y + 112, 230);
    ctx.fillStyle = '#3a2012';
    ctx.font = '700 31px "Special Elite", "Courier New", monospace';
    const lines = wrapText(ctx, tagline.toUpperCase(), 390);
    let ty = y + 268;
    for (const line of lines) {
      ctx.fillText(line, w / 2, ty);
      ty += 40;
    }
    // little flourishes
    ctx.strokeStyle = 'rgba(60,32,16,0.6)';
    ctx.lineWidth = 3;
    for (const fy of [ty + 6, ty + 18]) {
      ctx.beginPath();
      ctx.moveTo(110 + r() * 10, fy);
      ctx.lineTo(w - 110 - r() * 10, fy);
      ctx.stroke();
    }
  });
  return toTexture(canvas);
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export function makeNeonTexture(text = 'BLUFF TABLE') {
  const canvas = makeCanvas(1024, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 118px Rye, Georgia, serif';
    const draw = (style, blur, lw) => {
      ctx.shadowColor = '#ff6a1f';
      ctx.shadowBlur = blur;
      ctx.lineJoin = 'round';
      ctx.lineWidth = lw;
      ctx.strokeStyle = style;
      ctx.fillStyle = style;
      ctx.strokeText(text, w / 2, h / 2 + 4);
      ctx.fillText(text, w / 2, h / 2 + 4);
    };
    draw('rgba(255,92,20,0.85)', 46, 16);
    draw('rgba(255,120,36,0.95)', 26, 10);
    draw('rgba(255,176,84,0.95)', 12, 6);
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#ffe9c2';
    ctx.strokeText(text, w / 2, h / 2 + 4);
    // brackets
    ctx.shadowColor = '#ff6a1f';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = '#ffb057';
    ctx.lineWidth = 7;
    for (const [x, dir] of [[40, 1], [w - 40, -1]]) {
      ctx.beginPath();
      ctx.moveTo(x + dir * 26, 62);
      ctx.lineTo(x, 62);
      ctx.lineTo(x, 194);
      ctx.lineTo(x + dir * 26, 194);
      ctx.stroke();
    }
  });
  return toTexture(canvas);
}

export function makeChalkboardTexture() {
  const canvas = makeCanvas(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#14201b';
    ctx.fillRect(0, 0, w, h);
    const r = rng(13);
    for (let i = 0; i < 40; i += 1) {
      const x = r() * w; const y = r() * h; const rad = 20 + r() * 80;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(210,220,205,0.05)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    ctx.fillStyle = 'rgba(240,232,208,0.88)';
    ctx.textAlign = 'center';
    ctx.font = '700 44px Rye, Georgia, serif';
    ctx.fillText('TONIGHT', w / 2, 74);
    ctx.font = '700 34px "Special Elite", "Courier New", monospace';
    ctx.fillText('1 BULLET · 5 BLANKS', w / 2, 132);
    ctx.fillText('2–4 SEATS · NO FRIENDS', w / 2, 176);
    ctx.font = '700 26px "Special Elite", "Courier New", monospace';
    ctx.fillStyle = 'rgba(255,180,90,0.85)';
    ctx.fillText('— THE HOUSE ALWAYS COUNTS —', w / 2, 220);
  });
  return toTexture(canvas);
}

// ------------------------------------------------------------------ cards

const cardFrontCache = new Map();
const RANK_META = {
  King: { ink: '#6a3d0d', band: '#b47a22', name: 'KING', sub: '' },
  Queen: { ink: '#6d1f3d', band: '#c06a88', name: 'QUEEN', sub: '' },
  Ace: { ink: '#1f3a6d', band: '#4a78c2', name: 'ACE', sub: '' },
  Joker: { ink: '#4a1670', band: '#8a3fc0', name: 'JOKER', sub: 'COUNTS AS ANY' },
};

export function getCardFrontTexture(rank) {
  if (cardFrontCache.has(rank)) return cardFrontCache.get(rank);
  const meta = RANK_META[rank] || RANK_META.Ace;
  const canvas = makeCanvas(512, 716, (ctx, w, h) => {
    // rounded card edge (alpha outside the rounded rectangle)
    ctx.clearRect(0, 0, w, h);
    const radius = 34;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, radius);
    ctx.clip();
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#f6ead0');
    g.addColorStop(0.5, '#ecdbb7');
    g.addColorStop(1, '#d5bd91');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 1600, ['#6a5432', '#fff6df'], rank.length * 31 + 5, 0.16);
    // corner wear
    for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const cg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 150);
      cg.addColorStop(0, 'rgba(92,66,34,0.42)');
      cg.addColorStop(1, 'rgba(92,66,34,0)');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, w, h);
    }
    // border frame
    ctx.strokeStyle = '#2a1b11';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.roundRect(20, 20, w - 40, h - 40, 22);
    ctx.stroke();
    ctx.strokeStyle = meta.band;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(36, 36, w - 72, h - 72, 14);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(42,27,17,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(48, 48, w - 96, h - 96, 8);
    ctx.stroke();

    // soft halo behind the main emblem
    const halo = ctx.createRadialGradient(w / 2, 330, 10, w / 2, 330, 190);
    halo.addColorStop(0, 'rgba(255,250,230,0.75)');
    halo.addColorStop(0.7, 'rgba(255,245,220,0.2)');
    halo.addColorStop(1, 'rgba(255,245,220,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 120, w, 420);

    stampEmblem(ctx, rank, w / 2, 328, 300);

    // corners: small emblems
    stampEmblem(ctx, rank, 104, 118, 92);
    ctx.save();
    ctx.translate(w - 104, h - 118);
    ctx.rotate(Math.PI);
    stampEmblem(ctx, rank, 0, 0, 92);
    ctx.restore();

    // rank name
    ctx.textAlign = 'center';
    ctx.fillStyle = meta.ink;
    ctx.font = '700 58px Rye, Georgia, serif';
    ctx.fillText(meta.name, w / 2, h - 128);
    if (meta.sub) {
      ctx.font = '700 25px "Special Elite", "Courier New", monospace';
      ctx.fillStyle = meta.ink;
      ctx.fillText(meta.sub, w / 2, h - 86);
    } else {
      // small diamonds as a divider
      ctx.fillStyle = meta.band;
      for (const dx of [-34, 0, 34]) {
        ctx.save();
        ctx.translate(w / 2 + dx, h - 96);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-5, -5, 10, 10);
        ctx.restore();
      }
    }
    // top label
    ctx.font = '700 26px "Special Elite", "Courier New", monospace';
    ctx.fillStyle = 'rgba(42,27,17,0.72)';
    ctx.fillText('BLUFF TABLE', w / 2, 100);

    // edge shade
    ctx.strokeStyle = 'rgba(60,38,16,0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(3, 3, w - 6, h - 6, radius - 2);
    ctx.stroke();
    // highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 16, radius - 5);
    ctx.stroke();
    ctx.restore();
  });
  const tex = toTexture(canvas, { aniso: 16 });
  cardFrontCache.set(rank, tex);
  return tex;
}

export function getCardBackTexture() {
  if (cardFrontCache.has('back')) return cardFrontCache.get('back');
  const canvas = makeCanvas(512, 716, (ctx, w, h) => {
    const radius = 34;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, radius);
    ctx.clip();
    const g = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, 430);
    g.addColorStop(0, '#7a1522');
    g.addColorStop(0.6, '#52101a');
    g.addColorStop(1, '#2c070d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // diamond lattice
    ctx.strokeStyle = 'rgba(226,178,92,0.22)';
    ctx.lineWidth = 2.5;
    for (let i = -h; i < w + h; i += 46) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i - h, h); ctx.stroke();
    }
    // lattice dots
    ctx.fillStyle = 'rgba(226,178,92,0.25)';
    for (let x = -h; x < w + h; x += 46) {
      for (let y = 0; y < h; y += 46) {
        ctx.beginPath(); ctx.arc(x + y, y, 3, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(x - y, y, 3, 0, 7); ctx.fill();
      }
    }
    // border
    ctx.strokeStyle = '#d7a655';
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.roundRect(22, 22, w - 44, h - 44, 24); ctx.stroke();
    ctx.strokeStyle = 'rgba(40,8,12,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(36, 36, w - 72, h - 72, 18); ctx.stroke();
    ctx.strokeStyle = 'rgba(226,178,92,0.6)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(48, 48, w - 96, h - 96, 14); ctx.stroke();

    // centre medallion
    ctx.fillStyle = '#3a0a12';
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 142, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e0b060';
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 142, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(224,176,96,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 122, 0, Math.PI * 2); ctx.stroke();
    stampEmblem(ctx, 'Ace', w / 2, h / 2 + 4, 170);

    // corner pips
    for (const [x, y] of [[82, 88], [w - 82, h - 88]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#d7a655';
      ctx.fillRect(-10, -10, 20, 20);
      ctx.restore();
    }
    // worn edges
    vignette(ctx, w, h, 0.55, '10,0,3');
    speckle(ctx, w, h, 1300, ['#000', '#ffd58a'], 77, 0.16);
    ctx.restore();
  });
  const tex = toTexture(canvas, { aniso: 16 });
  cardFrontCache.set('back', tex);
  return tex;
}

// ------------------------------------------------------------------ fx

export function makeSmokeTexture() {
  return toTexture(makeCanvas(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }), { srgb: false });
}

export function makeLightConeTexture() {
  return toTexture(makeCanvas(64, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,205,130,0.55)');
    g.addColorStop(0.55, 'rgba(255,190,110,0.14)');
    g.addColorStop(1, 'rgba(255,180,100,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const side = ctx.createLinearGradient(0, 0, w, 0);
    side.addColorStop(0, 'rgba(0,0,0,1)');
    side.addColorStop(0.25, 'rgba(0,0,0,0)');
    side.addColorStop(0.75, 'rgba(0,0,0,0)');
    side.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = side;
    ctx.fillRect(0, 0, w, h);
  }), { srgb: false });
}
