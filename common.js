/* Общий мини-движок для концептов (three.js r149, глобальный THREE).
   Тут: сцена, ввод, человечки из коробок, бой, отрубание конечностей,
   увечья игрока + протезы, лес с LOD (вдали картинки, рядом 3D), коллизии, сохранения. */
(function () {
const G = (window.G = {});
const V3 = THREE.Vector3;
G.V3 = V3;
G.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
G.rand = (a, b) => a + Math.random() * (b - a);
G.pick = arr => arr[Math.floor(Math.random() * arr.length)];
let seed = 1337;
G.srnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
G.dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const mats = {};
G.mat = c => mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: c }));
const geoCache = {};
G.box = (w, h, d, c) => {
  const k = w + '_' + h + '_' + d;
  const geo = geoCache[k] || (geoCache[k] = new THREE.BoxGeometry(w, h, d));
  return new THREE.Mesh(geo, typeof c === 'number' ? G.mat(c) : c);
};

const css = `
#g-msgs{position:fixed;left:50%;top:60px;transform:translateX(-50%);text-align:center;font:bold 18px sans-serif;text-shadow:0 0 4px #000,0 0 2px #000;pointer-events:none;z-index:8}
#g-flash{position:fixed;inset:0;background:#c00;opacity:0;pointer-events:none;z-index:4}
#g-eye{position:fixed;left:0;top:0;bottom:0;width:55%;background:linear-gradient(90deg,#000 80%,transparent);display:none;pointer-events:none;z-index:3}
#g-bleed{position:fixed;left:50%;bottom:80px;transform:translateX(-50%);font:bold 22px sans-serif;color:#ff4040;text-shadow:0 0 6px #000;display:none;z-index:8;text-align:center}
#g-dead{position:fixed;inset:0;background:rgba(60,0,0,.75);color:#fff;display:none;flex-direction:column;align-items:center;justify-content:center;font:20px sans-serif;z-index:20;text-align:center}
#g-dead h1{font-size:56px;margin:0 0 10px}
.g-panel{position:fixed;background:rgba(0,0,0,.62);color:#eee;font:14px/1.45 sans-serif;padding:10px 12px;border-radius:6px;z-index:6}
.g-panel b{color:#ffd76a}
`;

G.init = (o = {}) => {
  const sky = o.sky ?? 0xa8c8b0;
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  r.setSize(innerWidth, innerHeight);
  document.body.prepend(r.domElement);
  const s = new THREE.Scene();
  s.background = new THREE.Color(sky);
  s.fog = new THREE.Fog(sky, o.fogNear ?? 40, o.fogFar ?? 220);
  const c = new THREE.PerspectiveCamera(o.fov ?? 70, innerWidth / innerHeight, 0.1, 1200);
  addEventListener('resize', () => {
    c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); r.setSize(innerWidth, innerHeight);
  });
  s.add(new THREE.HemisphereLight(0xffffff, 0x445544, 0.85));
  const sun = new THREE.DirectionalLight(0xffffff, 0.7);
  sun.position.set(60, 120, 40); s.add(sun);
  const size = o.size ?? 1000;
  const gr = new THREE.Mesh(new THREE.PlaneGeometry(size, size), G.mat(o.ground ?? 0x3f6b35));
  gr.rotation.x = -Math.PI / 2; s.add(gr);
  Object.assign(G, { renderer: r, scene: s, camera: c, groundMesh: gr });
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  for (const id of ['g-msgs', 'g-flash', 'g-eye', 'g-bleed', 'g-dead']) {
    const d = document.createElement('div'); d.id = id; document.body.appendChild(d);
  }
  r.domElement.addEventListener('contextmenu', e => e.preventDefault());
};
G.$ = id => document.getElementById(id);

// плоская заплатка на земле (дорога, поляна, зона)
G.patch = (x, z, w, d, color, y = 0.01) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), G.mat(color));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); G.scene.add(m); return m;
};
G.disc = (x, z, r, color, y = 0.012) => {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), G.mat(color));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); G.scene.add(m); return m;
};

