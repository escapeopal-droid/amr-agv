import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);

/* ---------- materials ---------- */
const M = {
  silver: new THREE.MeshPhysicalMaterial({ color: 0xb9bcc0, metalness: .82, roughness: .34, clearcoat: .35, clearcoatRoughness: .3 }),
  silverL: new THREE.MeshPhysicalMaterial({ color: 0xd0d3d6, metalness: .78, roughness: .3, clearcoat: .4, clearcoatRoughness: .25 }),
  black: new THREE.MeshPhysicalMaterial({ color: 0x141516, metalness: .05, roughness: .45, clearcoat: .25, clearcoatRoughness: .4 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0e0e0f, roughness: .85 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2b2d30, metalness: .35, roughness: .45 }),
  red: new THREE.MeshPhysicalMaterial({ color: 0xc8201a, roughness: .32, clearcoat: .7 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xb8955a, metalness: 1, roughness: .35 })
};
const RULES = {
  amr: [[/^SHELL |^LID /, 'silver'], [/^LIFT PLATE|^LIFT RACK|^CAMERA/, 'black'], [/^BUMPER|^BASE 베이스|^CASTER/, 'black'],
        [/^LED BRKT|^BRK |^LIDAR X4 PRO fixture|^DRAWER|^BAT /, 'dark'], [/황동/, 'brass']],
  agv: [[/^AGV cover|CAM브라켓|초음파브라켓/, 'silver'], [/^02 Rack/, 'silverL'], [/^AGV Base/, 'black'], [/^Big Red Button Top/, 'red'],
        [/^Big Red Button Base|브라켓|^SZH|리프트모터/, 'dark'], [/황동/, 'brass']]
};
const tuned = new WeakSet();
const nm = s => (s || '').replace(/_/g, ' ');

/* 앞 = +X, 위 = +Y, 바닥 중심 = 원점 (단위 m, 실제 크기) */
const base = {};
function prep(key, scene) {
  const inner = scene;
  if (key === 'amr') inner.rotation.set(-Math.PI / 2, 0, 0); else inner.rotation.set(0, Math.PI / 2, 0);
  const root = new THREE.Group(); root.add(inner); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  for (const comp of inner.children) {
    const n = nm(comp.name); let rule = null; for (const [re, m] of RULES[key]) if (re.test(n)) { rule = m; break; }
    const wheel = /^TIRE|조립품2-1|CASTER/.test(n);
    comp.traverse(o => {
      if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
      if (rule) { o.material = M[rule]; return; }
      const m = o.material, col = m.color;
      if (wheel && col && col.r > .55 && col.g > .55 && col.b < .2) { o.material = M.dark; return; }
      if (wheel && col && col.b > col.r * 2 && col.r < .1) { o.material = M.rubber; return; }
      if (!tuned.has(m)) { tuned.add(m); m.roughness = Math.min(m.roughness, .55); m.metalness = Math.max(m.metalness || 0, .05); }
    });
  }
  return { root, size: box.getSize(new THREE.Vector3()) };
}
const LP = { amr: 0, agv: 0 };
const getModel = key => base[key] ||= loader.loadAsync(`models/${key}.glb`, e => { if (e.total) LP[key] = e.loaded / e.total; }).then(g => { LP[key] = 1; return prep(key, g.scene); });
async function instance(key) {
  const b = await getModel(key); const root = b.root.clone(true); const inner = root.children[0];
  const comps = {}; inner.children.forEach(c => { comps[nm(c.name)] = c; c.userData.p0 = c.position.clone(); });
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(inner.quaternion.clone().invert());
  return { root, inner, comps, up, size: b.size };
}
const match = (inst, re) => Object.entries(inst.comps).filter(([k]) => re.test(k)).map(([, v]) => v);

const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,.75)'); r.addColorStop(.55, 'rgba(0,0,0,.35)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
function blob(size, op = .55) { const m = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.5, size.z * 1.6), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: op, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = .0008; return m; }
function floor(s, w = 14, d = 10, grid = true) {
  const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: .92 })); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; s.add(f);
  if (grid) { const g = new THREE.GridHelper(Math.max(w, d), Math.max(w, d) * 4, 0x2a2c30, 0x222326); g.position.y = .0005; s.add(g); }
}
function tape(pts, closed = true, col = 0xf2c230) { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p.x, .002, p.isVector3 ? p.z : (p.y ?? p.z))), closed); const m = new THREE.Mesh(new THREE.TubeGeometry(c, Math.max(60, pts.length * 3), .018, 4, closed), new THREE.MeshStandardMaterial({ color: col, roughness: .6, emissive: col === 0x111111 ? 0 : 0x2a2000 })); m.scale.y = .08; return m; }

