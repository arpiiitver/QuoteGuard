import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Story, Track } from './story';

/** Written by the page as it scrolls, read by the scene every frame. No React render in between. */
export interface Scroll {
  /** 0 opening prices, 1 reading, 2 bargaining, 3 the limit holds. */
  beat: number;
  round: number;
}

const PLATE = 0.1; // One plate is ten cents.
const THICK = 0.2;
const BASE = 3.2; // Cost at the floor.
const SPACING = 2.05;
const GAP = 0.012;
const STEEL = new THREE.Color('#8298a8');
const OVER = new THREE.Color('#ff4b24');
const heightOf = (cost: number) => ((cost - BASE) / PLATE) * THICK;
const platesFor = (cost: number) => Math.ceil((cost - BASE) / PLATE - 0.05);
const damp = THREE.MathUtils.damp;
/** Repeatable scatter, so stacks look hand-placed but never change between visits. */
const scatter = (seed: number) => { const x = Math.sin(seed * 127.1) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };

const POSES: { position: [number, number, number]; target: [number, number, number] }[] = [
  { position: [5.4, 5.3, 11.4], target: [0, 1.75, 0] },
  { position: [0.5, 2.7, 13.6], target: [0, 1.75, 1.5] },
  { position: [-3.6, 4.4, 11.6], target: [0, 1.65, 0] },
  { position: [-3.2, 1.9, 10.6], target: [-0.1, 1.75, 0] },
];

export default function Scene({ story, scroll, active, still }: { story: Story; scroll: RefObject<Scroll>; active: boolean; still: boolean }) {
  const labels = useRef<(HTMLDivElement | null)[]>([]);
  const limitLabel = useRef<HTMLDivElement>(null);
  return (
    <>
      <Canvas shadows="percentage" dpr={[1, 1.5]} camera={{ fov: 30, position: POSES[0]!.position }} frameloop={active ? 'always' : 'never'} gl={{ antialias: true, alpha: true }} aria-hidden>
        <Studio />
        <Rig scroll={scroll} still={still} />
        <Stacks story={story} scroll={scroll} still={still} />
        <Glass story={story} scroll={scroll} still={still} />
        {story.tracks.map((track, index) => <Paper key={track.fileName} track={track} index={index} scroll={scroll} still={still} />)}
        <Labels story={story} scroll={scroll} labels={labels} limitLabel={limitLabel} />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {story.tracks.map((track, index) => (
          <div key={track.name} ref={(node) => { labels.current[index] = node; }} className="tag"><span>{track.name}</span><b /></div>
        ))}
        <div ref={limitLabel} className="tag tag-limit"><span>Your limit</span><b>{story.limit.toFixed(2)}</b></div>
      </div>
    </>
  );
}

function Studio() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl);
    const room = generator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = room.texture;
    return () => { scene.environment = null; room.dispose(); generator.dispose(); };
  }, [gl, scene]);
  return (
    <>
      <directionalLight position={[4, 9, 6]} intensity={2.1} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004} shadow-normalBias={0.03}>
        <orthographicCamera attach="shadow-camera" args={[-6, 6, 7, -4, 0.5, 24]} />
      </directionalLight>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[60, 60]} />
        <shadowMaterial color="#17324a" opacity={0.2} />
      </mesh>
    </>
  );
}

function Rig({ scroll, still }: { scroll: RefObject<Scroll>; still: boolean }) {
  const look = useRef(new THREE.Vector3(...POSES[0]!.target));
  const drift = useRef({ x: 0, y: 0 });
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    if (still || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const move = (event: PointerEvent) => { pointer.current = { x: event.clientX / innerWidth - 0.5, y: event.clientY / innerHeight - 0.5 }; };
    addEventListener('pointermove', move, { passive: true });
    return () => removeEventListener('pointermove', move);
  }, [still]);
  useFrame(({ camera, size }, frame) => {
    const delta = still ? 100 : Math.min(frame, 0.05);
    const pose = POSES[scroll.current.beat]!;
    const wide = size.width >= 1024;
    // Narrow screens see less from side to side, so the camera steps back.
    const back = wide ? Math.max(1.16, 1.9 / (size.width / size.height)) : Math.max(1.22, 1.1 / (size.width / size.height));
    drift.current.x = damp(drift.current.x, pointer.current.x, 4, delta);
    drift.current.y = damp(drift.current.y, pointer.current.y, 4, delta);
    const [x, y, z] = pose.position;
    const [tx, ty, tz] = pose.target;
    look.current.set(damp(look.current.x, tx, 3, delta), damp(look.current.y, ty, 3, delta), damp(look.current.z, tz, 3, delta));
    camera.position.set(
      damp(camera.position.x, tx + (x - tx) * back + drift.current.x * 1.6, 3, delta),
      damp(camera.position.y, ty + (y - ty) * back - drift.current.y * 0.9, 3, delta),
      damp(camera.position.z, tz + (z - tz) * back, 3, delta),
    );
    camera.lookAt(look.current);
    // Slide the picture beside the text on wide screens, and above it on narrow ones.
    const [shiftX, shiftY] = wide ? [-size.width * 0.225, 0] : [0, size.height * 0.2];
    (camera as THREE.PerspectiveCamera).setViewOffset(size.width, size.height, shiftX, shiftY, size.width, size.height);
  });
  return null;
}

