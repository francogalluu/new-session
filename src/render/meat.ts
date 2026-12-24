import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import type { Materials } from './materials';
import { bake, type Baked } from './bake';
import { meatFieldTexture, meatGeometry, sectionGeometry } from './geo';
import { VACIO } from '../shared/vacio';
import { GRILL, FIREBOX, BOARD } from '../config/layout';
import { SKIN_H, SKIN_W, VOX_X, VOX_Y, VOX_Z, type MeatPose, type Snapshot, type VoxAnswer } from '../shared/protocol';
const { attribute, texture, texture3D, uv, vec2, vec3, vec4, float, mix, smoothstep, positionGeometry, positionLocal, normalLocal, normalGeometry, uniform, modelWorldMatrix, Fn, max, abs, step, length, positionWorld, sin, fract, floor, cross } = tsl;

/** Everything visible here is a function of solver output (skinA/skinB/voxels) and of the cut's own fat fields. */
export class MeatView {
  readonly group = new THREE.Group();           // world pose
  readonly body = new THREE.Group();            // flip + thickness offset
  private skinA: THREE.DataTexture; private skinB: THREE.DataTexture; private vox: THREE.Data3DTexture;
  private shrink = uniform(1); private plump = uniform(1); private curl = uniform(0); private flipSign = uniform(1); private rug = uniform(0.4); private glow = uniform(0); private spillK = uniform(0); private spillX = uniform(0);
  private cutX = uniform(10); private cutSide = uniform(1); private time: N;
  readonly mesh: THREE.Mesh; private half: THREE.Mesh; private caps: THREE.Mesh[] = [];
  private detail: [Baked, Baked]; readonly thickness: number;
  cutAmount = 0; private cutAt: number | null = null; private mat: THREE.Material; private sectionMat: THREE.Material;