/* ---------- viewer ---------- */
class Viewer {
  constructor(host, o) { this.host = host; this.o = Object.assign({ fov: 26, exposure: 1, env: 1, key: 1.8, shadow: .35, auto: 0, controls: false, dist: 1.2, az: 40, el: 16, target: [0, .065, 0], shadowBox: .7 }, o); this.t = 0; this.run = false; }
  async init() {
    const o = this.o, r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = o.exposure;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap; this.host.prepend(r.domElement);
    const s = this.scene = new THREE.Scene(); const pm = new THREE.PMREMGenerator(r); s.environment = pm.fromScene(new RoomEnvironment(), .04).texture; s.environmentIntensity = o.env;
    const k = new THREE.DirectionalLight(0xffffff, o.key); k.position.set(1.4, 2.6, 1.1); k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.radius = 8; k.shadow.blurSamples = 16; k.shadow.bias = -.0002;
    const sc = k.shadow.camera; sc.left = sc.bottom = -o.shadowBox; sc.right = sc.top = o.shadowBox; sc.near = .5; sc.far = 8; s.add(k, k.target);
    const rim = new THREE.DirectionalLight(0xdfe7ff, o.key * .35); rim.position.set(-1.5, 1.2, -1.6); s.add(rim);
    if (o.shadow) { const g = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: o.shadow })); g.rotation.x = -Math.PI / 2; g.position.y = .001; g.receiveShadow = true; s.add(g); }
    this.cam = new THREE.PerspectiveCamera(o.fov, 1, .01, 80);
    if (o.controls) { const c = this.ctl = new OrbitControls(this.cam, r.domElement); c.enableDamping = true; c.enableZoom = false; c.enablePan = false; c.autoRotate = !!o.auto; c.autoRotateSpeed = o.auto; c.minPolarAngle = .35; c.maxPolarAngle = 1.45; }
    this.view(); new ResizeObserver(() => this.resize()).observe(this.host); this.resize();
    if (o.setup) await o.setup(this);
    this.host.classList.add('ready'); this.render();
  }
  view(az = this.o.az, el = this.o.el, dist = this.o.dist, tg = this.o.target) { const a = az * Math.PI / 180, e = el * Math.PI / 180; this.cam.position.set(tg[0] + dist * Math.cos(e) * Math.cos(a), tg[1] + dist * Math.sin(e), tg[2] + dist * Math.cos(e) * Math.sin(a)); this.cam.lookAt(...tg); if (this.ctl) { this.ctl.target.set(...tg); this.ctl.update(); } }
  resize() { const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h, false); this.cam.aspect = w / h; if (this.o.shift) this.cam.setViewOffset(w, h, -w * this.o.shift[0], h * this.o.shift[1], w, h); this.cam.updateProjectionMatrix(); this.render(); }
  render() { this.renderer?.render(this.scene, this.cam); }
  async start() { if (!this.renderer) { this.initP ||= this.init(); await this.initP; } if (this.o.still) { this.render(); return; } if (this.run) return; this.run = true; let last = performance.now(); const loop = now => { if (!this.run) return; const dt = Math.max(0, Math.min(.05, (now - last) / 1000)); last = now; this.t += dt; this.o.tick?.(this, dt, this.t); this.ctl?.update(); this.render(); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop); }
  stop() { this.run = false; cancelAnimationFrame(this.raf); }
}