// ---------------- Ввод ----------------
G.keys = {}; G.mdx = 0; G.mdy = 0; G.locked = false; G.mx = 0; G.my = 0;
addEventListener('keydown', e => {
  if (['Space', 'Tab', 'F5', 'F9'].includes(e.code)) e.preventDefault();
  G.keys[e.code] = true;
  if (!e.repeat && G.onKey) G.onKey(e.code);
});
addEventListener('keyup', e => (G.keys[e.code] = false));
G.active = false; G.rmb = false; G.lockFailed = false;
addEventListener('mousemove', e => {
  // с захватом мыши — обычный обзор; без него — крутим камеру, зажав ПКМ
  if (G.locked || (G.active && G.rmb)) { G.mdx += e.movementX; G.mdy += e.movementY; }
  G.mx = e.clientX; G.my = e.clientY;
});
addEventListener('mousedown', e => {
  if (e.button === 2) G.rmb = true;
  if (G.active && !G.locked && !G.lockFailed && e.button === 0) G.requestLock();
  G.onMouse && G.onMouse(e);
});
addEventListener('mouseup', e => { if (e.button === 2) G.rmb = false; });
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === G.renderer.domElement;
  G.onLock && G.onLock(G.locked);
});
document.addEventListener('pointerlockerror', () => G.lockFailed = true);
G.requestLock = () => {
  try {
    const p = G.renderer.domElement.requestPointerLock();
    if (p && p.catch) p.catch(() => {
      if (!G.lockFailed) G.msg('Захват мыши недоступен: крути камеру, зажав ПКМ, или стрелками', '#fc8');
      G.lockFailed = true;
    });
  } catch (e) { G.lockFailed = true; }
};
// старт игры с экрана-заставки: работает и без захвата мыши
G.start = () => {
  if (G.active) return;
  G.active = true;
  const s = G.$('start'); if (s) s.style.display = 'none';
  G.requestLock();
};

// ---------------- UI ----------------
G.msg = (t, color = '#fff') => {
  const box = G.$('g-msgs'); const d = document.createElement('div');
  d.textContent = t; d.style.color = color; box.prepend(d);
  setTimeout(() => d.remove(), 4500);
  while (box.children.length > 6) box.lastChild.remove();
};
G.flashA = 0;
G.flash = a => (G.flashA = Math.max(G.flashA, a));
G.showDead = reason => {
  const d = G.$('g-dead');
  d.innerHTML = `<h1>ВЫ ПОГИБЛИ</h1><div>${reason || ''}</div><br><div>R — начать заново &nbsp;&nbsp; L — загрузить сохранение</div>`;
  d.style.display = 'flex';
};
G.hideDead = () => (G.$('g-dead').style.display = 'none');

// ---------------- Человечек ----------------
G.makeHuman = (color, o = {}) => {
  const skin = o.skin ?? 0xe0b090;
  const g = new THREE.Group(); g.rotation.order = 'YXZ';
  const torso = G.box(0.6, 0.8, 0.35, color); torso.position.y = 1.2; g.add(torso);
  const head = G.box(0.36, 0.36, 0.36, skin); head.position.y = 1.82; g.add(head);
  if (o.helmet != null) { const hm = G.box(0.42, 0.2, 0.42, o.helmet); hm.position.y = 0.15; head.add(hm); }
  if (o.hood != null) { const hm = G.box(0.42, 0.42, 0.42, o.hood); hm.position.set(0, 0.04, -0.04); head.add(hm); const face = G.box(0.3, 0.2, 0.05, 0x111111); face.position.set(0, -0.03, 0.18); head.add(face); }
  if (o.ears) for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.32, 4), G.mat(skin));
    e.position.set(s * 0.22, 0.06, 0); e.rotation.z = -s * 1.1; head.add(e);
  }
  if (o.crown) { const c = G.box(0.4, 0.12, 0.4, 0xffd700); c.position.y = 0.24; head.add(c); }
  const limb = (w, h, c, x, y) => {
    const p = new THREE.Group(); p.position.set(x, y, 0);
    const m = G.box(w, h, w, c); m.position.y = -h / 2; p.add(m); g.add(p); return p;
  };
  // модель смотрит в +Z, значит её правая сторона — это -X
  const armR = limb(0.17, 0.72, color, -0.39, 1.58), armL = limb(0.17, 0.72, color, 0.39, 1.58);
  const legR = limb(0.22, 0.8, o.legs ?? color, -0.15, 0.8), legL = limb(0.22, 0.8, o.legs ?? color, 0.15, 0.8);
  const w = o.weapon === undefined ? 'sword' : o.weapon;
  if (w === 'sword') { const sw = G.box(0.06, 0.08, 1.1, 0xcfd6dd); sw.position.set(0, -0.36, 0.5); armR.children[0].add(sw); }
  if (w === 'spear') { const sp = G.box(0.05, 0.05, 2.2, 0x8a6a3a); sp.position.set(0, -0.36, 0.6); armR.children[0].add(sp); const tip = G.box(0.1, 0.1, 0.3, 0xdddddd); tip.position.z = 1.2; sp.add(tip); }
  if (w === 'axe') { const ax = G.box(0.06, 0.06, 0.9, 0x5a3b22); ax.position.set(0, -0.36, 0.4); armR.children[0].add(ax); const bl = G.box(0.08, 0.4, 0.25, 0x999999); bl.position.set(0, 0.15, 0.4); ax.add(bl); }
  if (o.scale) g.scale.setScalar(o.scale);
  return { g, torso, head, armL, armR, legL, legR };
};

