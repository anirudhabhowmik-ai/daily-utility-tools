"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ChangeEvent, DragEvent, MutableRefObject, Ref } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";

/* ================================================================== */
/*  Types                                                              */
/* ================================================================== */

type Difficulty = "easy" | "normal" | "hard";
type Status = "setup" | "countdown" | "playing" | "won" | "lost";
type Region = "head" | "body";
type Guard = Region | null;

type ZoneKey =
  | "forehead"
  | "leftEye"
  | "rightEye"
  | "nose"
  | "leftCheek"
  | "rightCheek"
  | "mouth"
  | "chin"
  | "leftEar"
  | "rightEar"
  | "chest"
  | "belly"
  | "arm"
  | "leg";

interface Look {
  skin: string;
  shirt: string;
  hair: string;
}

interface Fit {
  zoom: number;
  x: number;
  y: number;
}

interface StrikeInfo {
  zone: ZoneKey;
  region: Region;
  point: THREE.Vector3;
  clientX: number;
  clientY: number;
}

interface StrikeResult {
  damage: number;
  blocked: boolean;
  crit: boolean;
  weak: boolean;
  superHit: boolean;
  practice: boolean;
  power: number;
  color: string;
}

interface FxApi {
  burst: (
    p: THREE.Vector3,
    color: string,
    count: number,
    power: number,
  ) => void;
  glove: (p: THREE.Vector3, side: number) => void;
  ring: (p: THREE.Vector3, color: string) => void;
  shake: (amount: number) => void;
}

interface GameState {
  status: Status;
  hp: number;
  maxHp: number;
  timeLeft: number;
  maxTime: number;
  score: number;
  hits: number;
  misses: number;
  combo: number;
  maxCombo: number;
  lastHit: number;
  power: number;
  superArmed: boolean;
  weakSpot: ZoneKey | null;
  weakTimer: number;
  weakHits: number;
  guard: Guard;
  guardTimer: number;
  zoneHits: Partial<Record<ZoneKey, number>>;
  stars: number;
  rank: string;
  newBest: boolean;
}

interface Popup {
  id: number;
  x: number;
  y: number;
  text: string;
  cls: string;
}

type Sfx =
  | "hit"
  | "heavy"
  | "super"
  | "block"
  | "miss"
  | "count"
  | "go"
  | "win"
  | "lose"
  | "ko"
  | "tick"
  | "weak";

/* ================================================================== */
/*  Constants & data                                                   */
/* ================================================================== */

const R = 0.62; // head radius
const HS: [number, number, number] = [0.95, 1.08, 0.98]; // head scale

// Face mask (partial sphere that carries the uploaded photo)
const PHI_LEN = 1.56;
const PHI_START = Math.PI / 2 - PHI_LEN / 2;
const THETA_START = 0.72;
const THETA_LEN = 1.8;
const MASK_ASPECT = 0.78;

const BUMPS = 8;
const BUMP_LIFE = 3.4;
const MAX_PARTICLES = 90;

const DIFFICULTY: Record<
  Difficulty,
  {
    label: string;
    icon: string;
    hp: number;
    time: number;
    base: number;
    weakEvery: number;
    guardEvery: number | null;
    blurb: string;
  }
> = {
  easy: {
    label: "Chill",
    icon: "🌿",
    hp: 2200,
    time: 60,
    base: 14,
    weakEvery: 4,
    guardEvery: null,
    blurb: "60s, no guard",
  },
  normal: {
    label: "Fighter",
    icon: "🥊",
    hp: 3200,
    time: 50,
    base: 14,
    weakEvery: 3,
    guardEvery: 4.5,
    blurb: "50s, enemy guards",
  },
  hard: {
    label: "Champion",
    icon: "👑",
    hp: 4600,
    time: 45,
    base: 14,
    weakEvery: 2.2,
    guardEvery: 3.2,
    blurb: "45s, fast guard",
  },
};

const headPoint = (x: number, y: number): [number, number, number] => {
  const nx = x / (HS[0] * R);
  const ny = y / (HS[1] * R);
  const z = HS[2] * R * Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny));
  return [x, y, z + 0.035];
};

const ZONES: Record<
  ZoneKey,
  {
    label: string;
    mult: number;
    region: Region;
    anchor: [number, number, number] | null;
    rotY?: number;
  }
> = {
  forehead: {
    label: "Forehead",
    mult: 1.0,
    region: "head",
    anchor: headPoint(0, 0.38),
  },
  leftEye: {
    label: "Left eye",
    mult: 1.3,
    region: "head",
    anchor: headPoint(-0.2, 0.15),
  },
  rightEye: {
    label: "Right eye",
    mult: 1.3,
    region: "head",
    anchor: headPoint(0.2, 0.15),
  },
  nose: {
    label: "Nose",
    mult: 1.5,
    region: "head",
    anchor: headPoint(0, -0.04),
  },
  leftCheek: {
    label: "Left cheek",
    mult: 1.1,
    region: "head",
    anchor: headPoint(-0.3, -0.14),
  },
  rightCheek: {
    label: "Right cheek",
    mult: 1.1,
    region: "head",
    anchor: headPoint(0.3, -0.14),
  },
  mouth: {
    label: "Mouth",
    mult: 1.3,
    region: "head",
    anchor: headPoint(0, -0.27),
  },
  chin: {
    label: "Chin",
    mult: 1.7,
    region: "head",
    anchor: headPoint(0, -0.46),
  },
  leftEar: {
    label: "Left ear",
    mult: 0.9,
    region: "head",
    anchor: [-0.68, 0, 0.02],
    rotY: -Math.PI / 2,
  },
  rightEar: {
    label: "Right ear",
    mult: 0.9,
    region: "head",
    anchor: [0.68, 0, 0.02],
    rotY: Math.PI / 2,
  },
  chest: { label: "Chest", mult: 0.8, region: "body", anchor: [0, 1.5, 0.4] },
  belly: { label: "Belly", mult: 1.1, region: "body", anchor: [0, 0.95, 0.4] },
  arm: { label: "Arm", mult: 0.5, region: "body", anchor: null },
  leg: { label: "Leg", mult: 0.4, region: "body", anchor: null },
};

const WEAK_CANDIDATES: ZoneKey[] = [
  "forehead",
  "nose",
  "leftCheek",
  "rightCheek",
  "mouth",
  "chin",
  "leftEar",
  "rightEar",
  "chest",
  "belly",
];

const SKINS = ["#f1c9a5", "#e8b18d", "#c68863", "#8d5a3b", "#5c3a24"];
const SHIRTS = [
  "#343b65",
  "#e04f5f",
  "#2fa37a",
  "#7c4dff",
  "#f59e0b",
  "#111827",
];
const HAIRS = [
  "#1b1b1f",
  "#5b3a1e",
  "#c68b3d",
  "#d94b4b",
  "#8b8fa3",
  "#6d28d9",
];

const NOOP_FX: FxApi = {
  burst: () => {},
  glove: () => {},
  ring: () => {},
  shake: () => {},
};

const noRay = { raycast: () => null };

/* ================================================================== */
/*  Helpers                                                            */
/* ================================================================== */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const easeIn = (x: number) => x * x * x;

type Spring = { x: number; v: number };
const spring = (): Spring => ({ x: 0, v: 0 });
const stepSpring = (s: Spring, dt: number, k: number, c: number) => {
  const a = -k * s.x - c * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
};

function classifyHead(dx: number, dy: number, dz: number): ZoneKey {
  if (Math.abs(dx) > 0.5 && dz < 0.3) return dx < 0 ? "leftEar" : "rightEar";
  if (dy > 0.3) return "forehead";
  if (dy > 0.04) {
    if (Math.abs(dx) < 0.07) return "nose";
    if (Math.abs(dx) < 0.4) return dx < 0 ? "leftEye" : "rightEye";
    return dx < 0 ? "leftCheek" : "rightCheek";
  }
  if (dy > -0.16) {
    if (Math.abs(dx) < 0.14) return "nose";
    return dx < 0 ? "leftCheek" : "rightCheek";
  }
  if (dy > -0.36) {
    if (Math.abs(dx) < 0.2) return "mouth";
    return dx < 0 ? "leftCheek" : "rightCheek";
  }
  return "chin";
}

const pickWeak = (prev: ZoneKey | null): ZoneKey => {
  const pool = WEAK_CANDIDATES.filter((z) => z !== prev);
  return pool[Math.floor(Math.random() * pool.length)];
};

const pickGuard = (prev: Guard): Guard => {
  if (prev === null) return Math.random() < 0.5 ? "head" : "body";
  if (Math.random() < 0.35) return null;
  return prev === "head" ? "body" : "head";
};

const makeGame = (d: Difficulty): GameState => ({
  status: "setup",
  hp: DIFFICULTY[d].hp,
  maxHp: DIFFICULTY[d].hp,
  timeLeft: DIFFICULTY[d].time,
  maxTime: DIFFICULTY[d].time,
  score: 0,
  hits: 0,
  misses: 0,
  combo: 0,
  maxCombo: 0,
  lastHit: 0,
  power: 0,
  superArmed: false,
  weakSpot: null,
  weakTimer: 0,
  weakHits: 0,
  guard: null,
  guardTimer: 0,
  zoneHits: {},
  stars: 0,
  rank: "-",
  newBest: false,
});

const bestKey = (d: Difficulty) => `stress-punch-best-${d}`;
const loadBest = (d: Difficulty) => {
  try {
    return Number(localStorage.getItem(bestKey(d)) || 0) || 0;
  } catch {
    return 0;
  }
};
const saveBest = (d: Difficulty, n: number) => {
  try {
    localStorage.setItem(bestKey(d), String(n));
  } catch {
    /* storage unavailable */
  }
};

function makeFeatherTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const x = c.getContext("2d");
  if (!x) return null;
  x.fillStyle = "#000";
  x.fillRect(0, 0, 256, 256);
  const g = x.createRadialGradient(128, 128, 40, 128, 128, 126);
  g.addColorStop(0, "#fff");
  g.addColorStop(0.7, "#fff");
  g.addColorStop(1, "#000");
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function makeBlobTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const x = c.getContext("2d");
  if (!x) return null;
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, "rgba(0,0,0,0.65)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/* ================================================================== */
/*  3D: photo mapped onto the face                                     */
/* ================================================================== */

function PhotoFace({
  url,
  fit,
  matRef,
}: {
  url: string;
  fit: Fit;
  matRef: Ref<THREE.MeshBasicMaterial>;
}) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const alpha = useMemo(() => makeFeatherTexture(), []);

  useEffect(() => {
    let alive = true;
    const loader = new THREE.TextureLoader();
    loader.load(url, (t) => {
      if (!alive) {
        t.dispose();
        return;
      }
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      setTex(t);
    });
    return () => {
      alive = false;
    };
  }, [url]);

  useEffect(() => {
    return () => {
      tex?.dispose();
    };
  }, [tex]);

  useEffect(() => {
    if (!tex) return;
    const img = tex.image as { width: number; height: number };
    const ia = img.width / img.height;
    let rx = 1;
    let ry = 1;
    if (ia > MASK_ASPECT) rx = MASK_ASPECT / ia;
    else ry = ia / MASK_ASPECT;
    rx /= fit.zoom;
    ry /= fit.zoom;
    const ox = ((1 - rx) / 2) * (1 + fit.x);
    const oy = ((1 - ry) / 2) * (1 + fit.y);
    tex.repeat.set(rx, ry);
    tex.offset.set(ox, oy);
  }, [tex, fit.zoom, fit.x, fit.y]);

  if (!tex) return null;

  return (
    <mesh scale={HS} userData={{ part: "head" }}>
      <sphereGeometry
        args={[R * 1.012, 56, 44, PHI_START, PHI_LEN, THETA_START, THETA_LEN]}
      />
      <meshBasicMaterial
        ref={matRef}
        map={tex}
        alphaMap={alpha ?? undefined}
        transparent
        toneMapped={false}
      />
    </mesh>
  );
}