function fit(v, a) { a.root.updateMatrixWorld(true); const c = new THREE.Box3().setFromObject(a.root).getCenter(new THREE.Vector3()); v.view(v.o.az, v.o.el, v.o.dist, [c.x, c.y, c.z]); }
/* ---------- driving scene (cover + final) ---------- */
const yaw = t => Math.atan2(-t.z, t.x);
function roundedRect(x0, x1, z0, z1, r) {
  const rr = []; const seg = (ax, az, bx, bz, n) => { for (let i = 0; i < n; i++) rr.push(new THREE.Vector3(ax + (bx - ax) * i / n, 0, az + (bz - az) * i / n)); };
  const arc = (cx, cz, a0, a1, n) => { for (let i = 0; i < n; i++) { const a = a0 + (a1 - a0) * i / n; rr.push(new THREE.Vector3(cx + r * Math.cos(a), 0, cz + r * Math.sin(a))); } };
  seg(x0 + r, z0, x1 - r, z0, 40); arc(x1 - r, z0 + r, -Math.PI / 2, 0, 10); seg(x1, z0 + r, x1, z1 - r, 10); arc(x1 - r, z1 - r, 0, Math.PI / 2, 10); seg(x1 - r, z1, x0 + r, z1, 40); arc(x0 + r, z1 - r, Math.PI / 2, Math.PI, 10); seg(x0, z1 - r, x0, z0 + r, 10); arc(x0 + r, z0 + r, Math.PI, Math.PI * 1.5, 10);
  return rr;
}
async function setupDrive(v) {
  const s = v.scene; floor(s);
  // 3 × 3 m 실습장: 타일 바닥 · 골판지 벽 · 검정 라인
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshStandardMaterial({ color: 0x8c8f92, roughness: .9 })); fl.rotation.x = -Math.PI / 2; fl.position.y = .0006; fl.receiveShadow = true; s.add(fl);
  const tg = new THREE.GridHelper(3, 5, 0x75787b, 0x75787b); tg.position.y = .0012; s.add(tg);
  const wallM = new THREE.MeshStandardMaterial({ color: 0xb08a62, roughness: .95 }), clipM = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: .6 });
  const wall = (x, z, w, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, .3, d), wallM); m.position.set(x, .15, z); m.castShadow = m.receiveShadow = true; s.add(m); };
  wall(0, -1.5, 3, .01); wall(0, 1.5, 3, .01); wall(-1.5, 0, .01, 3); wall(1.5, 0, .01, 3);
  for (let i = 0; i <= 10; i++) { const a = -1.5 + i * .3; [[a, -1.5], [a, 1.5], [-1.5, a], [1.5, a]].forEach(([x, z]) => { const c = new THREE.Mesh(new THREE.BoxGeometry(.035, .035, .035), clipM); c.position.set(x, .018, z); s.add(c); }); }
  const agvPts = roundedRect(-1.15, 1.15, -1.2, -.5, .25); s.add(tape(agvPts, true, 0x111111));
  const agvCurve = new THREE.CatmullRomCurve3(agvPts, true);
  const route = new THREE.CatmullRomCurve3([[-1.0, .15], [-.55, -.15], [.1, -.2], [.75, -.05], [1.08, .4], [.85, .95], [.1, 1.12], [-.75, .95]].map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const dl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(route.getSpacedPoints(160).map(p => p.clone().setY(.003))), new THREE.LineDashedMaterial({ color: 0x5c85ff, dashSize: .06, gapSize: .06, transparent: true, opacity: .7 })); dl.computeLineDistances(); s.add(dl);
  const p0 = route.getPointAt(0), t0 = route.getTangentAt(0);
  const st = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(.62, .5)), new THREE.LineBasicMaterial({ color: 0x5c85ff })); st.rotation.x = -Math.PI / 2; const sg = new THREE.Group(); sg.add(st); sg.position.set(p0.x, .003, p0.z); sg.rotation.y = yaw(t0); s.add(sg);
  const amr = await instance('amr'), agv = await instance('agv'); s.add(amr.root, agv.root);
  amr.root.add(blob(amr.size, .6)); agv.root.add(blob(agv.size, .6));
  const fan = new THREE.Mesh(new THREE.CircleGeometry(.5, 48, -Math.PI / 3, Math.PI * 2 / 3), new THREE.MeshBasicMaterial({ color: 0x5c85ff, transparent: true, opacity: .14, depthWrite: false, side: THREE.DoubleSide }));
  fan.rotation.x = -Math.PI / 2; fan.position.set(.12, .004, 0); amr.root.add(fan);
  const edge = new THREE.Mesh(new THREE.RingGeometry(.49, .5, 48, 1, -Math.PI / 3, Math.PI * 2 / 3), new THREE.MeshBasicMaterial({ color: 0x8fb0ff, transparent: true, opacity: .6, side: THREE.DoubleSide, depthWrite: false })); edge.rotation.x = -Math.PI / 2; edge.position.set(.12, .005, 0); amr.root.add(edge);
  v.f = { amr, agv, route, agvCurve, fan, edge, lp: match(amr, /^LIFT PLATE|^LIFT RACK/), T: 26, ft: 0, agvU: 0 };
}
const PH = [[0, 2], [2, 16], [16, 19.5], [19.5, 26]];
function driveTick(v, dt) {
  const f = v.f; if (!f) return;
  f.ft = (f.ft + dt) % f.T; const t = f.ft;
  const k = Math.min(1, t / 19.5), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  const u = e % 1, p = f.route.getPointAt(u), tg = f.route.getTangentAt(u);
  f.amr.root.position.set(p.x, 0, p.z); f.amr.root.rotation.y = yaw(tg);
  const lift = t < 19.5 ? 0 : t < 21 ? (t - 19.5) / 1.5 : t < 24 ? 1 : t < 25.5 ? 1 - (t - 24) / 1.5 : 0;
  f.lp.forEach(c => c.position.copy(c.userData.p0).addScaledVector(f.amr.up, lift * .03));
  const moving = t < 19.5; f.fan.material.opacity = moving ? .14 + .06 * Math.sin(t * 6) : .05; f.edge.material.opacity = moving ? .6 : .15;
  const L = f.agvCurve.getLength(); f.agvU = (f.agvU + dt * .22 / L) % 1;
  const q = f.agvCurve.getPointAt(f.agvU), qt = f.agvCurve.getTangentAt(f.agvU);
  f.agv.root.position.set(q.x, 0, q.z); f.agv.root.rotation.y = yaw(qt);
  return t;
}

/* ---------- robots (Two Robots): 가상 공간에서 작동 ---------- */
async function setupRobot(v, key) {
  const s = v.scene; floor(s, 6, 6);
  const a = await instance(key); s.add(a.root); a.root.add(blob(a.size, .6));
  if (key === 'agv') s.add(tape([new THREE.Vector3(-2, 0, 0), new THREE.Vector3(2, 0, 0)], false));
  else { const st = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(.62, .5)), new THREE.LineBasicMaterial({ color: 0x5c85ff })); st.rotation.x = -Math.PI / 2; st.position.set(.25, .003, 0); s.add(st); }
  v.r = { a, key, w: 0, ph: 0, lp: match(a, key === 'amr' ? /^LIFT PLATE|^LIFT RACK/ : /^02 Rack/) };
  v.dim = 1; v.render();
}
function robotTick(v, dt) {
  const r = v.r; if (!r) return;
  const goal = v.active ? 1 : 0; r.w += (goal - r.w) * Math.min(1, dt * 3);
  v.renderer.toneMappingExposure = .35 + .7 * r.w;
  if (v.active) r.ph += dt;
  const T = 6, t = r.ph % T;
  // 앞으로 가서 → 리프트 업/다운 → 돌아옴
  let x = 0, lift = 0;
  if (t < 2) x = .25 * (1 - Math.cos(Math.PI * t / 2)) / 2;
  else if (t < 4) { x = .25; lift = Math.sin(Math.PI * (t - 2) / 2); }
  else x = .25 * (1 + Math.cos(Math.PI * (t - 4) / 2)) / 2;
  x *= r.w; lift *= r.w;
  r.a.root.position.x = x - .1;
  r.lp.forEach(c => c.position.copy(c.userData.p0).addScaledVector(r.a.up, lift * (r.key === 'amr' ? .03 : .02)));
}