// ---------------- Акторы ----------------
G.actors = []; G.debris = []; G.blood = []; G.circles = []; G.rects = [];
G.spawn = (faction, x, z, o = {}) => {
  let h;
  if (o.mesh) { h = { g: o.mesh }; }
  else h = G.makeHuman(o.color ?? 0x888888, o.look || {});
  h.g.position.set(x, 0, z); G.scene.add(h.g);
  const a = Object.assign({
    h, pos: h.g.position, faction, hp: 40, alive: true, lost: {}, bleed: 0, cd: 0, swing: 0, walk: 0,
    speed: 3.3, dmg: 10, atkCd: 1.2, sight: 28, reach: 1.8, yaw: 0, goal: null, fall: 0, looted: false,
    isPlayer: false, radius: o.building ? 4 : 0.45, building: false, moving: false, born: performance.now(),
  }, o);
  delete a.mesh;
  a.maxHp = a.maxHp ?? a.hp;
  G.actors.push(a); return a;
};
G.isHostile = (a, b) => a.faction !== b.faction;
G.limbsLost = a => (a.lost.legL ? 1 : 0) + (a.lost.legR ? 1 : 0);
G.moveSpeed = a => { const l = G.limbsLost(a); return a.speed * (l === 1 ? 0.35 : l === 2 ? 0.15 : 1); };
G.canAttack = a => !(a.lost.armR && a.lost.armL);
G.attackDmg = a => a.dmg * (a.lost.armR ? 0.4 : 1) * G.rand(0.8, 1.25);

G.updateAI = (a, dt) => {
  let tgt = null, td = a.sight, tc = 0;
  for (const o of G.actors) {
    if (o === a || !o.alive || o.untargetable || !G.isHostile(a, o)) continue;
    const dc = G.dist(a.pos, o.pos), de = dc - o.radius;
    if (de < td) { td = de; tgt = o; tc = dc; }
  }
  a.target = tgt;
  let gx, gz, stop = 0.4;
  if (tgt) { gx = tgt.pos.x; gz = tgt.pos.z; stop = a.reach * 0.7 + tgt.radius; }
  else if (a.goal) { const g = typeof a.goal === 'function' ? a.goal(a) : a.goal; if (g) { gx = g.x; gz = g.z; } }
  a.moving = false;
  if (gx !== undefined) {
    const dx = gx - a.pos.x, dz = gz - a.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.05) a.yaw = Math.atan2(dx, dz);
    if (d > stop) {
      const sp = Math.min(G.moveSpeed(a) * dt, d - stop);
      a.pos.x += (dx / d) * sp; a.pos.z += (dz / d) * sp; a.moving = true;
    }
  }
  if (tgt && td <= a.reach && a.cd <= 0 && G.canAttack(a)) {
    a.cd = a.atkCd * G.rand(0.85, 1.15); a.swing = 0.35;
    G.damage(tgt, G.attackDmg(a), a);
  }
};

const bloodGeo = new THREE.CircleGeometry(1, 10);
const bloodMat = new THREE.MeshBasicMaterial({ color: 0x6a0000, polygonOffset: true, polygonOffsetFactor: -2 });
G.bloodAt = (p, r) => {
  const m = new THREE.Mesh(bloodGeo, bloodMat);
  m.rotation.x = -Math.PI / 2; m.scale.setScalar(r);
  m.position.set(p.x + G.rand(-0.4, 0.4), 0.02 + Math.random() * 0.02, p.z + G.rand(-0.4, 0.4));
  G.scene.add(m); G.blood.push(m);
  if (G.blood.length > 300) G.scene.remove(G.blood.shift());
};

