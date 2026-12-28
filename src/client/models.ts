import * as THREE from 'three';
import type { DeerType, Rarity } from '../shared/constants.js';
import { DEER_DEFS } from '../shared/deerRules.js';
import { RARITY_COLOR } from '../shared/weapons.js';

export function makePlayerMesh(color = 0x3d6ea8, weapon = true): THREE.Group {
  const g = new THREE.Group();
  const cloth = new THREE.MeshLambertMaterial({ color });
  const skin = new THREE.MeshLambertMaterial({ color: 0xf0d2b0 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2a2f36 });
  const gear = new THREE.MeshLambertMaterial({ color: 0x4a4034 });
  const metal = new THREE.MeshLambertMaterial({ color: 0x6d737a });

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.26), cloth);
  pelvis.position.y = 0.78;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.52, 0.3), cloth);
  torso.position.y = 1.14;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), skin);
  head.position.y = 1.58;
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.34), dark);
  hair.position.y = 1.76;
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.14), cloth);
  const armR = armL.clone();
  armL.position.set(-0.34, 1.12, 0);
  armR.position.set(0.34, 1.12, 0);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.18), dark);
  const legR = legL.clone();
  legL.position.set(-0.12, 0.36, 0);
  legR.position.set(0.12, 0.36, 0);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.38, 0.16), gear);
  pack.position.set(0, 1.16, -0.24);
  g.add(pelvis, torso, head, hair, armL, armR, legL, legR, pack);
  if (weapon) {
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.42), metal);
    gun.position.set(0.34, 1.02, 0.28);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.08), dark);
    grip.position.set(0.34, 0.92, 0.12);
    g.add(gun, grip);
  }
  return g;
}

export function makeDeerMesh(type: DeerType, rarity: Rarity): THREE.Group {
  const def = DEER_DEFS[type];
  const g = new THREE.Group();
  const scale = type === 'destroyer' ? 1.8 : type === 'big_slow' ? 1.45 : type === 'robo' ? 1.15 : type === 'fast' ? 0.85 : 1;
  const mat = new THREE.MeshLambertMaterial({
    color: def.color,
    emissive: type === 'robo' ? 0x1a242c : 0x000000,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 1.4), mat);
  body.position.y = 0.85;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.5), mat);
  head.position.set(0, 1.2, 0.8);
  const legGeo = new THREE.BoxGeometry(0.16, 0.7, 0.16);
  for (const [x, z] of [[-0.22, 0.45], [0.22, 0.45], [-0.22, -0.45], [0.22, -0.45]] as const) {
    const leg = new THREE.Mesh(legGeo, mat);
    leg.position.set(x, 0.35, z);
    g.add(leg);
  }
  const antlerMat = new THREE.MeshLambertMaterial({ color: type === 'robo' ? 0xc5ced6 : 0xe8dcc0 });
  const antL = new THREE.Mesh(new THREE.ConeGeometry(0.08, type === 'helicop' ? 0.9 : type === 'robo' ? 0.7 : 0.5, 5), antlerMat);
  const antR = antL.clone();
  antL.position.set(-0.16, 1.55, 0.8);
  antR.position.set(0.16, 1.55, 0.8);
  if (type === 'helicop') {
    antL.rotation.z = Math.PI / 2;
    antR.rotation.z = -Math.PI / 2;
  }
  g.add(body, head, antL, antR);
  if (type === 'destroyer') {
    const armor = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 1.5), new THREE.MeshLambertMaterial({ color: 0x888888 }));
    armor.position.y = 1.15;
    g.add(armor);
  }
  if (type === 'magical') {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), new THREE.MeshLambertMaterial({ color: 0xc9a0ff }));
    orb.position.set(0, 1.7, 0.8);
    g.add(orb);
  }
  if (type === 'robo') {
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.1, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x39f0ff }),
    );
    visor.position.set(0, 1.24, 1.04);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.18, 1.2), new THREE.MeshLambertMaterial({ color: 0x5d6770 }));
    plate.position.y = 1.12;
    g.add(visor, plate);
  }
  if (rarity !== 'common') {
    const aura = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.06, 6, 12),
      new THREE.MeshBasicMaterial({ color: RARITY_COLOR[rarity] }),
    );
    aura.rotation.x = Math.PI / 2;
    aura.position.y = 0.1;
    g.add(aura);
  }
  g.scale.setScalar(scale);
  g.userData.spinAntlers = type === 'helicop';
  return g;
}

export function makeTree(s: number): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.4, 5), new THREE.MeshLambertMaterial({ color: 0x6b4423 }));
  trunk.position.y = 0.7;
  const crown = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.2, 6), new THREE.MeshLambertMaterial({ color: 0x2f7a38 }));
  crown.position.y = 2.2;
  g.add(trunk, crown);
  g.scale.setScalar(s);
  return g;
}

export function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}