/* ---------- assembly / lift ---------- */
function asmTick(v, dt) {
  if (!v.groups) return;
  const ease = t => 1 - Math.pow(1 - t, 3);
  if (v.mode !== 'ex') {
    // 페이지 진입: 아래부터 차곡차곡
    const sp = 1.15; if (v.p < v.target) v.p = Math.min(v.target, v.p + dt * sp);
    v.groups.forEach((g, i) => { const t = Math.max(0, Math.min(1, v.p - i)); const off = (1 - ease(t)) * (.22 + i * .03); g.forEach(c => { c.visible = t > .001; c.position.copy(c.userData.p0).addScaledVector(v.a.up, off); }); });
  } else {
    // 분해/조립: 가운데(바디)를 기준으로 위아래로 펼쳤다가 다시 중심으로
    v.ex += (v.exT - v.ex) * Math.min(1, dt * 3.2);
    v.groups.forEach((g, i) => { const off = (i - 2) * .075 * v.ex; g.forEach(c => { c.visible = true; c.position.copy(c.userData.p0).addScaledVector(v.a.up, off); }); });
    return;
  }
  const step = Math.max(0, Math.min(4, Math.ceil(v.p) - 1));
  if (step !== v.lastStep) { v.lastStep = step; setStep(step); }
}
function setStep(i) {
  $$('#assembly .step').forEach((b, k) => b.classList.toggle('on', k === i));
  const bar = $('#assembly .stepbar'), b = $$('#assembly .step')[i]; if (bar && b) bar.style.top = `calc(${b.style.top} + .375rem)`;
}
const liftTick = (v, dt) => { if (!v.lp) return; v.h += (v.goal - v.h) * Math.min(1, dt * 3); v.lp.forEach(c => c.position.copy(c.userData.p0).addScaledVector(v.a.up, v.h * .03)); };


/* ---------- molding: 언더컷 최소화 — 베이스만, 금형이 위아래로 빠짐 ---------- */
async function setupMold(v) {
  const a = await instance('amr'); v.scene.add(a.root);
  const keep = Object.entries(a.comps).filter(([k]) => /^BASE 베이스/.test(k)).map(([, c]) => c);
  Object.values(a.comps).forEach(c => { c.visible = keep.includes(c); });
  a.root.updateMatrixWorld(true);
  const bb = new THREE.Box3(); keep.forEach(c => bb.expandByObject(c)); const sz = bb.getSize(new THREE.Vector3()), c0 = bb.getCenter(new THREE.Vector3());
  const steel = new THREE.MeshPhysicalMaterial({ color: 0x9aa3ad, metalness: .9, roughness: .28, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide });
  const edgeM = new THREE.LineBasicMaterial({ color: 0xcfd6de, transparent: true, opacity: .7 });
  const mk = (h, y) => { const g = new THREE.BoxGeometry(sz.x * 1.18, h, sz.z * 1.22); const m = new THREE.Mesh(g, steel); const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), edgeM); const grp = new THREE.Group(); grp.add(m, e); grp.position.set(c0.x, y, c0.z); v.scene.add(grp); return grp; };
  const split = bb.max.y; // 파팅 면: 베이스 윗면
  const lower = mk(sz.y + .04, split - (sz.y + .04) / 2), upper = mk(.05, split + .025);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(sz.x * 1.5, sz.z * 1.5), new THREE.MeshBasicMaterial({ color: 0x5c85ff, transparent: true, opacity: .12, side: THREE.DoubleSide, depthWrite: false })); line.rotation.x = -Math.PI / 2; line.position.set(c0.x, split, c0.z); v.scene.add(line);
  v.m = { lower, upper, part: a.root, ly: lower.position.y, uy: upper.position.y, line };
  v.view(v.o.az, v.o.el, v.o.dist, [c0.x, c0.y + .02, c0.z]);
}
function moldTick(v, dt, t) {
  const m = v.m; if (!m) return; const T = 6, k = t % T;
  const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const open = k < 1 ? 0 : k < 2.4 ? ease((k - 1) / 1.4) : k < 4.4 ? 1 : k < 5.6 ? 1 - ease((k - 4.4) / 1.2) : 0;
  m.upper.position.y = m.uy + open * .17; m.lower.position.y = m.ly - open * .13;
  m.part.position.y = open * .012; m.line.material.opacity = .05 + .1 * (1 - open);
}