G.PARTS = { armL: 'левая рука', armR: 'правая рука', legL: 'левая нога', legR: 'правая нога', head: 'голова' };
G.sever = (a, part) => {
  if (a.building) return;
  if (!part) {
    const opts = ['armL', 'armR', 'legL', 'legR'].filter(p => !a.lost[p]);
    if (a.hp < a.maxHp * 0.35) opts.push('head', 'head');
    if (!opts.length) return;
    part = G.pick(opts);
  }
  if (a.lost[part]) return;
  a.lost[part] = true;
  const mesh = part === 'head' ? a.h.head : a.h[part].children[0];
  G.scene.attach(mesh);
  G.debris.push({ m: mesh, v: new V3(G.rand(-3, 3), G.rand(3, 6), G.rand(-3, 3)), av: new V3(G.rand(-9, 9), G.rand(-9, 9), G.rand(-9, 9)) });
  a.bleed = Math.max(a.bleed, 1); G.bloodAt(a.pos, 0.8);
  if (G.player && G.dist(a.pos, G.player.pos) < 25) G.msg(`Отрублено: ${G.PARTS[part]}!`, '#ff9090');
  if (part === 'head') G.kill(a, null, 'обезглавлен');
};

G.damage = (t, d, src) => {
  if (!t.alive) return;
  t.hp -= d; G.bloodAt(t.pos, 0.25 + Math.random() * 0.3);
  if (t.onHurt) t.onHurt(src, d);
  if (t.isPlayer) {
    G.flash(0.45);
    if (Math.random() < (G.injuryChance ?? 0.2)) G.injure(t);
  } else {
    const ch = src && src.isPlayer ? (src.body && src.body.arm === 'lost' ? 0.12 : 0.3) : 0.1;
    if (Math.random() < ch) G.sever(t);
  }
  if (t.hp <= 0) G.kill(t, src, t.isPlayer ? 'Тебя зарубили в бою' : '');
};

G.kill = (a, src, reason) => {
  if (!a.alive) return;
  a.alive = false; a.fall = 0; a.moving = false;
  if (!a.building) G.bloodAt(a.pos, 1.2);
  if (a.onDeath) a.onDeath(src, reason);
  if (G.onKill) G.onKill(a, src, reason);
};

G.animate = (a, dt) => {
  const h = a.h; h.g.rotation.y = a.yaw;
  if (a.building) return;
  if (a.moving) a.walk += dt * 9; else a.walk *= 0.85;
  const s = Math.sin(a.walk) * 0.7;
  h.legL.rotation.x = s; h.legR.rotation.x = -s; h.armL.rotation.x = -s * 0.6;
  const noRight = a.isPlayer ? a.body.arm === 'lost' : a.lost.armR;
  const sa = noRight ? h.armL : h.armR;
  if (!noRight) h.armR.rotation.x = s * 0.6;
  if (a.swing > 0) { a.swing -= dt; const p = 1 - a.swing / 0.35; sa.rotation.x = -Math.sin(p * Math.PI) * 1.8; }
  if (a.isPlayer && a.body.leg === 'wheel') { h.legL.rotation.x = h.legR.rotation.x = -1.4; }
  if (!a.isPlayer) {
    const l = G.limbsLost(a);
    a.pos.y = l === 2 ? -0.72 : 0;
    h.g.rotation.x = l === 1 ? 0.18 : 0;
  }
};

function pushOut(a) {
  for (const c of G.circles) {
    const dx = a.pos.x - c.x, dz = a.pos.z - c.z, d = Math.hypot(dx, dz), m = c.r + a.radius;
    if (d < m && d > 0.0001) { a.pos.x = c.x + (dx / d) * m; a.pos.z = c.z + (dz / d) * m; }
  }
  for (const r of G.rects) {
    const x0 = r.x0 - a.radius, x1 = r.x1 + a.radius, z0 = r.z0 - a.radius, z1 = r.z1 + a.radius;
    if (a.pos.x > x0 && a.pos.x < x1 && a.pos.z > z0 && a.pos.z < z1) {
      const pen = [a.pos.x - x0, x1 - a.pos.x, a.pos.z - z0, z1 - a.pos.z];
      const i = pen.indexOf(Math.min(...pen));
      if (i === 0) a.pos.x = x0; else if (i === 1) a.pos.x = x1; else if (i === 2) a.pos.z = z0; else a.pos.z = z1;
    }
  }
  if (G.forest) for (const t of G.forest.near) {
    const dx = a.pos.x - t.x, dz = a.pos.z - t.z, d = Math.hypot(dx, dz), m = 0.45 * t.s + a.radius;
    if (d < m && d > 0.0001) { a.pos.x = t.x + (dx / d) * m; a.pos.z = t.z + (dz / d) * m; }
  }
}

