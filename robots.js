{
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Fits a canvas to its box on sharp screens; returns pixels per world unit
  const fit = (c, world) => {
    const k = Math.min(devicePixelRatio || 1, 2), w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return c.width / world;
  };
  // Runs step(seconds) and draw() only while the canvas is on screen
  const loop = (c, step, draw) => {
    let seen = false, last = 0;
    const tick = (t) => {
      if (!seen) return;
      step(Math.min(0.05, (t - last) / 1000 || 0)); last = t; draw();
      requestAnimationFrame(tick);
    };
    const eye = new IntersectionObserver(([e]) => { const was = seen; seen = e.isIntersecting; if (seen && !was) { last = performance.now(); requestAnimationFrame(tick); } });
    if (calm) { draw(); addEventListener('resize', draw); } else eye.observe(c);
  };

  /* ---------- Mapping robot: laser scan, map building, exploring ---------- */
  {
    const W = 160, H = 140, B = 4, BW = W / B, BH = H / B, RANGE = 62, RAYS = 300;
    const real = new Uint8Array(W * H), known = new Uint8Array(W * H); // known: 0 unseen, 1 free, 2 wall
    const box = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) real[j * W + i] = 1; };
    box(3, 3, 154, 2); box(3, 135, 154, 2); box(3, 3, 2, 134); box(155, 3, 2, 134);
    box(102, 3, 2, 54); box(102, 77, 2, 60);            // wall with a door
    box(122, 68, 35, 2);                                // office wall
    for (const y of [26, 56, 86, 112]) { box(22, y, 58, 7); for (let i = 0; i < 6; i++) box(25 + i * 10, y + 9, 4, 3); }
    box(122, 24, 16, 16); box(144, 10, 9, 20); box(120, 96, 6, 22); box(138, 96, 6, 22); box(108, 128, 22, 6);

    const c = $('map'), g = c.getContext('2d'), sheet = document.createElement('canvas'), sg = sheet.getContext('2d');
    sheet.width = W; sheet.height = H;
    const px = sg.createImageData(W, H);
    const COL = [[0, 0, 0, 0], [56, 67, 74, 255], [236, 238, 239, 255]];
    let bot, path, goal, tried, hits = [], sweep = 0, think = 0, rest = 0, picked = false, seenCells = 0;

    const reset = () => { known.fill(0); bot = { x: 12, y: 126, a: -1.2 }; path = []; goal = null; tried = new Set(); rest = 0; picked = false; seenCells = 0; };
    const mark = (i, v) => { if (known[i] < v) { if (!known[i]) seenCells++; known[i] = v; } };
    const scan = () => {
      hits = [];
      for (let r = 0; r < RAYS; r++) {
        const a = r / RAYS * Math.PI * 2, dx = Math.cos(a) * 0.5, dy = Math.sin(a) * 0.5;
        let x = bot.x, y = bot.y, wall = false;
        for (let n = 0; n < RANGE * 2; n++) {
          x += dx; y += dy;
          const i = (y | 0) * W + (x | 0);
          if (real[i]) { mark(i, 2); wall = true; break; }
          mark(i, 1);
        }
        hits.push([x, y, wall]);
      }
    };
    // Route on a coarser grid, keeping clear of walls that have been seen
    const blocked = new Uint8Array(BW * BH), fresh = new Uint8Array(BW * BH);
    const survey = () => {
      for (let j = 0; j < BH; j++) for (let i = 0; i < BW; i++) {
        let wall = 0, seen = 0;
        for (let y = j * B - 3; y < j * B + B + 3; y++) for (let x = i * B - 3; x < i * B + B + 3; x++) {
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const v = known[y * W + x];
          if (v === 2) wall = 1;
          if (v && x >= i * B && x < i * B + B && y >= j * B && y < j * B + B) seen++;
        }
        blocked[j * BW + i] = wall; fresh[j * BW + i] = seen ? 0 : 1;
      }
    };
    const block = (x, y) => (y / B | 0) * BW + (x / B | 0);
    const route = (stop, near) => { // breadth-first search
      const start = block(bot.x, bot.y), from = new Int32Array(BW * BH).fill(-1), q = [start];
      from[start] = start; let end = -1, best = 1e9;
      for (let n = 0; n < q.length; n++) {
        const k = q[n], x = k % BW, y = k / BW | 0;
        if (stop(k, x, y)) { end = k; break; }
        if (near) { const d = Math.hypot(x - near[0], y - near[1]); if (d < best) { best = d; end = k; } }
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          const i = x + dx, j = y + dy, m = j * BW + i;
          if (i < 1 || j < 1 || i >= BW - 1 || j >= BH - 1 || from[m] >= 0 || blocked[m]) continue;
          if (dx && dy && (blocked[y * BW + i] || blocked[j * BW + x])) continue;
          from[m] = k; q.push(m);
        }
      }
      if (end < 0) return null;
      const out = []; for (let k = end; k !== start; k = from[k]) out.unshift([(k % BW + 0.5) * B, ((k / BW | 0) + 0.5) * B]);
      return { end, out };
    };
    const plan = () => {
      survey();
      let r;
      if (picked && goal) r = route((k, x, y) => x === goal[0] && y === goal[1], goal);
      else {
        r = route((k, x, y) => !fresh[k] && !tried.has(k) && (fresh[k + 1] || fresh[k - 1] || fresh[k + BW] || fresh[k - BW]));
        if (r && !r.out.length) { tried.add(r.end); return plan(); }
      }
      if (!r) { path = []; if (!rest) rest = 7; return; }
      path = r.out; goal = picked ? goal : [r.end % BW, r.end / BW | 0];
      if (picked && !path.length) { picked = false; goal = null; }
    };
    const step = (dt) => {
      sweep += dt * 7;
      if (rest) { rest -= dt; if (rest <= 0) { reset(); scan(); plan(); } return; }
      if ((think -= dt) <= 0) { scan(); plan(); think = 0.3; }
      let go = 19 * dt;
      while (path.length && Math.hypot(path[0][0] - bot.x, path[0][1] - bot.y) < 1.6) {
        path.shift(); if (!path.length) { if (picked) { picked = false; } else if (goal) tried.add(goal[1] * BW + goal[0]); think = 0; }
      }
      if (!path.length) return;
      const [tx, ty] = path[0], want = Math.atan2(ty - bot.y, tx - bot.x);
      const d = Math.atan2(Math.sin(want - bot.a), Math.cos(want - bot.a));
      bot.a += Math.max(-5 * dt, Math.min(5 * dt, d));
      if (Math.abs(d) > 0.9) go *= 0.15;
      bot.x += Math.cos(want) * go; bot.y += Math.sin(want) * go;
    };
    const total = (() => { reset(); // everything the laser could ever see
      const q = [126 * W + 12], s = new Uint8Array(W * H); s[q[0]] = 1; let n = 0;
      while (q.length) { const k = q.pop(); n++; if (real[k]) continue; for (const m of [k + 1, k - 1, k + W, k - W]) if (!s[m]) { s[m] = 1; q.push(m); } }
      return n; })();
    let said = '';
    const draw = () => {
      const k = fit(c, W);
      for (let i = 0; i < W * H; i++) { const v = COL[known[i]]; px.data.set(v, i * 4); }
      sg.putImageData(px, 0, 0);
      g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H);
      g.imageSmoothingEnabled = false; g.drawImage(sheet, 0, 0);
      g.fillStyle = 'rgba(61,220,132,.17)'; g.beginPath(); hits.forEach(([x, y], n) => n ? g.lineTo(x, y) : g.moveTo(x, y)); g.fill();
      g.strokeStyle = '#a6f0c8'; g.lineWidth = 0.6;
      const h = hits[Math.floor((sweep / 6.2832 % 1) * RAYS)]; if (h) { g.beginPath(); g.moveTo(bot.x, bot.y); g.lineTo(h[0], h[1]); g.stroke(); }
      g.fillStyle = '#3ddc84'; for (const [x, y, w] of hits) if (w) g.fillRect(x - 0.65, y - 0.65, 1.3, 1.3);
      if (path.length) {
        g.strokeStyle = '#f5a623'; g.lineWidth = 1; g.lineJoin = 'round'; g.setLineDash([2.4, 1.6]);
        g.beginPath(); g.moveTo(bot.x, bot.y); path.forEach((p) => g.lineTo(p[0], p[1])); g.stroke(); g.setLineDash([]);
        const e = path[path.length - 1]; g.beginPath(); g.arc(e[0], e[1], 2.1, 0, 7); g.stroke();
      }
      g.save(); g.translate(bot.x, bot.y); g.rotate(bot.a);
      g.fillStyle = '#fff'; for (const [x, y] of [[-3.4, -4], [1, -4], [-3.4, 2.6], [1, 2.6]]) g.fillRect(x, y, 2.6, 1.4);
      g.fillStyle = '#f5a623'; g.beginPath(); g.moveTo(-4, -3); g.lineTo(3, -3); g.lineTo(5, 0); g.lineTo(3, 3); g.lineTo(-4, 3); g.fill();
      g.fillStyle = '#1d2327'; g.beginPath(); g.arc(-0.4, 0, 1.7, 0, 7); g.fill(); g.restore();
      const t = rest ? 'Map finished' : picked ? 'On my way' : `${Math.min(99, Math.round(seenCells / total * 100))}% mapped`;
      if (t !== said) $('done').textContent = said = t;
    };
    c.addEventListener('click', (e) => {
      const r = c.getBoundingClientRect();
      goal = [Math.floor((e.clientX - r.left) / r.width * BW), Math.floor((e.clientY - r.top) / r.height * BH)];
      picked = true; rest = 0; scan(); plan(); think = 0.3;
      if (calm) { for (let i = 0; i < 900 && picked; i++) step(0.04); draw(); }
    });
    reset(); scan(); plan();
    for (let i = 0; i < 190; i++) step(0.04); // open with the job already under way
    loop(c, step, draw);
  }

  /* ---------- Line follower: five sensors and PID steering ---------- */
  {
    const W = 900, H = 520, c = $('line'), g = c.getContext('2d'), lamps = [...document.querySelectorAll('.ir i')];
    const P = [[130, 330], [150, 130], [330, 90], [430, 220], [560, 270], [640, 110], [790, 120], [800, 330], [660, 430], [480, 390], [330, 440], [200, 440]];
    const track = []; // smooth closed curve through the points
    P.forEach((_, i) => { const [a, b, d, e] = [-1, 0, 1, 2].map((o) => P[(i + o + P.length) % P.length]);
      for (let t = 0; t < 1; t += 0.03) track.push([0, 1].map((k) => 0.5 * (2 * b[k] + (d[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * d[k] - e[k]) * t * t + (3 * b[k] - a[k] - 3 * d[k] + e[k]) * t * t * t))); });
    const line = new Path2D(); track.forEach(([x, y], i) => i ? line.lineTo(x, y) : line.moveTo(x, y)); line.closePath();
    let b, err = 0, trail = [], on = [], gain = 5, lost = 0;
    const home = () => { b = { x: track[0][0], y: track[0][1], a: Math.atan2(track[1][1] - track[0][1], track[1][0] - track[0][0]) }; err = 0; lost = 0; trail = []; };
    const sees = (x, y) => { for (const [u, v] of track) if ((u - x) ** 2 + (v - y) ** 2 < 132) return true; return false; };
    const small = (dt) => {
      const cs = Math.cos(b.a), sn = Math.sin(b.a); let sum = 0, n = 0;
      on = [-2, -1, 0, 1, 2].map((o) => { const hit = sees(b.x + cs * 40 - sn * o * 13, b.y + sn * 40 + cs * o * 13); if (hit) { sum += o; n++; } return hit; });
      const e = n ? sum / n : Math.sign(err) * 2.6; lost = n ? 0 : lost + dt;
      const wild = gain > 8 ? gain - 6 : 1, turn = gain * wild * 0.62 * e + (wild > 1 ? 0 : 0.006 * gain * (e - err) / dt); err = e;
      b.a += Math.max(-9, Math.min(9, turn)) * dt; b.x += Math.cos(b.a) * 150 * dt; b.y += Math.sin(b.a) * 150 * dt;
      if (lost > 2.2 || b.x < 0 || b.y < 0 || b.x > W || b.y > H) home();
    };
    const step = (dt) => { const n = Math.max(1, Math.ceil(dt / 0.008)); for (let i = 0; i < n; i++) if (dt) small(dt / n); trail.push([b.x, b.y]); if (trail.length > 150) trail.shift(); };
    const draw = () => {
      const k = fit(c, W); g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#1d2327'; g.lineWidth = 19; g.stroke(line);
      g.strokeStyle = '#f5a623'; g.lineWidth = 5; g.beginPath(); trail.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
      g.save(); g.translate(b.x, b.y); g.rotate(b.a);
      g.fillStyle = '#1d2327'; g.fillRect(-22, -36, 34, 13); g.fillRect(-22, 23, 34, 13);
      g.fillStyle = '#0f7a48'; g.beginPath(); g.moveTo(-34, -24); g.lineTo(22, -24); g.lineTo(32, -12); g.lineTo(32, 12); g.lineTo(22, 24); g.lineTo(-34, 24); g.fill();
      g.fillStyle = '#343c42'; g.fillRect(-24, -14, 34, 28); g.fillStyle = '#dfe4e6'; g.fillRect(-18, -8, 12, 16); g.fillRect(-1, -9, 6, 18);
      g.fillStyle = '#465157'; g.fillRect(33, -33, 14, 66);
      on.forEach((v, i) => { g.fillStyle = v ? '#f5a623' : '#fff'; g.beginPath(); g.arc(40, (i - 2) * 13, 4.6, 0, 7); g.fill(); });
      g.restore(); lamps.forEach((l, i) => l.classList.toggle('on', !!on[i]));
    };
    const tune = () => { gain = +$('gain').value; $('feel').textContent = gain < 3 ? 'Too weak, it loses the line' : gain > 8 ? 'Too strong, it shakes' : 'Smooth'; };
    $('gain').addEventListener('input', tune); tune();
    home(); for (let i = 0; i < 60; i++) step(0.03);
    loop(c, step, draw);
  }
}