/** A square steel plate with a bolt hole. */
function plateGeometry() {
  const half = 0.56;
  const r = 0.1;
  const shape = new THREE.Shape();
  shape.moveTo(-half + r, -half);
  shape.lineTo(half - r, -half).quadraticCurveTo(half, -half, half, -half + r);
  shape.lineTo(half, half - r).quadraticCurveTo(half, half, half - r, half);
  shape.lineTo(-half + r, half).quadraticCurveTo(-half, half, -half, half - r);
  shape.lineTo(-half, -half + r).quadraticCurveTo(-half, -half, -half + r, -half);
  shape.holes.push(new THREE.Path().absarc(0, 0, 0.17, 0, Math.PI * 2, true));
  const bevel = 0.022;
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: THICK - GAP - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 20 });
  return geometry.rotateX(-Math.PI / 2).translate(0, bevel, 0);
}

const columnX = (index: number) => (index - 1) * SPACING;
const costAt = (track: Track, scroll: Scroll) => track.costs[Math.min(scroll.beat < 2 ? 0 : scroll.beat > 2 ? track.costs.length - 1 : scroll.round, track.costs.length - 1)]!;

function Stacks({ story, scroll, still }: { story: Story; scroll: RefObject<Scroll>; still: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(plateGeometry, []);
  const plates = useMemo(() => story.tracks.flatMap((track, column) =>
    Array.from({ length: platesFor(Math.max(...track.costs)) }, (_, level) => ({ column, level, seed: column * 40 + level + 1, landed: still ? 1 : 0, gone: 0 }))), [story, still]);
  const clock = useRef(0);
  const [dummy, color] = useMemo(() => [new THREE.Object3D(), new THREE.Color()], []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame((_, frame) => {
    if (!mesh.current) return;
    const delta = still ? 100 : Math.min(frame, 0.05);
    clock.current += delta;
    plates.forEach((plate, index) => {
      const { column, level, seed } = plate;
      const top = platesFor(costAt(story.tracks[column]!, scroll.current));
      // Plates drop in bottom first. Later ones follow closer together, so it reads as one pour.
      const start = 0.15 + column * 0.13 + Math.sqrt(level) * 0.17;
      if (clock.current > start) plate.landed = damp(plate.landed, 1, 9, delta);
      // The top plate leaves first when a price falls.
      const leaving = level >= top;
      plate.gone = damp(plate.gone, leaving ? 1 : 0, leaving ? 4.2 - Math.min(level - top, 5) * -0.35 : 7, delta);
      const drop = 1 - plate.landed;
      const away = plate.gone;
      const side = scatter(seed) > 0 ? 1 : -1;
      dummy.position.set(
        columnX(column) + scatter(seed + 7) * 0.025 + away * side * 0.9,
        level * THICK + drop * 5 + Math.sin(away * Math.PI) * 0.9 - away * away * 0.6,
        scatter(seed + 3) * 0.025 + away * 2.6,
      );
      dummy.rotation.set(away * 1.9, scatter(seed) * 0.07 + away * side * 1.4 + drop * scatter(seed), away * side * 0.8);
      dummy.scale.setScalar(plate.landed < 0.01 || away > 0.985 ? 0 : 1 - away * away * 0.85);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(index, dummy.matrix);
      mesh.current!.setColorAt(index, color.copy(level >= platesFor(story.limit) ? OVER : STEEL));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, plates.length]} castShadow receiveShadow frustumCulled={false}>
      <meshStandardMaterial metalness={0.82} roughness={0.3} envMapIntensity={0.9} />
    </instancedMesh>
  );
}

const CYCLE = 2.8;

/** The limit as a sheet of glass. In the last beat an over-limit plate keeps hitting it from below. */
function Glass({ story, scroll, still }: { story: Story; scroll: RefObject<Scroll>; still: boolean }) {
  const y = heightOf(story.limit) + 0.03;
  const glass = useRef<THREE.MeshStandardMaterial>(null);
  const ring = useRef<THREE.Mesh>(null);
  const rogue = useRef<THREE.Mesh>(null);
  const time = useRef(0);
  const geometry = useMemo(plateGeometry, []);
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(6.9, 0.05, 2.3)), []);
  const rest = platesFor(story.tracks[0]!.costs.at(-1)!) * THICK;
  useEffect(() => () => { geometry.dispose(); edges.dispose(); }, [geometry, edges]);
  useFrame((_, frame) => {
    const holding = scroll.current.beat === 3;
    time.current = holding ? (still ? CYCLE * 0.17 : time.current + Math.min(frame, 0.05)) : 0;
    const t = (time.current % CYCLE) / CYCLE;
    const hit = 0.18;
    const contact = y - THICK - 0.02;
    const after = Math.max(0, t - hit) / (1 - hit);
    if (rogue.current) {
      rogue.current.visible = holding && t < 0.62;
      const rise = Math.min(1, t / hit);
      const fall = Math.min(1, after * 2.6);
      rogue.current.position.set(columnX(0) + fall * -0.35, t <= hit ? THREE.MathUtils.lerp(rest, contact, 1 - (1 - rise) ** 3) : contact - fall * fall * (contact - 0.3), fall * 2.1);
      rogue.current.rotation.set(fall * 1.7, 0, fall * 0.7);
      rogue.current.scale.setScalar(Math.max(0, 1 - fall ** 5));
    }
    const flash = holding && t > hit ? Math.exp(-after * 9) : 0;
    if (glass.current) {
      glass.current.opacity = 0.27 + flash * 0.25;
    }
    if (ring.current) {
      ring.current.visible = flash > 0.02;
      ring.current.scale.setScalar(0.5 + (1 - flash) * 1.5);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = flash;
    }
  });
  return (
    <>
      <mesh position-y={y} renderOrder={2}>
        <boxGeometry args={[6.9, 0.05, 2.3]} />
        <meshStandardMaterial ref={glass} color="#1a6cff" transparent opacity={0.27} roughness={0.08} metalness={0.1} depthWrite={false} />
      </mesh>
      <lineSegments position-y={y} geometry={edges} renderOrder={3}><lineBasicMaterial color="#1450d2" transparent opacity={0.75} /></lineSegments>
      <mesh ref={ring} position={[columnX(0), y + 0.04, 0]} rotation-x={-Math.PI / 2} visible={false} renderOrder={4}>
        <ringGeometry args={[0.5, 0.54, 64]} />
        <meshBasicMaterial color="#1450d2" transparent depthWrite={false} />
      </mesh>
      <mesh ref={rogue} geometry={geometry} visible={false} castShadow><meshStandardMaterial color={OVER} metalness={0.5} roughness={0.36} /></mesh>
    </>
  );
}

const SHEET = { width: 760, height: 980 };

/** Draws the supplier's real document, with the phrases the agent cited marked. */
function drawSheet(canvas: HTMLCanvasElement, { fileName, text, cited }: Track) {
  canvas.width = SHEET.width;
  canvas.height = SHEET.height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, SHEET.width, SHEET.height);
  context.fillStyle = '#5a6b7b';
  context.font = '600 27px "Archivo Variable", sans-serif';
  context.fillText(fileName, 58, 82);
  context.fillStyle = '#d5dee5';
  context.fillRect(58, 108, SHEET.width - 116, 3);
  context.font = '500 34px "Archivo Variable", sans-serif';
  const marked = new Set<number>();
  for (const phrase of cited) {
    const at = text.toLowerCase().indexOf(phrase.toLowerCase());
    if (at >= 0) for (let i = at; i < at + phrase.length; i++) marked.add(i);
  }
  let [x, y] = [58, 172];
  for (const { 0: token, index } of text.matchAll(/\n|[^\S\n]+|\S+/g)) {
    if (token === '\n') { x = 58; y += 47; continue; }
    const width = context.measureText(token).width;
    if (x + width > SHEET.width - 58 && token.trim()) { x = 58; y += 47; }
    if (marked.has(index)) { context.fillStyle = '#ffd84a'; context.fillRect(x - 3, y - 33, width + 6, 44); }
    context.fillStyle = '#0d1b2a';
    context.fillText(token, x, y);
    x += width;
  }
}