G.updateActors = dt => {
  const A = G.actors;
  for (const a of A) {
    if (!a.alive) {
      if (a.fall < 1) {
        a.fall = Math.min(1, a.fall + dt * 2.5);
        if (a.building) a.h.g.scale.y = Math.max(0.12, 1 - a.fall);
        else { a.h.g.rotation.x = -a.fall * Math.PI / 2; a.pos.y = Math.max(a.pos.y, 0) * 0 + 0.2 * a.fall; }
      }
      continue;
    }
    a.cd -= dt;
    if (a.bleed > 0 && !a.isPlayer && !a.building) { a.hp -= dt * 2.5; if (a.hp <= 0) { G.kill(a, null, 'истёк кровью'); continue; } }
    if (!a.isPlayer && !a.frozen && !a.building) G.updateAI(a, dt);
    G.animate(a, dt);
  }
  // расталкивание
  for (let i = 0; i < A.length; i++) {
    const a = A[i]; if (!a.alive) continue;
    for (let j = i + 1; j < A.length; j++) {
      const b = A[j]; if (!b.alive || (a.building && b.building)) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, m = a.radius + b.radius;
      if (Math.abs(dx) > m || Math.abs(dz) > m) continue;
      const d = Math.hypot(dx, dz);
      if (d < m && d > 0.0001) {
        const p = (m - d), nx = dx / d, nz = dz / d;
        const wa = a.building || a.frozen ? 0 : b.building || b.frozen ? 1 : 0.5, wb = 1 - wa;
        a.pos.x -= nx * p * wa; a.pos.z -= nz * p * wa; b.pos.x += nx * p * wb; b.pos.z += nz * p * wb;
      }
    }
    if (!a.building) pushOut(a);
  }
  // летящие куски
  for (const d of G.debris) {
    if (!d.v) continue;
    d.v.y -= 20 * dt; d.m.position.addScaledVector(d.v, dt);
    d.m.rotation.x += d.av.x * dt; d.m.rotation.y += d.av.y * dt; d.m.rotation.z += d.av.z * dt;
    if (d.m.position.y < 0.1) { d.m.position.y = 0.1; d.v = null; G.bloodAt(d.m.position, 0.3); }
  }
  while (G.debris.length > 80) G.scene.remove(G.debris.shift().m);
  // уборка старых трупов
  const dead = A.filter(a => !a.alive && !a.isPlayer && !a.building && !a.keepCorpse);
  if (dead.length > 45) { const o = dead[0]; G.scene.remove(o.h.g); A.splice(A.indexOf(o), 1); }
};
G.removeActor = a => { G.scene.remove(a.h.g); const i = G.actors.indexOf(a); if (i >= 0) G.actors.splice(i, 1); };

