// Original low-poly bar regulars assembled from Three.js primitives.
// No external models or textures are used: these are our own stylised
// silhouettes (bear, cat, frog, panda, lion, owl, hare, fox) in vintage hats.
import * as THREE from '/vendor/three/three.module.js';

export const AVATAR_KEYS = ['bear', 'fox', 'frog', 'panda', 'lion', 'owl', 'hare', 'cat'];
export const AVATAR_LABEL = {
  bear: 'Bear', fox: 'Fox', frog: 'Frog', panda: 'Panda',
  lion: 'Lion', owl: 'Owl', hare: 'Hare', cat: 'Cat',
};

const LOOKS = {
  bear: { head: 0x9a643c, body: 0x2f4a3c, shirt: 0xe9d8b6, accent: 0xd9a441, ear: 'round', hat: 'bowler', hatColor: 0x1d1511, muzzle: 'round', brow: 0.22, headScale: [1.06, 0.97, 0.98], muzzleColor: 0xc79464 },
  cat: { head: 0xd98b3f, body: 0x3b2a52, shirt: 0xf0e2c4, accent: 0xe7b84b, ear: 'pointed', hat: 'flat', hatColor: 0x6a4a2e, muzzle: 'cat', brow: 0.3, headScale: [0.98, 0.94, 1.0] },
  frog: { head: 0x5f8f3e, body: 0x6b1f2a, shirt: 0xefe0bd, accent: 0xd9a441, ear: 'none', hat: 'mini', hatColor: 0x15110e, muzzle: 'none', brow: 0, headScale: [1.14, 0.86, 1.0] },
  panda: { head: 0xe6dccb, body: 0x1f1f26, shirt: 0xd8c6a2, accent: 0xb33a36, ear: 'round', earColor: 0x18181c, hat: 'bamboo', hatColor: 0xc7a35c, muzzle: 'round', patches: true, brow: 0.1, headScale: [1.06, 0.98, 1.0], muzzleColor: 0xf3ece0 },
  lion: { head: 0xc98a3e, body: 0x7a2f22, shirt: 0xeedcb8, accent: 0xe3b24a, ear: 'round', hat: 'none', mane: true, muzzle: 'round', brow: 0.28, headScale: [0.98, 0.96, 0.98], muzzleColor: 0xdcb07a },
  owl: { head: 0x8c6a4a, body: 0x5a2c3a, shirt: 0xe9d8b6, accent: 0xd9a441, ear: 'tuft', hat: 'crown', hatColor: 0xd9a441, muzzle: 'beak', brow: 0, headScale: [1.08, 1.0, 1.0], bigEyes: true },
  hare: { head: 0xb9a68f, body: 0x263a52, shirt: 0xf0e4c8, accent: 0x9b2f38, ear: 'long', hat: 'none', muzzle: 'round', brow: 0.36, headScale: [1.0, 0.96, 1.0], muzzleColor: 0xe7dcc8 },
  fox: { head: 0xc9612a, body: 0x233d33, shirt: 0xf0e2c4, accent: 0xd9a441, ear: 'pointed', hat: 'wide', hatColor: 0x2a1a16, muzzle: 'long', brow: 0.26, headScale: [1.0, 0.94, 1.0] },
};

function stdMat(color, roughness = 0.72, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04, ...extra });
}