function Paper({ track, index, scroll, still }: { track: Track; index: number; scroll: RefObject<Scroll>; still: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const shown = useRef(0);
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    drawSheet(canvas, track);
    const result = new THREE.CanvasTexture(canvas);
    result.colorSpace = THREE.SRGBColorSpace;
    result.anisotropy = 8;
    return result;
  }, [track]);
  // A slight curl, so it reads as paper and not a screen.
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(1.86, 2.4, 16, 16);
    const position = plane.attributes.position!;
    for (let i = 0; i < position.count; i++) position.setZ(i, 0.1 * (position.getX(i) / 0.93) ** 2 + 0.05 * (position.getY(i) / 1.2) ** 2);
    plane.computeVertexNormals();
    return plane;
  }, []);
  useLayoutEffect(() => {
    let live = true;
    void document.fonts.load('500 34px "Archivo Variable"').then(() => {
      if (!live) return;
      drawSheet(texture.image as HTMLCanvasElement, track);
      texture.needsUpdate = true;
    });
    return () => { live = false; };
  }, [texture, track]);
  useEffect(() => () => { texture.dispose(); geometry.dispose(); }, [texture, geometry]);
  useFrame(({ clock }, frame) => {
    if (!mesh.current) return;
    const reading = scroll.current.beat === 1;
    shown.current = damp(shown.current, reading ? 1 : 0, reading ? 4.6 - index * 0.7 : 7, still ? 100 : Math.min(frame, 0.05));
    const hidden = 1 - shown.current;
    mesh.current.visible = shown.current > 0.01;
    const float = still ? 0 : Math.sin(clock.elapsedTime * 0.9 + index * 1.7) * 0.03;
    mesh.current.position.set((index - 1) * 2.02, 2.0 + float - hidden * 4.2, 2.6 + (index === 1 ? 0.35 : 0));
    mesh.current.rotation.set(-0.1 - hidden * 1.3, (1 - index) * 0.2, (index - 1) * -0.025);
  });
  return (
    <mesh ref={mesh} geometry={geometry} visible={false} castShadow>
      {/* Unlit, so the text stays as crisp as print. */}
      <meshBasicMaterial map={texture} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

function Labels({ story, scroll, labels, limitLabel }: { story: Story; scroll: RefObject<Scroll>; labels: RefObject<(HTMLDivElement | null)[]>; limitLabel: RefObject<HTMLDivElement | null> }) {
  const point = useMemo(() => new THREE.Vector3(), []);
  const heights = useRef(story.tracks.map((track) => heightOf(track.costs[0]!)));
  useFrame(({ camera, size, clock }, frame) => {
    const reading = scroll.current.beat === 1;
    const place = (node: HTMLDivElement | null | undefined, visible: boolean) => {
      if (!node) return;
      point.project(camera);
      node.style.transform = `translate(${((point.x + 1) / 2) * size.width}px, ${((1 - point.y) / 2) * size.height}px) translate(-50%, -100%)`;
      node.style.opacity = visible ? '1' : '0';
    };
    camera.updateMatrixWorld();
    story.tracks.forEach((track, index) => {
      const cost = costAt(track, scroll.current);
      heights.current[index] = damp(heights.current[index]!, platesFor(cost) * THICK, 7, Math.min(frame, 0.05));
      const node = labels.current[index];
      const value = node?.querySelector('b');
      if (value && value.textContent !== cost.toFixed(2)) {
        value.textContent = cost.toFixed(2);
        node!.dataset.over = String(cost > story.limit + 1e-9);
      }
      point.set(columnX(index), Math.max(heights.current[index]!, 0) + 0.32, 0);
      // During the last beat the stacks sit right under the glass, so the tags would cover the impact.
      place(node, !reading && scroll.current.beat !== 3 && clock.elapsedTime > 0.9);
    });
    // On the front edge, between two stacks, where it stays in frame from every angle.
    point.set(0.1 - SPACING / 2, heightOf(story.limit) - 0.12, 1.15);
    place(limitLabel.current, !reading);
  });
  return null;
}