function CartoonFace({ mouthRef }: { mouthRef: Ref<THREE.Mesh> }) {
  return (
    <group>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={headPoint(sd * 0.2, 0.16)} scale={[1, 1.15, 0.5]}>
            <sphereGeometry args={[0.1, 20, 20]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <mesh
            position={(() => {
              const p = headPoint(sd * 0.2, 0.16);
              return [p[0], p[1], p[2] + 0.045] as [number, number, number];
            })()}
          >
            <sphereGeometry args={[0.045, 16, 16]} />
            <meshBasicMaterial color="#1f1f24" />
          </mesh>
          <mesh
            position={(() => {
              const p = headPoint(sd * 0.2, 0.34);
              return [p[0], p[1], p[2]] as [number, number, number];
            })()}
            rotation={[0, 0, sd * -0.25]}
          >
            <boxGeometry args={[0.18, 0.035, 0.03]} />
            <meshBasicMaterial color="#3a2a22" />
          </mesh>
          <mesh position={headPoint(sd * 0.34, -0.1)} scale={[1, 0.65, 0.3]}>
            <sphereGeometry args={[0.08, 16, 16]} />
            <meshBasicMaterial color="#ff9aa2" transparent opacity={0.55} />
          </mesh>
        </group>
      ))}
      <mesh position={headPoint(0, -0.06)}>
        <sphereGeometry args={[0.07, 16, 16]} />
        <meshStandardMaterial color="#d99a78" roughness={0.8} />
      </mesh>
      <mesh ref={mouthRef} position={headPoint(0, -0.27)}>
        <sphereGeometry args={[0.1, 20, 16]} />
        <meshBasicMaterial color="#6b1d1d" />
      </mesh>
    </group>
  );
}

function WeakRing({
  pos,
  rotY = 0,
}: {
  pos: [number, number, number];
  rotY?: number;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 7) * 0.18;
    ref.current.scale.set(s, s, s);
  });
  return (
    <group position={pos} rotation={[0, rotY, 0]}>
      <group ref={ref}>
        <mesh {...noRay}>
          <torusGeometry args={[0.13, 0.02, 12, 44]} />
          <meshBasicMaterial color="#ffe066" toneMapped={false} />
        </mesh>
        <mesh {...noRay}>
          <circleGeometry args={[0.055, 20]} />
          <meshBasicMaterial
            color="#ffe066"
            transparent
            opacity={0.6}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

/* ================================================================== */
/*  3D: the opponent                                                   */
/* ================================================================== */

interface CharacterProps {
  photoUrl: string | null;
  look: Look;
  fit: Fit;
  guard: Guard;
  weakSpot: ZoneKey | null;
  ko: boolean;
  hpRatio: number;
  showcase: boolean;
  onStrike: (info: StrikeInfo) => StrikeResult | null;
  fx: MutableRefObject<FxApi>;
}

function Character({
  photoUrl,
  look,
  fit,
  guard,
  weakSpot,
  ko,
  hpRatio,
  showcase,
  onStrike,
  fx,
}: CharacterProps) {
  const root = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const starsRef = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const mouthRef = useRef<THREE.Mesh>(null);
  const skinMat = useRef<THREE.MeshStandardMaterial>(null);
  const faceMat = useRef<THREE.MeshBasicMaterial>(null);
  const guardMat = useRef<THREE.MeshBasicMaterial>(null);
  const bumpMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const bumps = useRef(
    Array.from({ length: BUMPS }, () => ({ life: 0, size: 0 })),
  );
  const bumpCursor = useRef(0);
  const sp = useRef({
    tx: spring(),
    tz: spring(),
    push: spring(),
    hy: spring(),
    hx: spring(),
    hz: spring(),
    arm: spring(),
    hurt: spring(),
  });
  const flash = useRef(0);
  const koAmt = useRef(0);
  const side = useRef(1);
  const timers = useRef<number[]>([]);

  const skinBase = useMemo(() => new THREE.Color(look.skin), [look.skin]);
  const red = useMemo(() => new THREE.Color("#ff4d4d"), []);
  const blob = useMemo(() => makeBlobTexture(), []);

  useEffect(() => {
    const list = timers.current;
    return () => {
      list.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 30);
    const t = state.clock.elapsedTime;
    const r = root.current;
    const h = headRef.current;
    if (!r || !h) return;
    const s = sp.current;

    stepSpring(s.tx, dt, 70, 8);
    stepSpring(s.tz, dt, 70, 8);
    stepSpring(s.push, dt, 90, 10);
    stepSpring(s.hy, dt, 55, 5.5);
    stepSpring(s.hx, dt, 55, 5.5);
    stepSpring(s.hz, dt, 55, 5.5);
    stepSpring(s.arm, dt, 40, 4);
    s.hurt.x *= Math.exp(-dt * 4);

    koAmt.current +=
      ((ko ? 1 : 0) - koAmt.current) * Math.min(1, dt * (ko ? 4 : 6));
    const k = koAmt.current;

    const breathe = Math.sin(t * 2) * 0.02;
    const sway = showcase ? Math.sin(t * 0.8) * 0.35 : Math.sin(t * 0.7) * 0.04;

    r.rotation.set(s.tx.x - k * 1.4, sway, s.tz.x);
    r.position.set(0, breathe - k * 0.5, s.push.x - k * 0.5);

    const weary = (1 - hpRatio) * 0.18;
    h.rotation.set(
      s.hx.x + Math.sin(t * 1.3) * 0.02 - k * 0.3,
      s.hy.x,
      s.hz.x + weary * Math.sin(t * 0.9 + 1),
    );
    h.position.y = 2.3 + Math.sin(t * 2 + 0.5) * 0.015;

    if (armL.current)
      armL.current.rotation.z = -0.28 - s.arm.x * 0.8 + Math.sin(t * 2) * 0.04;
    if (armR.current)
      armR.current.rotation.z = 0.28 + s.arm.x * 0.8 - Math.sin(t * 2) * 0.04;

    flash.current *= Math.exp(-dt * 7);
    const f = flash.current;
    if (skinMat.current)
      skinMat.current.color.copy(skinBase).lerp(red, f * 0.55);
    if (faceMat.current)
      faceMat.current.color.setRGB(1, 1 - f * 0.5, 1 - f * 0.5);

    if (mouthRef.current) {
      const open = 0.35 + Math.min(1, s.hurt.x) * 0.9 + (1 - hpRatio) * 0.4;
      mouthRef.current.scale.set(1.2, open, 0.5);
    }

    bumps.current.forEach((b, i) => {
      const m = bumpMeshes.current[i];
      if (!m) return;
      if (b.life <= 0) {
        m.visible = false;
        return;
      }
      b.life -= dt;
      const age = BUMP_LIFE - b.life;
      const pop = Math.min(1, age / 0.16);
      const ease = 1 + 2.2 * Math.pow(pop - 1, 3) + 1.2 * Math.pow(pop - 1, 2);
      const fade = Math.min(1, Math.max(0, b.life) / 0.8);
      m.visible = true;
      m.scale.setScalar(Math.max(0.001, b.size * ease * fade));
    });

    if (starsRef.current) {
      const dizzy = ko || hpRatio < 0.25;
      starsRef.current.visible = dizzy;
      starsRef.current.rotation.y = t * 3;
    }

    if (guardMat.current) {
      guardMat.current.opacity = 0.12 + Math.sin(t * 6) * 0.04;
    }
  });

  const spawnBump = (local: THREE.Vector3) => {
    const idx = bumpCursor.current++ % BUMPS;
    const m = bumpMeshes.current[idx];
    if (!m) return;
    const d = new THREE.Vector3(
      local.x / HS[0],
      local.y / HS[1],
      local.z / HS[2],
    ).normalize();
    m.position
      .set(d.x * HS[0], d.y * HS[1], d.z * HS[2])
      .multiplyScalar(R * 1.03);
    bumps.current[idx] = { life: BUMP_LIFE, size: 0.12 + Math.random() * 0.05 };
  };

  const handleDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const part = e.object.userData.part as string | undefined;
    const rootEl = root.current;
    const headEl = headRef.current;
    if (!part || !rootEl || !headEl) return;

    const world = e.point.clone();
    let zone: ZoneKey;
    let region: Region;
    let headLocal: THREE.Vector3 | null = null;

    if (part === "head") {
      headLocal = headEl.worldToLocal(world.clone());
      zone = classifyHead(headLocal.x, headLocal.y, headLocal.z);
      region = "head";
    } else if (part === "torso") {
      const lp = rootEl.worldToLocal(world.clone());
      zone = lp.y > 1.2 ? "chest" : "belly";
      region = "body";
    } else if (part === "arm") {
      zone = "arm";
      region = "body";
    } else {
      zone = "leg";
      region = "body";
    }

    side.current *= -1;
    const sd = side.current;
    const native = e.nativeEvent;

    const result = onStrike({
      zone,
      region,
      point: world,
      clientX: native.clientX,
      clientY: native.clientY,
    });
    if (!result) return;

    fx.current.glove(world, sd);

    const id = window.setTimeout(() => {
      const p = result.power;
      const s = sp.current;
      const dx = world.x;

      s.push.v -= 3.2 * p;
      if (region === "head") s.tx.v -= 2.2 * p;
      else if (zone === "belly") s.tx.v += 2.8 * p;
      else s.tx.v -= 1.2 * p;
      s.tz.v += -dx * 2.4 * p;

      if (headLocal) {
        s.hy.v += headLocal.x * 16 * p;
        s.hx.v -= headLocal.y * 10 * p + 6 * p;
        s.hz.v -= headLocal.x * 8 * p;
      } else {
        s.hx.v -= 3 * p;
      }

      s.arm.v += 5 * p;
      s.hurt.x = 1;
      flash.current = Math.min(1, 0.4 + 0.4 * p) * (result.blocked ? 0.3 : 1);

      if (!result.blocked && headLocal && !result.practice)
        spawnBump(headLocal);
      if (result.practice && headLocal) spawnBump(headLocal);

      fx.current.burst(
        world,
        result.color,
        result.superHit ? 36 : result.crit || result.weak ? 22 : 12,
        1 + p * 0.5,
      );
      fx.current.ring(world, result.color);
      fx.current.shake(
        result.superHit ? 0.4 : result.crit || result.weak ? 0.2 : 0.08 * p,
      );
    }, 95);
    timers.current.push(id);
  };

  const weak = weakSpot ? ZONES[weakSpot] : null;

  return (
    <>
      {/* soft contact shadow stays on the floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} {...noRay}>
        <circleGeometry args={[1.25, 40]} />
        <meshBasicMaterial
          map={blob ?? undefined}
          color={blob ? "#ffffff" : "#000000"}
          transparent
          opacity={blob ? 1 : 0.25}
          depthWrite={false}
        />
      </mesh>

      <group ref={root} onPointerDown={handleDown}>
        {/* legs */}
        {[-0.22, 0.22].map((x) => (
          <group key={x} position={[x, 0.3, 0]}>
            <mesh userData={{ part: "leg" }}>
              <capsuleGeometry args={[0.15, 0.34, 8, 16]} />
              <meshStandardMaterial color="#2c3158" roughness={0.85} />
            </mesh>
            <mesh position={[0, -0.27, 0.1]} userData={{ part: "leg" }}>
              <boxGeometry args={[0.32, 0.14, 0.46]} />
              <meshStandardMaterial color="#1c1c24" roughness={0.6} />
            </mesh>
          </group>
        ))}

        {/* torso */}
        <mesh
          position={[0, 1.15, 0]}
          scale={[1.05, 1, 0.86]}
          userData={{ part: "torso" }}
        >
          <capsuleGeometry args={[0.42, 0.42, 10, 20]} />
          <meshStandardMaterial color={look.shirt} roughness={0.8} />
        </mesh>

        {/* neck */}
        <mesh position={[0, 1.84, 0]} userData={{ part: "torso" }}>
          <cylinderGeometry args={[0.15, 0.17, 0.3, 16]} />
          <meshStandardMaterial color={look.skin} roughness={0.85} />
        </mesh>

        {/* arms with boxing gloves */}
        {[-1, 1].map((sd) => (
          <group
            key={sd}
            ref={sd < 0 ? armL : armR}
            position={[sd * 0.55, 1.6, 0]}
          >
            <mesh position={[0, -0.34, 0]} userData={{ part: "arm" }}>
              <capsuleGeometry args={[0.12, 0.4, 8, 14]} />
              <meshStandardMaterial color={look.skin} roughness={0.85} />
            </mesh>
            <mesh position={[0, -0.8, 0.04]} userData={{ part: "arm" }}>
              <sphereGeometry args={[0.2, 24, 24]} />
              <meshStandardMaterial color="#d93a3a" roughness={0.4} />
            </mesh>
          </group>
        ))}

        {/* body zone marker */}
        {weak && weak.region === "body" && weak.anchor && (
          <WeakRing pos={weak.anchor} />
        )}

        {/* body guard shield */}
        {guard === "body" && (
          <group position={[0, 1.1, 0]}>
            <mesh {...noRay}>
              <capsuleGeometry args={[0.72, 0.5, 12, 24]} />
              <meshBasicMaterial
                ref={guardMat}
                color="#5ab0ff"
                transparent
                opacity={0.14}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            <mesh {...noRay}>
              <capsuleGeometry args={[0.73, 0.5, 8, 14]} />
              <meshBasicMaterial
                color="#9fd3ff"
                wireframe
                transparent
                opacity={0.2}
              />
            </mesh>
          </group>
        )}

        {/* head */}
        <group ref={headRef} position={[0, 2.3, 0]}>
          <mesh scale={HS} userData={{ part: "head" }}>
            <sphereGeometry args={[R, 52, 44]} />
            <meshStandardMaterial
              ref={skinMat}
              color={look.skin}
              roughness={0.8}
            />
          </mesh>

          {/* hair: top cap + back */}
          <mesh scale={HS} userData={{ part: "head" }}>
            <sphereGeometry
              args={[R * 1.045, 40, 24, 0, Math.PI * 2, 0, 0.72]}
            />
            <meshStandardMaterial
              color={look.hair}
              roughness={0.6}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh scale={HS} userData={{ part: "head" }}>
            <sphereGeometry
              args={[
                R * 1.045,
                40,
                28,
                Math.PI / 2 + 0.75,
                Math.PI * 2 - 1.5,
                0,
                1.9,
              ]}
            />
            <meshStandardMaterial
              color={look.hair}
              roughness={0.6}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* ears */}
          {[-1, 1].map((sd) => (
            <mesh
              key={sd}
              position={[sd * 0.6, 0, 0.02]}
              scale={[0.5, 1, 0.8]}
              userData={{ part: "head" }}
            >
              <sphereGeometry args={[0.17, 20, 20]} />
              <meshStandardMaterial color={look.skin} roughness={0.85} />
            </mesh>
          ))}

          {photoUrl ? (
            <PhotoFace url={photoUrl} fit={fit} matRef={faceMat} />
          ) : (
            <CartoonFace mouthRef={mouthRef} />
          )}

          {/* puffy bumps */}
          {Array.from({ length: BUMPS }).map((_, i) => (
            <mesh
              key={i}
              ref={(el) => {
                bumpMeshes.current[i] = el;
              }}
              visible={false}
              {...noRay}
            >
              <sphereGeometry args={[1, 16, 16]} />
              <meshStandardMaterial
                color="#ff8a8a"
                roughness={0.7}
                transparent
                opacity={0.85}
              />
            </mesh>
          ))}

          {weak && weak.region === "head" && weak.anchor && (
            <WeakRing pos={weak.anchor} rotY={weak.rotY ?? 0} />
          )}

          {guard === "head" && (
            <group scale={[1.1, 1.15, 1.1]}>
              <mesh {...noRay}>
                <sphereGeometry args={[0.85, 32, 24]} />
                <meshBasicMaterial
                  ref={guardMat}
                  color="#5ab0ff"
                  transparent
                  opacity={0.14}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
              <mesh {...noRay}>
                <sphereGeometry args={[0.86, 16, 12]} />
                <meshBasicMaterial
                  color="#9fd3ff"
                  wireframe
                  transparent
                  opacity={0.2}
                />
              </mesh>
            </group>
          )}

          {/* dizzy stars */}
          <group ref={starsRef} visible={false}>
            {Array.from({ length: 5 }).map((_, i) => {
              const a = (i / 5) * Math.PI * 2;
              return (
                <mesh
                  key={i}
                  position={[Math.cos(a) * 0.75, 0.95, Math.sin(a) * 0.75]}
                  {...noRay}
                >
                  <octahedronGeometry args={[0.09]} />
                  <meshBasicMaterial color="#ffd54a" toneMapped={false} />
                </mesh>
              );
            })}
          </group>
        </group>
      </group>
    </>
  );
}

