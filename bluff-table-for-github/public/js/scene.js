
// Bluff Table — 3D saloon scene. Everything is procedural: no external models,
// images or audio files. The HUD is plain DOM layered above this canvas.
import * as THREE from '/vendor/three/three.module.js';
import {
  makeFeltTexture, makeWallTexture, makeFloorTexture, makePanelTexture, makeBarFrontTexture,
  makePosterTexture, makeNeonTexture, makeChalkboardTexture, getCardFrontTexture, getCardBackTexture,
  makeSmokeTexture, makeLightConeTexture,
} from './textures.js';
import { createCharacter } from './characters.js';

// Visual seat positions (index 0 is "you", seated at the camera).
const SEATS_DESKTOP = [
  new THREE.Vector3(0, 0, 2.9),
  new THREE.Vector3(1.72, 0, -0.85),
  new THREE.Vector3(0, 0, -2.5),
  new THREE.Vector3(-1.72, 0, -0.85),
];
const SEATS_MID = [
  new THREE.Vector3(0, 0, 2.9),
  new THREE.Vector3(1.38, 0, -1.32),
  new THREE.Vector3(0, 0, -2.5),
  new THREE.Vector3(-1.38, 0, -1.32),
];
const SEATS_PORTRAIT = [
  new THREE.Vector3(0, 0, 2.9),
  new THREE.Vector3(0.98, 0, -1.66),
  new THREE.Vector3(0, 0, -2.5),
  new THREE.Vector3(-0.98, 0, -1.66),
];
const TABLE_CENTER = new THREE.Vector3(0, 0, -0.05);
const TABLE_TOP = 0.9;
const PILE_POS = new THREE.Vector3(0, TABLE_TOP + 0.008, -0.05);

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createScene(canvas, options = {}) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = options.exposure ?? 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0605);
  scene.fog = new THREE.FogExp2(0x160c07, 0.05);

  const camera = new THREE.PerspectiveCamera(47, 16 / 9, 0.08, 60);
  scene.add(camera);
  const baseCamPos = new THREE.Vector3(0, 1.62, 2.88);
  const baseLook = new THREE.Vector3(0, 1.07, -0.42);
  camera.position.copy(baseCamPos);
  camera.lookAt(baseLook);

  // Spectator camera: when the viewer is out of the game, the camera lifts up
  // over the table so they watch the remaining players from above.
  const specCamPos = new THREE.Vector3(0, 3.25, 2.35);
  const specLook = new THREE.Vector3(0, 0.86, -0.28);
  let spectator = false;
  let specBlend = 0;

  let seats = SEATS_DESKTOP;

  // ================================================================ LIGHTS
  const hemi = new THREE.HemisphereLight(0xffc78f, 0x1a0f0b, 0.55);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0x6a4632, 0.55));

  const key = new THREE.SpotLight(0xffb36b, 90, 14, 0.7, 0.65, 2);
  key.position.set(0.15, 3.6, 0.6);
  key.target.position.set(0, 0.9, -0.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 9;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.025;
  scene.add(key, key.target);

  const frontFill = new THREE.DirectionalLight(0xffd6ad, 0.55);
  frontFill.position.set(0.8, 2.3, 4.6);
  scene.add(frontFill);

  const coolRim = new THREE.DirectionalLight(0x6d8fd8, 0.55);
  coolRim.position.set(-1.6, 3.2, -5);
  scene.add(coolRim);

  const neonLight = new THREE.PointLight(0xff8a3a, 28, 11, 2);
  neonLight.position.set(0, 3.05, -4.0);
  scene.add(neonLight);

  for (const sx of [-1, 1]) {
    const pl = new THREE.PointLight(0xffb066, 9, 7, 2);
    pl.position.set(sx * 2.35, 2.1, -2.05);
    scene.add(pl);
  }

  const candleLight = new THREE.PointLight(0xff9a45, 2.6, 3.4, 2);
  candleLight.position.set(-1.02, 1.14, -0.68);
  scene.add(candleLight);

  // ============================================================ ENVIRONMENT
  const env = new THREE.Group();
  scene.add(env);

  const floorMat = new THREE.MeshStandardMaterial({ map: makeFloorTexture(), roughness: 0.82, metalness: 0.04 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 15), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -1);
  floor.receiveShadow = true;
  env.add(floor);

  const wallMat = new THREE.MeshStandardMaterial({ map: makeWallTexture([2.2, 1]), roughness: 0.88 });
  const wallSideMat = new THREE.MeshStandardMaterial({ map: makeWallTexture([2, 1]), roughness: 0.88 });
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(15, 5.4), wallMat);
  backWall.position.set(0, 2.7, -5.05);
  backWall.receiveShadow = true;
  env.add(backWall);
  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 5.4), wallSideMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-7.5, 2.7, 0.9);
  env.add(leftWall);
  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 5.4), wallSideMat);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(7.5, 2.7, 0.9);
  env.add(rightWall);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(15, 12), new THREE.MeshStandardMaterial({ color: 0x0d0806, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 5.4, -0.6);
  env.add(ceiling);
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x24150d, roughness: 0.9 });
  for (const bz of [-4.2, -2.3, -0.4, 1.5]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(15, 0.24, 0.3), beamMat);
    beam.position.set(0, 5.15, bz);
    env.add(beam);
  }

  // wainscot + chair rail
  const panelMat = new THREE.MeshStandardMaterial({ map: makePanelTexture(), roughness: 0.7 });
  const wainscot = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.25), panelMat);
  wainscot.position.set(0, 0.625, -5.0);
  env.add(wainscot);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(15, 0.09, 0.12), new THREE.MeshStandardMaterial({ color: 0x5a3720, roughness: 0.5 }));
  rail.position.set(0, 1.27, -4.95);
  env.add(rail);
  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.25), panelMat);
    sw.rotation.y = -side * Math.PI / 2;
    sw.position.set(side * 7.45, 0.625, 0.9);
    env.add(sw);
    const sr = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 12), rail.material);
    sr.position.set(side * 7.42, 1.27, 0.9);
    env.add(sr);
  }

  // ------------------------------------------------------------- back bar
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x2c1a10, roughness: 0.55, metalness: 0.05 });
  const glossyWood = new THREE.MeshStandardMaterial({ color: 0x4b2a16, roughness: 0.32, metalness: 0.08 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9963f, roughness: 0.32, metalness: 0.8 });

  const barFrontMat = new THREE.MeshStandardMaterial({ map: makeBarFrontTexture(), roughness: 0.55, metalness: 0.05 });
  const barBody = new THREE.Mesh(new THREE.BoxGeometry(6.7, 1.4, 0.7), [darkWood, darkWood, darkWood, darkWood, barFrontMat, darkWood]);
  barBody.position.set(0, 0.7, -4.5);
  barBody.castShadow = true;
  barBody.receiveShadow = true;
  env.add(barBody);
  const barTop = new THREE.Mesh(new THREE.BoxGeometry(6.95, 0.11, 0.86), glossyWood);
  barTop.position.set(0, 1.455, -4.46);
  barTop.castShadow = true;
  barTop.receiveShadow = true;
  env.add(barTop);
  const barEdge = new THREE.Mesh(new THREE.BoxGeometry(6.95, 0.035, 0.035), brass);
  barEdge.position.set(0, 1.41, -4.02);
  env.add(barEdge);

  // backlit shelf unit
  const glowPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(6.1, 1.72),
    new THREE.MeshBasicMaterial({ color: 0x4a2410, toneMapped: false }),
  );
  glowPanel.position.set(0, 2.5, -5.0);
  env.add(glowPanel);

  const shelfFrameMat = new THREE.MeshStandardMaterial({ color: 0x3a2113, roughness: 0.5 });
  for (const sx of [-3.3, 3.3]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.25, 0.2), shelfFrameMat);
    post.position.set(sx, 2.5, -4.86);
    post.castShadow = true;
    env.add(post);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.1, 0.035), brass);
    strip.position.set(sx * 0.955, 2.5, -4.75);
    env.add(strip);
  }
  for (const fy of [1.34, 3.58]) {
    const railBar = new THREE.Mesh(new THREE.BoxGeometry(6.78, 0.16, 0.24), shelfFrameMat);
    railBar.position.set(0, fy, -4.86);
    env.add(railBar);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.035, 0.03), brass);
    trim.position.set(0, fy + (fy > 2 ? -0.05 : 0.05), -4.73);
    env.add(trim);
  }
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x4a2a17, roughness: 0.45 });
  const shelfYs = [1.78, 2.3, 2.82, 3.28];
  for (const sy of shelfYs) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(6.42, 0.055, 0.44), shelfMat);
    shelf.position.set(0, sy, -4.88);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    env.add(shelf);
  }

  // bottles
  const bottleColors = [0x2f6b3a, 0x8a3a1c, 0x3c4c8f, 0xb8862f, 0x6b2a4a, 0x2a7d86, 0x9a4a12, 0x59722b, 0xa33128];
  const labelColors = [0xe6d6b0, 0xc23a32, 0x1e2a44, 0xd9a441, 0x2f5a3a];
  function makeBottle(rand) {
    const g = new THREE.Group();
    const color = bottleColors[Math.floor(rand() * bottleColors.length)];
    const h = 0.3 + rand() * 0.13;
    const r = 0.062 + rand() * 0.028;
    const glass = new THREE.MeshStandardMaterial({
      color, roughness: 0.16, metalness: 0.1, transparent: true, opacity: 0.86,
      emissive: new THREE.Color(color).multiplyScalar(0.22),
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 14), glass);
    body.position.y = h / 2;
    g.add(body);
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.36, r, 0.1, 14), glass);
    shoulder.position.y = h + 0.05;
    g.add(shoulder);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.33, r * 0.37, 0.17, 12), glass);
    neck.position.y = h + 0.18;
    g.add(neck);
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.36, r * 0.36, 0.035, 10), new THREE.MeshStandardMaterial({ color: 0xc9a36b, roughness: 0.9 }));
    cork.position.y = h + 0.275;
    g.add(cork);
    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(r + 0.004, r + 0.004, h * 0.44, 14, 1, true),
      new THREE.MeshStandardMaterial({ color: labelColors[Math.floor(rand() * labelColors.length)], roughness: 0.85 }),
    );
    label.position.y = h * 0.48;
    g.add(label);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  const rand = seeded(20260417);
  for (let s = 0; s < shelfYs.length; s += 1) {
    const sy = shelfYs[s] + 0.03;
    let x = -3.02 + rand() * 0.2;
    while (x < 3.0) {
      const bottle = makeBottle(rand);
      bottle.position.set(x, sy, -4.86 - rand() * 0.08);
      bottle.rotation.y = rand() * Math.PI * 2;
      env.add(bottle);
      x += 0.2 + rand() * 0.11;
    }
  }
  // bottles on the counter top
  for (const x of [-2.75, -2.45, -1.4, 1.55, 2.35, 2.7]) {
    const bottle = makeBottle(rand);
    bottle.scale.setScalar(1.22);
    bottle.position.set(x, 1.51, -4.52 - rand() * 0.14);
    env.add(bottle);
  }
  // a few glasses on the bar
  const barGlassMat = new THREE.MeshPhysicalMaterial({ color: 0xdde8ef, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.32, side: THREE.DoubleSide });
  for (const x of [-2.1, -0.75, 0.9, 2.05]) {
    const gl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.14, 16, 1, true), barGlassMat);
    gl.position.set(x, 1.58, -4.28);
    env.add(gl);
  }

  // neon sign
  const neon = new THREE.Mesh(
    new THREE.PlaneGeometry(4.35, 1.09),
    new THREE.MeshBasicMaterial({ map: makeNeonTexture(), transparent: true, depthWrite: false, toneMapped: false }),
  );
  neon.position.set(0, 3.2, -4.72);
  env.add(neon);
  const neonBoard = new THREE.Mesh(new THREE.BoxGeometry(4.75, 1.28, 0.06), new THREE.MeshStandardMaterial({ color: 0x120b08, roughness: 0.85 }));
  neonBoard.position.set(0, 3.2, -4.78);
  env.add(neonBoard);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeSmokeTexture(), color: 0xff7a2e, transparent: true, opacity: 0.32,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  halo.scale.set(6.4, 2.0, 1);
  halo.position.set(0, 3.2, -4.7);
  env.add(halo);
  env.remove(glowPanel); // shelves sit in front of the wall; the halo supplies the warmth
  env.remove(neonBoard);

  // posters & chalkboard on the back wall, flanking the bar
  function hangPlane(tex, w, h, x, y, frameColor = 0x2a170d) {
    const grp = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.05), new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.55 }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86 }));
    face.position.z = 0.028;
    grp.add(back, face);
    grp.position.set(x, y, -4.92);
    env.add(grp);
    return grp;
  }
  hangPlane(makePosterTexture('NO PEEKING', 'The walls have eyes. So does the bartender.', 'Ace', 5), 1.3, 1.72, -4.55, 2.55);
  hangPlane(makePosterTexture('SIX CHAMBERS', 'One round is real. Five are blanks.', 'Queen', 9), 1.02, 1.35, 4.55, 2.18);
  hangPlane(makeChalkboardTexture(), 1.6, 0.8, 4.55, 3.2, 0x3a2113);
  hangPlane(makePosterTexture('TRUST NO ONE', 'Count the cards. Then count them again.', 'King', 14), 0.82, 1.08, -3.95, 3.85);

  // ------------------------------------------------------------- pendant lamps
  const lampCones = [];
  const coneTex = makeLightConeTexture();
  function makePendant(x, y, z) {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 2.4, 8), brass);
    rod.position.y = 1.2;
    grp.add(rod);
    const shadeTex = new THREE.MeshStandardMaterial({ color: 0x1f3a30, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide });
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.27, 0.24, 28, 1, true), shadeTex);
    shade.position.y = 0.02;
    grp.add(shade);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.018, 8, 32), brass);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.1;
    grp.add(rim);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe2b0, toneMapped: false }));
    bulb.position.y = -0.04;
    grp.add(bulb);
    const cone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 1.05, 1.95, 32, 1, true),
      new THREE.MeshBasicMaterial({
        map: coneTex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      }),
    );
    cone.position.y = -1.1;
    grp.add(cone);
    lampCones.push(cone);
    env.add(grp);
    return grp;
  }
  const pendants = [makePendant(-2.35, 2.2, -2.05), makePendant(2.35, 2.2, -2.05)];

  // ------------------------------------------------------------- dust motes
  const dustCount = 240;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i += 1) {
    dustPos[i * 3] = (Math.random() - 0.5) * 10;
    dustPos[i * 3 + 1] = 0.9 + Math.random() * 2.7;
    dustPos[i * 3 + 2] = -4.6 + Math.random() * 7;
    dustSeed[i] = Math.random() * Math.PI * 2;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    map: makeSmokeTexture(), color: 0xffd9a0, size: 0.035, transparent: true, opacity: 0.5,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
  }));
  scene.add(dust);

  // ================================================================== TABLE
  const table = new THREE.Group();
  scene.add(table);
  const feltMat = new THREE.MeshStandardMaterial({ map: makeFeltTexture(), roughness: 0.94, metalness: 0 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x3d2213, roughness: 0.3, metalness: 0.12 });
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.1, 72), [rimMat, feltMat, darkWood]);
  tableTop.position.y = TABLE_TOP - 0.05;
  tableTop.receiveShadow = true;
  tableTop.castShadow = true;
  table.add(tableTop);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.66, 0.085, 18, 96), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = TABLE_TOP - 0.02;
  rim.castShadow = true;
  rim.receiveShadow = true;
  table.add(rim);
  const rimLower = new THREE.Mesh(new THREE.TorusGeometry(1.66, 0.04, 12, 96), darkWood);
  rimLower.rotation.x = Math.PI / 2;
  rimLower.position.y = TABLE_TOP - 0.16;
  table.add(rimLower);
  const inlay = new THREE.Mesh(new THREE.TorusGeometry(1.545, 0.014, 10, 96), brass);
  inlay.rotation.x = Math.PI / 2;
  inlay.position.y = TABLE_TOP + 0.004;
  table.add(inlay);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.05, TABLE_TOP - 0.15, 32), darkWood);
  pedestal.position.y = (TABLE_TOP - 0.15) / 2;
  pedestal.castShadow = true;
  table.add(pedestal);
  const pedRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 10, 48), brass);
  pedRing.rotation.x = Math.PI / 2;
  pedRing.position.y = 0.62;
  table.add(pedRing);

  // props: candle, chips, tumblers
  const candle = new THREE.Group();
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, 0.028, 24), brass);
  dish.position.y = TABLE_TOP + 0.014;
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, 0.16, 18), new THREE.MeshStandardMaterial({ color: 0xe8d5ac, roughness: 0.6, emissive: 0x3a2408, emissiveIntensity: 0.5 }));
  wax.position.y = TABLE_TOP + 0.1;
  wax.castShadow = true;
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd88a, toneMapped: false });
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), flameMat);
  flame.scale.set(1, 1.8, 1);
  flame.position.y = TABLE_TOP + 0.215;
  candle.add(dish, wax, flame);
  candle.position.set(-1.02, 0, -0.68);
  table.add(candle);

  const chipGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.021, 20);
  const chipMats = [0xb3262e, 0x1b1b22, 0xd9a441, 0xe9dcc0, 0x2f5d8a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.05 }));
  const randChips = seeded(88);
  const chipStacks = [[1.08, 0.58, 6], [1.19, 0.47, 3], [-1.14, 0.3, 5], [-1.03, 0.42, 2], [0.3, 1.26, 3], [-0.45, 1.18, 2]];
  for (const [x, z, h] of chipStacks) {
    const color = chipMats[Math.floor(randChips() * chipMats.length)];
    for (let i = 0; i < h; i += 1) {
      const chip = new THREE.Mesh(chipGeo, color);
      chip.position.set(x + (randChips() - 0.5) * 0.012, TABLE_TOP + 0.0105 + i * 0.021, z + (randChips() - 0.5) * 0.012);
      chip.rotation.y = randChips() * 3;
      chip.castShadow = true;
      table.add(chip);
    }
  }

  const tumblerGlassMat = new THREE.MeshPhysicalMaterial({ color: 0xdde8ef, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.3, side: THREE.DoubleSide });
  const whiskeyMat = new THREE.MeshStandardMaterial({ color: 0x9a4a12, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.9, emissive: 0x3a1500, emissiveIntensity: 0.7 });
  function makeGlass() {
    const g = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.046, 0.14, 18, 1, true), tumblerGlassMat);
    glass.position.y = 0.07;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 18), tumblerGlassMat);
    base.position.y = 0.008;
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.07, 16), whiskeyMat);
    liquid.position.y = 0.052;
    g.add(glass, base, liquid);
    return g;
  }
  const glassProps = [null, makeGlass(), makeGlass(), makeGlass()];
  for (const g of glassProps) if (g) table.add(g);

  // ================================================================= CHAIRS
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x3a2114, roughness: 0.42, metalness: 0.06 });
  const chairLeather = new THREE.MeshStandardMaterial({ color: 0x5a1f22, roughness: 0.6 });
  function makeChair() {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.1, 0.74), chairLeather);
    seat.position.set(0, 0.52, -0.18);
    seat.castShadow = true;
    g.add(seat);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.07, 0.82), chairMat);
    frame.position.set(0, 0.45, -0.18);
    g.add(frame);
    for (const lx of [-0.36, 0.36]) for (const lz of [-0.5, 0.14]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.44, 10), chairMat);
      leg.position.set(lx, 0.22, lz - 0.18);
      leg.castShadow = true;
      g.add(leg);
    }
    for (const px of [-0.36, 0.36]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.05, 0.075), chairMat);
      post.position.set(px, 1.0, -0.55);
      post.castShadow = true;
      g.add(post);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), brass);
      knob.position.set(px, 1.56, -0.55);
      g.add(knob);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.85, 0.075), chairLeather);
    back.position.set(0, 1.06, -0.565);
    back.castShadow = true;
    g.add(back);
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.11, 0.11), chairMat);
    topRail.position.set(0, 1.5, -0.55);
    g.add(topRail);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.035, 0.085), brass);
    trim.position.set(0, 1.3, -0.515);
    g.add(trim);
    return g;
  }
  const chairs = [null, makeChair(), makeChair(), makeChair()];
  for (const c of chairs) if (c) scene.add(c);

  // ============================================================= CARD ASSETS
  const cardEdgeMat = new THREE.MeshStandardMaterial({ color: 0xd8c7a2, roughness: 0.9 });
  const backMat = new THREE.MeshStandardMaterial({ map: getCardBackTexture(), roughness: 0.76 });
  const faceMats = new Map();
  const faceMat = (rank) => {
    if (!faceMats.has(rank)) {
      faceMats.set(rank, new THREE.MeshStandardMaterial({ map: getCardFrontTexture(rank), roughness: 0.7 }));
    }
    return faceMats.get(rank);
  };
  const backOnlyMats = [cardEdgeMat, cardEdgeMat, cardEdgeMat, cardEdgeMat, backMat, backMat];
  const cardGeo = new THREE.BoxGeometry(0.3, 0.42, 0.008);

  // table-pile (pending claim) & reveal groups live in world space
  const pileGroup = new THREE.Group();
  scene.add(pileGroup);
  const revealGroup = new THREE.Group();
  scene.add(revealGroup);
  let pileSig = '';
  let revealSig = '';
  let revealStart = -10;
  let revealEntries = [];

  // turn halo
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85, toneMapped: false });
  const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.016, 8, 56), haloMat);
  const haloInner = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.007, 8, 48), haloMat);
  haloRing.rotation.x = -Math.PI / 2;
  haloInner.rotation.x = -Math.PI / 2;
  const turnHalo = new THREE.Group();
  turnHalo.add(haloRing, haloInner);
  turnHalo.visible = false;
  scene.add(turnHalo);

  // ============================================================ HAND OF CARDS
  const handGroup = new THREE.Group();
  camera.add(handGroup);
  const handLight = new THREE.PointLight(0xffe2be, 1.6, 3.5, 2);
  handLight.position.set(0, 0.15, 0.35);
  camera.add(handLight);

  const handGlowGeo = new THREE.PlaneGeometry(0.4, 0.54);
  const handGlowMat = new THREE.MeshBasicMaterial({
    map: makeSmokeTexture(), color: 0xffb347, transparent: true, opacity: 0.7,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  let handCards = [];
  const interactive = [];
  let hoveredId = null;
  let handSig = '';
  let tightHand = false;

  function disposeGroup(group) {
    for (const child of Array.from(group.children)) {
      group.remove(child);
      if (child.isMesh) {
        if (child.material && child.material.map && child.material !== handGlowMat && !faceMats.has(child.userData.rank || '')) {
          // Keep shared card textures; procedural one-off textures are tiny, let GC handle JS side.
        }
      }
    }
  }

  function rebuildHand(hand) {
    disposeGroup(handGroup);
    handCards = [];
    interactive.length = 0;
    hand.forEach((card, i) => {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(cardGeo, [cardEdgeMat, cardEdgeMat, cardEdgeMat, cardEdgeMat, faceMat(card.rank), backMat]);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.userData.cardId = card.id;
      const glow = new THREE.Mesh(handGlowGeo, handGlowMat.clone());
      glow.position.set(0, 0, -0.012);
      group.add(mesh, glow);
      handGroup.add(group);
      const entry = {
        id: card.id, rank: card.rank, group, mesh, glow, index: i,
        selected: false, lift: 0, targetLift: 0, glowT: 0,
        baseX: 0, baseY: 0, baseZ: 0, baseRZ: 0,
      };
      handCards.push(entry);
      interactive.push(mesh);
    });
    layoutHand();
  }

  function layoutHand() {
    const n = handCards.length;
    if (!n) return;
    const spacing = tightHand ? 0.2 : 0.262;
    const total = (n - 1) * spacing;
    handCards.forEach((c, i) => {
      const k = n > 1 ? i / (n - 1) - 0.5 : 0;
      c.baseX = k * total;
      c.baseY = -k * k * 0.24; // arc: outer cards sit slightly lower
      c.baseZ = -Math.abs(k) * 0.12;
      c.baseRZ = -k * (tightHand ? 0.22 : 0.26);
    });
  }

  // ============================================================ CHARACTERS
  const chars = new Map();
  const opposite = [null, null, null, null];
  let rosterSig = '';
  let prevChambers = new Map();
  let prevRevealKey = '';
  let prevPhase = '';
  let prevTurnId = null;
  let currentState = null;

  function seatPoseFor(k) {
    // inward-facing unit vector for visual seat k
    const seat = seats[k];
    const dx = TABLE_CENTER.x - seat.x;
    const dz = TABLE_CENTER.z - seat.z;
    const len = Math.hypot(dx, dz) || 1;
    return { seat, inX: dx / len, inZ: dz / len, facing: Math.atan2(dx, dz) };
  }

  function applySeats() {
    for (let k = 1; k <= 3; k += 1) {
      const pose = seatPoseFor(k);
      if (chairs[k]) {
        const back = 0.34;
        chairs[k].position.set(pose.seat.x - pose.inX * back, 0, pose.seat.z - pose.inZ * back);
        chairs[k].rotation.y = pose.facing;
      }
    }
    for (const entry of chars.values()) {
      const pose = seatPoseFor(entry.seatIndex);
      entry.baseX = pose.seat.x;
      entry.baseZ = pose.seat.z;
      entry.facing = pose.facing;
      entry.group.rotation.y = pose.facing;
      entry.group.position.x = pose.seat.x;
      entry.group.position.z = pose.seat.z;
      // own stack sits on the felt in front of the player
      const pose2 = pose;
      entry.stackPos = new THREE.Vector3(
        TABLE_CENTER.x + (pose2.seat.x - TABLE_CENTER.x) * 0.56,
        TABLE_TOP,
        TABLE_CENTER.z + (pose2.seat.z - TABLE_CENTER.z) * 0.56,
      );
      const dist = Math.hypot(pose2.seat.x - TABLE_CENTER.x, pose2.seat.z - TABLE_CENTER.z);
      const wanted = 1.44;
      const f = Math.min(1, wanted / dist);
      entry.stackPos.set(
        TABLE_CENTER.x + (pose2.seat.x - TABLE_CENTER.x) * f,
        TABLE_TOP,
        TABLE_CENTER.z + (pose2.seat.z - TABLE_CENTER.z) * f,
      );
      if (entry.stack) entry.stack.position.copy(entry.stackPos);
      rebuildStack(entry);
    }
    // glasses beside each opponent's play zone
    for (let k = 1; k <= 3; k += 1) {
      const g = glassProps[k];
      if (!g) continue;
      const pose = seatPoseFor(k);
      const dist = Math.hypot(pose.seat.x - TABLE_CENTER.x, pose.seat.z - TABLE_CENTER.z);
      const f = Math.min(1, 1.36 / dist);
      const px = TABLE_CENTER.x + (pose.seat.x - TABLE_CENTER.x) * f;
      const pz = TABLE_CENTER.z + (pose.seat.z - TABLE_CENTER.z) * f;
      // nudge sideways (perpendicular in XZ)
      g.position.set(px - pose.inZ * 0.2, TABLE_TOP, pz + pose.inX * 0.2);
    }
  }

  function rebuildStack(entry) {
    if (!entry.stack) return;
    disposeGroup(entry.stack);
    const sig = `${entry.seatIndex}:${entry.cardCount}`;
    if (entry.stackSig === sig) return;
    entry.stackSig = sig;
    if (!entry.group.visible || entry.cardCount <= 0) return;
    const maxShow = Math.min(entry.cardCount, 9);
    for (let i = 0; i < maxShow; i += 1) {
      const m = new THREE.Mesh(cardGeo, backOnlyMats);
      m.rotation.x = Math.PI / 2;
      m.rotation.z = ((i * 37) % 11) / 11 * 0.16 - 0.08;
      m.position.set(((i * 53) % 7 - 3) * 0.006, 0.011 + i * 0.011, ((i * 29) % 5 - 2) * 0.006);
      m.scale.setScalar(0.84);
      m.castShadow = true;
      entry.stack.add(m);
    }
  }

  function createEntry(player, seatIndex) {
    const group = createCharacter(player.avatar);
    const pose = seatPoseFor(seatIndex);
    group.rotation.y = pose.facing;
    scene.add(group);
    const anchor = new THREE.Object3D();
    anchor.position.set(0, 2.08, 0);
    group.add(anchor);
    const stack = new THREE.Group();
    scene.add(stack);
    const entry = {
      playerId: player.id, avatar: player.avatar, seatIndex,
      group, head: group.userData.head, anchor, stack,
      baseX: pose.seat.x, baseZ: pose.seat.z, facing: pose.facing,
      phase: Math.random() * 6, slump: 0, targetSlump: 0, jump: 0, lean: 0, turn: 0,
      shake: 0, cardCount: 0, stackSig: '', stackPos: new THREE.Vector3(),
      connected: true, chambers: 6, eliminated: false, wasOut: false, onTurn: false, spawn: 0.001,
    };
    stack.position.copy(entry.stackPos);
    return entry;
  }

  // ================================================================= BUILD
  function rebuildPile(count) {
    disposeGroup(pileGroup);
    for (let i = 0; i < count; i += 1) {
      const m = new THREE.Mesh(cardGeo, backOnlyMats);
      m.rotation.x = Math.PI / 2;
      m.rotation.z = ((i * 17) % 7) / 7 * 0.3 - 0.15;
      m.position.set(PILE_POS.x + (i - (count - 1) / 2) * 0.045, PILE_POS.y + i * 0.011, PILE_POS.z + (i % 2) * 0.03 - 0.015);
      m.scale.setScalar(0.86);
      m.castShadow = true;
      m.receiveShadow = true;
      pileGroup.add(m);
    }
  }

  function rebuildReveal(reveal) {
    disposeGroup(revealGroup);
    revealEntries = [];
    const n = reveal.cards.length;
    reveal.cards.forEach((card, i) => {
      const grp = new THREE.Group();
      const mesh = new THREE.Mesh(cardGeo, [cardEdgeMat, cardEdgeMat, cardEdgeMat, cardEdgeMat, faceMat(card.rank), backMat]);
      mesh.castShadow = true;
      grp.add(mesh);
      const x = (i - (n - 1) / 2) * 0.34;
      const base = new THREE.Vector3(x, TABLE_TOP + 0.2 + Math.abs(i - (n - 1) / 2) * -0.012, PILE_POS.z + 0.14);
      grp.position.copy(base);
      grp.rotation.set(-1.02, 0, (i - (n - 1) / 2) * -0.1);
      grp.scale.setScalar(0.001);
      revealGroup.add(grp);
      revealEntries.push({ group: grp, base, delay: i * 0.1, scale: 0.001, rank: card.rank, truthful: card.rank === reveal.target || card.rank === 'Joker' });
    });
  }

  // ================================================================ UPDATE
  const LOCKS_INTERACTIVE = { enabled: true };
  function update(state) {
    if (!state) {
      for (const [id, entry] of Array.from(chars.entries())) {
        scene.remove(entry.group);
        scene.remove(entry.stack);
        chars.delete(id);
      }
      prevChambers.clear();
      disposeGroup(handGroup);
      handCards = [];
      interactive.length = 0;
      handSig = '';
      handGroup.visible = false;
      disposeGroup(pileGroup);
      pileSig = '';
      disposeGroup(revealGroup);
      revealEntries = [];
      prevRevealKey = '';
      turnHalo.visible = false;
      currentState = null;
      return;
    }
    currentState = state;
    const phase = state.phase;
    const playing = phase === 'playing' || phase === 'reveal' || phase === 'ended';

    // ------- seats: map players to visual seats relative to the viewer
    const players = state.players || [];
    const youIdx = players.findIndex((p) => p.id === state.youId);
    const opp = [null, null, null];
    if (youIdx >= 0) {
      // Seats 1..3 clockwise from you, counterclockwise around the table. A
      // two- or three-player game simply leaves the far chairs empty.
      for (let k = 1; k <= 3 && k < players.length; k += 1) opp[k - 1] = players[(youIdx + k) % players.length] || null;
    }
    const sig = phase === 'lobby'
      ? players.filter((p) => p.id !== state.youId).slice(0, 3).map((p) => `${p.id}:${p.avatar}`).join('|')
      : opp.map((p) => (p ? `${p.id}:${p.avatar}` : '-')).join('|');
    rosterSig = sig;

    const wanted = new Map();
    const oppList = phase === 'lobby' ? players.filter((p) => p.id !== state.youId).slice(0, 3) : opp;
    oppList.forEach((p, idx) => { if (p) wanted.set(p.id, { player: p, seatIndex: idx + 1 }); });

    // remove characters that are no longer in this roster
    for (const [id, entry] of Array.from(chars.entries())) {
      if (!wanted.has(id)) {
        scene.remove(entry.group);
        scene.remove(entry.stack);
        chars.delete(id);
        prevChambers.delete(id);
      }
    }
    for (const [id, { player, seatIndex }] of wanted.entries()) {
      if (!chars.has(id)) {
        const entry = createEntry(player, seatIndex);
        entry.wasOut = !!(player.eliminated || player.left);
        chars.set(id, entry);
        prevChambers.set(id, player.chambersLeft);
      }
    }

    // ------- reveal transition
    const revealKey = state.reveal ? `${state.reveal.at}:${state.reveal.accusedId}` : '';
    if (revealKey && revealKey !== prevRevealKey) {
      revealStart = performance.now() / 1000;
      rebuildReveal(state.reveal);
      shake = reducedMotion ? 0 : 0.018;
      for (const entry of chars.values()) entry.jump = Math.max(entry.jump, 0.018);
    }
    if (!revealKey && prevRevealKey) {
      disposeGroup(revealGroup);
      revealEntries = [];
    }
    prevRevealKey = revealKey;

    // ------- per-character state
    for (const [id, entry] of chars.entries()) {
      const info = wanted.get(id);
      if (!info) continue;
      const p = info.player;
      const out = !!(p.eliminated || p.left);
      entry.group.visible = true;
      entry.cardCount = out ? 0 : p.cardCount;
      entry.chambers = p.chambersLeft;
      entry.eliminated = out;
      entry.connected = p.connected;
      entry.onTurn = phase === 'playing' && state.currentPlayerId === p.id;
      entry.targetSlump = out ? 1 : (p.afk ? 0.9 : 0);
      entry.avatar = p.avatar;

      const last = prevChambers.get(id);
      // A blank was just spent: the shooter flinches. A Death card: they drop.
      if (last !== undefined && p.chambersLeft < last) entry.shake = Math.max(entry.shake, 0.75);
      if (out && !entry.wasOut) {
        entry.jump = Math.max(entry.jump, 0.03);
        entry.shake = Math.max(entry.shake, 0.9);
      }
      entry.wasOut = out;
      prevChambers.set(id, p.chambersLeft);
      rebuildStack(entry);
    }
    // clean up the chamber map for gone players
    for (const id of Array.from(prevChambers.keys())) if (!chars.has(id)) prevChambers.delete(id);

    // ------- card pile in the centre
    const pileCount = state.lastPlay ? state.lastPlay.count : 0;
    const nextPileSig = `${pileCount}:${state.lastPlay ? state.lastPlay.playId : 0}:${revealKey}`;
    if (nextPileSig !== pileSig) {
      pileSig = nextPileSig;
      pileGroup.visible = !revealKey;
      rebuildPile(revealKey ? 0 : pileCount);
    }
    pileGroup.visible = !revealKey && pileCount > 0;

    // ------- hand
    const you = players.find((p) => p.id === state.youId);
    const hand = you && Array.isArray(you.hand) ? you.hand : [];
    const hSig = `${phase}:${hand.map((c) => c.id).join(',')}`;
    if (hSig !== handSig) {
      handSig = hSig;
      rebuildHand(hand);
    }
    handGroup.visible = (phase === 'playing' || phase === 'reveal') && hand.length > 0 && !spectator;

    // ------- turn halo
    let haloSeat = -1;
    if (phase === 'playing' && state.currentPlayerId && state.currentPlayerId !== state.youId && wanted.has(state.currentPlayerId)) {
      haloSeat = wanted.get(state.currentPlayerId).seatIndex;
    }
    turnHalo.visible = haloSeat > 0;
    if (haloSeat > 0) {
      const pose = seatPoseFor(haloSeat);
      const dist = Math.hypot(pose.seat.x - TABLE_CENTER.x, pose.seat.z - TABLE_CENTER.z);
      const f = Math.min(1, 0.98 / dist);
      turnHalo.position.set(
        TABLE_CENTER.x + (pose.seat.x - TABLE_CENTER.x) * f,
        TABLE_TOP + 0.012,
        TABLE_CENTER.z + (pose.seat.z - TABLE_CENTER.z) * f,
      );
    }
    prevHeartless = chars.size === 0;
    prevPhase = phase;
    prevTurnId = state.currentPlayerId;
  }

  let prevHeartless = true;

  // ============================================================== ANIMATION
  let shake = 0;
  let lastTime = performance.now() / 1000;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmpV = new THREE.Vector3();
  let elapsed = 0;

  // Listen for parallax on the window so the HUD doesn't block it.
  window.addEventListener('pointermove', (e) => {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  function tick() {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, now - lastTime);
    lastTime = now;
    elapsed += dt;

    // camera parallax + shake
    pointer.x = damp(pointer.x, pointer.tx, 3, dt);
    pointer.y = damp(pointer.y, pointer.ty, 3, dt);
    const px = reducedMotion ? 0 : pointer.x * 0.085;
    const py = reducedMotion ? 0 : -pointer.y * 0.035;
    shake = damp(shake, 0, 7, dt);
    const shx = (Math.random() - 0.5) * shake * 2;
    const shy = (Math.random() - 0.5) * shake * 2;
    // Ease between the seat view and the overhead spectator view.
    specBlend = damp(specBlend, spectator ? 1 : 0, 2.4, dt);
    const se = specBlend * specBlend * (3 - 2 * specBlend); // smoothstep
    // A slow drift across the tabletop keeps the overhead view alive.
    const swayX = reducedMotion ? 0 : Math.sin(elapsed * 0.21) * 0.36 * se;
    const swayZ = reducedMotion ? 0 : Math.cos(elapsed * 0.17) * 0.1 * se;
    camera.position.set(
      THREE.MathUtils.lerp(baseCamPos.x + px, specCamPos.x + swayX, se) + shx,
      THREE.MathUtils.lerp(baseCamPos.y + py, specCamPos.y, se) + shy,
      THREE.MathUtils.lerp(baseCamPos.z, specCamPos.z + swayZ, se),
    );
    camera.lookAt(
      THREE.MathUtils.lerp(baseLook.x + px * 0.35, specLook.x + swayX * 0.3, se),
      THREE.MathUtils.lerp(baseLook.y + py * 0.35, specLook.y, se),
      THREE.MathUtils.lerp(baseLook.z, specLook.z + swayZ * 0.3, se),
    );

    // candle + neon + lamps
    const flicker = 0.82 + Math.sin(elapsed * 11.3) * 0.06 + Math.sin(elapsed * 23.7) * 0.05 + Math.sin(elapsed * 5.1) * 0.06;
    candleLight.intensity = 2.6 * flicker;
    flame.scale.set(0.9 + Math.sin(elapsed * 9) * 0.08, 1.7 + flicker * 0.25, 0.9);
    flame.position.x = Math.sin(elapsed * 7.3) * 0.004;
    neonLight.intensity = 27 + Math.sin(elapsed * 3.1) * 1.5 + (Math.sin(elapsed * 29.7) > 0.96 ? -9 : 0);
    halo.material.opacity = 0.3 + Math.sin(elapsed * 2.3) * 0.035;
    pendants.forEach((p, i) => { p.rotation.z = Math.sin(elapsed * 0.55 + i * 1.3) * 0.018; });

    // dust drift
    const pos = dustGeo.attributes.position;
    for (let i = 0; i < dustCount; i += 1) {
      let y = pos.getY(i) + dt * 0.012;
      if (y > 3.7) y = 0.85;
      pos.setY(i, y);
      pos.setX(i, pos.getX(i) + Math.sin(elapsed * 0.25 + dustSeed[i]) * dt * 0.03);
    }
    pos.needsUpdate = true;

    // characters
    for (const entry of chars.values()) {
      const t = elapsed + entry.phase;
      entry.slump = damp(entry.slump, entry.targetSlump, 3.2, dt);
      entry.turn = damp(entry.turn, entry.onTurn ? 1 : 0, 5, dt);
      entry.lean = damp(entry.lean, entry.onTurn ? 1 : 0, 4, dt);
      entry.spawn = Math.min(1, entry.spawn + dt * 2.6);
      const spawnEase = 1 - Math.pow(1 - entry.spawn, 3);
      entry.shake = Math.max(0, entry.shake - dt);
      entry.jump = Math.max(0, entry.jump - dt);

      const idleBob = Math.sin(t * 1.15) * 0.006 + entry.turn * Math.sin(t * 2.2) * 0.006;
      const jumpY = entry.jump > 0 ? Math.sin((1 - entry.jump / 0.03) * Math.PI) * 0.055 : 0;
      let gx = entry.baseX + Math.sin(t * 0.5) * 0.012;
      if (entry.shake > 0.05) gx += Math.sin(elapsed * 58) * 0.035 * entry.shake;
      entry.group.position.x = gx;
      entry.group.position.z = entry.baseZ;
      entry.group.position.y = -entry.slump * 0.42 + idleBob + jumpY - (1 - spawnEase) * 0.35;

      entry.group.rotation.x = entry.slump * 0.2 + entry.lean * 0.045;
      entry.group.rotation.z = entry.shake > 0.05 ? Math.sin(elapsed * 47) * 0.03 * entry.shake : 0;
      entry.group.scale.setScalar(0.7 + 0.3 * spawnEase);

      const head = entry.head;
      head.rotation.z = Math.sin(t * 0.8) * 0.05 + entry.turn * Math.sin(t * 1.7) * 0.03 + entry.shake * Math.sin(elapsed * 40) * 0.12;
      head.rotation.y = Math.sin(t * 0.43) * 0.12 + entry.turn * 0.06;
      head.rotation.x = -entry.turn * 0.05 + entry.slump * 0.42 + (entry.shake > 0 ? Math.sin(elapsed * 36) * 0.06 * entry.shake : 0);
      head.position.y = 1.64 + Math.sin(t * 2.1) * 0.008 + entry.turn * 0.012;
    }

    // turn halo pulse
    if (turnHalo.visible) {
      const s = 1 + Math.sin(elapsed * 4.2) * 0.05;
      turnHalo.scale.set(s, 1, s);
      haloMat.opacity = 0.68 + Math.sin(elapsed * 4.2) * 0.2;
    }

    // pile gentle float (no floating — cards lie flat; add tiny shimmer via rotation)
    // reveal cards pop in
    if (revealEntries.length) {
      const t = now - revealStart;
      for (const rc of revealEntries) {
        const local = Math.max(0, (t - rc.delay) / 0.42);
        const p = Math.min(1, local);
        // ease-out-back
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const s = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
        rc.group.scale.setScalar(Math.max(0.001, s));
        rc.group.position.y = rc.base.y + Math.sin(t * 2.4 + rc.delay * 9) * 0.012 + (1 - p) * -0.12;
      }
    }

    // hand cards
    for (const c of handCards) {
      const hovered = !c.selected && c.id === hoveredId;
      c.targetLift = c.selected ? 1 : (hovered ? 0.55 : 0);
      c.lift = damp(c.lift, c.targetLift, 13, dt);
      const k = handCards.length > 1 ? c.index / (handCards.length - 1) - 0.5 : 0;
      c.group.position.set(
        c.baseX + k * c.lift * -0.02,
        c.baseY + c.lift * 0.075 + Math.sin(elapsed * 1.7 + c.index * 0.9) * 0.0035 * (1 + c.lift),
        c.baseZ + c.lift * 0.055,
      );
      c.group.rotation.set(-0.3 + c.lift * 0.14, 0, c.baseRZ + k * c.lift * -0.14);
      const glowTarget = c.selected ? 0.85 : (hovered ? 0.28 : 0);
      c.glow.material.opacity = damp(c.glow.material.opacity, glowTarget, 12, dt);
      c.glow.material.color.setHex(c.selected ? 0xffb347 : 0xffdf9e);
    }

    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }

  // =============================================================== LAYOUT
  // The hand is parented to the camera, so it must also be NEARER to the eye
  // than the table's front rim: the rim's nearest point is only ~1.1–1.2 units
  // from the wide seat camera, and anything farther in depth gets painted over
  // (the rail used to swallow the bottom of the cards, rank labels included).
  // `z0` is the distance the pose was authored at; moving the hand to `z` and
  // multiplying its height and scale by |z|/z0 keeps its size and position on
  // screen identical — only the depth order changes. The hand light rides
  // along so the cards stay lit the same way.
  const handLightRest = handLight.position.clone();
  function placeHand(y, z, scale, z0) {
    const k = Math.abs(z) / z0;
    handGroup.position.set(0, y * k, z);
    handGroup.scale.setScalar(scale * k);
    handLight.position.set(
      0,
      handGroup.position.y + (handLightRest.y - y) * k,
      z + (handLightRest.z + z0) * k,
    );
  }

  function applyLayout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    tightHand = false;

    if (aspect < 1.0) {
      // portrait (phones, tall tablets)
      camera.fov = 60;
      baseCamPos.set(0, 2.42, 5.45);
      baseLook.set(0, 0.95, -0.7);
      seats = SEATS_PORTRAIT;
      tightHand = true;
      // Portrait camera is far enough back (z 5.45) that the hand clears the rim already.
      placeHand(-0.5, -2.3, 0.98, 2.3);
      specCamPos.set(0, 5.0, 4.0);
      specLook.set(0, 0.8, -0.5);
    } else if (aspect < 1.36) {
      // squarer windows & tablets: pull back, tuck the regulars in a little
      camera.fov = 56;
      baseCamPos.set(0, 2.05, 4.5);
      baseLook.set(0, 1.02, -0.55);
      seats = SEATS_MID;
      tightHand = aspect < 1.3;
      // Authored at z -1.95; held at -1.15 so the rim (≥1.6 away here) stays behind it.
      placeHand(-0.37, -1.15, THREE.MathUtils.clamp(aspect * 0.76, 0.78, 1.0), 1.95);
      specCamPos.set(0, 4.05, 3.05);
      specLook.set(0, 0.84, -0.3);
    } else if (aspect < 1.6) {
      // 4:3 to 16:10
      camera.fov = 52;
      baseCamPos.set(0, 1.86, 3.46);
      baseLook.set(0, 1.05, -0.48);
      seats = SEATS_DESKTOP;
      // Authored at z -1.8; held at -1.1 so the rim (≥1.6 away here) stays behind it.
      placeHand(-0.33, -1.1, THREE.MathUtils.clamp(aspect / 1.75, 0.82, 0.95), 1.8);
      specCamPos.set(0, 3.5, 2.6);
      specLook.set(0, 0.85, -0.28);
    } else {
      camera.fov = 47;
      baseCamPos.set(0, 1.62, 2.88);
      baseLook.set(0, 1.07, -0.42);
      seats = SEATS_DESKTOP;
      // Authored at z -1.72; held at -0.92 — the front rim is only ~1.1–1.2 away
      // from this camera (z 2.88), so the hand has to sit closer than that.
      placeHand(-0.325, -0.92, THREE.MathUtils.clamp(aspect / 1.72, 0.92, 1.06), 1.72);
      specCamPos.set(0, 3.25, 2.35);
      specLook.set(0, 0.86, -0.28);
    }
    camera.updateProjectionMatrix();
    applySeats();
    layoutHand();
  }

  // ============================================================== POINTER
  function raycast(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(interactive, false);
    return hits.length ? hits[0].object.userData.cardId : null;
  }

  let onCardClick = null;
  let canInteract = () => true;
  let down = null;

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    hoveredId = interactive.length && canInteract() ? raycast(e.clientX, e.clientY) : null;
    canvas.style.cursor = hoveredId ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => { hoveredId = null; });
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, id: raycast(e.clientX, e.clientY) };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const id = moved < 14 ? raycast(e.clientX, e.clientY) : null;
    if (id && id === down.id && canInteract() && onCardClick) onCardClick(id);
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; });

  // ================================================================= API
  applyLayout();
  requestAnimationFrame(tick);

  return {
    update,
    applyLayout,
    onCardClick(cb) { onCardClick = cb; },
    setCanInteract(fn) { canInteract = fn; },
    setSelected(ids) {
      const set = new Set(ids);
      for (const c of handCards) c.selected = set.has(c.id);
    },
    getHandIds() { return handCards.map((c) => c.id); },
    getAnchor(playerId) {
      const entry = chars.get(playerId);
      if (!entry || !entry.group.visible) return null;
      entry.anchor.getWorldPosition(tmpV);
      tmpV.project(camera);
      if (tmpV.z > 1) return null;
      return {
        x: (tmpV.x * 0.5 + 0.5) * window.innerWidth,
        y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight,
      };
    },
    setLocked(locked) {
      LOCKED = locked;
      if (locked) hoveredId = null;
    },
    /** Lift the camera above the table (true) or return to the seat view (false). */
    setSpectator(on) {
      spectator = !!on;
      if (spectator) { hoveredId = null; down = null; }
    },
    bump(strength = 0.02) { if (!reducedMotion) shake = Math.max(shake, strength); },
    /** Test hook: screen position of a visual seat's head (used by automated checks). */
    debugInfo() {
      return {
        chars: chars.size, hand: handCards.length, phase: prevPhase, reveals: revealEntries.length,
        seats: seats === SEATS_PORTRAIT ? 'portrait' : 'desktop',
        spectator, specBlend: Number(specBlend.toFixed(2)),
        cam: [Number(camera.position.x.toFixed(2)), Number(camera.position.y.toFixed(2)), Number(camera.position.z.toFixed(2))],
      };
    },
  };
}

let LOCKED = false;