  constructor(renderer: THREE.WebGPURenderer, private mats: Materials, time: N) {
    this.time = time;
    const mk = () => { const t = new THREE.DataTexture(new Uint8Array(SKIN_W * SKIN_H * 2 * 4), SKIN_W, SKIN_H * 2); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.skinA = mk(); this.skinB = mk();
    this.vox = new THREE.Data3DTexture(new Uint8Array(VOX_X * VOX_Y * VOX_Z * 4), VOX_X, VOX_Y, VOX_Z);
    this.vox.format = THREE.RGBAFormat; this.vox.minFilter = this.vox.magFilter = THREE.LinearFilter; this.vox.unpackAlignment = 1; this.vox.needsUpdate = true;
    const field = meatFieldTexture(); this.detail = [this.bakeFace(renderer, field, 0), this.bakeFace(renderer, field, 1)]; for (const d of this.detail) for (const x of [d.a, d.n]) x.wrapS = x.wrapT = THREE.MirroredRepeatWrapping;
    const { geo, maxT } = meatGeometry(); this.thickness = maxT;
    this.mat = this.material(1); this.sectionMat = this.section();
    this.mesh = new THREE.Mesh(geo, this.mat); this.half = new THREE.Mesh(geo, this.material(-1));
    for (const m of [this.mesh, this.half]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.body.add(m); }
    this.half.visible = false; this.group.add(this.body, this.puddle());
  }

  /** Per-face detail: muscle fibre bundles, silver skin, fat lobules. r=fat, g=fibre tone, b=membrane; normal from height. */
  private bakeFace(renderer: THREE.WebGPURenderer, field: THREE.DataTexture, face: 0 | 1): Baked {
    const t = this.mats.noise.tile, W = 2048, H = 1152;
    return bake(renderer, W, H, [VACIO.length, VACIO.width], 0.0020, (p) => {
      const n = (sx: number, sy: number, o = 0) => texture(t, vec2(p.x.mul(sx).add(o), p.y.mul(sy).add(o * 1.7)));
      const warp = n(1, 1).r.sub(0.5).mul(0.10).add(n(3, 2, 0.3).r.sub(0.5).mul(0.03));
      const q = vec2(p.x, p.y.add(warp)), nf = (sx: number, sy: number, o = 0) => texture(t, vec2(q.x.mul(sx).add(o), q.y.mul(sy).add(o * 1.7)));
      // coarse bundles (flank grain runs lengthwise, slightly oblique), then fibres, then fibrils
      const ob = q.y.add(q.x.mul(0.10));
      const b1 = texture(t, vec2(q.x.mul(0.9), ob.mul(7))).r, b2 = texture(t, vec2(q.x.mul(1.7).add(0.3), ob.mul(17))).r, b3 = texture(t, vec2(q.x.mul(2.2).add(0.7), ob.mul(36))).level(2.5).r, b4 = texture(t, vec2(q.x.mul(4), ob.mul(62))).level(3.2).r;
      const fibre = b1.mul(0.34).add(b2.mul(0.30)).add(b3.mul(0.22)).add(b4.mul(0.14)), groove = smoothstep(0.47, 0.36, b2.mul(0.6).add(b1.mul(0.4)));
      const f = texture(field, vec2(p.x.add(n(6, 4).r.sub(0.5).mul(0.012)), p.y.add(n(5, 6, 0.4).r.sub(0.5).mul(0.02)).add(face).mul(0.5)));
      const lob = n(3.2, 2.0, 0.2), lobF = n(8, 5, 0.1);
      // fat cap: torn, lobulated edges; thin fat lets the muscle show through
      const capD = f.r.mul(1.275).add(lob.r.sub(0.5).mul(0.75)).add(lobF.r.sub(0.5).mul(0.45)).add(b2.sub(0.5).mul(0.30));
      const cap = smoothstep(0.16, 0.80, capD).mul(face), marb = smoothstep(0.30, 0.62, f.g.add(b3.sub(0.5).mul(0.7))).mul(face ? 0.55 : 0.85);
      const fat = max(cap, marb), sil = f.b.mul(smoothstep(0.38, 0.62, n(1.6, 1.3, 0.55).r.add(b1.sub(0.5).mul(0.5)))).mul(1 - face);
      const web = texture(t, vec2(q.x.mul(5).add(lob.r.mul(0.35)), ob.mul(11).add(lob.r.mul(0.5)))).a, lobe = n(4.5, 3.4, 0.6).r.mul(0.42).add(n(11, 8, 0.2).r.mul(0.30)).add(web.mul(0.20)).add(b3.mul(0.14));
      const hM = fibre.mul(0.75).sub(groove.mul(0.30)).add(n(24, 14).r.mul(0.10)), hF = float(0.30).add(lobe.mul(0.80)).add(cap.mul(0.22));
      return { albedo: vec3(fat, fibre.sub(0.5).mul(1.9).add(0.5).clamp(0, 1).mul(groove.mul(0.45).oneMinus()), sil), rough: smoothstep(0.30, 0.72, lobe), height: mix(mix(hM, float(0.5).add(fibre.sub(0.5).mul(0.25)), sil.mul(0.7)), hF, fat) };
    });
  }

  /** Juice left on the board: seeps while resting, runs when cut. Spreads by raising the level of a noise field. */
  private puddle(): THREE.Mesh {
    const t = this.mats.noise.tile, p = positionGeometry, d = vec2(p.x.sub(this.spillX).div(0.150), p.z.sub(0.012).div(0.125)).length();
    const f = this.spillK.mul(1.15).sub(d).add(texture(t, vec2(p.x.mul(1.7), p.z.mul(1.7))).level(3).r.sub(0.5).mul(0.95)).add(texture(t, vec2(p.x.mul(5), p.z.mul(9))).level(3).r.sub(0.5).mul(0.35)).toVar();
    const film = smoothstep(0.0, 0.06, f), rimJ = smoothstep(0.09, 0.02, f), deep = smoothstep(0.05, 0.45, f).max(rimJ.mul(0.45)).toVar(), m = this.mats.make({ color: mix(vec3(0.150, 0.034, 0.015), vec3(0.060, 0.007, 0.004), deep), rough: float(0.20), opacity: film.mul(mix(float(0.50), 0.88, deep)).mul(step(0.01, this.spillK)), coat: film, coatRough: float(0.04), normalW: tsl.normalWorld.add(vec3(texture(t, p.xz.mul(6)).level(2).r.sub(0.5).mul(0.25), 0, texture(t, p.zx.mul(6)).level(2).r.sub(0.5).mul(0.25)).mul(rimJ.mul(3).add(0.4))).normalize() }) as THREE.Material;
    m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
    const g = new THREE.PlaneGeometry(0.44, 0.30).rotateX(-Math.PI / 2), o = new THREE.Mesh(g, m); o.position.y = 0.0004; o.receiveShadow = true; o.renderOrder = 1; return o;
  }
  /** 0 = clean board, 1 = the juice that should have stayed inside. */
  spill(k: number): void { this.spillK.value = k; this.spillX.value = (this.cutAt ?? 0.03) * (this.shrink.value as number); }
  /** Bulge of a face in metres at local (x,z): slack muscle when raw, tight lumps and cross-grain puckers once it has contracted. Looks only; the solver keeps its own thickness. */
  private bulge(x: N, z: N, face: N): N {
    const t = this.mats.noise.tile, o = face.mul(0.41).add(0.13), n = (sx: number, sz: number, k: number, l: number) => texture(t, vec2(x.mul(sx).add(o.mul(k)), z.mul(sz).add(o.mul(k + 1)))).level(l).r.sub(0.5);
    const pucker = n(5.2, 1.9, 2, 3.4), lump = n(1.9, 2.6, 1, 3.0), cord = n(0.9, 6.5, 3, 3.2);
    return lump.mul(0.020).add(cord.mul(0.006)).add(pucker.mul(0.011).mul(this.rug)).mul(this.rug.mul(0.65).add(0.35));
  }
  /** Same offset for skin and cut face, so the section always meets the rim. */
  private lumpy(p: N): N {
    const t = this.mats.noise.tile, w = p.y.div(this.thickness).clamp(0, 1), r = vec2(p.x.div(VACIO.length * 0.5), p.z.div(VACIO.width * 0.5)), e = smoothstep(0.35, 1.0, r.x.mul(r.x).add(r.y.mul(r.y)).sqrt());
    const j = texture(t, vec2(p.x.mul(1.1).add(0.61), p.z.mul(1.1).add(0.17))).level(4).ra.sub(0.5).add(texture(t, vec2(p.x.mul(3.1), p.z.mul(3.1))).level(4).ra.sub(0.5).mul(0.28)).mul(e).mul(0.048).mul(this.rug.mul(0.5).add(0.5));
    return vec3(p.x.add(j.x), p.y.add(this.bulge(p.x, p.z, float(1)).mul(w)).sub(this.bulge(p.x, p.z, float(0)).mul(w.oneMinus())), p.z.add(j.y));
  }
  private deform(): N {
    const p = this.lumpy(positionGeometry).toVar(), r = vec2(p.x.div(VACIO.length * 0.5), p.z.div(VACIO.width * 0.5)), r2 = r.x.mul(r.x).mul(0.8).add(r.y.mul(r.y).mul(0.55));
    return vec3(p.x.mul(this.shrink), p.y.mul(this.plump).add(r2.mul(r2).mul(this.curl).mul(this.flipSign)), p.z.mul(this.shrink));
  }

  private material(side: 1 | -1): THREE.Material {
    const face = attribute('face', 'float'), rim = attribute('rim', 'float'), q0 = uv(), t = this.mats.noise.tile, vol = this.mats.noise.vol;
    // The sides are steep in the uv plane, so detail unrolls outward by the height lost (mirrored past the bake's edge): no stretched streaks on the rim.
    const isF = face.greaterThan(0.5), drop = isF.select(float(this.thickness).sub(positionGeometry.y), positionGeometry.y).max(0), q = q0.add(normalGeometry.xz.mul(drop).mul(0.9).div(vec2(VACIO.length, VACIO.width))).toVar(), D = this.detail, pick = (k: 'a' | 'n') => mix(texture(D[0][k], q), texture(D[1][k], q), isF.select(float(1), float(0)));
    const da = pick('a'), dn = pick('n'), fat = da.r.mul(da.r).mul(isF.select(smoothstep(0.62, 0.40, rim.add(texture(t, q.mul(vec2(9, 5))).r.sub(0.5).mul(0.35))), float(1))).toVar(), fib = da.g.mul(da.g).toVar(), sil = da.b.mul(da.b), lobe = da.a, hgt = dn.b;
    // solver fields, with a hair of domain warp so the 2 mm cells never read as a grid
    const wq = q0.add(texture(t, q.mul(5)).ra.sub(0.5).mul(vec2(0.006, 0.010))), at = vec2(wq.x, wq.y.clamp(0.004, 0.996).add(face).mul(0.5)), mq = vec2(q0.x.add(texture(t, q.mul(9)).r.sub(0.5).mul(0.0022)), q0.y.clamp(0.004, 0.996).add(face).mul(0.5));
    const sm = (tx: N, c: N) => { const o = vec2(0.6 / SKIN_W, 0.3 / SKIN_H); return texture(tx, c.add(o)).add(texture(tx, c.sub(o))).add(texture(tx, c.add(vec2(o.x, o.y.negate())))).add(texture(tx, c.add(vec2(o.x.negate(), o.y)))).mul(0.25); };
    const A = sm(this.skinA, at).toVar(), B = sm(this.skinB, at).toVar(), mark = texture(this.skinB, mq.add(vec2(1.6 / SKIN_W, 0))).b.add(texture(this.skinB, mq.sub(vec2(1.6 / SKIN_W, 0))).b).add(texture(this.skinB, mq).b).div(3).toVar(), cA = texture(this.skinA, mq);
    const tMax = A.r.mul(510), n1 = texture(t, q.mul(vec2(3.1, 1.9))).r, n2 = texture(t, q.mul(vec2(13, 8))), n3 = texture(t, q.mul(vec2(41, 25)));
    const wet = A.g.toVar(), brown = mix(A.b, cA.b, 0.5).max(sm(this.skinA, mix(at, vec2(0.5, face.add(0.5).mul(0.5)), 0.16)).b.mul(0.85).mul(smoothstep(0.05, 0.45, rim))).toVar(), char = mix(A.a, cA.a, 0.6).toVar(), oil = B.r, bub = B.g, salt = B.a;
    // -------- colour ladder --------
    const rawM = mix(vec3(0.095, 0.0045, 0.0065), vec3(0.285, 0.028, 0.027), fib.mul(0.85).add(n1.mul(0.35))), rawF = mix(vec3(0.50, 0.305, 0.185), vec3(0.72, 0.565, 0.385), lobe.mul(0.9).add(n1.mul(0.4))).mul(mix(vec3(0.80, 0.36, 0.30), vec3(1, 1, 1), smoothstep(0.40, 1.05, fat.mul(0.72).add(n2.r.mul(0.30)).add(lobe.mul(0.18)))));
    const silC = vec3(0.56, 0.30, 0.29);
    const raw = mix(mix(rawM, silC, sil.mul(0.62)), rawF, fat);
    const den = smoothstep(48, 74, tMax.add(n1.sub(0.5).mul(16)).add(fib.sub(0.5).mul(8))).toVar();
    const greyM = mix(vec3(0.155, 0.080, 0.048), vec3(0.29, 0.170, 0.108), fib), greyF = mix(vec3(0.33, 0.185, 0.070), vec3(0.45, 0.285, 0.125), lobe);
    const cooked = mix(mix(greyM, vec3(0.37, 0.25, 0.17), sil.mul(0.6)), greyF, fat);
    // browning is patchy: ridges, dry spots and thin fat colour first
    const bq = smoothstep(0.04, 0.86, brown), bn = bq.add(bq.mul(float(1.12).sub(bq)).mul(n1.sub(0.5).mul(1.0).add(n2.r.sub(0.5).mul(1.9)).add(n3.r.sub(0.5).mul(1.5)).add(hgt.sub(0.5).mul(1.8)).add(fib.sub(0.4).mul(0.7)).add(0.10))).clamp(0, 1).toVar();
    const b1M = vec3(0.185, 0.064, 0.020), b2M = vec3(0.060, 0.0175, 0.0060), b1F = vec3(0.31, 0.112, 0.022), b2F = vec3(0.130, 0.040, 0.0095);
    const lad = (c0: N, c1: N, c2: N) => mix(mix(c0, c1, smoothstep(0.02, 0.48, bn)), c2, smoothstep(0.36, 0.96, bn));
    const dryS = smoothstep(0.45, 0.95, brown);
    const brM = lad(cooked, mix(b1M, b1F, fat), mix(b2M, b2F, fat));
    const mk = smoothstep(0.40, 0.72, mark.add(n3.r.sub(0.5).mul(0.35)).add(n2.r.sub(0.5).mul(0.45)).add(n1.sub(0.5).mul(1.0)).sub(0.02).add(hgt.sub(0.5).mul(0.25))).mul(smoothstep(0.10, 0.45, brown.add(mark.mul(0.35)))).toVar();
    // the crust blisters: 3-5 mm bubbles, dark in the creases between them
    const bpB = vec2(q.x.mul(VACIO.length), q.y.mul(VACIO.width)), bl0 = this.bubbles(bpB.mul(265).add(1.7), 3), bl1 = this.bubbles(bpB.mul(470).add(5.1), 4), blOn = smoothstep(0.30, 0.75, bn).mul(smoothstep(0.42, 0.60, n1.mul(0.5).add(n2.r.mul(0.5)))).toVar();
    const blist = vec4(bl0.xy.mul(bl0.z).add(bl1.xy.mul(bl1.z).mul(0.7)).mul(blOn), 0, mix(float(1), bl0.z.max(bl1.z), blOn.mul(0.75))).toVar();
    const seared = mix(brM, mix(vec3(0.020, 0.0075, 0.0045), vec3(0.042, 0.0135, 0.006), fat), mk.mul(0.86)).mul(blist.w.mul(0.5).add(0.5)).mul(mix(float(1), 0.42, smoothstep(0.60, 0.72, n2.r.add(n3.r.sub(0.5).mul(0.35))).mul(dryS)));
    const plate = texture(t, q.mul(vec2(2.1, 1.25)).add(n2.ra.sub(0.5).mul(0.03))).b, chCrack = smoothstep(0.085, 0.020, plate.min(texture(t, q.mul(vec2(5.2, 3.0)).add(n2.ra.sub(0.5).mul(0.02))).b.add(0.02))).toVar(); const ch = smoothstep(0.18, 0.80, char.add(char.mul(char.oneMinus()).mul(n2.r.sub(0.5).mul(2.2)))).toVar();
    let col = mix(mix(raw, seared, den), mix(mix(vec3(0.0022, 0.0019, 0.0018), vec3(0.0075, 0.0062, 0.0056), n3.r), vec3(0.085, 0.080, 0.076), smoothstep(0.56, 0.72, n2.r.mul(0.7).add(n3.r.mul(0.3))).mul(smoothstep(0.35, 0.95, rim).mul(0.55).add(0.05))), ch.mul(chCrack.mul(0.75).oneMinus()));
    col = col.mul(mix(float(1), 0.72, oil.mul(0.6).add(wet.mul(0.25)).clamp(0, 1).mul(ch.oneMinus())));        // wet surfaces are darker
    // -------- wet film: juice beads, liquid fat, bubbles --------
    const pool = smoothstep(0.40, 0.66, n1.mul(0.45).add(n2.r.mul(0.35)).add(hgt.oneMinus().mul(0.35)).add(oil.mul(0.35)).sub(0.12)).toVar();
    const bp = vec2(q.x.mul(VACIO.length), q.y.mul(VACIO.width)), cellA = this.bubbles(bp.mul(210), 0), cellB = this.bubbles(bp.mul(380).add(7.3), 1), act = bub.mul(den);
    const bA = cellA.z.mul(smoothstep(0.92, 0.35, cellA.w.add(act.oneMinus().mul(0.9)))), bB = cellB.z.mul(smoothstep(0.98, 0.35, cellB.w.add(act.oneMinus().mul(0.8))));
    const dryB = smoothstep(0.35, 0.9, brown).mul(den); const film = wet.mul(den.oneMinus()).mul(0.95).mul(pool.mul(0.55).add(0.45)).add(oil.mul(pool).mul(0.55)).add(bA.add(bB).mul(0.45)).add(wet.mul(den).mul(0.35).mul(pool)).add(dryB.mul(smoothstep(0.62, 0.80, pool)).mul(0.45)).mul(ch.mul(fat.mul(0.6).oneMinus()).oneMinus()).mul(dryB.mul(0.45).oneMinus()).clamp(0, 1).toVar();
    // salt: coarse parrillera crystals that sit proud, then dissolve as juice comes up
    const sc = this.bubbles(bp.mul(300).add(3.1), 2), crystal = sc.z.mul(step(sc.w, salt.mul(smoothstep(0.38, 0.68, n2.r.mul(0.6).add(n1.mul(0.45)))).mul(0.85).mul(den.mul(0.72).oneMinus()))).mul(step(0.01, salt)).toVar();
    col = mix(col, mix(vec3(0.74, 0.72, 0.69).mul(mix(float(1), 0.42, brown)), vec3(0.045, 0.036, 0.03), ch), crystal.mul(mix(float(0.92), 0.5, wet)));
    // -------- normals: low-frequency for diffuse (poor man's SSS), full detail on the coat --------
    const nL = normalLocal, up = face.mul(2).sub(1), T = cross(vec3(0, 0, 1).mul(up), nL).mul(up).normalize(), Bz = cross(nL, T).mul(-1);
    const relief = texture(this.mats.tex.stone.n, q.mul(vec2(1.1, 0.62)).add(0.2)).xy, wr = texture(this.mats.tex.clay.n, q.mul(vec2(2.4, 1.4))).xy, dry = smoothstep(0.15, 0.9, brown).toVar();
    const E = 0.004, gx = positionGeometry.x, gz = positionGeometry.z, h0 = this.bulge(gx, gz, face), swell = vec2(this.bulge(gx.add(E), gz, face).sub(h0), this.bulge(gx, gz.add(E), face).sub(h0)).div(-E).mul(smoothstep(0.3, 0.8, abs(normalGeometry.y))).toVar();
    const base = swell.add(dn.xy.mul(mix(float(0.35), 1, smoothstep(0.45, 0.9, abs(normalGeometry.y)))).add(relief.mul(1.0))), flank = smoothstep(0.55, 0.92, abs(normalGeometry.y)).toVar(), crust = wr.mul(dry.mul(0.95)).mul(flank), beads = cellA.xy.mul(bA).add(cellB.xy.mul(bB)).mul(0.9).add(sc.xy.mul(crystal).mul(1.8));
    const pert = (v: N) => nL.add(vec3(1, 0, 0).mul(v.x)).add(vec3(0, 0, 1).mul(v.y)).normalize();
    const world = (n: N) => modelWorldMatrix.mul(vec4(n, 0)).xyz.normalize();
    const nd = world(pert(base.mul(mix(float(0.75), 1.25, den)).add(crust).add(blist.xy.mul(0.42)).add(sc.xy.mul(crystal)).add(n3.ra.sub(0.5).mul(ch.mul(1.6))).add(n2.ra.sub(0.5).mul(ch.mul(1.4))))), nc = world(pert(base.mul(mix(float(0.80), 1.15, den)).mul(pool.mul(0.45).oneMinus()).add(crust.mul(0.6)).add(blist.xy.mul(0.55)).add(beads)));
    void T; void Bz; void vol; void rim; void abs; void sin; void positionLocal; void normalGeometry;
    const rough = mix(mix(mix(float(0.50), 0.44, fat), 0.70, dry), 0.93, ch).sub(oil.mul(0.12)).add(n3.r.sub(0.5).mul(0.14)).sub(crystal.mul(0.15));
    const m = this.mats.make({ color: col, rough, normalW: nd, coat: film, specTint: mix(vec3(1, 1, 1), vec3(0.42, 0.28, 0.17), den.mul(dry.max(0.55))).mul(ch.mul(0.80).oneMinus()), emissive: vec3(3.2, 0.36, 0.02).mul(smoothstep(0.35, 0.95, chCrack).mul(smoothstep(0.6, 0.95, ch))).mul(this.glow).mul(smoothstep(0.58, 0.72, n1.mul(0.75).add(n2.r.mul(0.25)))).mul(smoothstep(0.10, 0.70, rim)), coatRough: mix(float(0.24), 0.15, oil.max(dryB.mul(0.6))).add(n2.r.sub(0.5).mul(0.16)), coatNormalW: nc,
      ao: mix(float(0.62), 1, smoothstep(0.15, 0.65, hgt.add(fat.mul(0.2)))) }) as N;
    m.positionNode = this.deform();
    m.maskNode = side === 1 ? positionGeometry.x.lessThan(this.cutX) : positionGeometry.x.greaterThanEqual(this.cutX);
    return m as THREE.Material;
  }
  /** One jittered cell layer: xy = slope inside the dome, z = dome mask, w = random. Radius breathes with time for bubbles. */
  private bubbles(p: N, layer: number): N {
    return Fn(() => {
      const g = floor(p), f = fract(p), h = texture(this.mats.noise.tile, g.add(0.5 + layer * 37).div(512)).level(0), h2 = texture(this.mats.noise.tile, g.add(181.5 + layer * 11).div(512)).level(0);
      const rnd = fract(h.r.mul(91.7).add(h2.g.mul(47.3))), ph = fract(h2.r.mul(77.1).add(h.g.mul(13.7))), life = layer < 2 ? fract(this.time.mul(rnd.mul(0.9).add(0.7)).add(ph)) : float(0.7);
      const c = vec2(0.5).add(vec2(fract(h.g.mul(33.1)), fract(h2.g.mul(29.9))).sub(0.5).mul(0.42)), r = life.sqrt().mul(0.20).add(0.09).mul(rnd.mul(0.6).add(0.6)), d = f.sub(c), l = length(d).div(r);
      const alive = layer < 2 ? step(life, 0.93) : float(1);
      return vec4(d.div(r).mul(smoothstep(1.05, 0.75, l)), smoothstep(1.0, 0.82, l).mul(alive), rnd);
    })();
  }

  /** Cut face: colour comes from the maximum temperature each voxel ever reached and the juice it still holds. */
  private section(): THREE.Material {
    const q = uv(), t = this.mats.noise.tile, u = positionGeometry.x.div(VACIO.length).add(0.5), n = texture(t, q.mul(vec2(11, 2.4))), n2 = texture(t, q.mul(vec2(38, 8)));
    const X = q.x.mul(VACIO.width), Y = q.y.mul(VACIO.thickness), wf = texture(t, vec2(X.mul(5), Y.mul(5))).ra.sub(0.5), fa = X.mul(0.50).add(Y.mul(0.866)).add(wf.x.mul(0.003)), fb = X.mul(0.866).sub(Y.mul(0.50)).add(wf.y.mul(0.004));
    const bundle = texture(t, vec2(fb.mul(44), fa.mul(2.4))).level(2.4).r, strand = texture(t, vec2(fb.mul(120), fa.mul(5))).level(2.0).r, gap = smoothstep(0.47, 0.36, bundle);
    const V = texture3D(this.vox, vec3(u, q.x, q.y).add(vec3(0, n.r.sub(0.5).mul(0.02), n2.r.sub(0.5).mul(0.03)))), T = V.r.mul(255).add(bundle.sub(0.5).mul(4)).add(n.r.sub(0.5).mul(5)), juice = V.g, fat = V.b;
    // bundles cut across the grain: rounded polygonal cells
    const lean = vec2(q.x.add(q.y.mul(0.055)), q.y), bun = texture(t, vec2(lean.x.mul(3.6), lean.y.mul(1.05))).r, fine = texture(t, vec2(lean.x.mul(10.5), lean.y.mul(2.9))).r, wav = (a: number, o: number) => q.y.sub(a).add(texture(t, vec2(q.x.mul(0.45).add(o), o)).r.sub(0.5).mul(0.42)).add(texture(t, vec2(q.x.mul(2.2).add(o), o)).r.sub(0.5).mul(0.09)).abs();
    const th = texture(t, vec2(q.x.mul(1.3), 0.7)).r, seam = smoothstep(0.022, 0.008, wav(0.34, 0.13)).mul(smoothstep(0.42, 0.56, th)).max(smoothstep(0.018, 0.006, wav(0.66, 0.57)).mul(smoothstep(0.56, 0.44, th))).max(smoothstep(0.010, 0.004, wav(0.50, 0.81)).mul(0.6));
    const raw = vec3(0.30, 0.020, 0.022), rare = vec3(0.43, 0.046, 0.034), med = vec3(0.45, 0.080, 0.056), pink = vec3(0.41, 0.125, 0.082), grey = vec3(0.30, 0.150, 0.090), crust = vec3(0.085, 0.028, 0.012);
    let c = mix(raw, rare, smoothstep(38, 50, T)); c = mix(c, med, smoothstep(50, 58, T)); c = mix(c, pink, smoothstep(57, 65, T)); c = mix(c, grey, smoothstep(63, 76, T)); c = mix(c, vec3(0.19, 0.105, 0.062), smoothstep(84, 100, T)); c = mix(c, crust, smoothstep(112, 165, T));
    c = c.mul(mix(float(0.88), 1.10, smoothstep(0.34, 0.66, bundle))).mul(mix(float(0.90), 1.09, smoothstep(0.34, 0.66, strand))).mul(mix(float(0.93), 1.06, smoothstep(0.38, 0.62, n2.r))).mul(gap.mul(0.12).oneMinus());
    // the seared line at both skins comes from the browning the solver stored there
    const skinAt = (fc: number) => texture(this.skinA, vec2(u, q.x.clamp(0.004, 0.996).add(fc).mul(0.5))), line = (d: N, a: N) => smoothstep(float(0.060).add(n.r.sub(0.5).mul(0.07)).add(a.b.mul(0.055)), float(0.012), d).mul(smoothstep(0.08, 0.55, a.b.max(a.a)));
    const sear = line(q.y.oneMinus(), skinAt(1)).max(line(q.y, skinAt(0))).toVar();
    const F = smoothstep(0.35, 0.65, fat.add(n2.r.sub(0.5).mul(0.35))).max(seam.mul(strand.mul(0.9).add(0.28)).clamp(0, 0.78)); c = mix(c, mix(vec3(0.74, 0.60, 0.45), vec3(0.60, 0.36, 0.13), smoothstep(60, 130, T)), F); c = mix(c, mix(vec3(0.060, 0.021, 0.009), vec3(0.17, 0.062, 0.018), F), sear.mul(0.92));
    const f = this.mats.box(positionWorld, tsl.normalWorld), bump = vec2(bundle.sub(0.5).mul(0.9).add(strand.sub(0.5).mul(0.9)).add(n2.r.sub(0.5).mul(0.5)), bundle.sub(0.5).mul(-0.85).add(strand.sub(0.5).mul(-0.55))).mul(1.1), nW = this.mats.perturb(tsl.normalWorld, f.T, f.B, bump);
    const m = this.mats.make({ color: c, rough: float(0.52).sub(juice.mul(0.18)), normalW: nW, coat: smoothstep(0.10, 0.6, juice).mul(mix(float(0.30), 1, smoothstep(0.44, 0.56, bundle))).mul(sear.mul(0.7).oneMinus()), coatRough: float(0.14), coatNormalW: nW }) as N;
    const p = this.lumpy(positionGeometry).toVar(); m.positionNode = vec3(p.x.mul(this.shrink), p.y.mul(this.plump), p.z.mul(this.shrink));
    return m as THREE.Material;
  }

  update(s: Snapshot): void {
    (this.skinA.image.data as Uint8Array).set(s.skinA); this.skinA.needsUpdate = true;
    (this.skinB.image.data as Uint8Array).set(s.skinB); this.skinB.needsUpdate = true;
    const b = Math.max(...s.meat.brown); const burnt = (s.meat.charArea[0] + s.meat.charArea[1]) / 2; this.rug.value = 0.35 + 0.65 * Math.min(1, b * 1.6) + 0.7 * burnt;
    this.glow.value = s.pose.place === 'parrilla' ? burnt * (0.35 + Math.min(1, s.flares.reduce((a, f) => a + f.s, 0))) : 0;
    this.shrink.value = s.meat.shrink * (1 - 0.07 * burnt); this.plump.value = s.meat.plump; this.curl.value = Math.max(-0.004, Math.min(0.026, s.meat.curl + 0.012 * burnt));
  }
  setVox(v: VoxAnswer, fatOf: (i: number) => number): void {
    const d = this.vox.image.data as unknown as Uint8Array; for (let i = 0; i < v.maxTemp.length; i++) { d[i * 4] = v.maxTemp[i]!; d[i * 4 + 1] = v.juice[i]!; d[i * 4 + 2] = fatOf(i) * 255; d[i * 4 + 3] = v.temp[i]!; } this.vox.needsUpdate = true;
  }
  /** Splits the cut at local x (raw coordinates). Pass null to heal. */
  setCut(x: number | null): void {
    if (x === this.cutAt) return; this.cutAt = x;
    for (const c of this.caps) { c.removeFromParent(); c.geometry.dispose(); } this.caps = [];
    this.half.visible = x !== null; this.cutX.value = x ?? 10;
    if (x !== null) { for (const d of [1, -1] as const) { const m = new THREE.Mesh(sectionGeometry(VACIO, x, d), this.sectionMat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; (d > 0 ? this.mesh : this.half).add(m); this.caps.push(m); } }
    this.setOpen(0);
  }
  /** Opens the two halves like a book so the cross-section faces the player. */
  setOpen(k: number): void {
    this.cutAmount = k; const s = this.shrink.value as number, x = (this.cutAt ?? 0) * s;
// hinge on the far edge of the cut; the body may be upside down, which mirrors local z
    const f = this.flipSign.value as number, hz = -0.105 * s * f, turn = (o: THREE.Object3D, a: number, dx: number) => { const c = Math.cos(a), n = Math.sin(a); o.rotation.set(0, a, 0); o.position.set(x - (x * c + hz * n) + dx * k, 0, hz - (-x * n + hz * c) + 0.035 * k * f); };
    turn(this.mesh, -0.80 * k * f, -0.012); turn(this.half, 0.80 * k * f, 0.012);
  }
  /** pose -> transform. `lift` raises it (tongs), `roll` 0..1 is the animated flip around the long axis. */
  place(pose: MeatPose, grillY: number, lift: number, roll: number, yaw: number, x: number, z: number, tilt = 0): void {
    const base = pose.place === 'tabla' ? BOARD.y : grillY, th = this.thickness * (this.plump.value as number), a = roll * Math.PI;
    this.group.position.set(x, base + lift + 0.0005, z); this.group.rotation.set(0, yaw, tilt);
    const hw = VACIO.width * 0.5 * (this.shrink.value as number);
    // pivot about the mid-plane, lifting by the swept half width while on edge
    this.body.rotation.x = -a; const c = Math.cos(a), sn = Math.sin(a), mid = th / 2;
    this.body.position.set(0, mid + Math.abs(sn) * hw * 0.86 - mid * c, mid * sn); // the near edge rises and rolls away from the cook
    this.flipSign.value = c >= 0 ? 1 : -1;
  }
}
void GRILL; void FIREBOX;