/* ================================================================== */
/*  3D: effects (particles, glove, shockwave, camera)                  */
/* ================================================================== */

function Effects({ api }: { api: MutableRefObject<FxApi> }) {
  const { camera } = useThree();
  const inst = useRef<THREE.InstancedMesh>(null);
  const glove = useRef<THREE.Group>(null);
  const ringMesh = useRef<THREE.Mesh>(null);
  const ringMat = useRef<THREE.MeshBasicMaterial>(null);

  const parts = useRef(
    Array.from({ length: MAX_PARTICLES }, () => ({
      life: 0,
      max: 1,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      s: 1,
      rot: 0,
      spin: 0,
    })),
  );
  const cursor = useRef(0);
  const gloveState = useRef({
    t: -1,
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
  });
  const ringState = useRef({ t: -1, p: new THREE.Vector3() });
  const shakeAmt = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    const mesh = inst.current;
    if (mesh) {
      const white = new THREE.Color("#ffffff");
      for (let i = 0; i < MAX_PARTICLES; i++) mesh.setColorAt(i, white);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    api.current = {
      burst: (p, color, count, power) => {
        const m = inst.current;
        if (!m) return;
        tmpColor.set(color);
        for (let i = 0; i < count; i++) {
          const idx = cursor.current++ % MAX_PARTICLES;
          const q = parts.current[idx];
          q.p.copy(p);
          const a = Math.random() * Math.PI * 2;
          const speed = (1.6 + Math.random() * 3.2) * power;
          q.v.set(
            Math.cos(a) * speed * 0.8,
            (Math.random() * 0.9 + 0.2) * speed,
            (Math.random() * 0.9 + 0.3) * speed,
          );
          q.max = q.life = 0.5 + Math.random() * 0.5;
          q.s = 0.5 + Math.random() * 0.9;
          q.rot = 0;
          q.spin = (Math.random() - 0.5) * 14;
          m.setColorAt(idx, tmpColor);
        }
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      },
      glove: (p, side) => {
        const s = gloveState.current;
        s.to.copy(p);
        s.from.set(p.x + side * 1.6, p.y - 1.3, p.z + 3.2);
        s.t = 0;
      },
      ring: (p, color) => {
        ringState.current.t = 0;
        ringState.current.p.copy(p);
        ringMat.current?.color.set(color);
      },
      shake: (amount) => {
        shakeAmt.current = Math.max(shakeAmt.current, amount);
      },
    };
  }, [api, tmpColor]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 30);

    // camera: auto-frames the whole dummy for any arena shape,
    // plus gentle parallax and hit shake
    const aspect = state.size.width / Math.max(1, state.size.height);
    const camZ = Math.max(6.0, 3.9 / Math.max(0.2, aspect));
    const sx = (Math.random() - 0.5) * shakeAmt.current;
    const sy = (Math.random() - 0.5) * shakeAmt.current;
    camera.position.set(
      state.pointer.x * 0.35 + sx,
      2.0 + state.pointer.y * 0.15 + sy,
      camZ,
    );
    camera.lookAt(0, 1.45, 0);
    shakeAmt.current *= Math.exp(-dt * 9);

    // particles
    const mesh = inst.current;
    if (mesh) {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const q = parts.current[i];
        if (q.life > 0) {
          q.life -= dt;
          q.v.y -= 7 * dt;
          q.p.addScaledVector(q.v, dt);
          q.rot += q.spin * dt;
          const k = Math.max(0, q.life / q.max);
          dummy.position.copy(q.p);
          dummy.rotation.set(q.rot, q.rot * 0.7, 0);
          dummy.scale.setScalar(0.07 * q.s * (0.3 + k));
        } else {
          dummy.position.set(0, -10, 0);
          dummy.scale.setScalar(0);
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // glove
    const g = glove.current;
    const gs = gloveState.current;
    if (g) {
      if (gs.t >= 0) {
        gs.t += dt / 0.28;
        if (gs.t >= 1) {
          gs.t = -1;
          g.visible = false;
        } else {
          const f =
            gs.t < 0.38
              ? easeOut(gs.t / 0.38)
              : 1 - easeIn((gs.t - 0.38) / 0.62);
          g.position.lerpVectors(gs.from, gs.to, f);
          g.lookAt(gs.to.x, gs.to.y, gs.to.z - 0.5);
          g.scale.setScalar(0.9 + 0.25 * f);
          g.visible = true;
        }
      } else {
        g.visible = false;
      }
    }

    // shockwave ring
    const rm = ringMesh.current;
    const rs = ringState.current;
    if (rm && ringMat.current) {
      if (rs.t >= 0) {
        rs.t += dt / 0.32;
        if (rs.t >= 1) {
          rs.t = -1;
          rm.visible = false;
        } else {
          rm.visible = true;
          rm.position.copy(rs.p);
          rm.lookAt(camera.position);
          rm.scale.setScalar(0.15 + easeOut(rs.t) * 1.2);
          ringMat.current.opacity = (1 - rs.t) * 0.9;
        }
      } else {
        rm.visible = false;
      }
    }
  });

  return (
    <>
      <instancedMesh
        ref={inst}
        args={[undefined, undefined, MAX_PARTICLES]}
        frustumCulled={false}
        {...noRay}
      >
        <octahedronGeometry args={[1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      <group ref={glove} visible={false}>
        <mesh scale={[1, 0.95, 1.15]} {...noRay}>
          <sphereGeometry args={[0.26, 28, 24]} />
          <meshStandardMaterial color="#e53935" roughness={0.4} />
        </mesh>
        <mesh position={[0.2, 0.08, -0.05]} {...noRay}>
          <sphereGeometry args={[0.1, 16, 16]} />
          <meshStandardMaterial color="#e53935" roughness={0.4} />
        </mesh>
        <mesh
          position={[0, 0, -0.32]}
          rotation={[Math.PI / 2, 0, 0]}
          {...noRay}
        >
          <cylinderGeometry args={[0.17, 0.19, 0.3, 20]} />
          <meshStandardMaterial color="#f5f5f5" roughness={0.6} />
        </mesh>
      </group>

      <mesh ref={ringMesh} visible={false} {...noRay}>
        <ringGeometry args={[0.85, 1, 44]} />
        <meshBasicMaterial
          ref={ringMat}
          transparent
          toneMapped={false}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </>
  );
}

/* ================================================================== */
/*  3D: scene                                                          */
/* ================================================================== */

function Scene(props: CharacterProps) {
  return (
    <>
      <ambientLight intensity={1.1} />
      <hemisphereLight args={["#ffffff", "#3a2f5a", 0.8]} />
      <directionalLight position={[3, 6, 6]} intensity={2.2} />
      <pointLight position={[-4, 2.5, 2]} intensity={18} color="#ff7a3d" />
      <pointLight position={[4, 3, -2]} intensity={16} color="#7a5cff" />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <circleGeometry args={[3.4, 64]} />
        <meshStandardMaterial
          color="#1a1c30"
          roughness={0.55}
          metalness={0.35}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]}>
        <ringGeometry args={[3.2, 3.3, 96]} />
        <meshBasicMaterial color="#ff6a2b" toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]}>
        <ringGeometry args={[1.6, 1.64, 96]} />
        <meshBasicMaterial color="#7a5cff" toneMapped={false} />
      </mesh>

      <Character {...props} />
      <Effects api={props.fx} />
    </>
  );
}