/* ---------- toward production: 250 / 600 kg × 모듈 4종 ---------- */
const PMAT = (col) => { const r = col.r, g = col.g, b = col.b, mx = Math.max(r, g, b);
  if (r > .5 && g < .1) return M.red; if (r > .7 && g > .3 && b < .1) return M.orange || (M.orange = new THREE.MeshPhysicalMaterial({ color: 0xe07a12, roughness: .35, clearcoat: .5 }));
  if (mx > .85) return M.silver; if (mx > .5) return M.silverL; if (mx > .25) return M.dark; if (mx > .1) return M.dark; return M.black; };
const pRaw = {}, pOff = {}, pMod = {};
const rawProd = name => pRaw[name] ||= loader.loadAsync(`models/prod/${name}.glb`).then(g => { const inner = g.scene; inner.rotation.set(-Math.PI / 2, 0, 0);
  inner.traverse(o => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; if (o.material?.color) o.material = PMAT(o.material.color); }); return inner; });
// 같은 무게의 모든 모듈은 베이스(0번 파일) 기준으로 같은 원점 → 베이스 위치 고정
async function prodModel(w, n) {
  const key = `${w}_${n}`; if (pMod[key]) return pMod[key];
  if (!pOff[w]) { const b0 = await rawProd(`p${w}_0`); const t = new THREE.Group(); const par = b0.parent; t.add(b0); t.updateMatrixWorld(true); const bx = new THREE.Box3().setFromObject(b0); pOff[w] = new THREE.Vector3((bx.min.x + bx.max.x) / 2, bx.min.y, (bx.min.z + bx.max.z) / 2); t.remove(b0); if (par) par.add(b0); }
  const inner = await rawProd(`p${w}_${n}`); const root = new THREE.Group(); root.add(inner); inner.position.set(-pOff[w].x, -pOff[w].y, -pOff[w].z); root.updateMatrixWorld(true);
  return pMod[key] = { root, size: new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()) };
}
const PNAME = [['0'], ['1d', '1u'], ['2'], ['3']];
async function prodShow(v) {
  const w = v.w || '250', m = v.mod ?? -1, key = w + ':' + m; v.key = key;
  const all = await Promise.all(PNAME.map(ns => Promise.all(ns.map(n => prodModel(w, n))))); if (v.key !== key) return;
  v.cur?.forEach(o => v.scene.remove(o.root)); v.blobs?.forEach(b => v.scene.remove(b)); v.blobs = [];
  const maxS = all.flat().reduce((a, o) => a.max(o.size), new THREE.Vector3());
  if (m < 0) {
    // 전체샷: 네 모듈을 나란히
    const gap = maxS.x + .45; v.cur = all.map(g => g[0]);
    v.cur.forEach((o, i) => { o.root.visible = true; o.root.position.set((i - 1.5) * gap, 0, 0); v.scene.add(o.root); const b = blob(o.size, .5); b.position.x = o.root.position.x; v.scene.add(b); v.blobs.push(b); });
    v.view(76, 14, gap * 4 * 1.95 + .6, [0, maxS.y * .42, 0]);
  } else {
    v.cur = all[m]; v.cur.forEach((o, i) => { o.root.visible = i === 0; o.root.position.set(0, 0, 0); v.scene.add(o.root); });
    const b = blob(all[0][0].size, .55); v.scene.add(b); v.blobs.push(b);
    const r = Math.max(maxS.x, maxS.y * 1.15, maxS.z); v.view(v.o.az, v.o.el, r * 2.35 + .5, [0, maxS.y * .42, 0]);
  }
  v.lt = 0;
}
/* ---------- viewer defs ---------- */
const V = {
  coverDrive: { fov: 28, dist: 4.7, az: 78, el: 30, target: [0, 0, .14], shift: [0, .12], shadow: .6, shadowBox: 3, env: .7, key: 2.4, exposure: 1.05, setup: setupDrive, tick: driveTick },
  final: { fov: 30, controls: true, auto: .12, dist: 6.6, az: 68, el: 40, target: [0, 0, 0], shift: [0, .14], shadow: .6, shadowBox: 2.2, env: .7, key: 2.4, exposure: 1.05, setup: setupDrive,
    tick: (v, dt) => { const t = driveTick(v, dt); if (t == null) return; let ph = 0; PH.forEach(([a, b], i) => { if (t >= a && t < b) ph = i; }); if (ph !== v.lastPh) { v.lastPh = ph; $$('#final .phase').forEach((b, i) => b.classList.toggle('on', i === ph)); } const pr = $('#final .prog'); if (pr) pr.style.width = `calc(${(t / v.f.T).toFixed(4)} * 112.5rem)`; } },
  robotAMR: { fov: 26, dist: 1.7, az: 32, el: 16, target: [0, .07, 0], shift: [0, .06], shadow: .5, shadowBox: 1.2, env: .9, key: 2, exposure: .35, setup: v => setupRobot(v, 'amr'), tick: robotTick },
  robotAGV: { fov: 26, dist: 1.7, az: 32, el: 16, target: [0, .07, 0], shift: [0, .06], shadow: .5, shadowBox: 1.2, env: .9, key: 2, exposure: .35, setup: v => setupRobot(v, 'agv'), tick: robotTick },
  specAMR: { still: true, dist: 1.9, az: 325, el: 15, target: [0, .07, 0], shift: [0, 0], shadow: .55, env: .95, key: 2, setup: async v => { const a = await instance('amr'); v.scene.add(a.root); fit(v, a); a.root.add(blob(a.size, .6)); v.render(); } },
  specAGV: { still: true, dist: 1.9, az: 325, el: 15, target: [0, .07, 0], shift: [0, 0], shadow: .55, env: .95, key: 2, setup: async v => { const a = await instance('agv'); v.scene.add(a.root); fit(v, a); a.root.add(blob(a.size, .6)); v.render(); } },
  assembly: { controls: true, dist: 1.05, az: 35, el: 22, target: [0, .1, 0], shadow: .55, env: .95, key: 2,
    setup: async v => { const a = await instance('amr'); v.scene.add(a.root); a.root.add(blob(a.size, .65)); v.a = a;
      const G = [/^BASE 베이스|^BUMPER|^CASTER|^Base Assy|^모터브라켓|^부품114/, null, /^SHELL /, /^LID |^Push Latch/, /^LIFT PLATE|^LIFT RACK|^조립품2-1/];
      const groups = [[], [], [], [], []]; for (const [k, c] of Object.entries(a.comps)) { let gi = 1; G.forEach((re, i) => { if (re && re.test(k)) gi = i; }); groups[gi].push(c); }
      v.groups = groups; groups.forEach(g => g.forEach(c => c.traverse(o => { if (o.isMesh) o.material = o.material.clone(); }))); v.p = 0; v.target = 5; }, tick: asmTick },
  mold: { fov: 20, dist: 1.9, az: 38, el: 26, shadow: .5, shadowBox: .8, env: 1, key: 2.2, setup: setupMold, tick: moldTick },
  prod: { fov: 24, controls: true, dist: 3, az: 38, el: 20, shadow: .5, shadowBox: 3.4, env: 1, key: 2.2, setup: v => prodShow(v),
    tick: (v, dt) => { if (v.cur?.length === 2) { v.lt = (v.lt || 0) + dt; const up = (v.lt % 5) > 2.5; v.cur[0].root.visible = !up; v.cur[1].root.visible = up; } } },
  lift: { controls: true, dist: 1.0, az: 24, el: 20, target: [0, .08, 0], shadow: .55, env: .95, key: 2,
    setup: async v => { const a = await instance('amr'); v.scene.add(a.root); a.root.add(blob(a.size, .65)); v.a = a; v.lp = match(a, /^LIFT PLATE|^LIFT RACK/); v.h = 0; v.goal = 0; }, tick: liftTick }
};
const VI = {}; window.VI = VI;
const vio = new IntersectionObserver(es => es.forEach(e => { const v = e.target._v; if (!v) return; if (e.isIntersecting) { if (!(v.host.closest('.half') && document.getElementById('robots').dataset.spec)) v.start(); } else v.stop(); }), { rootMargin: '5% 0px' });
$$('[data-viewer]').forEach(h => { const o = V[h.dataset.viewer]; if (!o) return; const v = new Viewer(h, o); VI[h.dataset.viewer] = v; h._v = v; vio.observe(h); });

