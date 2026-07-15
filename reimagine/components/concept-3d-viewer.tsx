"use client";

import { OrbitControls, useTexture } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { ArrowLeft, Box, CloudSun, Layers3, LoaderCircle, Palette, Rotate3D, RotateCcw, Sun, X, ZoomIn } from "lucide-react";
import type { Variation } from "@/lib/reimagine";

type LightMode = "bright" | "golden" | "overcast" | "evening";
type MaterialMode = "auto" | "natural" | "warm" | "modern";
type GeometryMode = "mesh" | "points";
type PaletteDefinition = { floor: string; wall: string; sideWall: string; seat: string; table: string; metalness: number };

const LIGHTING: Record<LightMode, { ambient: number; key: number; fill: number; color: string; fillColor: string; background: string; keyPosition: [number, number, number] }> = {
  bright: { ambient: 1.25, key: 2.25, fill: .65, color: "#fff6df", fillColor: "#9ed6c0", background: "#e8f1ec", keyPosition: [5, 7, 5] },
  golden: { ambient: .72, key: 2.7, fill: .45, color: "#ff9a5f", fillColor: "#8fa9dc", background: "#ead7c6", keyPosition: [-5, 3, 5] },
  overcast: { ambient: 1.55, key: 1.05, fill: .75, color: "#dbe8ed", fillColor: "#c5ddd3", background: "#dce5e2", keyPosition: [1, 8, 3] },
  evening: { ambient: .35, key: 1.45, fill: .35, color: "#ffbd79", fillColor: "#718ad4", background: "#17231f", keyPosition: [3, 4, 2] },
};

const MATERIALS: Record<Exclude<MaterialMode, "auto">, PaletteDefinition> = {
  natural: { floor: "#d7cfbe", wall: "#f4efe4", sideWall: "#e7dfcf", seat: "#789888", table: "#ad7957", metalness: .02 },
  warm: { floor: "#c8aa89", wall: "#f2e3d2", sideWall: "#ddc6ae", seat: "#a86d52", table: "#704936", metalness: .04 },
  modern: { floor: "#b9b9b3", wall: "#f2f2ef", sideWall: "#d9ddd9", seat: "#3e5c52", table: "#454944", metalness: .18 },
};

function stylePalette(concept: Variation): PaletteDefinition {
  const direction = `${concept.name} ${concept.description}`.toLowerCase();
  if (/luxury|modern|contemporary/.test(direction)) return MATERIALS.modern;
  if (/tropical|sunset|warm/.test(direction)) return MATERIALS.warm;
  if (/coastal|florida|calm|storm|resilient/.test(direction)) return MATERIALS.natural;
  return MATERIALS.natural;
}

