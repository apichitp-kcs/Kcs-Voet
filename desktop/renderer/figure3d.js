// Procedural 3D person for the podium (Three.js, no model files).
// makeFigure({ gender: 'male' | 'female', accent, pose, phase }) -> THREE.Group
//   feet at y = 0, facing +z, about 2 units tall. group.userData.tick(time) animates it.
// Poses: 'win' (both arms up, bouncing), 'waveR', 'waveL', 'stand'.
import * as THREE from '../node_modules/three/build/three.module.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
const mesh = (geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; return m;
};
const lathe = (pts, mat, sx, sz) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40), mat);
  m.scale.set(sx, 1, sz); m.castShadow = true; return m;
};

export function makeFigure({ gender = 'male', accent = 0xf2c94c, pose = 'stand', phase = 0 } = {}) {
  const female = gender === 'female';
  const skin = std(female ? 0xe3ad86 : 0xd29a70, { roughness: 0.5 });
  const hairMat = std(0x16110e, { roughness: 0.4, metalness: 0.1 });
  const suit = std(0x1c2340, { roughness: 0.75 });
  const dressMat = std(new THREE.Color(accent).multiplyScalar(0.85).getHex(), { roughness: 0.45, metalness: 0.15, side: THREE.DoubleSide });
  const shoe = std(female ? 0x6b1f2a : 0x0d0d10, { roughness: 0.3, metalness: 0.2 });
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);

  // ---- torso + legs + clothes
  if (female) {
    body.add(lathe([[0.001, 0.44], [0.30, 0.44], [0.26, 0.62], [0.20, 0.85], [0.125, 1.1], [0.112, 1.2], [0.15, 1.4], [0.15, 1.56], [0.06, 1.64], [0.001, 1.65]], dressMat, 1, 0.78));
    for (const s of [-1, 1]) {
      body.add(mesh(new THREE.CylinderGeometry(0.046, 0.034, 0.4, 20), skin, s * 0.075, 0.26, 0));
      body.add(mesh(new THREE.SphereGeometry(1, 20, 14), shoe, s * 0.075, 0.035, 0.035, 0.05, 0.035, 0.105));
    }
  } else {
    body.add(lathe([[0.001, 0.88], [0.175, 0.88], [0.168, 1.15], [0.19, 1.42], [0.18, 1.57], [0.075, 1.64], [0.001, 1.65]], suit, 1.28, 0.68));
    for (const s of [-1, 1]) {
      body.add(mesh(new THREE.CylinderGeometry(0.078, 0.058, 0.86, 20), suit, s * 0.085, 0.5, 0));
      body.add(mesh(new THREE.SphereGeometry(1, 20, 14), shoe, s * 0.085, 0.04, 0.04, 0.06, 0.04, 0.12));
    }
    body.add(mesh(new THREE.BoxGeometry(0.1, 0.42, 0.02), std(0xf5f5f5, { roughness: 0.7 }), 0, 1.36, 0.124)); // shirt
    body.add(mesh(new THREE.BoxGeometry(0.034, 0.3, 0.02), std(accent, { roughness: 0.35 }), 0, 1.33, 0.136)); // tie
  }
  body.add(mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.14, 20), skin, 0, 1.68, 0)); // neck

  // ---- arms (pivot at the shoulder, second pivot at the elbow)
  const makeArm = (s) => {
    const sh = new THREE.Group(); sh.position.set(s * (female ? 0.185 : 0.235), 1.55, 0);
    const el = new THREE.Group(); el.position.y = -0.3;
    sh.add(mesh(new THREE.CapsuleGeometry(0.045, 0.24, 6, 16), skin, 0, -0.15, 0));
    el.add(mesh(new THREE.CapsuleGeometry(0.038, 0.2, 6, 16), skin, 0, -0.13, 0));
    el.add(mesh(new THREE.SphereGeometry(0.045, 16, 12), skin, 0, -0.29, 0, 0.85, 1.25, 0.55)); // hand
    if (female) {
      sh.add(mesh(new THREE.CapsuleGeometry(0.052, 0.07, 6, 16), dressMat, 0, -0.06, 0));
    } else {
      sh.add(mesh(new THREE.SphereGeometry(0.06, 16, 12), suit));
      sh.add(mesh(new THREE.CapsuleGeometry(0.055, 0.25, 6, 16), suit, 0, -0.15, 0));
      el.add(mesh(new THREE.CapsuleGeometry(0.046, 0.17, 6, 16), suit, 0, -0.115, 0));
    }
    sh.add(el); body.add(sh);
    return { sh, el };
  };
  const R = makeArm(1); const L = makeArm(-1);

  // ---- head
  const head = new THREE.Group(); head.position.set(0, 1.85, 0); body.add(head);
  head.add(mesh(new THREE.SphereGeometry(1, 40, 28), skin, 0, 0, 0, 0.115, 0.14, 0.125));
  const white = std(0xffffff, { roughness: 0.3 }); const dark = std(0x120c08, { roughness: 0.2 });
  for (const s of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.017, 16, 12), white, s * 0.042, 0.02, 0.104, 1, 0.85, 0.55));
    head.add(mesh(new THREE.SphereGeometry(0.009, 12, 10), dark, s * 0.042, 0.02, 0.113, 1, 1, 0.5));
    const brow = mesh(new THREE.BoxGeometry(0.038, female ? 0.005 : 0.008, 0.008), hairMat, s * 0.044, 0.056, 0.106);
    brow.rotation.z = s * -0.14; head.add(brow);
    head.add(mesh(new THREE.SphereGeometry(0.02, 12, 10), skin, s * 0.116, 0, -0.004, 0.5, 1, 0.8)); // ear
  }
  head.add(mesh(new THREE.SphereGeometry(0.02, 14, 10), skin, 0, -0.02, 0.122, 0.8, 1.1, 1)); // nose
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0042, 8, 20, Math.PI), std(female ? 0xb04a55 : 0x8f3a3a, { roughness: 0.4 }));
  mouth.rotation.z = Math.PI; mouth.position.set(0, -0.052, 0.109); head.add(mouth); // smile
  const cap = mesh(new THREE.SphereGeometry(1, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat, 0, 0.006, -0.01, 0.123, 0.15, 0.136);
  cap.rotation.x = -0.55; head.add(cap);
  if (female) head.add(mesh(new THREE.SphereGeometry(1, 32, 24), hairMat, 0, -0.1, -0.075, 0.13, 0.27, 0.095)); // long hair

  // ---- animation
  root.userData.tick = (t) => {
    const w = Math.sin(t * 2.6 + phase);
    body.rotation.y = Math.sin(t * 0.7 + phase) * 0.12;
    body.position.y = pose === 'win' ? Math.abs(Math.sin(t * 3.2 + phase)) * 0.06 : Math.sin(t * 1.6 + phase) * 0.006;
    head.rotation.x = Math.sin(t * 1.1 + phase) * 0.04; head.rotation.y = Math.sin(t * 0.8 + phase) * 0.16;
    const down = (a, s) => { a.sh.rotation.z = s * (0.11 + 0.02 * w); a.sh.rotation.x = 0; a.el.rotation.z = 0; a.el.rotation.x = -0.22; };
    const up = (a, s, wave) => { a.sh.rotation.z = s * (2.45 + 0.1 * w); a.sh.rotation.x = 0; a.el.rotation.x = 0; a.el.rotation.z = s * (wave ? 0.45 + 0.4 * w : 0.18); };
    if (pose === 'win') { up(R, 1, false); up(L, -1, false); }
    else if (pose === 'waveR') { up(R, 1, true); down(L, -1); }
    else if (pose === 'waveL') { up(L, -1, true); down(R, 1); }
    else { down(R, 1); down(L, -1); }
  };
  root.userData.tick(0);
  return root;
}