/* ---------- interactions ---------- */
// toggles (generic): one .on per group
$$('.tg').forEach(g => g.addEventListener('click', e => { const b = e.target.closest('.sg'); if (!b) return; $$('.sg', g).forEach(x => x.classList.toggle('on', x === b)); g.dispatchEvent(new CustomEvent('tg', { detail: b.dataset.v })); }));

// two robots: hover → 밝아지고 넓어지고 작동
const halves = $$('#robots .half');
halves.forEach(h => {
  h.addEventListener('mouseenter', () => { $('#robots').dataset.hover = h.dataset.k; const v = VI[h.dataset.k === 'amr' ? 'robotAMR' : 'robotAGV']; if (v) v.active = true; });
  h.addEventListener('mouseleave', () => { $('#robots').dataset.hover = ''; const v = VI[h.dataset.k === 'amr' ? 'robotAMR' : 'robotAGV']; if (v) v.active = false; });
});
function closeSpec() { $('#robots').dataset.spec = ''; VI.robotAMR?.start(); VI.robotAGV?.start(); }
function openSpec(k) { const r = $('#robots'); r.dataset.spec = k; VI.robotAMR?.stop(); VI.robotAGV?.stop(); VI[k === 'amr' ? 'specAMR' : 'specAGV']?.start().then(() => VI[k === 'amr' ? 'specAMR' : 'specAGV'].render()); }
$$('#robots [data-open]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); openSpec(b.dataset.open); }));
$$('#robots [data-tab]').forEach(b => b.addEventListener('click', () => openSpec(b.dataset.tab)));
$$('#robots [data-close]').forEach(b => b.addEventListener('click', closeSpec));

// assembly
const asm = () => VI.assembly;
$$('#assembly .step').forEach((b, i) => b.addEventListener('click', () => { const v = asm(); if (!v?.groups) return; v.target = i + 1; }));
$('#assembly .tg')?.addEventListener('tg', e => { const v = asm(); if (!v?.groups) return; if (v.mode !== 'ex') { v.mode = 'ex'; v.p = 5; v.ex = 0; } v.exT = e.detail === 'explode' ? 1 : 0; });
new IntersectionObserver(es => es.forEach(e => { const v = asm(); if (e.isIntersecting && v?.groups) { v.mode = 'stack'; v.ex = 0; v.exT = 0; v.p = 0; v.target = 5; $$('#assembly .sg').forEach(x => x.classList.toggle('on', x.dataset.v === 'assemble')); } }), { threshold: .6 }).observe($('#assembly'));


// assembly: 하단 부품 칸 클릭 → 그 부품만 남기고 나머지 투명
function asmFocus(i) {
  const v = asm(); if (!v?.groups) return;
  v.focus = v.focus === i ? -1 : i;
  if (v.focus >= 0) { v.target = 5; v.p = Math.max(v.p, 4.99); setStep(v.focus); }
  v.groups.forEach((g, k) => { const ghost = v.focus >= 0 && k !== v.focus; g.forEach(c => c.traverse(o => { if (!o.isMesh) return; const m = o.material; m.transparent = ghost; m.opacity = ghost ? .1 : 1; m.depthWrite = !ghost; o.castShadow = !ghost; m.needsUpdate = true; })); });
  $$('#assembly .asmp').forEach(b => b.classList.toggle('on', +b.dataset.i === v.focus));
}
$$('#assembly .asmp').forEach(b => b.addEventListener('click', () => asmFocus(+b.dataset.i)));
$('#assembly .tg')?.addEventListener('tg', () => { const v = asm(); if (v?.focus >= 0) asmFocus(v.focus); });

// background: + 호버 → 설명 + 그 구간만 밝게
const bgSec = $('#background'), bgImg = $('#background .bgimg');
$$('#background .pin').forEach(p => {
  const on = () => { const a = bgImg.getBoundingClientRect(), b = p.getBoundingClientRect(); const sp = $('.spot', bgImg); sp.style.setProperty('--x', `${b.left + b.width / 2 - a.left}px`); sp.style.setProperty('--y', `${b.top + b.height / 2 - a.top}px`); bgSec.classList.add('hov'); };
  const off = () => bgSec.classList.remove('hov');
  p.addEventListener('mouseenter', on); p.addEventListener('focus', on); p.addEventListener('mouseleave', off); p.addEventListener('blur', off);
});
// lift
$('#lift .tg[data-g="lift"]')?.addEventListener('tg', e => { const v = VI.lift; if (v) v.goal = e.detail === 'up' ? 1 : 0; });
$('#lift .tg[data-g="res"]')?.addEventListener('tg', e => $$('#lift .res-img').forEach(r => r.classList.toggle('on', r.dataset.r === e.detail)));

// final phases
$$('#final .phase').forEach((b, i) => b.addEventListener('click', () => { const v = VI.final; if (v?.f) v.f.ft = PH[i][0] + .01; }));

// molding tabs
$$('#molding .mtab').forEach(b => b.addEventListener('click', () => {
  $$('#molding .mtab').forEach(x => x.classList.toggle('on', x === b));
  const bar = $('#molding .mbar'); bar.style.left = b.style.left; bar.style.width = b.style.width;
  $$('#molding .pane').forEach(p => p.classList.toggle('on', p.dataset.p === b.dataset.p));
}));

// hw toggle
$('#hw .tg')?.addEventListener('tg', e => { const k = e.detail; $('#dgAMR').classList.toggle('on', k === 'amr'); $('#dgAGV').classList.toggle('on', k === 'agv'); $$('#hw .part').forEach(p => { p.classList.toggle('off', p.dataset.k !== 'com' && p.dataset.k !== k); const alt = p.dataset[k]; if (alt) { const [t, d] = alt.split('|'); $('b', p).textContent = t; $('span', p).textContent = d; } }); });
// 진입할 때마다 AMR 기준으로 시작
new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.intersectionRatio < .2) { const t = $('#hw .tg'); $$('.sg', t).forEach(b => b.classList.toggle('on', b.dataset.v === 'amr')); t.dispatchEvent(new CustomEvent('tg', { detail: 'amr' })); } }), { threshold: [0, .1] }).observe($('#hw'));