async function createLocalDepthPreview(imageUrl: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = imageUrl;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Depth preview is unavailable in this browser.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const rawDepth = new Float32Array(canvas.width * canvas.height);
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const index = (y * canvas.width + x) * 4;
      const luminance = pixels.data[index] * .2126 + pixels.data[index + 1] * .7152 + pixels.data[index + 2] * .0722;
      const perspectiveBias = (1 - y / canvas.height) * 42;
      rawDepth[y * canvas.width + x] = Math.max(0, Math.min(255, luminance * .72 + perspectiveBias));
    }
  }
  // Small edge-aware blur suppresses luminance noise without smearing the
  // strongest foreground/background transitions into long mesh spikes.
  const smoothedDepth = new Float32Array(rawDepth.length);
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const center = rawDepth[y * canvas.width + x];
      let weightedDepth = 0;
      let totalWeight = 0;
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          const sampleX = Math.max(0, Math.min(canvas.width - 1, x + offsetX));
          const sampleY = Math.max(0, Math.min(canvas.height - 1, y + offsetY));
          const sample = rawDepth[sampleY * canvas.width + sampleX];
          const spatialWeight = offsetX === 0 && offsetY === 0 ? 4 : Math.abs(offsetX) + Math.abs(offsetY) === 1 ? 2 : 1;
          const edgeWeight = Math.max(.08, 1 - Math.abs(sample - center) / 32);
          const weight = spatialWeight * edgeWeight;
          weightedDepth += sample * weight;
          totalWeight += weight;
        }
      }
      smoothedDepth[y * canvas.width + x] = weightedDepth / totalWeight;
    }
  }
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const index = (y * canvas.width + x) * 4;
      const depth = smoothedDepth[y * canvas.width + x];
      pixels.data[index] = depth;
      pixels.data[index + 1] = depth;
      pixels.data[index + 2] = depth;
      pixels.data[index + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

function DepthConceptSurface({ imageUrl, depthMapUrl, geometryMode, wireframe }: { imageUrl: string; depthMapUrl: string; geometryMode: GeometryMode; wireframe: boolean }) {
  const [texture, depthMap] = useTexture([imageUrl, depthMapUrl]);
  if (geometryMode === "points") return <points position={[0, .1, -.9]}>
    <planeGeometry args={[6.4, 4.5, 96, 64]} />
    <shaderMaterial
      transparent
      depthWrite
      uniforms={{ colorMap: { value: texture }, depthMap: { value: depthMap }, displacementScale: { value: .78 }, displacementBias: { value: -.18 } }}
      vertexShader={`
        uniform sampler2D depthMap;
        uniform float displacementScale;
        uniform float displacementBias;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          float depth = texture2D(depthMap, uv).r;
          vec3 displaced = position + normal * (depth * displacementScale + displacementBias);
          vec4 viewPosition = modelViewMatrix * vec4(displaced, 1.0);
          gl_Position = projectionMatrix * viewPosition;
          gl_PointSize = clamp(13.0 / -viewPosition.z, 1.25, 3.2);
        }
      `}
      fragmentShader={`
        uniform sampler2D colorMap;
        varying vec2 vUv;
        void main() {
          vec2 point = gl_PointCoord - vec2(0.5);
          if (dot(point, point) > 0.25) discard;
          gl_FragColor = texture2D(colorMap, vUv);
        }
      `}
    />
  </points>;
  return <mesh position={[0, .1, -.9]}><planeGeometry args={[6.4, 4.5, 112, 80]} /><meshStandardMaterial map={texture} displacementMap={depthMap} displacementScale={.52} displacementBias={-.1} bumpMap={depthMap} bumpScale={.16} roughness={.68} metalness={.01} wireframe={wireframe} /></mesh>;
}

function ConceptScene({ concept, lightMode, materialMode, resetKey, depthMapUrl, geometryMode, wireframe }: { concept: Variation; lightMode: LightMode; materialMode: MaterialMode; resetKey: number; depthMapUrl: string; geometryMode: GeometryMode; wireframe: boolean }) {
  const texture = useTexture(concept.imageUrl);
  const controls = useRef<OrbitControlsImpl>(null);
  const invalidate = useThree((state) => state.invalidate);
  const lighting = LIGHTING[lightMode];
  const materials = materialMode === "auto" ? stylePalette(concept) : MATERIALS[materialMode];

  useEffect(() => {
    if (resetKey === 0) return;
    controls.current?.reset();
    controls.current?.update();
    invalidate();
  }, [invalidate, resetKey]);

  return <>
    <color attach="background" args={[lighting.background]} />
    <ambientLight intensity={lighting.ambient} />
    <hemisphereLight args={[lighting.fillColor, "#5f5245", lightMode === "evening" ? .28 : .55]} />
    <directionalLight position={lighting.keyPosition} intensity={lighting.key} color={lighting.color} />
    <directionalLight position={[-4, 2, -3]} intensity={lighting.fill} color={lighting.fillColor} />
    <pointLight position={[0, 1.8, 1.5]} intensity={lightMode === "evening" ? 1.2 : .15} color="#ffd2a0" distance={8} />
    <group position={[0, -.45, 0]}>
      <mesh position={[0, -2.25, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[12, 10]} /><meshStandardMaterial color={materials.floor} roughness={.88} metalness={materials.metalness} /></mesh>
      <mesh position={[0, .1, -1.05]}><boxGeometry args={[7.2, 5.2, .18]} /><meshStandardMaterial color={materials.wall} roughness={.82} /></mesh>
      {depthMapUrl ? <DepthConceptSurface imageUrl={concept.imageUrl} depthMapUrl={depthMapUrl} geometryMode={geometryMode} wireframe={wireframe} /> : <mesh position={[0, .1, -.94]}><planeGeometry args={[6.4, 4.5]} /><meshBasicMaterial map={texture} toneMapped={false} /></mesh>}
      <mesh position={[-3.5, .1, 1.4]} rotation={[0, Math.PI / 2, 0]}><boxGeometry args={[4.8, 5.2, .16]} /><meshStandardMaterial color={materials.sideWall} roughness={.9} /></mesh>
      <mesh position={[2.1, -1.65, .9]}><boxGeometry args={[2.15, .85, 1.5]} /><meshStandardMaterial color={materials.seat} roughness={.72} metalness={materials.metalness} /></mesh>
      <mesh position={[-1.1, -1.82, 1.2]}><boxGeometry args={[1.9, .5, 1.05]} /><meshStandardMaterial color={materials.table} roughness={.64} metalness={materials.metalness} /></mesh>
    </group>
    <OrbitControls ref={controls} makeDefault enablePan={false} enableDamping={false} minDistance={5.5} maxDistance={12} minPolarAngle={Math.PI / 4.5} maxPolarAngle={Math.PI / 2.05} target={[0, -.25, 0]} onChange={() => invalidate()} />
  </>;
}

export default function Concept3DViewer({ concept, onClose }: { concept: Variation; onClose: () => void }) {
  const [lightMode, setLightMode] = useState<LightMode>("bright");
  const [materialMode, setMaterialMode] = useState<MaterialMode>("auto");
  const [resetKey, setResetKey] = useState(0);
  const [depthMapUrl, setDepthMapUrl] = useState("");
  const [depthEnabled, setDepthEnabled] = useState(false);
  const [isEstimatingDepth, setIsEstimatingDepth] = useState(false);
  const [depthError, setDepthError] = useState("");
  const [depthProvider, setDepthProvider] = useState<"hosted" | "local" | "">("");
  const [geometryMode, setGeometryMode] = useState<GeometryMode>("mesh");
  const [wireframe, setWireframe] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKeyDown); document.body.style.overflow = ""; };
  }, [onClose]);

  async function toggleDepth() {
    if (depthMapUrl) return setDepthEnabled((enabled) => !enabled);
    setIsEstimatingDepth(true);
    setDepthError("");
    try {
      if (!concept.assetId) throw new Error("Hosted depth is unavailable for local preview concepts.");
      const response = await fetch("/api/depth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assetId: concept.assetId }),
      });
      const data = (await response.json()) as { mapUrl?: string; error?: string; provider?: string; code?: string; traceId?: string };
      if (!response.ok || !data.mapUrl) throw new Error(data.error || "Hosted depth estimation failed.");
      setDepthMapUrl(data.mapUrl);
      setDepthProvider("hosted");
      setDepthEnabled(true);
    } catch (hostedError) {
      try {
        const map = await createLocalDepthPreview(concept.imageUrl);
        setDepthMapUrl(map);
        setDepthProvider("local");
        setDepthEnabled(true);
        setDepthError(`${hostedError instanceof Error ? hostedError.message : "Hosted depth was unavailable."} Using the local approximation.`);
      } catch {
        setDepthError("Depth preview isn’t supported for this image on your device.");
      }
    } finally {
      setIsEstimatingDepth(false);
    }
  }

  return <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#10251F]/75 sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="viewer-3d-title" className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-t-[2rem] bg-[#FAFAF7] shadow-2xl sm:h-[88vh] sm:rounded-[2rem]">
      <header className="flex items-center justify-between border-b border-[#E2E6E2] px-4 py-3 sm:px-6 sm:py-4"><div><p className="eyebrow"><Box size={14} /> Interactive concept preview</p><h2 id="viewer-3d-title" className="mt-1 font-serif text-xl font-bold sm:text-2xl">{concept.name} in 3D</h2></div><div className="flex items-center gap-2">{depthEnabled && geometryMode === "mesh" && <button onClick={() => setWireframe((enabled) => !enabled)} className={`hidden h-10 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-bold sm:flex ${wireframe ? "border-[#D4603C] bg-[#FFF1E9] text-[#B95031]" : "border-[#CCD7D1] bg-white text-[#1F6B47]"}`}><Box size={14} /> Wireframe</button>}{depthEnabled && <button onClick={() => { setGeometryMode((mode) => mode === "mesh" ? "points" : "mesh"); setWireframe(false); }} className="flex h-10 items-center gap-1.5 rounded-xl border border-[#CCD7D1] bg-white px-3 text-[10px] font-bold text-[#1F6B47]"><Layers3 size={14} /> {geometryMode === "mesh" ? "Mesh" : "Points"}</button>}<button onClick={toggleDepth} disabled={isEstimatingDepth} className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-bold ${depthEnabled ? "border-[#2D8B5F] bg-[#E6F4EA] text-[#1B7340]" : "border-[#CCD7D1] bg-white text-[#1F6B47]"}`}>{isEstimatingDepth ? <LoaderCircle className="animate-spin" size={14} /> : <Layers3 size={14} />}{isEstimatingDepth ? "Estimating…" : depthEnabled ? "Depth on" : "Add depth"}</button><button onClick={() => setResetKey((key) => key + 1)} className="hidden h-10 items-center gap-1.5 rounded-xl border border-[#CCD7D1] bg-white px-3 text-[10px] font-bold text-[#1F6B47] sm:flex"><RotateCcw size={14} /> Reset view</button><button onClick={onClose} aria-label="Close 3D viewer" className="icon-button bg-white"><X size={18} /></button></div></header>
      <div className="relative min-h-0 flex-1 bg-[#e9f1ec] touch-none">
        <Canvas frameloop="demand" dpr={[1, 1.25]} performance={{ min: .5 }} camera={{ position: [7, 3.2, 7], fov: 48 }} gl={{ antialias: false, powerPreference: "high-performance", alpha: false }}>
          <Suspense fallback={null}><ConceptScene concept={concept} lightMode={lightMode} materialMode={materialMode} resetKey={resetKey} depthMapUrl={depthEnabled ? depthMapUrl : ""} geometryMode={geometryMode} wireframe={wireframe} /></Suspense>
        </Canvas>
        <div className="pointer-events-none absolute left-3 top-3 rounded-xl bg-[#172D26]/80 px-3 py-2 text-[9px] font-semibold text-white backdrop-blur sm:left-4 sm:top-4 sm:text-[10px]">{depthEnabled ? `${geometryMode === "mesh" ? "Textured depth mesh" : "Depth point cloud"} · ${depthProvider === "hosted" ? "Depth Anything V2" : "local approximation"} · relative` : "Conceptual 3D stage · not measured geometry"}</div>
        {depthError && <div role="alert" className="absolute right-3 top-3 max-w-56 rounded-xl bg-red-50 px-3 py-2 text-[9px] font-semibold text-red-700 shadow">{depthError}</div>}
        {depthEnabled && geometryMode === "mesh" && <button onClick={() => setWireframe((enabled) => !enabled)} className={`absolute right-3 top-3 flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[9px] font-bold shadow sm:hidden ${wireframe ? "border-[#D4603C] bg-[#FFF1E9] text-[#B95031]" : "border-[#CCD7D1] bg-white text-[#1F6B47]"}`}><Box size={13} /> Wireframe</button>}
        <div className="absolute bottom-3 left-1/2 flex w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 flex-col gap-1.5 rounded-xl bg-white/92 p-1.5 shadow-lg backdrop-blur sm:bottom-4 sm:w-auto sm:flex-row">
          <div className="flex overflow-x-auto">{(["bright", "golden", "overcast", "evening"] as LightMode[]).map((mode) => <button key={mode} onClick={() => setLightMode(mode)} className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[9px] font-bold capitalize sm:px-3 sm:text-[10px] ${lightMode === mode ? "bg-[#2D8B5F] text-white" : "text-[#53635D] hover:bg-[#EEF2EE]"}`}>{mode === "overcast" ? <CloudSun size={13} /> : <Sun size={13} />}{mode}</button>)}</div>
          <span className="hidden w-px bg-[#DDE2DE] sm:block" />
          <div className="flex overflow-x-auto">{(["auto", "natural", "warm", "modern"] as MaterialMode[]).map((mode) => <button key={mode} onClick={() => setMaterialMode(mode)} className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[9px] font-bold capitalize sm:px-3 sm:text-[10px] ${materialMode === mode ? "bg-[#D4603C] text-white" : "text-[#53635D] hover:bg-[#EEF2EE]"}`}><Palette size={13} />{mode === "auto" ? "Style match" : mode}</button>)}</div>
        </div>
      </div>
      <footer className="grid gap-3 border-t border-[#E2E6E2] px-4 py-3 text-xs text-[#61706A] sm:grid-cols-[1fr_auto] sm:items-center sm:px-6 sm:py-4"><div className="flex flex-wrap gap-x-4 gap-y-2"><span className="flex items-center gap-1.5"><Rotate3D size={15} className="text-[#2D8B5F]" /> Drag to rotate</span><span className="flex items-center gap-1.5"><ZoomIn size={15} className="text-[#2D8B5F]" /> Pinch to zoom</span><span className="hidden items-center gap-1.5 sm:flex"><Palette size={15} className="text-[#2D8B5F]" /> Try finishes</span></div><button onClick={onClose} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-[#2D8B5F] px-5 text-xs font-bold text-white hover:bg-[#1F6B47]"><ArrowLeft size={15} /> Back to 2D</button></footer>
    </section>
  </div>;
}