/* ================================================================== */
/*  UI helpers                                                         */
/* ================================================================== */

function Swatches({
  label,
  value,
  colors,
  onChange,
}: {
  label: string;
  value: string;
  colors: string[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="pg-field">
      <span className="pg-label">{label}</span>
      <div className="pg-swatches">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`${label} ${c}`}
            aria-pressed={value === c}
            className={`pg-swatch ${value === c ? "on" : ""}`}
            style={{ background: c }}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
    </div>
  );
}

function FitSlider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="pg-slider">
      <div className="pg-slider-head">
        <span>{label}</span>
        <output>{value.toFixed(2)}</output>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        style={{ ["--pct" as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/* ================================================================== */
/*  Main game component                                                */
/* ================================================================== */

export default function StressReliefPunchGame() {
  const [name, setName] = useState("Mr. Trouble");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [fit, setFit] = useState<Fit>({ zoom: 1, x: 0, y: 0 });
  const [look, setLook] = useState<Look>({
    skin: SKINS[1],
    shirt: SHIRTS[0],
    hair: HAIRS[0],
  });
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  const game = useRef<GameState>(makeGame("normal"));
  const [view, setView] = useState<GameState>(() => makeGame("normal"));
  const [count, setCount] = useState(3);
  const [showResult, setShowResult] = useState(false);
  const [best, setBest] = useState(0);
  const [muted, setMuted] = useState(false);
  const [popups, setPopups] = useState<Popup[]>([]);
  const [stageShake, setStageShake] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const [toast, setToast] = useState("");

  const stageRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoUrlRef = useRef<string | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const mutedRef = useRef(false);
  const diffRef = useRef<Difficulty>("normal");
  const fx = useRef<FxApi>(NOOP_FX);
  const timeouts = useRef<number[]>([]);
  const popupId = useRef(0);
  const shakeTimer = useRef<number | null>(null);

  mutedRef.current = muted;
  diffRef.current = difficulty;

  const cfg = DIFFICULTY[difficulty];

  /* ---------------- helpers ---------------- */

  const sync = useCallback(() => {
    const g = game.current;
    setView({ ...g, zoneHits: { ...g.zoneHits } });
  }, []);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timeouts.current.push(id);
    return id;
  }, []);

  const clearTimers = useCallback(() => {
    timeouts.current.forEach((id) => window.clearTimeout(id));
    timeouts.current = [];
  }, []);

  const showToast = useCallback(
    (text: string) => {
      setToast(text);
      later(() => setToast(""), 1600);
    },
    [later],
  );

  /* ---------------- audio ---------------- */

  const playSfx = useCallback((kind: Sfx) => {
    if (mutedRef.current || typeof window === "undefined") return;
    let ctx: AudioContext | null = null;
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      if (!audioRef.current) audioRef.current = new AC();
      ctx = audioRef.current;
      if (ctx.state === "suspended") void ctx.resume();
    } catch {
      return;
    }
    if (!ctx) return;
    const audio = ctx;
    const t0 = audio.currentTime;

    const tone = (
      f0: number,
      f1: number,
      dur: number,
      type: OscillatorType,
      vol: number,
      delay = 0,
    ) => {
      const o = audio.createOscillator();
      const gn = audio.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0 + delay);
      o.frequency.exponentialRampToValueAtTime(
        Math.max(20, f1),
        t0 + delay + dur,
      );
      gn.gain.setValueAtTime(vol, t0 + delay);
      gn.gain.exponentialRampToValueAtTime(0.001, t0 + delay + dur);
      o.connect(gn);
      gn.connect(audio.destination);
      o.start(t0 + delay);
      o.stop(t0 + delay + dur + 0.02);
    };

    const noise = (dur: number, vol: number, delay = 0) => {
      const len = Math.floor(audio.sampleRate * dur);
      const buf = audio.createBuffer(1, len, audio.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = audio.createBufferSource();
      src.buffer = buf;
      const gn = audio.createGain();
      gn.gain.value = vol;
      src.connect(gn);
      gn.connect(audio.destination);
      src.start(t0 + delay);
    };

    try {
      switch (kind) {
        case "hit":
          tone(150, 50, 0.12, "sawtooth", 0.2);
          noise(0.06, 0.16);
          break;
        case "heavy":
          tone(200, 40, 0.18, "square", 0.2);
          noise(0.1, 0.22);
          tone(900, 1500, 0.08, "triangle", 0.1, 0.02);
          break;
        case "super":
          tone(120, 30, 0.4, "sawtooth", 0.28);
          noise(0.3, 0.32);
          tone(400, 1200, 0.25, "square", 0.12, 0.05);
          break;
        case "block":
          tone(700, 400, 0.08, "square", 0.12);
          noise(0.04, 0.1);
          break;
        case "miss":
          tone(500, 200, 0.1, "sine", 0.04);
          break;
        case "count":
          tone(660, 660, 0.12, "square", 0.1);
          break;
        case "go":
          tone(880, 1320, 0.25, "square", 0.14);
          break;
        case "tick":
          tone(1000, 1000, 0.05, "square", 0.06);
          break;
        case "weak":
          tone(1200, 1800, 0.1, "triangle", 0.1);
          break;
        case "ko":
          tone(100, 25, 0.6, "sawtooth", 0.3);
          noise(0.4, 0.3);
          break;
        case "win":
          [523, 659, 784, 1047].forEach((f, i) =>
            tone(f, f, 0.22, "triangle", 0.16, 0.12 * i),
          );
          break;
        case "lose":
          tone(300, 120, 0.5, "sawtooth", 0.15);
          break;
      }
    } catch {
      /* audio is optional */
    }
  }, []);

  /* ---------------- popups ---------------- */

  const pushPopup = useCallback(
    (clientX: number, clientY: number, text: string, cls: string) => {
      const rect = stageRef.current?.getBoundingClientRect();
      const id = ++popupId.current;
      const x = clientX - (rect?.left ?? 0);
      const y = clientY - (rect?.top ?? 0);
      setPopups((prev) => [...prev.slice(-11), { id, x, y, text, cls }]);
      window.setTimeout(() => {
        setPopups((prev) => prev.filter((p) => p.id !== id));
      }, 900);
    },
    [],
  );

  const triggerShake = useCallback(() => {
    setStageShake(true);
    if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    shakeTimer.current = window.setTimeout(() => setStageShake(false), 180);
  }, []);

  /* ---------------- finish ---------------- */

  const finish = useCallback(
    (outcome: "won" | "lost") => {
      const g = game.current;
      if (g.status !== "playing") return;
      g.status = outcome;
      g.superArmed = false;
      g.guard = null;
      g.weakSpot = null;
      g.combo = 0;

      if (outcome === "won") {
        g.score += Math.round(g.timeLeft * 40);
        const timeRatio = g.timeLeft / g.maxTime;
        const total = g.hits + g.misses;
        const accuracy = total ? g.hits / total : 0;
        let stars = 1;
        if (timeRatio >= 0.3) stars += 1;
        if (accuracy >= 0.8 && g.maxCombo >= 10) stars += 1;
        g.stars = stars;
        g.rank =
          stars === 3
            ? timeRatio >= 0.5
              ? "S"
              : "A"
            : stars === 2
              ? "B"
              : "C";

        const prev = loadBest(diffRef.current);
        if (g.score > prev) {
          saveBest(diffRef.current, g.score);
          g.newBest = true;
          setBest(g.score);
        }
        playSfx("ko");
        later(() => playSfx("win"), 500);
      } else {
        g.stars = 0;
        g.rank = "-";
        playSfx("lose");
      }

      sync();
      setShowResult(false);
      later(() => setShowResult(true), outcome === "won" ? 1500 : 700);
    },
    [later, playSfx, sync],
  );

  /* ---------------- strike / miss ---------------- */

  const handleStrike = useCallback(
    (info: StrikeInfo): StrikeResult | null => {
      const g = game.current;
      const zone = ZONES[info.zone];

      if (g.status === "setup") {
        playSfx("hit");
        pushPopup(info.clientX, info.clientY, zone.label, "pg-pop pg-pop-info");
        return {
          damage: 0,
          blocked: false,
          crit: false,
          weak: false,
          superHit: false,
          practice: true,
          power: 1,
          color: "#ffd54a",
        };
      }
      if (g.status !== "playing") return null;

      const c = DIFFICULTY[diffRef.current];
      const now = performance.now();
      g.combo = now - g.lastHit < 1400 ? g.combo + 1 : 1;
      g.lastHit = now;
      g.maxCombo = Math.max(g.maxCombo, g.combo);

      const weak = g.weakSpot === info.zone;
      const superHit = g.superArmed;
      const blocked = !superHit && g.guard !== null && g.guard === info.region;
      const crit = !blocked && Math.random() < 0.12;
      const comboMult = 1 + Math.min(g.combo - 1, 14) * 0.1;

      let dmg = c.base * zone.mult * comboMult;
      if (weak) dmg *= 2.2;
      if (superHit) dmg *= 4;
      if (crit) dmg *= 1.6;
      if (blocked) dmg *= 0.12;
      dmg = Math.max(1, Math.round(dmg));

      g.hp = Math.max(0, g.hp - dmg);
      g.hits += 1;
      g.zoneHits[info.zone] = (g.zoneHits[info.zone] ?? 0) + 1;
      g.score += Math.round(dmg * (weak ? 14 : 10) * (blocked ? 0.5 : 1));

      if (superHit) {
        g.superArmed = false;
        g.power = 0;
      } else {
        g.power = Math.min(
          100,
          g.power + (blocked ? 2 : weak ? 16 : crit ? 10 : 7),
        );
      }

      if (weak) {
        g.weakHits += 1;
        g.timeLeft = Math.min(g.maxTime + 10, g.timeLeft + 1);
        g.weakSpot = pickWeak(g.weakSpot);
        g.weakTimer = c.weakEvery;
      }

      let text = `-${dmg}`;
      let cls = "pg-pop";
      if (blocked) {
        text = "BLOCKED";
        cls = "pg-pop pg-pop-block";
      } else if (superHit) {
        text = `SUPER -${dmg}`;
        cls = "pg-pop pg-pop-super";
      } else if (weak) {
        text = `WEAK SPOT -${dmg}`;
        cls = "pg-pop pg-pop-weak";
      } else if (crit) {
        text = `CRIT -${dmg}`;
        cls = "pg-pop pg-pop-crit";
      }
      pushPopup(info.clientX, info.clientY, text, cls);

      if (blocked) playSfx("block");
      else if (superHit) playSfx("super");
      else if (weak || crit) {
        playSfx("heavy");
        if (weak) playSfx("weak");
      } else playSfx("hit");

      try {
        navigator.vibrate?.(superHit ? 60 : crit ? 30 : 12);
      } catch {
        /* vibration unavailable */
      }

      if (superHit || crit) triggerShake();
      if (superHit) setFlashKey((k) => k + 1);

      sync();
      if (g.hp <= 0) finish("won");

      return {
        damage: dmg,
        blocked,
        crit,
        weak,
        superHit,
        practice: false,
        power: blocked ? 0.3 : superHit ? 2.6 : crit ? 1.5 : weak ? 1.3 : 1,
        color: blocked
          ? "#6cc4ff"
          : superHit
            ? "#ff3df2"
            : crit
              ? "#ff5a1f"
              : weak
                ? "#ffe066"
                : "#ffd54a",
      };
    },
    [finish, playSfx, pushPopup, sync, triggerShake],
  );

  const handleMiss = useCallback(
    (e: MouseEvent) => {
      const g = game.current;
      if (g.status !== "playing") return;
      g.misses += 1;
      g.combo = 0;
      playSfx("miss");
      pushPopup(e.clientX, e.clientY, "MISS", "pg-pop pg-pop-miss");
      sync();
    },
    [playSfx, pushPopup, sync],
  );

  const armSuper = useCallback(() => {
    const g = game.current;
    if (g.status !== "playing" || g.power < 100 || g.superArmed) return;
    g.superArmed = true;
    playSfx("weak");
    showToast("SUPER PUNCH armed! Hit anywhere");
    sync();
  }, [playSfx, showToast, sync]);

  /* ---------------- game flow ---------------- */

  const startGame = () => {
    clearTimers();
    const d = DIFFICULTY[difficulty];
    game.current = makeGame(difficulty);
    game.current.status = "countdown";
    setShowResult(false);
    setCount(3);
    setPopups([]);
    sync();
    playSfx("count");

    later(() => {
      setCount(2);
      playSfx("count");
    }, 1000);
    later(() => {
      setCount(1);
      playSfx("count");
    }, 2000);
    later(() => {
      setCount(0);
      playSfx("go");
    }, 3000);
    later(() => {
      const g = game.current;
      g.status = "playing";
      g.weakSpot = pickWeak(null);
      g.weakTimer = d.weakEvery;
      g.guard = null;
      g.guardTimer = d.guardEvery ? d.guardEvery * 0.6 : 0;
      g.lastHit = 0;
      sync();
    }, 3700);
  };

  const backToSetup = () => {
    clearTimers();
    game.current = makeGame(difficulty);
    setShowResult(false);
    setPopups([]);
    sync();
  };

  /* ---------------- timers while playing ---------------- */

  useEffect(() => {
    if (view.status !== "playing") return;
    const id = window.setInterval(() => {
      const g = game.current;
      if (g.status !== "playing") return;
      const c = DIFFICULTY[diffRef.current];
      const dt = 0.1;

      const before = Math.ceil(g.timeLeft);
      g.timeLeft = Math.max(0, g.timeLeft - dt);
      if (
        Math.ceil(g.timeLeft) !== before &&
        g.timeLeft <= 5 &&
        g.timeLeft > 0
      ) {
        playSfx("tick");
      }

      if (g.combo > 0 && performance.now() - g.lastHit > 1400) g.combo = 0;

      g.weakTimer -= dt;
      if (g.weakTimer <= 0) {
        g.weakSpot = pickWeak(g.weakSpot);
        g.weakTimer = c.weakEvery;
      }

      if (c.guardEvery) {
        g.guardTimer -= dt;
        if (g.guardTimer <= 0) {
          g.guard = pickGuard(g.guard);
          g.guardTimer = c.guardEvery * (g.guard ? 0.85 : 0.5);
        }
      }

      if (g.timeLeft <= 0) {
        sync();
        finish("lost");
        return;
      }
      sync();
    }, 100);
    return () => window.clearInterval(id);
  }, [view.status, finish, playSfx, sync]);

  /* Space bar triggers the super punch */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && game.current.status === "playing") {
        e.preventDefault();
        armSuper();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [armSuper]);

  /* best score for selected difficulty */
  useEffect(() => {
    setBest(loadBest(difficulty));
  }, [difficulty]);

  /* new difficulty while in setup resets the idle state */
  useEffect(() => {
    if (game.current.status === "setup") {
      game.current = makeGame(difficulty);
      sync();
    }
  }, [difficulty, sync]);

  /* cleanup */
  useEffect(() => {
    return () => {
      timeouts.current.forEach((id) => window.clearTimeout(id));
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
      if (audioRef.current) void audioRef.current.close();
    };
  }, []);

  /* ---------------- photo ---------------- */

  const handleFile = (file?: File | null) => {
    if (!file) return;
    setError("");

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Please choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("Please choose an image smaller than 8 MB.");
      return;
    }

    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const url = URL.createObjectURL(file);
    photoUrlRef.current = url;
    setPhotoUrl(url);
    setPhotoName(file.name);
    setFit({ zoom: 1, x: 0, y: 0 });
  };

  const handlePhoto = (e: ChangeEvent<HTMLInputElement>) => {
    handleFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const removePhoto = () => {
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    photoUrlRef.current = null;
    setPhotoUrl(null);
    setPhotoName("");
    setError("");
  };

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    if (view.status === "setup") handleFile(e.dataTransfer.files?.[0]);
  };

  /* ---------------- derived ---------------- */

  const status = view.status;
  const hpPct = Math.max(0, Math.round((view.hp / view.maxHp) * 100));
  const hpRatio = view.hp / view.maxHp;
  const inFight =
    status === "countdown" ||
    status === "playing" ||
    status === "won" ||
    status === "lost";
  const accuracy =
    view.hits + view.misses > 0
      ? Math.round((view.hits / (view.hits + view.misses)) * 100)
      : 0;
  const timerPct = clamp(view.timeLeft / view.maxTime, 0, 1);
  const weakLabel = view.weakSpot ? ZONES[view.weakSpot].label : "";
  const zoneList = (Object.entries(view.zoneHits) as [ZoneKey, number][])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const maxZoneHits = zoneList.length ? zoneList[0][1] : 1;

  /* ================================================================ */
  /*  Render                                                           */
  /* ================================================================ */

  return (
    <div
      className={`pg-root ${dragging ? "pg-dragging" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        if (status === "setup") setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <style jsx global>{`
        .pg-root {
          --pg-accent: #ff5a1f;
          --pg-accent2: #ffb23d;
          --pg-bg: #0e0f1d;
          --pg-card: rgba(255, 255, 255, 0.05);
          --pg-border: rgba(255, 255, 255, 0.1);
          --pg-muted: #9aa0b8;
          width: 100%;
          padding: 18px;
          border-radius: 26px;
          color: #f3f4fb;
          font-family: inherit;
          background:
            radial-gradient(900px 400px at 10% -10%, rgba(255, 90, 31, 0.18), transparent 60%),
            radial-gradient(800px 420px at 100% 0%, rgba(122, 92, 255, 0.2), transparent 60%),
            var(--pg-bg);
          border: 1px solid var(--pg-border);
          box-shadow: 0 20px 60px rgba(8, 8, 25, 0.35);
        }
        .pg-root *,
        .pg-root *::before,
        .pg-root *::after {
          box-sizing: border-box;
        }
        .pg-root button {
          font: inherit;
          cursor: pointer;
        }
        .pg-root button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .pg-root button:focus-visible,
        .pg-root input:focus-visible {
          outline: 2px solid var(--pg-accent2);
          outline-offset: 2px;
        }
        .pg-dragging {
          outline: 2px dashed var(--pg-accent);
          outline-offset: -6px;
        }

        .pg-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 16px;
          flex-wrap: wrap;
        }
        .pg-title {
          margin: 0 0 4px;
          font-size: clamp(22px, 3.4vw, 32px);
          font-weight: 850;
          letter-spacing: -0.03em;
          color: #f3f4fb;
        }
        .pg-title span {
          background: linear-gradient(135deg, var(--pg-accent2), var(--pg-accent));
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }
        .pg-sub {
          margin: 0;
          color: var(--pg-muted);
          font-size: 13.5px;
          line-height: 1.6;
          max-width: 620px;
        }
        .pg-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 8px 14px;
          border-radius: 999px;
          background: var(--pg-card);
          border: 1px solid var(--pg-border);
          color: var(--pg-muted);
          font-size: 12px;
        }

        .pg-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 340px;
          gap: 18px;
          align-items: start;
        }

        /* ---------- stage (HUD bars + arena stacked, never overlapping) ---------- */
        .pg-stage {
          position: relative;
          display: flex;
          flex-direction: column;
          height: min(88vh, 800px);
          min-height: 600px;
          border-radius: 22px;
          overflow: hidden;
          border: 1px solid var(--pg-border);
          background:
            radial-gradient(700px 360px at 50% 40%, rgba(255, 140, 80, 0.18), transparent 70%),
            radial-gradient(600px 400px at 85% 90%, rgba(122, 92, 255, 0.22), transparent 70%),
            linear-gradient(180deg, #1b1d36 0%, #10111f 100%);
          user-select: none;
          -webkit-user-select: none;
        }
        .pg-shake {
          animation: pg-shake 0.18s ease;
        }
        @keyframes pg-shake {
          0%, 100% { transform: translate(0, 0); }
          25% { transform: translate(-5px, 2px); }
          50% { transform: translate(5px, -2px); }
          75% { transform: translate(-3px, 1px); }
        }

        /* the 3D arena lives only between the two HUD bars */
        .pg-arena {
          position: relative;
          flex: 1 1 auto;
          min-height: 0;
          cursor: crosshair;
          touch-action: manipulation;
        }
        .pg-canvas {
          position: absolute;
          inset: 0;
        }
        .pg-canvas canvas {
          display: block;
        }
        .pg-overlay {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: hidden;
        }

        /* HUD bars */
        .pg-hud-top {
          flex: 0 0 auto;
          min-height: 122px;
          padding: 12px 14px 8px;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 14px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.06);
          background: linear-gradient(180deg, rgba(10, 11, 24, 0.55), rgba(10, 11, 24, 0.15));
        }
        .pg-hud-bottom {
          flex: 0 0 auto;
          min-height: 128px;
          padding: 8px 14px 14px;
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.06);
          background: linear-gradient(0deg, rgba(10, 11, 24, 0.55), rgba(10, 11, 24, 0.15));
        }
        .pg-hud-bottom.center {
          align-items: center;
          justify-content: center;
          flex-direction: column;
          gap: 8px;
        }

        .pg-enemy {
          flex: 1;
          min-width: 0;
          max-width: 440px;
          padding: 10px 14px 12px;
          border-radius: 16px;
          background: rgba(10, 11, 24, 0.6);
          border: 1px solid var(--pg-border);
        }
        .pg-enemy-row {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          gap: 10px;
          margin-bottom: 7px;
        }
        .pg-enemy-name {
          font-weight: 800;
          font-size: 14px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pg-enemy-pct {
          font-size: 12px;
          color: var(--pg-muted);
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }
        .pg-hp {
          position: relative;
          height: 14px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
          overflow: hidden;
        }
        .pg-hp-trail,
        .pg-hp-fill {
          position: absolute;
          inset: 0 auto 0 0;
          border-radius: inherit;
        }
        .pg-hp-trail {
          background: #ffd1b8;
          transition: width 0.9s ease 0.2s;
        }
        .pg-hp-fill {
          background: linear-gradient(90deg, #ff9a3d, #ff3d3d);
          transition: width 0.15s ease;
          box-shadow: 0 0 14px rgba(255, 90, 31, 0.6);
        }
        .pg-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-top: 8px;
          min-height: 26px;
        }
        .pg-chip {
          padding: 4px 10px;
          border-radius: 999px;
          font-size: 11.5px;
          font-weight: 750;
          background: rgba(255, 224, 102, 0.16);
          border: 1px solid rgba(255, 224, 102, 0.5);
          color: #ffe066;
          animation: pg-chip 1.2s ease-in-out infinite;
        }
        .pg-chip-guard {
          background: rgba(90, 176, 255, 0.16);
          border-color: rgba(90, 176, 255, 0.55);
          color: #9fd3ff;
        }
        @keyframes pg-chip {
          50% { transform: scale(1.04); }
        }

        .pg-hud-right {
          display: flex;
          gap: 10px;
          align-items: center;
          flex-shrink: 0;
        }
        .pg-score {
          padding: 8px 14px;
          border-radius: 14px;
          background: rgba(10, 11, 24, 0.6);
          border: 1px solid var(--pg-border);
          text-align: right;
        }
        .pg-score small {
          display: block;
          font-size: 10px;
          letter-spacing: 0.08em;
          color: var(--pg-muted);
          font-weight: 800;
        }
        .pg-score strong {
          font-size: 20px;
          font-variant-numeric: tabular-nums;
        }
        .pg-timer {
          position: relative;
          width: 58px;
          height: 58px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          background: rgba(10, 11, 24, 0.6);
          border: 1px solid var(--pg-border);
          font-weight: 850;
          font-size: 16px;
          font-variant-numeric: tabular-nums;
        }
        .pg-timer svg {
          position: absolute;
          inset: 0;
          transform: rotate(-90deg);
        }
        .pg-timer.low {
          color: #ff6b6b;
          animation: pg-chip 0.6s ease-in-out infinite;
        }

        .pg-setup-bar {
          width: 100%;
          min-height: 98px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          text-align: center;
        }
        .pg-setup-bar strong {
          font-size: 18px;
          font-weight: 850;
          max-width: 100%;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pg-setup-bar p,
        .pg-bottom-note {
          margin: 0;
          padding: 7px 14px;
          border-radius: 999px;
          background: rgba(10, 11, 24, 0.65);
          border: 1px solid var(--pg-border);
          font-size: 12.5px;
          color: #d8dbec;
        }

        .pg-combo {
          min-width: 110px;
        }
        .pg-combo strong {
          display: block;
          font-size: 40px;
          line-height: 1;
          font-weight: 900;
          font-style: italic;
          color: var(--pg-accent2);
          text-shadow: 0 3px 0 rgba(0, 0, 0, 0.4);
          animation: pg-pop-in 0.18s ease;
        }
        .pg-combo small {
          color: var(--pg-muted);
          font-weight: 800;
          font-size: 11px;
          letter-spacing: 0.08em;
        }
        @keyframes pg-pop-in {
          0% { transform: scale(1.5); }
          100% { transform: scale(1); }
        }
        .pg-power {
          flex: 1;
          max-width: 380px;
          padding: 10px 12px;
          border-radius: 16px;
          background: rgba(10, 11, 24, 0.6);
          border: 1px solid var(--pg-border);
        }
        .pg-power-head {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.06em;
          color: var(--pg-muted);
          margin-bottom: 6px;
        }
        .pg-power-bar {
          height: 10px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
          overflow: hidden;
        }
        .pg-power-fill {
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, #7a5cff, #ff3df2);
          transition: width 0.2s ease;
        }
        .pg-super {
          margin-top: 9px;
          width: 100%;
          min-height: 40px;
          border: 0;
          border-radius: 11px;
          font-weight: 850;
          color: #fff;
          background: linear-gradient(135deg, #7a5cff, #ff3df2);
        }
        .pg-super.ready {
          animation: pg-glow 0.9s ease-in-out infinite;
        }
        .pg-super.armed {
          background: linear-gradient(135deg, #ffb23d, #ff3d3d);
        }
        @keyframes pg-glow {
          50% { box-shadow: 0 0 22px rgba(255, 61, 242, 0.8); }
        }

        /* popups */
        .pg-pop {
          position: absolute;
          transform: translate(-50%, -50%);
          font-weight: 900;
          font-size: 22px;
          color: #fff;
          text-shadow: 0 2px 0 rgba(0, 0, 0, 0.55), 0 0 12px rgba(255, 255, 255, 0.4);
          white-space: nowrap;
          pointer-events: none;
          animation: pg-float 0.9s ease-out forwards;
        }
        .pg-pop-crit { color: #ff8a4d; font-size: 26px; }
        .pg-pop-weak { color: #ffe066; font-size: 26px; }
        .pg-pop-super { color: #ff7bf3; font-size: 32px; }
        .pg-pop-block { color: #9fd3ff; font-size: 18px; }
        .pg-pop-miss { color: #c3c7d8; font-size: 15px; }
        .pg-pop-info { color: #fff; font-size: 14px; }
        @keyframes pg-float {
          0% { opacity: 0; transform: translate(-50%, -30%) scale(0.6); }
          15% { opacity: 1; transform: translate(-50%, -60%) scale(1.15); }
          100% { opacity: 0; transform: translate(-50%, -170%) scale(1); }
        }

        .pg-flash {
          position: absolute;
          inset: 0;
          background: radial-gradient(circle, rgba(255, 220, 255, 0.85), rgba(255, 90, 31, 0.3) 60%, transparent 80%);
          opacity: 0;
          pointer-events: none;
          animation: pg-flash 0.4s ease-out;
        }
        @keyframes pg-flash {
          0% { opacity: 1; }
          100% { opacity: 0; }
        }

        .pg-toast {
          position: absolute;
          left: 50%;
          top: 12px;
          transform: translateX(-50%);
          padding: 8px 16px;
          border-radius: 999px;
          background: rgba(255, 61, 242, 0.25);
          border: 1px solid rgba(255, 61, 242, 0.6);
          font-weight: 800;
          font-size: 13px;
          white-space: nowrap;
          pointer-events: none;
          animation: pg-chip 0.8s ease-in-out infinite;
        }

        .pg-center {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          pointer-events: none;
        }
        .pg-count {
          font-size: clamp(64px, 14vw, 120px);
          font-weight: 950;
          font-style: italic;
          color: #fff;
          text-shadow: 0 6px 0 rgba(255, 90, 31, 0.8), 0 0 40px rgba(255, 90, 31, 0.6);
          animation: pg-count 0.9s ease-out;
        }
        @keyframes pg-count {
          0% { transform: scale(2); opacity: 0; }
          30% { transform: scale(1); opacity: 1; }
          100% { transform: scale(0.9); opacity: 0.9; }
        }

        .pg-primary {
          min-height: 54px;
          padding: 0 30px;
          border: 0;
          border-radius: 14px;
          font-size: 17px;
          font-weight: 850;
          color: #fff;
          background: linear-gradient(135deg, var(--pg-accent2), var(--pg-accent));
          box-shadow: 0 6px 0 #b63d12, 0 14px 30px rgba(255, 90, 31, 0.35);
          transition: transform 0.12s ease, box-shadow 0.12s ease;
        }
        .pg-primary:active {
          transform: translateY(4px);
          box-shadow: 0 2px 0 #b63d12;
        }
        .pg-secondary {
          min-height: 44px;
          padding: 0 18px;
          border-radius: 12px;
          border: 1px solid var(--pg-border);
          background: var(--pg-card);
          color: #f3f4fb;
          font-weight: 750;
        }
        .pg-secondary:hover:not(:disabled) {
          border-color: rgba(255, 255, 255, 0.3);
        }

        /* result */
        .pg-modal-wrap {
          position: absolute;
          inset: 0;
          z-index: 5;
          display: grid;
          place-items: center;
          padding: 16px;
          overflow-y: auto;
          background: rgba(6, 6, 16, 0.65);
          backdrop-filter: blur(6px);
          animation: pg-fade 0.3s ease;
        }
        @keyframes pg-fade {
          from { opacity: 0; }
        }
        .pg-modal {
          width: min(440px, 100%);
          padding: 22px;
          border-radius: 22px;
          text-align: center;
          background: linear-gradient(180deg, #232648, #15172c);
          border: 1px solid var(--pg-border);
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
          animation: pg-pop-in 0.25s ease;
        }
        .pg-modal h3 {
          margin: 0 0 4px;
          font-size: 28px;
          font-weight: 900;
          letter-spacing: -0.02em;
          background: linear-gradient(135deg, var(--pg-accent2), var(--pg-accent));
    color: #0000;
    -webkit-background-clip: text;
    background-clip: text;
}
        }
        .pg-modal-sub {
          margin: 0 0 14px;
          color: var(--pg-muted);
          font-size: 13.5px;
        }
        .pg-stars {
          font-size: 38px;
          letter-spacing: 6px;
          color: #3a3d5c;
          margin-bottom: 4px;
        }
        .pg-stars .on {
          color: #ffd54a;
          text-shadow: 0 0 18px rgba(255, 213, 74, 0.7);
        }
        .pg-rank {
          display: inline-grid;
          place-items: center;
          width: 54px;
          height: 54px;
          margin-bottom: 12px;
          border-radius: 16px;
          font-size: 30px;
          font-weight: 950;
          background: linear-gradient(135deg, var(--pg-accent2), var(--pg-accent));
        }
        .pg-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 8px;
          margin-bottom: 14px;
        }
        .pg-grid div {
          padding: 10px;
          border-radius: 12px;
          background: var(--pg-card);
          border: 1px solid var(--pg-border);
        }
        .pg-grid small {
          display: block;
          font-size: 10.5px;
          letter-spacing: 0.06em;
          color: var(--pg-muted);
          font-weight: 800;
          text-transform: uppercase;
        }
        .pg-grid strong {
          font-size: 19px;
          font-variant-numeric: tabular-nums;
        }
        .pg-newbest {
          display: inline-block;
          margin-bottom: 10px;
          padding: 4px 12px;
          border-radius: 999px;
          background: rgba(255, 213, 74, 0.18);
          border: 1px solid rgba(255, 213, 74, 0.5);
          color: #ffd54a;
          font-size: 12px;
          font-weight: 850;
        }
        .pg-modal-actions {
          display: flex;
          gap: 10px;
        }
        .pg-modal-actions button {
          flex: 1;
        }
        .pg-modal-actions .pg-primary {
          min-height: 46px;
          font-size: 15px;
          padding: 0 14px;
          box-shadow: 0 4px 0 #b63d12;
        }

        /* controls under stage */
        .pg-bar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          margin-top: 12px;
          flex-wrap: wrap;
        }
        .pg-tips {
          margin: 0;
          color: var(--pg-muted);
          font-size: 12px;
        }

        /* ---------- side panel ---------- */
        .pg-side {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .pg-card {
          padding: 16px;
          border-radius: 18px;
          background: var(--pg-card);
          border: 1px solid var(--pg-border);
        }
        .pg-card h3 {
          margin: 0 0 12px;
          font-size: 14.5px;
          font-weight: 800;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .pg-num {
          display: grid;
          place-items: center;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: linear-gradient(135deg, var(--pg-accent2), var(--pg-accent));
          font-size: 11.5px;
          font-weight: 900;
        }
        .pg-field {
          display: flex;
          flex-direction: column;
          gap: 7px;
          margin-bottom: 12px;
        }
        .pg-field:last-child {
          margin-bottom: 0;
        }
        .pg-label {
          font-size: 12px;
          font-weight: 800;
          color: #cdd1e6;
        }
        .pg-input {
          width: 100%;
          min-height: 44px;
          padding: 0 13px;
          border-radius: 12px;
          border: 1px solid var(--pg-border);
          background: rgba(0, 0, 0, 0.25);
          color: #fff;
          font: inherit;
        }
        .pg-input::placeholder {
          color: #6d7290;
        }
        .pg-upload {
          width: 100%;
          min-height: 84px;
          padding: 12px;
          border-radius: 14px;
          border: 1.5px dashed rgba(255, 154, 61, 0.6);
          background: rgba(255, 154, 61, 0.07);
          color: #ffc58a;
          font-weight: 750;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          text-align: center;
          font-size: 13px;
        }
        .pg-upload small {
          color: var(--pg-muted);
          font-weight: 500;
          font-size: 11.5px;
        }
        .pg-upload:hover {
          background: rgba(255, 154, 61, 0.14);
        }
        .pg-photo {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px;
          border-radius: 14px;
          border: 1px solid var(--pg-border);
          background: rgba(0, 0, 0, 0.2);
        }
        .pg-photo img {
          width: 52px;
          height: 52px;
          flex-shrink: 0;
          object-fit: cover;
          border-radius: 50%;
          border: 2px solid var(--pg-accent2);
        }
        .pg-photo-info {
          min-width: 0;
          flex: 1;
        }
        .pg-photo-info strong {
          display: block;
          font-size: 12.5px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pg-photo-info span {
          font-size: 11.5px;
          color: var(--pg-muted);
        }
        .pg-link {
          border: 0;
          background: transparent;
          color: var(--pg-accent2);
          font-size: 12px;
          font-weight: 800;
          padding: 4px;
        }
        .pg-error {
          margin-top: 8px;
          color: #ff8a8a;
          font-size: 12.5px;
        }
        .pg-swatches {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }
        .pg-swatch {
          width: 28px;
          height: 28px;
          padding: 0;
          border-radius: 50%;
          border: 2px solid rgba(255, 255, 255, 0.18);
          transition: transform 0.15s ease;
        }
        .pg-swatch:hover {
          transform: scale(1.12);
        }
        .pg-swatch.on {
          border-color: #fff;
          box-shadow: 0 0 0 2px var(--pg-accent);
        }
        .pg-slider {
          margin-bottom: 10px;
        }
        .pg-slider-head {
          display: flex;
          justify-content: space-between;
          font-size: 12px;
          font-weight: 750;
          margin-bottom: 4px;
          color: #cdd1e6;
        }
        .pg-slider-head output {
          color: var(--pg-accent2);
          font-variant-numeric: tabular-nums;
        }
        .pg-slider input[type="range"] {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 22px;
          margin: 0;
          background: transparent;
          cursor: pointer;
        }
        .pg-slider input[type="range"]::-webkit-slider-runnable-track {
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--pg-accent2) var(--pct, 0%), rgba(255, 255, 255, 0.15) var(--pct, 0%));
        }
        .pg-slider input[type="range"]::-moz-range-track {
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--pg-accent2) var(--pct, 0%), rgba(255, 255, 255, 0.15) var(--pct, 0%));
        }
        .pg-slider input[type="range"]::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 18px;
          height: 18px;
          margin-top: -6px;
          border-radius: 50%;
          background: #fff;
          border: 3px solid var(--pg-accent);
        }
        .pg-slider input[type="range"]::-moz-range-thumb {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: #fff;
          border: 3px solid var(--pg-accent);
        }
        .pg-diff {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
        }
        .pg-diff button {
          padding: 10px 6px;
          border-radius: 13px;
          border: 1px solid var(--pg-border);
          background: rgba(0, 0, 0, 0.2);
          color: #f3f4fb;
          text-align: center;
        }
        .pg-diff button strong {
          display: block;
          font-size: 13px;
        }
        .pg-diff button span {
          display: block;
          font-size: 10.5px;
          color: var(--pg-muted);
          margin-top: 2px;
        }
        .pg-diff button.on {
          border-color: var(--pg-accent);
          background: rgba(255, 90, 31, 0.15);
          box-shadow: 0 0 0 1px var(--pg-accent);
        }
        .pg-best {
          display: flex;
          justify-content: space-between;
          margin-top: 10px;
          font-size: 12px;
          color: var(--pg-muted);
        }
        .pg-best strong {
          color: #ffd54a;
        }
        .pg-start {
          width: 100%;
        }

        .pg-log-row {
          display: grid;
          grid-template-columns: 82px 1fr 28px;
          align-items: center;
          gap: 8px;
          margin-bottom: 7px;
          font-size: 12px;
        }
        .pg-log-bar {
          height: 8px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
          overflow: hidden;
        }
        .pg-log-bar i {
          display: block;
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, var(--pg-accent2), var(--pg-accent));
        }
        .pg-log-row b {
          text-align: right;
          font-variant-numeric: tabular-nums;
        }
        .pg-howto {
          margin: 0;
          padding-left: 18px;
          color: #cdd1e6;
          font-size: 12.5px;
          line-height: 1.75;
        }
        .pg-mini {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
          margin-bottom: 12px;
        }
        .pg-mini div {
          padding: 9px;
          border-radius: 12px;
          background: rgba(0, 0, 0, 0.22);
          text-align: center;
        }
        .pg-mini small {
          display: block;
          font-size: 10px;
          color: var(--pg-muted);
          font-weight: 800;
          letter-spacing: 0.05em;
        }
        .pg-mini strong {
          font-size: 17px;
          font-variant-numeric: tabular-nums;
        }

        .pg-footnote {
          margin: 14px 0 0;
          color: #7c82a0;
          font-size: 11.5px;
          line-height: 1.6;
          text-align: center;
        }

        @media (max-width: 1000px) {
          .pg-layout {
            grid-template-columns: minmax(0, 1fr);
          }
        }
        @media (max-width: 600px) {
          .pg-root {
            padding: 12px;
            border-radius: 20px;
          }
          .pg-stage {
            height: 86vh;
            min-height: 640px;
          }
          .pg-hud-top {
            flex-direction: column;
            align-items: stretch;
            gap: 8px;
            min-height: 150px;
            padding: 10px 10px 8px;
          }
          .pg-hud-right {
            align-self: flex-end;
            position: absolute;
            right: 10px;
            top: 10px;
          }
          .pg-score {
            padding: 5px 10px;
          }
          .pg-score strong {
            font-size: 16px;
          }
          .pg-timer {
            width: 46px;
            height: 46px;
            font-size: 14px;
          }
          .pg-enemy {
            max-width: calc(100% - 150px);
          }
          .pg-chips {
            min-height: 54px;
          }
          .pg-hud-bottom {
            min-height: 118px;
            padding: 8px 10px 10px;
          }
          .pg-combo {
            min-width: 70px;
          }
          .pg-combo strong {
            font-size: 28px;
          }
          .pg-hud-top .pg-chips {
            position: absolute;
            left: 10px;
            right: 10px;
            top: 84px;
            margin: 0;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .pg-root * {
            animation-duration: 0.01ms !important;
            transition: none !important;
          }
        }
      `}</style>

      <header className="pg-top">
        <div>
          <h2 className="pg-title">
            Stress Relief <span>Punch Arena</span>
          </h2>
          <p className="pg-sub">
            Upload a face, wrap it onto a 3D cartoon dummy, then punch it part
            by part. Hit the glowing weak spot, beat the guard, build combos and
            knock the stress out before time runs out.
          </p>
        </div>
        <div className="pg-pill">
          <span aria-hidden="true">🔒</span> Photo stays in your browser
        </div>
      </header>

      <div className="pg-layout">
        {/* ============================ stage ============================ */}
        <section>
          <div className={`pg-stage ${stageShake ? "pg-shake" : ""}`}>
            {/* ---------- top HUD bar (above the arena, never over the dummy) ---------- */}
            <div className="pg-hud-top">
              {inFight ? (
                <>
                  <div className="pg-enemy">
                    <div className="pg-enemy-row">
                      <span className="pg-enemy-name">
                        {name.trim() || "Opponent"}
                      </span>
                      <span className="pg-enemy-pct">Stress {hpPct}%</span>
                    </div>
                    <div
                      className="pg-hp"
                      role="progressbar"
                      aria-valuenow={hpPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Opponent stress meter"
                    >
                      <div
                        className="pg-hp-trail"
                        style={{ width: `${hpPct}%` }}
                      />
                      <div
                        className="pg-hp-fill"
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                    <div className="pg-chips">
                      {status === "playing" && view.weakSpot && (
                        <span className="pg-chip">
                          🎯 Weak spot: {weakLabel} · ×2.2
                        </span>
                      )}
                      {status === "playing" && view.guard && (
                        <span className="pg-chip pg-chip-guard">
                          🛡️ Guarding {view.guard}: hit the{" "}
                          {view.guard === "head" ? "body" : "head"}!
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pg-hud-right">
                    <div className="pg-score">
                      <small>SCORE</small>
                      <strong>{view.score.toLocaleString()}</strong>
                    </div>
                    <div
                      className={`pg-timer ${view.timeLeft <= 10 && status === "playing" ? "low" : ""}`}
                    >
                      <svg viewBox="0 0 58 58" aria-hidden="true">
                        <circle
                          cx="29"
                          cy="29"
                          r="25"
                          fill="none"
                          stroke="rgba(255,255,255,.12)"
                          strokeWidth="4"
                        />
                        <circle
                          cx="29"
                          cy="29"
                          r="25"
                          fill="none"
                          stroke="#ffb23d"
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeDasharray={157}
                          strokeDashoffset={157 * (1 - timerPct)}
                        />
                      </svg>
                      <span>{Math.ceil(view.timeLeft)}</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="pg-setup-bar">
                  <strong>{name.trim() || "Opponent"}</strong>
                  <p>Practice mode: click any part to test your punches</p>
                </div>
              )}
            </div>

            {/* ---------- 3D arena ---------- */}
            <div ref={stageRef} className="pg-arena">
              <div className="pg-canvas">
                <Canvas
                  camera={{ position: [0, 2.0, 6.2], fov: 40 }}
                  dpr={[1, 2]}
                  gl={{ antialias: true, alpha: true }}
                  onPointerMissed={handleMiss}
                >
                  <Suspense fallback={null}>
                    <Scene
                      photoUrl={photoUrl}
                      look={look}
                      fit={fit}
                      guard={view.guard}
                      weakSpot={status === "playing" ? view.weakSpot : null}
                      ko={status === "won"}
                      hpRatio={status === "setup" ? 1 : hpRatio}
                      showcase={status === "setup"}
                      onStrike={handleStrike}
                      fx={fx}
                    />
                  </Suspense>
                </Canvas>
              </div>

              <div className="pg-overlay">
                {status === "countdown" && (
                  <div className="pg-center">
                    <div className="pg-count" key={count}>
                      {count > 0 ? count : "FIGHT!"}
                    </div>
                  </div>
                )}

                {status === "won" && !showResult && (
                  <div className="pg-center">
                    <div className="pg-count">K.O.!</div>
                  </div>
                )}

                {toast && <div className="pg-toast">{toast}</div>}

                {flashKey > 0 && <div className="pg-flash" key={flashKey} />}

                {popups.map((p) => (
                  <div
                    key={p.id}
                    className={p.cls}
                    style={{ left: p.x, top: p.y }}
                  >
                    {p.text}
                  </div>
                ))}
              </div>
            </div>

            {/* ---------- bottom HUD bar (below the arena) ---------- */}
            {status === "playing" ? (
              <div className="pg-hud-bottom">
                <div className="pg-combo">
                  {view.combo >= 2 && (
                    <>
                      <strong key={view.combo}>x{view.combo}</strong>
                      <small>COMBO</small>
                    </>
                  )}
                </div>

                <div className="pg-power">
                  <div className="pg-power-head">
                    <span>POWER</span>
                    <span>{Math.round(view.power)}%</span>
                  </div>
                  <div className="pg-power-bar">
                    <div
                      className="pg-power-fill"
                      style={{ width: `${view.power}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    className={`pg-super ${view.power >= 100 && !view.superArmed ? "ready" : ""} ${view.superArmed ? "armed" : ""}`}
                    disabled={view.power < 100 || view.superArmed}
                    onClick={armSuper}
                  >
                    {view.superArmed
                      ? "💥 ARMED: punch anywhere!"
                      : view.power >= 100
                        ? "⚡ SUPER PUNCH (Space)"
                        : "Fill the power meter"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="pg-hud-bottom center">
                {status === "setup" && (
                  <button
                    type="button"
                    className="pg-primary"
                    onClick={startGame}
                  >
                    ▶ Start the fight
                  </button>
                )}
                {status === "countdown" && (
                  <p className="pg-bottom-note">Get ready to punch…</p>
                )}
                {(status === "won" || status === "lost") && (
                  <p className="pg-bottom-note">
                    {status === "won" ? "Stress cleared!" : "Time's up!"}
                  </p>
                )}
              </div>
            )}

            {/* ---------- result ---------- */}
            {showResult && (status === "won" || status === "lost") && (
              <div className="pg-modal-wrap">
                <div
                  className="pg-modal"
                  role="dialog"
                  aria-label="Fight result"
                >
                  {status === "won" ? (
                    <>
                      <div
                        className="pg-stars"
                        aria-label={`${view.stars} of 3 stars`}
                      >
                        {[1, 2, 3].map((n) => (
                          <span key={n} className={n <= view.stars ? "on" : ""}>
                            ★
                          </span>
                        ))}
                      </div>
                      <h3>Victory! K.O.</h3>
                      <p className="pg-modal-sub">
                        {name.trim() || "The opponent"} is down for the count.
                        Stress cleared!
                      </p>
                      <div className="pg-rank">{view.rank}</div>
                      {view.newBest && (
                        <div>
                          <span className="pg-newbest">🏆 New best score!</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <h3>Time&apos;s up!</h3>
                      <p className="pg-modal-sub">
                        {name.trim() || "The opponent"} survived with {hpPct}%
                        stress left. Go again and hit the weak spots!
                      </p>
                    </>
                  )}

                  <div className="pg-grid">
                    <div>
                      <small>Score</small>
                      <strong>{view.score.toLocaleString()}</strong>
                    </div>
                    <div>
                      <small>Best ({cfg.label})</small>
                      <strong>
                        {Math.max(
                          best,
                          status === "won" ? view.score : 0,
                        ).toLocaleString()}
                      </strong>
                    </div>
                    <div>
                      <small>Hits / accuracy</small>
                      <strong>
                        {view.hits} · {accuracy}%
                      </strong>
                    </div>
                    <div>
                      <small>Max combo</small>
                      <strong>x{view.maxCombo}</strong>
                    </div>
                    <div>
                      <small>Weak spots</small>
                      <strong>{view.weakHits}</strong>
                    </div>
                    <div>
                      <small>Time left</small>
                      <strong>{view.timeLeft.toFixed(1)}s</strong>
                    </div>
                  </div>

                  <div className="pg-modal-actions">
                    <button
                      type="button"
                      className="pg-primary"
                      onClick={startGame}
                    >
                      ↻ Fight again
                    </button>
                    <button
                      type="button"
                      className="pg-secondary"
                      onClick={backToSetup}
                    >
                      Change setup
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="pg-bar">
            <p className="pg-tips">
              {status === "playing"
                ? "Tip: weak spots give ×2.2 damage and +1s. Watch the shield!"
                : "Tip: you can also drag & drop a photo onto the arena."}
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="pg-secondary"
                onClick={() => setMuted((m) => !m)}
                aria-pressed={muted}
              >
                {muted ? "🔇 Sound off" : "🔊 Sound on"}
              </button>
              {(status === "playing" || status === "countdown") && (
                <button
                  type="button"
                  className="pg-secondary"
                  onClick={backToSetup}
                >
                  ✕ Quit
                </button>
              )}
            </div>
          </div>
        </section>

        {/* ============================ side ============================ */}
        <aside className="pg-side">
          {status === "setup" || status === "won" || status === "lost" ? (
            <>
              <div className="pg-card">
                <h3>
                  <span className="pg-num">1</span> Opponent
                </h3>

                <div className="pg-field">
                  <label className="pg-label" htmlFor="pg-name">
                    Name
                  </label>
                  <input
                    id="pg-name"
                    className="pg-input"
                    value={name}
                    maxLength={24}
                    placeholder="Enter a funny name"
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="pg-field">
                  <span className="pg-label">Face photo (optional)</span>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={handlePhoto}
                  />
                  {!photoUrl ? (
                    <button
                      type="button"
                      className="pg-upload"
                      onClick={() => fileInput.current?.click()}
                    >
                      ＋ Choose or drop a photo
                      <small>
                        JPG, PNG or WebP up to 8 MB. A clear front-facing face
                        works best.
                      </small>
                    </button>
                  ) : (
                    <div className="pg-photo">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photoUrl} alt="Selected face" />
                      <div className="pg-photo-info">
                        <strong title={photoName}>{photoName}</strong>
                        <span>Mapped onto the 3D head</span>
                      </div>
                      <div>
                        <button
                          type="button"
                          className="pg-link"
                          onClick={() => fileInput.current?.click()}
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          className="pg-link"
                          onClick={removePhoto}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                  {error && (
                    <div className="pg-error" role="alert">
                      {error}
                    </div>
                  )}
                </div>

                {photoUrl && (
                  <div className="pg-field">
                    <span className="pg-label">Align the face</span>
                    <FitSlider
                      label="Zoom"
                      value={fit.zoom}
                      min={1}
                      max={2.4}
                      step={0.02}
                      onChange={(v) => setFit((f) => ({ ...f, zoom: v }))}
                    />
                    <FitSlider
                      label="Move left / right"
                      value={fit.x}
                      min={-1}
                      max={1}
                      step={0.02}
                      onChange={(v) => setFit((f) => ({ ...f, x: v }))}
                    />
                    <FitSlider
                      label="Move up / down"
                      value={fit.y}
                      min={-1}
                      max={1}
                      step={0.02}
                      onChange={(v) => setFit((f) => ({ ...f, y: v }))}
                    />
                    <button
                      type="button"
                      className="pg-link"
                      onClick={() => setFit({ zoom: 1, x: 0, y: 0 })}
                    >
                      Reset alignment
                    </button>
                  </div>
                )}
              </div>

              <div className="pg-card">
                <h3>
                  <span className="pg-num">2</span> Look
                </h3>
                <Swatches
                  label="Skin tone"
                  value={look.skin}
                  colors={SKINS}
                  onChange={(v) => setLook((l) => ({ ...l, skin: v }))}
                />
                <Swatches
                  label="Hair"
                  value={look.hair}
                  colors={HAIRS}
                  onChange={(v) => setLook((l) => ({ ...l, hair: v }))}
                />
                <Swatches
                  label="Shirt"
                  value={look.shirt}
                  colors={SHIRTS}
                  onChange={(v) => setLook((l) => ({ ...l, shirt: v }))}
                />
              </div>

              <div className="pg-card">
                <h3>
                  <span className="pg-num">3</span> Difficulty
                </h3>
                <div
                  className="pg-diff"
                  role="radiogroup"
                  aria-label="Difficulty"
                >
                  {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      role="radio"
                      aria-checked={difficulty === d}
                      className={difficulty === d ? "on" : ""}
                      onClick={() => setDifficulty(d)}
                    >
                      <strong>
                        {DIFFICULTY[d].icon} {DIFFICULTY[d].label}
                      </strong>
                      <span>{DIFFICULTY[d].blurb}</span>
                    </button>
                  ))}
                </div>
                <div className="pg-best">
                  <span>Best score</span>
                  <strong>{best.toLocaleString()}</strong>
                </div>
                <button
                  type="button"
                  className="pg-primary pg-start"
                  style={{ marginTop: 14 }}
                  onClick={startGame}
                >
                  ▶ Start the fight
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="pg-card">
                <h3>📊 Fight stats</h3>
                <div className="pg-mini">
                  <div>
                    <small>HITS</small>
                    <strong>{view.hits}</strong>
                  </div>
                  <div>
                    <small>ACCURACY</small>
                    <strong>{accuracy}%</strong>
                  </div>
                  <div>
                    <small>BEST COMBO</small>
                    <strong>x{view.maxCombo}</strong>
                  </div>
                </div>
                {zoneList.length === 0 ? (
                  <p
                    className="pg-howto"
                    style={{ listStyle: "none", paddingLeft: 0 }}
                  >
                    Land a punch to see which body parts you hit most.
                  </p>
                ) : (
                  zoneList.map(([z, n]) => (
                    <div className="pg-log-row" key={z}>
                      <span>{ZONES[z].label}</span>
                      <div className="pg-log-bar">
                        <i style={{ width: `${(n / maxZoneHits) * 100}%` }} />
                      </div>
                      <b>{n}</b>
                    </div>
                  ))
                )}
              </div>

              <div className="pg-card">
                <h3>🏆 How to win</h3>
                <ol className="pg-howto">
                  <li>Drain the stress meter to 0% before the timer ends.</li>
                  <li>Punch the glowing weak spot for ×2.2 damage and +1s.</li>
                  <li>Chain hits within 1.4s to build a combo multiplier.</li>
                  <li>When the enemy raises a shield, hit the other region.</li>
                  <li>
                    Fill the power meter, then press Space for a super punch.
                  </li>
                </ol>
              </div>
            </>
          )}
        </aside>
      </div>

      <p className="pg-footnote">
        This is a fictional cartoon arcade game for entertainment and stress
        relief. It is not a substitute for mental health care. Only upload
        photos you have permission to use, and never use it to target or harass
        a real person.
      </p>
    </div>
  );
}