// drawings lightbox
const DW = $$('#drawings [data-dw]'); let di = 0; const lb = $('#lb');
const LBL = DW.map(d => ({ src: d.dataset.dw, t: d.dataset.t }));
LBL.push({ src: 'img/dwg_agv_base.webp', t: 'AGV · Base ver10 단품도' });
function showD(i) { di = (i + LBL.length) % LBL.length; $('img', lb).src = LBL[di].src; $('.t', lb).textContent = LBL[di].t; lb.classList.add('on'); }
DW.forEach((d, i) => d.addEventListener('click', () => showD(i)));
$('.x', lb).onclick = () => lb.classList.remove('on'); $('.p', lb).onclick = () => showD(di - 1); $('.n', lb).onclick = () => showD(di + 1);
lb.addEventListener('click', e => { if (e.target === lb) lb.classList.remove('on'); });

// nav / keys / present
const SECS = $$('main > section');
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { const ch = e.target.dataset.ch; $$('#nav [data-ch]').forEach(b => b.classList.toggle('on', b.dataset.ch === ch)); } }), { threshold: .55 });
SECS.forEach(s => io.observe(s));
$$('#nav [data-go]').forEach(b => b.addEventListener('click', () => document.getElementById(b.dataset.go).scrollIntoView()));
const cur = () => { const y = scrollY + innerHeight / 2; let i = 0; SECS.forEach((s, k) => { if (s.offsetTop <= y) i = k; }); return i; };
addEventListener('keydown', e => {
  if (lb.classList.contains('on')) { if (e.key === 'Escape') lb.classList.remove('on'); if (e.key === 'ArrowRight') showD(di + 1); if (e.key === 'ArrowLeft') showD(di - 1); return; }
  if (e.key === 'Escape' && $('#robots').dataset.spec) closeSpec();
  if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); SECS[Math.min(cur() + 1, SECS.length - 1)].scrollIntoView(); }
  if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); SECS[Math.max(cur() - 1, 0)].scrollIntoView(); }
});
$('#present').addEventListener('click', () => { try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) { } });

