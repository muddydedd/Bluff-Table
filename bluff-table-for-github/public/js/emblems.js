// Card rank emblems drawn procedurally so the game needs no external art.
// Ranks follow the Liar deck: King, Queen, Ace and Joker (Wild).

export const RANKS = ['King', 'Queen', 'Ace', 'Joker'];
export const TARGET_RANKS = ['King', 'Queen', 'Ace'];

const PALETTES = {
  King: ['#ffe9a8', '#f1b341', '#8f5714', '#fff7d6'],
  Queen: ['#ffe1ea', '#e888a6', '#8a2c4e', '#fff3f7'],
  Ace: ['#e8f2ff', '#86b0ee', '#2a4a8c', '#ffffff'],
  Joker: ['#f4d9ff', '#c07cf0', '#5a1f8c', '#ffe6b8'],
};

function star(ctx, cx, cy, outer, inner, points = 5, rotation = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Draw a rank emblem onto a 2D canvas. The emblem is designed in a 100×100 box.
 * @param {HTMLCanvasElement} canvas
 * @param {'King'|'Queen'|'Ace'|'Joker'} rank
 * @param {number} size pixel size (square)
 */
export function drawEmblem(canvas, rank, size = 128) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext('2d');
  const [light, mid, dark, shine] = PALETTES[rank] || PALETTES.Ace;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(size / 100, size / 100);

  const grad = (x0, y0, x1, y1) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, light);
    g.addColorStop(0.52, mid);
    g.addColorStop(1, dark);
    return g;
  };

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2.5;

  if (rank === 'King') {
    // The classic crown.
    ctx.beginPath();
    ctx.moveTo(-36, 22);
    ctx.lineTo(-40, -12);
    ctx.lineTo(-20, 4);
    ctx.lineTo(-21, -8);
    ctx.lineTo(0, -34);
    ctx.lineTo(21, -8);
    ctx.lineTo(20, 4);
    ctx.lineTo(40, -12);
    ctx.lineTo(36, 22);
    ctx.closePath();
    ctx.fillStyle = grad(-30, -34, 28, 30);
    ctx.fill();
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = '#3c2208';
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    // band
    ctx.beginPath();
    ctx.roundRect(-37, 14, 74, 15, 5);
    ctx.fillStyle = grad(-30, 14, 30, 30);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3c2208';
    ctx.stroke();
    // jewels
    const jewels = [[-39, -13, '#e2495b'], [-22, -9, '#7fd6ff'], [0, -35, '#fff2b0'], [22, -9, '#7fd6ff'], [39, -13, '#e2495b']];
    for (const [x, y, c] of jewels) {
      ctx.beginPath();
      ctx.arc(x, y, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#3c2208';
      ctx.stroke();
    }
    const gems = [[-22, 21.5, '#b4233a'], [0, 21.5, '#2f7fd8'], [22, 21.5, '#b4233a']];
    for (const [x, y, c] of gems) {
      ctx.beginPath();
      ctx.ellipse(x, y, 6.5, 5, 0, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(40,20,5,0.8)';
      ctx.stroke();
    }
    // highlights
    ctx.beginPath();
    ctx.moveTo(-14, -12);
    ctx.lineTo(-2, -24);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.stroke();
  } else if (rank === 'Queen') {
    // A jewelled tiara: low curved band, three peaks, pearls on top.
    ctx.beginPath();
    ctx.moveTo(-38, 24);
    ctx.quadraticCurveTo(-42, 4, -34, -6);
    ctx.quadraticCurveTo(-24, 2, -16, -22);
    ctx.quadraticCurveTo(-8, -4, 0, -10);
    ctx.quadraticCurveTo(8, -4, 16, -22);
    ctx.quadraticCurveTo(24, 2, 34, -6);
    ctx.quadraticCurveTo(42, 4, 38, 24);
    ctx.quadraticCurveTo(0, 32, -38, 24);
    ctx.closePath();
    ctx.fillStyle = grad(-34, -24, 28, 30);
    ctx.fill();
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = '#4a1830';
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    // band
    ctx.beginPath();
    ctx.moveTo(-38, 16);
    ctx.quadraticCurveTo(0, 25, 38, 16);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(74,24,48,0.85)';
    ctx.stroke();
    // heart ruby at the centre
    ctx.beginPath();
    ctx.moveTo(0, 19);
    ctx.bezierCurveTo(-9, 10, -10, 3, -4, 3);
    ctx.bezierCurveTo(-1, 3, 0, 6, 0, 7);
    ctx.bezierCurveTo(0, 6, 1, 3, 4, 3);
    ctx.bezierCurveTo(10, 3, 9, 10, 0, 19);
    ctx.closePath();
    ctx.fillStyle = '#d81f4a';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#4a0d20';
    ctx.stroke();
    // pearls
    for (const [x, y, r] of [[-34, -9, 5.4], [0, -13, 6], [34, -9, 5.4], [-16, -25, 4], [16, -25, 4]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,250,235,0.95)';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#6a3a1a';
      ctx.stroke();
    }
    // sparkles
    for (const [x, y, r] of [[-40, 8, 4.5], [41, 6, 4], [38, -30, 3.5]]) {
      star(ctx, x, y, r, r * 0.34, 4, 0);
      ctx.fillStyle = shine;
      ctx.fill();
    }
  } else if (rank === 'Ace') {
    // A bold spade.
    ctx.beginPath();
    ctx.moveTo(0, -43);
    ctx.bezierCurveTo(8, -26, 39, -10, 39, 10);
    ctx.bezierCurveTo(39, 26, 21, 33, 10, 22);
    ctx.bezierCurveTo(8, 20, 4, 22, 5, 28);
    ctx.bezierCurveTo(6, 34, 10, 38, 19, 40);
    ctx.lineTo(-19, 40);
    ctx.bezierCurveTo(-10, 38, -6, 34, -5, 28);
    ctx.bezierCurveTo(-4, 22, -8, 20, -10, 22);
    ctx.bezierCurveTo(-21, 33, -39, 26, -39, 10);
    ctx.bezierCurveTo(-39, -10, -8, -26, 0, -43);
    ctx.closePath();
    ctx.fillStyle = grad(-24, -40, 22, 38);
    ctx.fill();
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = '#13244a';
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    // inner highlight
    ctx.beginPath();
    ctx.moveTo(-4, -28);
    ctx.bezierCurveTo(-12, -14, -28, -2, -28, 10);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.stroke();
    // shine
    for (const [x, y, r] of [[-35, -26, 5.5], [36, 28, 4.5], [35, -24, 3.2]]) {
      star(ctx, x, y, r, r * 0.34, 4, 0);
      ctx.fillStyle = shine;
      ctx.fill();
    }
  } else {
    // Joker — a three-pronged jester cap with bells.
    // side prongs
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 34, 16);
      ctx.bezierCurveTo(side * 54, -6, side * 52, -28, side * 36, -40);
      ctx.bezierCurveTo(side * 30, -22, side * 18, -2, side * 8, 14);
      ctx.closePath();
      ctx.fillStyle = grad(-30, -34, 28, 24);
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#2c0c48';
      ctx.stroke();
      // tiny stars on the prongs
      star(ctx, side * 38, -20, 5, 1.8, 4, 0);
      ctx.fillStyle = '#ffe6b8';
      ctx.fill();
    }
    // centre prong
    ctx.beginPath();
    ctx.moveTo(-15, 16);
    ctx.quadraticCurveTo(-7, -14, 0, -46);
    ctx.quadraticCurveTo(7, -14, 15, 16);
    ctx.closePath();
    ctx.fillStyle = grad(-14, -44, 14, 16);
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#2c0c48';
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    // bells
    for (const [x, y] of [[-36, -42], [0, -49], [36, -42]]) {
      ctx.beginPath();
      ctx.arc(x, y, 6.6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd76a';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#4a2a08';
      ctx.stroke();
    }
    // band
    ctx.beginPath();
    ctx.roundRect(-37, 10, 74, 19, 8);
    ctx.fillStyle = grad(-30, 10, 30, 29);
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#2c0c48';
    ctx.stroke();
    for (const x of [-20, 0, 20]) {
      ctx.beginPath();
      ctx.arc(x, 19.5, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = x === 0 ? '#ffe9a8' : '#ff7aa8';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(40,15,60,0.85)';
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Stamp a crisp emblem onto another 2D canvas (used for card faces). */
export function stampEmblem(ctx, rank, cx, cy, size) {
  const tmp = document.createElement('canvas');
  drawEmblem(tmp, rank, Math.max(96, Math.round(size * 2)));
  ctx.drawImage(tmp, cx - size / 2, cy - size / 2, size, size);
}
