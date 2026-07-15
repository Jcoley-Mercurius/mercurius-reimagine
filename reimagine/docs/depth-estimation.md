# Depth estimation for Reimagine™

## Recommendation

Use **Depth Anything V2 Small** for the standard production path, running on a hosted GPU inference service rather than inside the Next.js function bundle. It offers the best balance of boundary detail, robustness, speed, model size, and commercial licensing. The Small checkpoint has 24.8M parameters and Apache-2.0 licensing; the Base and larger checkpoints use CC-BY-NC-4.0 and should not power a commercial Mercurius feature without separate rights.

Use **MiDaS Small / DPT-SwinV2-Tiny** only as a compatibility tier for CPU or constrained-device inference. It is mature and permissively licensed but produces less detailed object boundaries than Depth Anything V2.

Use **Marigold** as an optional offline/high-quality tier. Its diffusion-based inference can produce excellent fine structure but has higher latency and GPU cost, making it unsuitable for the default synchronous upload flow.

## Deployment choices

| Path | Recommendation | Tradeoff |
| --- | --- | --- |
| Hosted GPU endpoint | Production default | Predictable quality and latency; adds provider/storage cost |
| Browser via Transformers.js/WebGPU | Opt-in preview experiment | Private and serverless, but large model download, device variability, heat/battery cost |
| Vercel Node/Python function with bundled weights | Avoid | Cold starts, CPU cost, bundle size, memory pressure, no GPU |
| Async job + private object storage | High-quality and batch mode | Best reliability; requires job state and polling |

Vercel Functions can proxy an inference request effectively, but CPU-heavy local inference is a poor economic fit. Current function limits allow multi-minute execution and 2–4 GB memory depending on plan, yet model weight loading and dense prediction consume active CPU and increase cold-start/bundle pressure.

## Proposed architecture

```text
2D generation completed
  → user chooses “Add depth”
  → POST /api/depth with project asset reference (not raw public URL)
  → authenticated inference adapter
      ├── standard: fal Depth Anything V2 hosted endpoint (implemented)
      ├── compatibility: MiDaS Small
      └── high quality: queued Marigold job
  → normalize to 16-bit depth + confidence metadata
  → store privately with short-lived signed URL
  → viewer loads RGB + depth
  → subdivided mesh displacement / point-cloud preview
```

The application-facing contract is defined in `lib/depth.ts`. `app/api/depth/route.ts` now owns fal authentication, validation, rate limiting, cancellation, short output lifecycle, download validation, and response normalization. Future providers should move behind `lib/depth/providers/` while retaining this route contract.

## Current implementation

The 3D viewer includes an opt-in **Add depth** control. For now it creates a 256×192 luminance-and-perspective approximation in the browser, applies a small edge-aware smoothing pass, and offers two views:

- **Textured mesh:** a 112×80 subdivided indexed plane uses the depth texture for displacement and bump response, while the generated concept supplies the color texture and UVs. A wireframe toggle exposes the topology. This is the smoothest default.
- **Point cloud:** the same vertices are rendered as GPU points with a small custom shader that samples both RGB and depth. This exposes depth layers without generating triangle surfaces across uncertain boundaries.

This proves the RGB/depth reconstruction path without downloading a model or sending another customer image to a provider. It is explicitly labeled relative and not measured.

The viewer first requests real Depth Anything V2 inference through `/api/depth`. `createLocalDepthPreview()` remains an explicitly labeled resilience fallback for missing credentials, provider errors, and unsupported devices. Both paths keep the same `depthMapUrl` input.

## Depth-to-geometry techniques

### 1. Displaced image plane

Best lightweight preview. Start with a regularly subdivided plane, sample depth in the vertex shader or `MeshStandardMaterial.displacementMap`, and preserve image UVs for texturing. It is one draw call and works well on mobile, but it produces a bas-relief rather than a metrically correct camera-space scene.

### 2. Camera-space point cloud

For each pixel `(u, v)` with depth `z`, unproject through estimated camera intrinsics:

```text
x = (u - cx) × z / fx
y = (v - cy) × z / fy
point = (x, -y, -z)
```

Keep the source pixel as RGB. Downsample on mobile and discard invalid or low-confidence pixels. Point clouds avoid false surfaces at depth discontinuities but show holes and are less familiar to homeowners.

### 3. Depth grid to triangle mesh

Create two triangles per neighboring pixel quad, but reject a triangle when adjacent depths differ beyond a relative threshold or confidence is low. Preserve UVs, compute normals after filtering, then simplify and export GLB. This produces a more natural textured surface than a plane displacement while avoiding many foreground/background “curtains.”

### 4. Planar and semantic reconstruction

The preferred room/property path fits walls, floors, ceilings, pools, and ground planes using segmentation, vanishing points, and RANSAC-like plane fitting. Use depth for initialization—not final geometry. Separate objects can then receive catalog materials or vendor-supplied assets. This is the first path suitable for editable designs and quote line items.

## Recommended production sequence

1. Generate relative or metric depth plus confidence.
2. Estimate camera field of view/intrinsics; ask for one known dimension when scale matters.
3. Back-project a decimated point cloud.
4. Remove low-confidence points and edge outliers.
5. Segment major planes and foreground objects.
6. Triangulate within consistent regions; never bridge large depth jumps.
7. Fill only small holes, smooth conservatively, recompute normals, and preserve UVs.
8. Simplify the mesh and export GLB with Meshopt/Draco and KTX2 textures.
9. Retain the original depth/confidence maps for later vendor review and regeneration.

For the browser preview, keep the current GPU displacement/point modes. Run camera-space meshing and cleanup asynchronously on hosted compute.

## Geometry and realism limits

Monocular relative depth is not a floor plan. It cannot reliably reveal occluded surfaces, distinguish scale, or guarantee straight walls. For quote-grade geometry:

1. Request 3–6 overlapping photos or supported phone LiDAR.
2. Ask for one known measurement to establish scale.
3. Combine depth with semantic segmentation and vanishing-point/camera calibration.
4. Fit planar walls/floors instead of using raw depth as final mesh geometry.
5. Retain confidence maps and flag low-confidence/occluded areas.
6. Keep “conceptual” labeling until a vendor confirms measurements.

## Performance budget

- Depth is opt-in and generated only after a 2D concept exists.
- Preview input: 384–518 px; viewer map: 256–512 px.
- Prefer 16-bit PNG/EXR server-side; an 8-bit preview is acceptable only for display.
- Cache by content hash + model version; do not repeat inference for identical source/model pairs.
- Keep preview geometry around 6k–10k vertices on mobile (currently 112×80 mesh and 96×64 points) and increase subdivisions only on capable devices.
- Load RGB first, then depth progressively.
- Abort inference when users leave the project.
- Expire stored depth maps with the source image unless the project is explicitly saved.

## Privacy and safety

- Keep buckets private and use short-lived signed URLs.
- Document the selected inference provider in the privacy policy.
- Do not log raw images, signed URLs, or depth outputs.
- Run the existing image moderation before depth inference.
- Treat depth maps as derived customer data with the same deletion policy as source photos.