/* ---------- intro loader ---------- */
const intro = $('#intro');
let introDone = false;
function revealCover() { introDone = true; $('#cover').classList.add('in'); }
(function runIntro() {
  if (!intro) { revealCover(); return; }
  const ic = $('#ic'), bar = $('.bar i', intro), t0 = performance.now();
  Promise.all([getModel('amr'), getModel('agv')]).catch(() => {});
  let shown = 0;
  const step = now => {
    const el = now - t0, real = (LP.amr + LP.agv) / 2;
    const target = el > 9000 ? 100 : Math.min(real * 100, el / 16);
    shown += (Math.max(target, shown) - shown) * .18; if (target >= 100 && shown > 96) shown = 100;
    ic.textContent = String(Math.floor(shown)).padStart(3, '0'); bar.style.transform = `scaleX(${shown / 100})`;
    if (shown < 100) return requestAnimationFrame(step);
    setTimeout(() => { intro.classList.add('done'); setTimeout(() => { intro.classList.add('open'); setTimeout(revealCover, 350); setTimeout(() => intro.classList.add('gone'), 1300); }, 350); }, 200);
  };
  requestAnimationFrame(step);
})();

/* ---------- text reveal per section ---------- */
$$('#gantt .r').forEach(r => { if (r.style.height.startsWith('0.875')) { r.classList.add('gb'); r.style.setProperty('--d', `${(.2 + (parseFloat(r.style.top) - 26) * .02).toFixed(2)}s`); } });
$$('#gantt .ms').forEach(m => m.style.setProperty('--d', `${(.3 + (parseFloat(m.style.left) - 28) * .012).toFixed(2)}s`));
const rv = new IntersectionObserver(es => es.forEach(e => { const sec = e.target; if (sec.id === 'cover' && !introDone) return; if (e.intersectionRatio >= .3) sec.classList.add('in'); else if (e.intersectionRatio === 0) sec.classList.remove('in'); }), { threshold: [0, .3] });
SECS.forEach(s => rv.observe(s));

/* ---------- Q&A accordion (하나만 열림, 진입 시 모두 접힘) ---------- */
const QI = $$('#qa .qi');
function qaSet(open) { QI.forEach(q => { const on = q === open; q.classList.toggle('open', on); $('.qq', q).setAttribute('aria-expanded', on); $('.qq i', q).textContent = on ? '−' : '+'; }); }
QI.forEach(q => $('.qq', q).addEventListener('click', () => qaSet(q.classList.contains('open') ? null : q)));
new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.intersectionRatio < .2) qaSet(null); }), { threshold: [0, .1] }).observe($('#qa'));

/* ---------- present state ---------- */
document.addEventListener('fullscreenchange', () => { const p = $('#present'), on = !!document.fullscreenElement; p.classList.toggle('on', on); p.textContent = on ? 'Exit' : 'Present'; });

/* ---------- home ---------- */
$('#home')?.addEventListener('click', () => $('#cover').scrollIntoView({ behavior: 'smooth' }));
if (location.hash) history.replaceState(null, '', location.pathname);
scrollTo(0, 0);

/* ---------- production UI ---------- */
$$('#production .pmod').forEach(b => b.addEventListener('click', () => { const v = VI.prod; const m = +b.dataset.m; const back = b.classList.contains('on'); $$('#production .pmod').forEach(x => x.classList.toggle('on', !back && x === b)); if (!v) return; v.mod = back ? -1 : m; if (v.renderer) prodShow(v); }));
$('#production .tg')?.addEventListener('tg', e => { const v = VI.prod; if (!v) return; v.w = e.detail; if (v.renderer) prodShow(v); });
// 진입할 때마다 전체샷
new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.intersectionRatio < .2) { $$('#production .pmod').forEach(x => x.classList.remove('on')); const v = VI.prod; if (v) { v.mod = -1; if (v.renderer) prodShow(v); } } }), { threshold: [0, .1] }).observe($('#production'));
