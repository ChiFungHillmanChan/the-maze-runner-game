import {
  AIR_TIME, BLOCKS, CONES, HOPS, MARGIN, NEEDS, PIECES, SECTOR_TIME, finished, power, type GreyGame,
} from '../../story/greyGames';

// Original 240 × 112 sprites. One small canvas, repainted on input alone for the three untimed games.
type Paint = (x: number, y: number, w: number, h: number, colour: string) => void;
const ink = '#221e38', white = '#fff8e7', gold = '#ffe251', pink = '#fb5385', mint = '#56f9cf';

export function drawGreyGame(ctx: CanvasRenderingContext2D, game: GreyGame, missed: boolean): void {
  const rect: Paint = (x, y, w, h, colour) => {
    ctx.fillStyle = colour;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  switch (game.id) {
    case 'jump': jump(rect, game); break;
    case 'rally': rally(rect, game); break;
    case 'pal': pal(rect, game); break;
    case 'signal': signal(rect, game); break;
    case 'untitled': untitled(rect, game); break;
  }
  if (missed || finished(game)) {
    const tint = missed ? '#f45652' : mint;
    rect(0, 0, 240, 2, tint);
    rect(0, 110, 240, 2, tint);
    rect(0, 0, 2, 112, tint);
    rect(238, 0, 2, 112, tint);
  }
}

function jump(r: Paint, g: Extract<GreyGame, { id: 'jump' }>): void {
  r(0, 0, 240, 112, '#70d3fd');
  r(0, 56, 240, 56, '#a9e8fc');
  for (const [x, y] of [[-5, 19], [140, 29], [216, 15], [38, 46]]) {
    r(x, y, 36, 5, white);
    r(x + 6, y - 5, 23, 5, white);
    r(x + 11, y - 9, 13, 4, white);
  }
  for (let i = 0; i < 12; i++) {
    const top = 72 + Math.sin(i * 2) * 8;
    r(i * 20, top, 20, 40, '#57bbac');
    r(i * 20 + 4, top - 5, 12, 5, '#57bbac');
  }
  const xs = [17, 58, 115, 161, 220], ys = [81, 68, 74, 59, 51];
  xs.forEach((x, i) => {
    const y = ys[i];
    r(x - 14, y, 28, 14, '#894446');
    r(x - 13, y + 5, 26, 7, '#e47f4d');
    r(x - 4, y + 6, 2, 5, '#a9503b');
    r(x - 14, y, 28, 5, '#61ae39');
    r(x - 14, y, 28, 2, '#cfff54');
    if (i > 0 && i < 4 && i > g.ledge) {
      r(x - 3, y - 14, 6, 9, '#ee9430');
      r(x - 2, y - 13, 4, 7, gold);
      r(x - 1, y - 12, 1, 4, white);
    }
  });
  r(230, 22, 2, 29, ink);
  r(214, 23, 16, 9, finished(g) ? mint : '#ef394e');
  r(229, 19, 4, 4, gold);
  const u = g.air > 0 ? 1 - g.air / AIR_TIME : 0;
  const diff = power(g.charge) - HOPS[g.ledge];
  const miss = Math.abs(diff) > MARGIN;
  const i = g.ledge, j = Math.min(i + 1, 4);
  const x = xs[i] + (xs[j] - xs[i] + (miss ? Math.sign(diff) * 20 : 0)) * u;
  const y = ys[i] + (ys[j] - ys[i]) * u - 24 * Math.sin(u * Math.PI) + (miss ? 55 * u ** 6 : 0);
  r(x - 7, y - 11, 15, 10, '#b36a5d');
  r(x - 9, y - 9, 19, 6, white);
  r(x - 7, y - 12, 15, 10, white);
  r(x - 5, y - 14, 10, 3, white);
  r(x - 2, y - 16, 4, 3, white);
  for (const a of [-1, 1]) {
    r(x + a * 4, y - 8, 2, 3, ink);
    r(x + a * 6, y - 5, 2, 1, pink);
    r(x + a * 4 - 1, y - 2, 4, 2, '#f78a74');
  }
  if (finished(g)) return;
  r(32, 93, 176, 15, ink);
  r(36, 97, 168, 7, '#736584');
  r(36 + 168 * (HOPS[i] - MARGIN), 97, 336 * MARGIN, 7, gold);
  r(35 + 168 * power(g.charge), 94, 3, 13, white);
}

function rally(r: Paint, g: Extract<GreyGame, { id: 'rally' }>): void {
  r(0, 0, 240, 112, '#201848');
  r(0, 18, 240, 21, '#7e4db3');
  r(104, 9, 32, 28, '#ff8473');
  r(109, 5, 22, 4, '#ffb870');
  for (let i = 0; i < 35; i++) {
    const h = 7 + (i * 13 % 23);
    if (i >= 14 && i <= 19) continue;
    r(i * 7, 38 - h, 7, h, '#151533');
    for (let y = 41 - h; y < 35; y += 5) r(i * 7 + 2, y, 3, 2, i % 3 ? '#5099ee' : pink);
  }
  r(0, 38, 240, 75, '#251945');
  const t = g.time / SECTOR_TIME, lap = (g.passed + t) / CONES.length;
  for (let y = 0; y < 74; y++) {
    const half = 16 + y * 1.42;
    r(120 - half, 38 + y, half * 2, 1, '#45446d');
    for (const a of [-1, 1]) {
      r(118 + a * half, 38 + y, 4, 1, pink);
      if ((y - t * 60 + 60) % 15 < 8) r(119 + a * half / 3, 38 + y, 2, 1, '#bfb6ef');
    }
  }
  // A map of the track without a finish line.
  r(5, 4, 47, 25, ink);
  for (let i = 0; i < 100; i++) {
    const a = i / 100 * 2 * Math.PI;
    r(27 + 18 * Math.sin(a), 15 - 8 * Math.cos(a), 2, 2, i / 100 < lap ? mint : '#8570b3');
  }
  r(26 + 18 * Math.sin(lap * Math.PI * 2), 14 - 8 * Math.cos(lap * Math.PI * 2), 4, 4, gold);
  if (!finished(g)) {
    const cx = 120 + CONES[g.passed] * (13 + 46 * t), cy = 48 + 44 * t, k = 1 + 1.6 * t;
    r(cx - 5 * k, cy - k, 10 * k, k + 1, ink);
    for (let i = 0; i < 4; i++) r(cx - k * (i + 1), cy - (9 - i * 2) * k, (i + 1) * 2 * k, 2 * k + 1, i === 1 ? white : '#ff7434');
  }
  const x = 120 + 60 * g.lane;
  r(x - 18, 96, 36, 8, ink);
  r(x - 15, 84, 30, 14, '#10b1be');
  r(x - 11, 77, 22, 12, mint);
  r(x - 9, 79, 18, 7, ink);
  r(x - 16, 88, 32, 3, mint);
  for (const a of [-1, 1]) {
    r(x + 12 * a - 3, 92, 6, 4, pink);
    r(x + 10 * a - 1, 102, 3, 7, '#50b0f4');
  }
  r(x - 4, 95, 8, 3, white);
}

function heart(r: Paint, x: number, y: number, colour: string): void {
  r(x - 6, y, 5, 3, colour);
  r(x + 1, y, 5, 3, colour);
  for (let i = 0; i < 4; i++) r(x - 7 + i * 2, y + 3 + i * 2, 14 - i * 4, 2, colour);
}

function pal(r: Paint, g: Extract<GreyGame, { id: 'pal' }>): void {
  r(0, 0, 240, 112, '#ffdfc7');
  for (let i = 0; i < 240; i += 18) r(i, 0, 8, 78, '#ffd3c0');
  r(0, 74, 240, 38, '#f5a87c');
  r(0, 74, 240, 5, white);
  r(20, 16, 46, 42, white);
  r(24, 20, 38, 34, '#7acfee');
  r(29, 25, 9, 9, gold);
  r(42, 19, 3, 36, white);
  r(23, 36, 41, 3, white);
  r(55, 83, 130, 18, '#dd6682');
  r(62, 80, 116, 18, '#fc86a0');
  for (let i = 0; i < NEEDS.length; i++) heart(r, 84 + i * 20, 10, i < g.hearts ? pink : white);
  for (const a of [-1, 1]) {
    r(116 + a * 15, 38, 10, 17, '#9a6bc1');
    r(119 + a * 15, 41, 4, 11, '#ffadc8');
    r(114 + a * 12, 77, 11, 12, '#9351ab');
  }
  r(94, 55, 52, 22, '#9662be');
  r(99, 49, 42, 34, '#c394ec');
  r(96, 56, 48, 19, '#d7a8f6');
  r(108, 69, 24, 13, white);
  for (const a of [-1, 1]) {
    r(118 + a * 11, 60, 5, finished(g) ? 2 : 7, ink);
    if (!finished(g)) r(119 + a * 11, 60, 2, 2, white);
    r(117 + a * 17, 68, 6, 3, pink);
  }
  r(118, 67, 4, 3, ink);
  r(119, 70, 2, 3, ink);
  if (g.hearts > 0) r(68, 83, 15, 4, '#a85429');
  r(64, 86, 23, 7, gold);
  r(67, 92, 17, 2, '#bb6368');
  r(157, 54, 6, 6, white);
  r(164, 46, 8, 8, white);
  r(171, 12, 46, 36, white);
  r(167, 17, 54, 26, white);
  switch (NEEDS[g.hearts]) {
    case 0:
      r(184, 23, 20, 10, '#995043');
      r(181, 30, 26, 8, '#ed9c23');
      break;
    case 1:
      r(184, 23, 20, 16, '#ee637a');
      r(188, 20, 12, 22, '#ee637a');
      r(184, 28, 20, 5, gold);
      break;
    default: heart(r, 194, 25, pink);
  }
}

function signal(r: Paint, g: Extract<GreyGame, { id: 'signal' }>): void {
  r(0, 0, 240, 112, '#172e36');
  r(7, 6, 226, 100, '#4d6962');
  r(12, 10, 216, 92, '#223c41');
  const live = finished(g);
  const colour = live ? mint : '#c5ff87';
  r(24, 17, 192, 28, '#102529');
  for (let i = 0; i < 190; i++) {
    const v = live ? 9 * Math.sin(i / 4) * Math.cos(i / 13) : (i * 43 % 11) * .4 - 2;
    r(i + 25, 30 + v, 1, live ? 3 : 2, colour);
  }
  r(21, 73, 198, 4, colour);
  g.wires.forEach((turns, i) => {
    const x = 60 + i * 60;
    r(x - 22, 53, 44, 44, turns ? '#829285' : mint);
    r(x - 20, 55, 40, 40, '#182f37');
    const dx = [1, 0, -1, 0][turns], dy = [0, 1, 0, -1][turns];
    // The arrow must point from the source on the left to the speaker on the right.
    for (let n = -20; n < 20; n++) {
      const half = n >= 0 && n < 9 ? 9 - n : 2;
      r(x + dx * n - Math.abs(dy) * half, 75 + dy * n - Math.abs(dx) * half,
        1 + Math.abs(dy) * half * 2, 1 + Math.abs(dx) * half * 2, turns ? '#ff994d' : colour);
    }
  });
  r(17, 68, 9, 14, gold);
  r(214, 70, 5, 10, colour);
  r(219, 66, 4, 18, colour);
  if (live) r(225, 70, 2, 10, mint);
}

function untitled(r: Paint, g: Extract<GreyGame, { id: 'untitled' }>): void {
  const colours = ['#ff55bd', '#66f4ff', gold];
  r(0, 0, 240, 112, '#171823');
  for (let y = 0; y < 14; y++) for (let x = 0; x < 30; x++) {
    if ((x + y) % 2) r(x * 8, y * 8, 8, 8, '#882667');
  }
  BLOCKS.forEach((row, y) => [...row].forEach((cell, x) => {
    const px = 8 + x * 20, py = 6 + y * 20;
    r(px, py, 19, 19, '#313541');
    if (cell === '#') {
      r(px, py, 19, 16, '#aaa9ac');
      r(px, py, 19, 3, '#efedec');
      r(px + 2, py + 3, 3, 13, '#c3c4ca');
    }
  }));
  r(154, 6, 78, 99, ink);
  PIECES.forEach(([x, y], i) => {
    const found = g.pieces & (1 << i);
    if (!found) {
      r(14 + x * 20, 11 + y * 20, 7, 10, colours[i]);
      r(12 + x * 20, 14 + y * 20, 11, 4, colours[i]);
      r(15 + x * 20, 12 + y * 20, 2, 2, white);
    }
    r(164 + i * 21, 87, 16, 7, found ? colours[i] : '#5e6170');
  });
  // A little capsule, and its portrait getting a body, a face and a crown in the editor preview.
  for (const [x, y, k] of [[18 + g.x * 20, 16 + g.y * 20, 1], [193, 50, 4]]) {
    const suit = g.pieces & 1 ? colours[0] : '#b9bbcc';
    r(x - 4 * k, y - 7 * k, 8 * k, 14 * k, suit);
    r(x - 6 * k, y - 5 * k, 12 * k, 10 * k, suit);
    if (g.pieces & 2) {
      r(x - 5 * k, y - 4 * k, 10 * k, 5 * k, ink);
      for (const a of [-1, 1]) r(x + a * 2 * k, y - 3 * k, k, 3 * k, colours[1]);
    }
    if (g.pieces & 4) {
      r(x - 4 * k, y - 7 * k, 8 * k, 2 * k, gold);
      for (const a of [-1, 0, 1]) r(x + a * 3 * k - k, y - 9 * k, 2 * k, 2 * k, gold);
    }
  }
}