export function createCharacter(avatarKey) {
  const L = LOOKS[avatarKey] || LOOKS.bear;
  const group = new THREE.Group();

  const bodyMat = stdMat(L.body, 0.82);
  const bodyLightMat = stdMat(new THREE.Color(L.body).offsetHSL(0.01, 0.03, 0.08), 0.78);
  const skinMat = stdMat(L.head, 0.7);
  const skinLightMat = stdMat(new THREE.Color(L.head).offsetHSL(0.01, 0.05, 0.1), 0.68);
  const shirtMat = stdMat(L.shirt, 0.8);
  const accentMat = stdMat(L.accent, 0.48, { metalness: 0.45 });
  const darkMat = stdMat(0x120d0a, 0.42);
  const whiteMat = stdMat(0xf4efe2, 0.42);
  const hatMat = stdMat(L.hatColor, 0.78);
  const earMat = stdMat(L.earColor ?? L.head, 0.72);

  const add = (geo, material, parent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // ---------------------------------------------------------------- torso
  add(new THREE.CapsuleGeometry(0.34, 0.5, 6, 20), bodyMat, group, 0, 0.62, 0, 0, 0, 0, 1.16, 1, 0.8);
  add(new THREE.SphereGeometry(0.2, 20, 14), shirtMat, group, 0, 0.9, 0.2, 0, 0, 0, 0.8, 1.3, 0.55);
  add(new THREE.BoxGeometry(0.075, 0.42, 0.03), bodyLightMat, group, 0.115, 0.95, 0.296, -0.07, 0, 0.3);
  add(new THREE.BoxGeometry(0.075, 0.42, 0.03), bodyLightMat, group, -0.115, 0.95, 0.296, -0.07, 0, -0.3);
  add(new THREE.BoxGeometry(0.115, 0.09, 0.05), accentMat, group, 0.075, 1.112, 0.308, 0, 0, 0.32);
  add(new THREE.BoxGeometry(0.115, 0.09, 0.05), accentMat, group, -0.075, 1.112, 0.308, 0, 0, -0.32);
  add(new THREE.SphereGeometry(0.038, 12, 10), accentMat, group, 0, 1.112, 0.325);
  for (const by of [0.86, 0.76, 0.66]) {
    add(new THREE.SphereGeometry(0.024, 12, 10), accentMat, group, 0, by, 0.27 - Math.abs(by - 0.62) * 0.15);
  }

  // arms resting on the table edge
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.41, 1.08, 0.05);
    arm.rotation.set(1.92, 0, side * 0.3);
    group.add(arm);
    add(new THREE.CapsuleGeometry(0.1, 0.34, 6, 14), bodyMat, arm, 0, 0.22, 0);
    add(new THREE.SphereGeometry(0.13, 16, 12), bodyMat, arm, 0, 0.02, 0);
    add(new THREE.CylinderGeometry(0.095, 0.105, 0.06, 14), shirtMat, arm, 0, 0.43, 0);
    add(new THREE.SphereGeometry(0.105, 16, 12), skinMat, arm, 0, 0.52, 0, 0, 0, 0, 1, 0.85, 1.05);
  }

  add(new THREE.CylinderGeometry(0.13, 0.16, 0.2, 18), skinMat, group, 0, 1.28, 0.02);

  // ----------------------------------------------------------------- head
  const head = new THREE.Group();
  head.position.set(0, 1.64, 0.04);
  group.add(head);
  const hadd = (geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    add(geo, material, head, x, y, z, rx, ry, rz, sx, sy, sz);

  hadd(new THREE.SphereGeometry(0.32, 32, 24), skinMat, 0, 0, 0, 0, 0, 0, ...L.headScale);

  // mane (lion)
  if (L.mane) {
    const maneMat = stdMat(0x7a4823, 0.9);
    const count = 18;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const rad = 0.335 + (i % 2) * 0.04;
      hadd(
        new THREE.ConeGeometry(0.12, 0.34, 9),
        maneMat,
        Math.cos(a) * rad, Math.sin(a) * rad * 0.98, -0.05,
        0, 0, a - Math.PI / 2,
      );
    }
  }

  // ears
  if (L.ear === 'round') {
    for (const side of [-1, 1]) {
      hadd(new THREE.SphereGeometry(0.115, 16, 12), earMat, side * 0.225, 0.26, -0.02, 0, 0, 0, 1, 1, 0.6);
      hadd(new THREE.SphereGeometry(0.066, 12, 10), stdMat(0xb97c6a, 0.8), side * 0.22, 0.255, 0.03, 0, 0, 0, 1, 1, 0.5);
    }
  } else if (L.ear === 'pointed') {
    for (const side of [-1, 1]) {
      hadd(new THREE.ConeGeometry(0.105, 0.26, 14), earMat, side * 0.195, 0.3, -0.015, 0, 0, -side * 0.22);
      hadd(new THREE.ConeGeometry(0.058, 0.15, 12), stdMat(0xd9a08c, 0.8), side * 0.19, 0.295, 0.035, 0, 0, -side * 0.22);
    }
  } else if (L.ear === 'long') {
    for (const side of [-1, 1]) {
      hadd(new THREE.CapsuleGeometry(0.062, 0.3, 6, 12), earMat, side * 0.125, 0.47, -0.03, 0, 0, -side * 0.13, 1, 1, 0.62);
      hadd(new THREE.CapsuleGeometry(0.032, 0.2, 4, 10), stdMat(0xd9a08c, 0.8), side * 0.12, 0.48, 0.0, 0, 0, -side * 0.13, 1, 1, 0.5);
    }
  } else if (L.ear === 'tuft') {
    for (const side of [-1, 1]) {
      hadd(new THREE.ConeGeometry(0.078, 0.24, 12), stdMat(new THREE.Color(L.head).offsetHSL(0, 0, -0.08), 0.8), side * 0.19, 0.29, -0.02, 0, 0, -side * 0.42);
    }
  }

  // eyes, brows
  if (L.muzzle === 'beak') {
    for (const side of [-1, 1]) {
      hadd(new THREE.SphereGeometry(0.085, 18, 14), whiteMat, side * 0.125, 0.075, 0.262, 0, 0, 0, 1.05, 1.05, 0.62);
      hadd(new THREE.SphereGeometry(0.039, 14, 12), darkMat, side * 0.115, 0.068, 0.318);
      hadd(new THREE.TorusGeometry(0.088, 0.016, 8, 24), accentMat, side * 0.125, 0.075, 0.3, 0, 0, 0, 1, 1, 1.15);
      hadd(new THREE.BoxGeometry(0.16, 0.04, 0.055), stdMat(new THREE.Color(L.head).offsetHSL(0, 0, -0.07), 0.8), side * 0.125, 0.185, 0.27, 0, 0, -side * 0.24);
    }
    hadd(new THREE.ConeGeometry(0.08, 0.22, 14), stdMat(0xe0a13a, 0.5), 0, -0.035, 0.345, Math.PI / 2, 0, 0);
  } else {
    for (const side of [-1, 1]) {
      if (L.patches) {
        hadd(new THREE.SphereGeometry(0.102, 16, 12), darkMat, side * 0.12, 0.072, 0.252, 0, 0, 0, 0.95, 1.16, 0.55);
        hadd(new THREE.SphereGeometry(0.066, 16, 12), whiteMat, side * 0.115, 0.07, 0.292, 0, 0, 0, 1, 0.92, 0.62);
        hadd(new THREE.SphereGeometry(0.034, 14, 12), darkMat, side * 0.108, 0.06, 0.338);
      } else {
        hadd(new THREE.SphereGeometry(0.068, 16, 12), whiteMat, side * 0.115, 0.07, 0.276, 0, 0, 0, 1, 0.92, 0.62);
        hadd(new THREE.SphereGeometry(0.034, 14, 12), darkMat, side * 0.108, 0.06, 0.318);
      }
      hadd(new THREE.BoxGeometry(0.155, 0.04, 0.055), stdMat(new THREE.Color(L.head).offsetHSL(0, 0, -0.12), 0.8), side * 0.118, 0.168, 0.276, 0, 0, side * (L.brow || 0.2));
    }
  }

  // muzzle types
  if (L.muzzle === 'round') {
    const mz = stdMat(L.muzzleColor ?? skinLightMat.color, 0.7);
    hadd(new THREE.SphereGeometry(0.155, 20, 16), mz, 0, -0.07, 0.25, 0, 0, 0, 1.05, 0.8, 0.82);
    hadd(new THREE.SphereGeometry(0.062, 16, 12), darkMat, 0, -0.02, 0.378, 0, 0, 0, 1.15, 0.85, 0.8);
    hadd(new THREE.BoxGeometry(0.12, 0.02, 0.025), darkMat, 0, -0.135, 0.355, -0.25, 0, 0);
    if (avatarKey === 'hare') {
      hadd(new THREE.BoxGeometry(0.075, 0.085, 0.02), whiteMat, 0, -0.175, 0.335, -0.1, 0, 0);
    }
  } else if (L.muzzle === 'long') {
    hadd(new THREE.ConeGeometry(0.135, 0.32, 18), stdMat(L.muzzleColor ?? new THREE.Color(L.head).offsetHSL(0.01, 0.04, 0.1), 0.7), 0, -0.055, 0.345, Math.PI / 2, 0, 0);
    hadd(new THREE.SphereGeometry(0.052, 14, 12), darkMat, 0, -0.04, 0.505, 0, 0, 0, 1.1, 0.9, 0.9);
    for (const side of [-1, 1]) {
      hadd(new THREE.SphereGeometry(0.108, 16, 12), shirtMat, side * 0.145, -0.06, 0.238, 0, 0, 0, 1, 0.86, 0.7);
    }
  } else if (L.muzzle === 'cat') {
    hadd(new THREE.SphereGeometry(0.088, 18, 14), shirtMat, 0, -0.075, 0.277, 0, 0, 0, 1.22, 0.76, 0.72);
    hadd(new THREE.SphereGeometry(0.034, 12, 10), stdMat(0xd98a86, 0.5), 0, -0.03, 0.347, 0, 0, 0, 1.15, 0.85, 0.9);
    hadd(new THREE.BoxGeometry(0.11, 0.018, 0.02), darkMat, 0, -0.115, 0.335, -0.2, 0, 0);
    const whiskerMat = stdMat(0xe8dcc6, 0.7);
    for (const side of [-1, 1]) {
      hadd(new THREE.BoxGeometry(0.22, 0.008, 0.008), whiskerMat, side * 0.24, -0.085, 0.3, 0, 0, side * 0.16);
      hadd(new THREE.BoxGeometry(0.22, 0.008, 0.008), whiskerMat, side * 0.24, -0.04, 0.3, 0, 0, -side * 0.06);
    }
  } else if (L.muzzle === 'none') {
    hadd(new THREE.BoxGeometry(0.4, 0.024, 0.03), darkMat, 0, -0.115, 0.292, -0.12, 0, 0);
    for (const side of [-1, 1]) {
      hadd(new THREE.SphereGeometry(0.04, 10, 8), stdMat(0x4d7a32, 0.7), side * 0.11, -0.085, 0.285, 0, 0, 0, 1, 0.8, 0.5);
    }
  }

  // frog's bulging eyes sit on top of the head
  if (avatarKey === 'frog') {
    for (const side of [-1, 1]) {
      hadd(new THREE.SphereGeometry(0.115, 18, 14), skinMat, side * 0.155, 0.245, 0.1);
      hadd(new THREE.SphereGeometry(0.086, 18, 14), whiteMat, side * 0.155, 0.265, 0.165);
      hadd(new THREE.SphereGeometry(0.04, 14, 12), darkMat, side * 0.155, 0.268, 0.235);
      hadd(new THREE.BoxGeometry(0.15, 0.036, 0.05), stdMat(new THREE.Color(L.head).offsetHSL(0, 0, -0.1), 0.8), side * 0.155, 0.365, 0.135, 0.35, 0, side * 0.16);
    }
  }

  // ------------------------------------------------------------------ hats
  if (L.hat === 'bowler') {
    hadd(new THREE.CylinderGeometry(0.4, 0.4, 0.028, 32), hatMat, 0, 0.205, 0, 0, 0, 0.05);
    hadd(new THREE.CylinderGeometry(0.185, 0.25, 0.24, 28), hatMat, 0.006, 0.336, 0, 0, 0, 0.05);
    hadd(new THREE.SphereGeometry(0.19, 24, 14), hatMat, 0.012, 0.452, 0, 0, 0, 0.05, 1, 0.42, 1);
    hadd(new THREE.CylinderGeometry(0.255, 0.258, 0.055, 28, 1, true), accentMat, 0.004, 0.252, 0, 0, 0, 0.05);
  } else if (L.hat === 'flat') {
    hadd(new THREE.SphereGeometry(0.3, 24, 14), hatMat, 0, 0.24, -0.01, 0, 0, 0.04, 1.14, 0.42, 1.08);
    hadd(new THREE.SphereGeometry(0.19, 20, 12), stdMat(new THREE.Color(L.hatColor).offsetHSL(0, 0, -0.04), 0.8), 0, 0.205, 0.175, 0, 0, 0, 1.12, 0.17, 1.25);
    hadd(new THREE.SphereGeometry(0.035, 10, 8), accentMat, 0, 0.365, 0.0);
  } else if (L.hat === 'wide') {
    const hat = new THREE.Group();
    hat.position.set(0, 0.235, 0);
    hat.rotation.set(-0.05, 0, 0.09);
    head.add(hat);
    add(new THREE.CylinderGeometry(0.5, 0.55, 0.035, 36), hatMat, hat, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.2, 0.235, 0.23, 28), hatMat, hat, 0, 0.128, 0);
    add(new THREE.CylinderGeometry(0.238, 0.242, 0.055, 28, 1, true), accentMat, hat, 0, 0.035, 0);
    add(new THREE.BoxGeometry(0.07, 0.32, 0.02), accentMat, hat, 0.31, 0.19, 0.02, 0, 0, -0.55);
    add(new THREE.SphereGeometry(0.05, 12, 10), stdMat(0x9b2f38, 0.7), hat, 0.31, -0.07, 0.08);
  } else if (L.hat === 'mini') {
    const hat = new THREE.Group();
    hat.position.set(0.03, 0.295, 0.03);
    hat.rotation.z = 0.16;
    head.add(hat);
    add(new THREE.CylinderGeometry(0.165, 0.165, 0.026, 24), hatMat, hat, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.115, 0.15, 0.17, 24), hatMat, hat, 0, 0.095, 0);
    add(new THREE.CylinderGeometry(0.152, 0.152, 0.04, 24, 1, true), accentMat, hat, 0, 0.032, 0);
  } else if (L.hat === 'bamboo') {
    hadd(new THREE.ConeGeometry(0.48, 0.22, 28), hatMat, 0, 0.305, 0, 0, 0, 0.03);
    hadd(new THREE.TorusGeometry(0.335, 0.018, 8, 32), stdMat(new THREE.Color(L.hatColor).offsetHSL(0, 0, -0.08), 0.8), 0, 0.255, 0, Math.PI / 2, 0, 0);
  } else if (L.hat === 'crown') {
    const gold = stdMat(0xe0aa3f, 0.32, { metalness: 0.75 });
    hadd(new THREE.CylinderGeometry(0.2, 0.218, 0.11, 26), gold, 0, 0.33, 0);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      hadd(new THREE.ConeGeometry(0.052, 0.135, 10), gold, Math.cos(a) * 0.18, 0.45, Math.sin(a) * 0.18);
      if (i % 2 === 0) hadd(new THREE.SphereGeometry(0.022, 10, 8), stdMat(0xc22c3e, 0.3), Math.cos(a) * 0.185, 0.385, Math.sin(a) * 0.185 + 0.05);
    }
    hadd(new THREE.SphereGeometry(0.03, 12, 10), stdMat(0x7fd6ff, 0.3), 0, 0.33, 0.212);
  }

  group.userData = { head, headBaseY: 1.64, headBaseZ: 0.04, avatar: avatarKey };
  return group;
}