// ---------------- Игрок: увечья, протезы ----------------
G.makePlayer = (faction, color, look, x, z, extra = {}) => {
  const a = G.spawn(faction, x, z, Object.assign({ color, look, isPlayer: true, hp: 100, speed: 7, radius: 0.45 }, extra));
  a.color = color; a.body = { arm: 'ok', eye: 'ok', leg: 'ok' };
  a.vy = 0; a.onGround = true; a.bandages = 1; a.gold = 0; a.kills = 0;
  const chair = new THREE.Group();
  const seat = G.box(0.8, 0.12, 0.7, 0x333333); seat.position.y = 0.72; chair.add(seat);
  const back = G.box(0.8, 0.7, 0.1, 0x333333); back.position.set(0, 1.05, -0.35); chair.add(back);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 6, 16), G.mat(0x222222));
    w.rotation.y = Math.PI / 2; w.position.set(s * 0.5, 0.45, -0.05); chair.add(w);
  }
  chair.visible = false; a.h.g.add(chair); a.chair = chair;
  G.player = a;
  return a;
};
G.injure = (a, part) => {
  const b = a.body;
  const opts = ['arm', 'eye', 'leg'].filter(k => b[k] === 'ok');
  if (!opts.length) return;
  part = part || G.pick(opts);
  b[part] = 'lost';
  a.bleed = a.bleed > 0 ? Math.min(a.bleed, 40) : 40;
  G.msg({ arm: 'Тебе ОТРУБИЛИ правую руку! Меч выпал.', eye: 'Тебе ВЫКОЛОЛИ глаз! Полэкрана во тьме.', leg: 'Тебе ОТРУБИЛИ ногу! Теперь только ползком.' }[part], '#ff5050');
  if (part !== 'eye') {
    const src = (part === 'arm' ? a.h.armR : a.h.legL).children[0];
    const m = src.clone(); src.updateWorldMatrix(true, false);
    src.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    G.scene.add(m); G.debris.push({ m, v: new V3(G.rand(-2, 2), 4, G.rand(-2, 2)), av: new V3(5, 3, 4) });
  }
  G.applyBody(a);
};
G.applyBody = a => {
  const b = a.body, h = a.h;
  h.armR.visible = b.arm !== 'lost';
  h.armR.children[0].material = G.mat(b.arm === 'proth' ? 0x8a8a8a : a.color);
  h.legL.visible = b.leg === 'ok' || b.leg === 'proth';
  h.legL.children[0].material = G.mat(b.leg === 'proth' ? 0x8b5a2b : a.color);
  a.chair.visible = b.leg === 'wheel';
  G.$('g-eye').style.display = b.eye === 'lost' && a.alive ? 'block' : 'none';
};
G.playerSpeed = a => ({ ok: 7, proth: 5.5, wheel: 4.6, lost: 1.3 })[a.body.leg];
G.playerCanJump = a => a.body.leg === 'ok' || a.body.leg === 'proth';
G.playerDmg = a => ({ ok: 26, proth: 20, lost: 7 })[a.body.arm];
G.playerAtkCd = a => ({ ok: 0.45, proth: 0.55, lost: 0.8 })[a.body.arm];
G.useBandage = a => {
  if (!a.alive) return;
  if (a.bleed <= 0) return G.msg('Кровотечения нет', '#ccc');
  if (a.bandages <= 0) return G.msg('Нет бинтов! Беги к лекарю/торговцу', '#f88');
  a.bandages--; a.bleed = 0; G.msg('Рана перевязана. Кровь остановлена.', '#8f8');
};
G.updatePlayerStatus = (a, dt) => {
  const el = G.$('g-bleed');
  if (a.alive && a.bleed > 0) {
    a.bleed -= dt; a.hp -= dt * 0.4;
    el.style.display = 'block';
    el.innerHTML = `КРОВОТЕЧЕНИЕ! Смерть через ${Math.ceil(a.bleed)} с<br><span style="font-size:15px">H — перевязать (бинтов: ${a.bandages})</span>`;
    if (a.bleed <= 0) G.kill(a, null, 'Истёк кровью — рану не перевязали');
    else if (a.hp <= 0) G.kill(a, null, 'Истёк кровью');
  } else el.style.display = 'none';
};
G.bodyText = a => {
  const b = a.body;
  const t = { ok: 'цел', lost: '<span style="color:#f66">потерян</span>', proth: '<span style="color:#9cf">протез</span>', wheel: '<span style="color:#9cf">коляска</span>' };
  return `Рука: ${t[b.arm]} · Глаз: ${t[b.eye]} · Нога: ${t[b.leg]}`;
};
G.medShop = a => [
  { n: 'Бинт (останавливает кровь)', p: 10, ok: () => true, f: () => a.bandages++ },
  { n: 'Зелье лечения (+50 HP)', p: 15, ok: () => a.hp < a.maxHp, f: () => (a.hp = Math.min(a.maxHp, a.hp + 50)) },
  { n: 'Протез руки (клинок на культе)', p: 50, ok: () => a.body.arm === 'lost', f: () => { a.body.arm = 'proth'; a.bleed = 0; } },
  { n: 'Стеклянный эльфийский глаз', p: 60, ok: () => a.body.eye === 'lost', f: () => { a.body.eye = 'proth'; a.bleed = 0; } },
  { n: 'Деревянная нога', p: 80, ok: () => a.body.leg === 'lost' || a.body.leg === 'wheel', f: () => { a.body.leg = 'proth'; a.bleed = 0; } },
  { n: 'Инвалидная коляска', p: 30, ok: () => a.body.leg === 'lost', f: () => { a.body.leg = 'wheel'; a.bleed = 0; } },
];
G.buy = (a, items, i) => {
  const it = items[i]; if (!it) return;
  if (!it.ok()) return G.msg('Сейчас это не нужно', '#fc8');
  if (a.gold < it.p) return G.msg('Не хватает золота', '#f88');
  a.gold -= it.p; it.f(); G.applyBody(a); G.msg('Куплено: ' + it.n, '#8f8');
};
G.shopHTML = (title, items, a) =>
  `<b>${title}</b> &nbsp; (золото: ${a.gold})<br><br>` +
  items.map((it, i) => `<div style="opacity:${it.ok() ? 1 : 0.35}">${i + 1}. ${it.n} — ${it.p} з.</div>`).join('') +
  '<br><i>Цифра — купить, E — закрыть</i>';

