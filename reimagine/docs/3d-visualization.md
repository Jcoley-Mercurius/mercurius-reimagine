# Reimagine™ 3D visualization architecture

## Decision

Use Three.js through React Three Fiber (R3F) for user-generated project visualization. Keep Spline as an optional tool for curated landing-page scenes or fixed interactive explainers.

R3F is the stronger product foundation because Reimagine needs programmatic loading of per-project assets, camera and lighting controls, performance budgets, and eventual geometry/material editing. Spline is quicker for hand-authored scenes, but every user project would require a generated/published Spline scene or a separate asset pipeline.

## Current MVP

```text
2D concept gallery
└── View in 3D (dynamic import; no initial WebGL cost)
    └── Concept3DViewer
        ├── R3F Canvas (render on demand)
        ├── Procedural low-poly spatial stage
        ├── 2D generated concept used as a scene surface
        ├── Optional textured depth mesh / GPU point cloud
        ├── Orbit / pinch zoom controls with camera reset
        ├── Bright / golden / overcast / evening lighting
        └── Style-derived material palettes with manual overrides
```

This is intentionally labeled a conceptual 3D stage. It is not inferred geometry and must not be presented as measured, construction-ready, or spatially accurate.

## Production pipeline

```text
Uploaded photo(s)
  → room/yard segmentation + depth estimation
  → camera calibration and scale confirmation
  → scene graph (walls, openings, fixed features)
  → asset/material retrieval
  → AI-generated or assembled GLB/glTF
  → validation + mesh/texture optimization
  → private object storage + CDN
  → R3F viewer
```

Recommended phases:

1. Accept 3–6 guided photos or LiDAR where available, plus one known measurement.
2. Generate a coarse room envelope and semantic scene graph server-side.
3. Map catalog-backed furniture, landscaping, pool, and finish assets to the scene.
4. Export GLB with Draco/Meshopt geometry compression and KTX2 textures.
5. Save camera presets and hotspot metadata alongside the model.
6. Let users swap approved materials/features rather than regenerating the full mesh.
7. Pass selected assets and dimensions into Mercurius Quote and vendor matching.

## Performance budget

- Load the 3D bundle only after explicit intent.
- Use `frameloop="demand"`; avoid permanent 60 FPS rendering when idle.
- Cap device pixel ratio at 1.25 for this viewer.
- Prefer fewer than 100 draw calls and a first target below 150k visible triangles.
- Ship a sub-8 MB initial GLB; stream optional detail separately.
- Use compressed textures, typically 1K on mobile and 2K only where needed.
- Disable expensive post-processing and dynamic shadows by default.
- Provide the existing 2D concept as the fallback for WebGL failure or reduced-capability devices.
- Dispose scenes/textures when the dialog closes and monitor GPU memory during repeated opens.

## Marketplace advantage

The 3D scene becomes more valuable when it is structured: selected materials, approximate dimensions, feature IDs, and project scope can become quote line items. Vendors can review the same scene, flag feasibility, propose substitutions, and return a visual quote instead of interpreting an inspiration image alone.