G.playerData = a => ({ x: a.pos.x, z: a.pos.z, hp: a.hp, gold: a.gold, bandages: a.bandages, body: { ...a.body }, bleed: a.bleed, kills: a.kills });
G.applyPlayerData = (a, d) => {
  a.pos.set(d.x, 0, d.z); a.hp = d.hp; a.gold = d.gold; a.bandages = d.bandages; a.body = { ...d.body }; a.bleed = d.bleed; a.kills = d.kills || 0;
  if (!a.alive) { a.alive = true; a.fall = 0; a.h.g.rotation.x = 0; }
  G.hideDead(); G.applyBody(a);
};
G.save = (key, data) => { localStorage.setItem(key, JSON.stringify(data)); G.msg('Игра сохранена', '#8f8'); };
G.load = key => { const s = localStorage.getItem(key); if (!s) { G.msg('Сохранений нет', '#f88'); return null; } return JSON.parse(s); };

// ---------------- Камера от 3-го лица ----------------
G.cam = { yaw: Math.PI, pitch: 0.35, dist: 6 };
G.playerCanHit = o => o.faction !== G.player.faction;
G.controlPlayer = (a, dt) => {
  const c = G.cam, K = G.keys;
  if (K.ArrowLeft) G.mdx -= 900 * dt; if (K.ArrowRight) G.mdx += 900 * dt;
  if (K.ArrowUp) G.mdy -= 500 * dt; if (K.ArrowDown) G.mdy += 500 * dt;
  c.yaw -= G.mdx * 0.0025; c.pitch = G.clamp(c.pitch + G.mdy * 0.002, -0.35, 1.25); G.mdx = G.mdy = 0;
  a.moving = false;
  if (a.alive && !G.uiOpen) {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
    let mx = 0, mz = 0;
    if (K.KeyW) { mx += fx; mz += fz; } if (K.KeyS) { mx -= fx; mz -= fz; }
    if (K.KeyD) { mx += rx; mz += rz; } if (K.KeyA) { mx -= rx; mz -= rz; }
    let sp = G.playerSpeed(a); if (K.ShiftLeft && a.body.leg === 'ok') sp *= 1.6;
    const l = Math.hypot(mx, mz);
    if (l > 0) { a.pos.x += (mx / l) * sp * dt; a.pos.z += (mz / l) * sp * dt; a.moving = true; }
    a.yaw = c.yaw;
    if (K.Space && a.onGround && G.playerCanJump(a)) { a.vy = 7.5; a.onGround = false; }
  }
  a.vy -= 22 * dt; a.pos.y += a.vy * dt;
  if (a.pos.y <= 0) { a.pos.y = 0; a.vy = 0; a.onGround = true; }
  if (a.alive) a.h.g.rotation.x = a.body.leg === 'lost' ? 1.3 : 0;
};
G.tpsCamera = a => {
  const c = G.cam, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const ty = a.pos.y + (a.body.leg === 'lost' && a.alive ? 0.7 : 1.7);
  const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  G.camera.position.set(a.pos.x - fx * c.dist * cp, Math.max(0.3, ty + c.dist * sp), a.pos.z - fz * c.dist * cp);
  G.camera.lookAt(a.pos.x + fx * 1.5, ty, a.pos.z + fz * 1.5);
};
G.playerAttack = a => {
  if (!a.alive || a.cd > 0 || G.uiOpen) return;
  a.cd = G.playerAtkCd(a); a.swing = 0.35;
  const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
  for (const o of G.actors) {
    if (o === a || !o.alive || !G.playerCanHit(o)) continue;
    const dx = o.pos.x - a.pos.x, dz = o.pos.z - a.pos.z, d = Math.hypot(dx, dz);
    if (d - o.radius < 2.4 && (o.building || (dx * fx + dz * fz) / (d || 1) > 0.35)) {
      G.onPlayerHit && G.onPlayerHit(o);
      G.damage(o, G.playerDmg(a) * G.rand(0.85, 1.2), a);
    }
  }
};

// ---------------- Лес: вдали картинки, рядом 3D ----------------
G.makeForest = (trees, o = {}) => {
  const billH = o.billH ?? 8;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = '#5a3b22'; x.fillRect(58, 92, 12, 36);
  const tri = (cy, hw, h, c1, c2) => {
    x.fillStyle = c1; x.beginPath(); x.moveTo(64, cy); x.lineTo(64 - hw, cy + h); x.lineTo(64 + hw, cy + h); x.fill();
    x.fillStyle = c2; x.beginPath(); x.moveTo(64, cy); x.lineTo(64, cy + h); x.lineTo(64 + hw, cy + h); x.fill();
  };
  tri(30, 54, 72, '#2d5a26', '#244a1f'); tri(2, 40, 60, '#336a2c', '#2a5a24');
  const tex = new THREE.CanvasTexture(cv);
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(trees.length * 3);
  trees.forEach((t, i) => { arr[i * 3] = t.x; arr[i * 3 + 1] = billH / 2; arr[i * 3 + 2] = t.z; });
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const size = billH / Math.tan(THREE.MathUtils.degToRad(G.camera.fov / 2));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: tex, size, sizeAttenuation: true, alphaTest: 0.5 }));
  pts.frustumCulled = false; G.scene.add(pts);
  const MAX = 900;
  const trunkG = new THREE.CylinderGeometry(0.22, 0.32, 1, 6); trunkG.translate(0, 0.5, 0);
  const coneG = new THREE.ConeGeometry(1, 1, 7); coneG.translate(0, 0.5, 0);
  const trunk = new THREE.InstancedMesh(trunkG, G.mat(0x5a3b22), MAX);
  const crownA = new THREE.InstancedMesh(coneG, G.mat(0x2d5a26), MAX);
  const crownB = new THREE.InstancedMesh(coneG, G.mat(0x336a2c), MAX);
  for (const m of [trunk, crownA, crownB]) { m.count = 0; m.frustumCulled = false; G.scene.add(m); }
  const dm = new THREE.Object3D();
  const F = {
    trees, pts, near: [], lodR: o.lodR ?? 30, t: 0, enabled3D: true,
    update(c) {
      const pa = geo.attributes.position, r2 = this.lodR * this.lodR; let k = 0; this.near = [];
      for (let i = 0; i < trees.length; i++) {
        const t = trees[i], dx = t.x - c.x, dz = t.z - c.z;
        const isNear = this.enabled3D && dx * dx + dz * dz < r2 && k < MAX;
        pa.array[i * 3 + 1] = isNear ? -999 : billH / 2;
        if (isNear) {
          const h = billH * t.s;
          dm.position.set(t.x, 0, t.z); dm.rotation.set(0, t.x * 7.1, 0);
          dm.scale.set(t.s, h * 0.42, t.s); dm.updateMatrix(); trunk.setMatrixAt(k, dm.matrix);
          dm.position.y = h * 0.25; dm.scale.set(3.3 * t.s, h * 0.5, 3.3 * t.s); dm.updateMatrix(); crownA.setMatrixAt(k, dm.matrix);
          dm.position.y = h * 0.55; dm.scale.set(2.4 * t.s, h * 0.45, 2.4 * t.s); dm.updateMatrix(); crownB.setMatrixAt(k, dm.matrix);
          this.near.push(t); k++;
        }
      }
      trunk.count = crownA.count = crownB.count = k;
      trunk.instanceMatrix.needsUpdate = crownA.instanceMatrix.needsUpdate = crownB.instanceMatrix.needsUpdate = true;
      pa.needsUpdate = true;
    },
    tick(dt, c) { this.t -= dt; if (this.t <= 0 && c) { this.t = 0.2; this.update(c); } },
  };
  G.forest = F; return F;
};

// ---------------- Мини-карта ----------------
G.factionColors = {};
G.drawMinimap = (cv, R, center, extra) => {
  const x = cv.getContext('2d'), W = cv.width, s = W / 2 / R;
  const cx = center ? center.x : 0, cz = center ? center.z : 0;
  const to = (px, pz) => [W / 2 + (px - cx) * s, W / 2 + (pz - cz) * s];
  x.clearRect(0, 0, W, W);
  extra && extra(x, to, s);
  for (const a of G.actors) {
    if (!a.alive || a.isPlayer || a.hideOnMap) continue;
    const [px, py] = to(a.pos.x, a.pos.z);
    x.fillStyle = G.factionColors[a.faction] || '#ccc';
    const r = a.building ? 5 : 2;
    x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  const p = G.player;
  if (p) {
    const [px, py] = to(p.pos.x, p.pos.z);
    x.save(); x.translate(px, py); x.rotate(-p.yaw + Math.PI);
    x.fillStyle = '#fff'; x.beginPath(); x.moveTo(0, -6); x.lineTo(4, 4); x.lineTo(-4, 4); x.fill(); x.restore();
  }
};

// ---------------- Цикл ----------------
G.run = (update, post) => {
  const clock = new THREE.Clock();
  // ?timer в адресе — цикл на setTimeout (для отладки в фоновой вкладке)
  const raf = location.search.includes('timer') ? f => setTimeout(f, 16) : requestAnimationFrame;
  const loop = () => {
    raf(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    update(dt);
    G.updateActors(dt);
    post && post(dt);
    if (G.forest) G.forest.tick(dt, G.lodCenter || (G.player && G.player.pos));
    G.flashA = Math.max(0, G.flashA - dt * 1.5); G.$('g-flash').style.opacity = G.flashA;
    G.renderer.render(G.scene, G.camera);
  };
  loop();
};
})();
