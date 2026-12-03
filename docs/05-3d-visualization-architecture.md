# 05 — 3D Auditorium and Seat-View Architecture

## 1. Goals and non-goals

**Goals**

- Show what the screen (or stage) looks like from a specific seat, with correct perspective, distance and angle.
- Make obstructions visible and measurable (pillars, balcony edges, heads in front).
- Stay consistent with the 2D map: the same seat ID has the same physical position everywhere.
- Load fast on mid-range phones, and never block booking if 3D fails.

**Non-goals (v1)**

- Photo-realistic rendering or venue photo scans.
- Free-roam walking around the hall.
- VR/AR modes (the architecture allows WebXR later).

## 2. One coordinate system for everything

All geometry is stored and transmitted in **hall coordinates, in metres**. `packages/venue-geometry` owns this definition. The backend, 2D map and 3D scene all import it.

```
                 SCREEN (plane z = 0)
        ┌───────────────────────────────┐        +Y up (out of page)
        │               ●  (0, yC, 0)   │
        └───────────────────────────────┘
   −X  ◄──────────────── origin (0,0,0) ────────────────►  +X
         (audience's left)   floor, centre of screen   (audience's right)
                                  │
                                  ▼  +Z  (towards the back of the hall)
        row A   ○ ○ ○ ○ ○ ○ ○ ○ ○ ○      z ≈ 4.5 m
        row B   ○ ○ ○ ○ ○ ○ ○ ○ ○ ○      z ≈ 5.5 m, y = riser height
        ...
```

| Axis   | Meaning                                                                 | Why                                                                                                    |
| ------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Origin | Floor level, horizontally centred under the screen, on the screen plane | Every seat's distance to the screen is simply its `z`                                                  |
| +X     | Audience's right when facing the screen                                 | Matches seat numbering left→right (`seat_index_in_row` increases with x)                               |
| +Y     | Up                                                                      | Three.js default; `y` = floor elevation (rake)                                                         |
| +Z     | Away from the screen, towards the back                                  | A Three.js camera looks down −Z by default, so a camera at a seat looks at the screen with no rotation |

This is a right-handed system, identical to Three.js world space, so **no conversion matrix** is needed between the database and the renderer. That removes a whole class of bugs.

**2D map projection** (top-down, screen at the top of the page):

```
svgX = (x_m − minX) × pxPerMetre + padding
svgY = (z_m − minZ) × pxPerMetre + padding
```

Because the 2D map is a projection of the same coordinates, the map is to scale. Aisles, curved rows and staggered seats look as they do in the real hall.

## 3. Converting real-world hall dimensions into coordinates

Admins do not type coordinates for 300 seats. The layout editor collects **real measurements** and the geometry package generates coordinates.

### 3.1 Inputs (from venue drawings or a tape measure)

| Input                                               | Example                                                | Notes                             |
| --------------------------------------------------- | ------------------------------------------------------ | --------------------------------- |
| Hall width, depth, height                           | 18 × 24 × 9 m                                          | Bounds for validation and walls   |
| Screen width, height, bottom edge height            | 14 × 5.8 m, 1.2 m                                      | Visible image area, not the frame |
| Screen type / curvature radius                      | flat, or R = 30 m                                      |                                   |
| Distance from screen to first row (seat front edge) | 4.0 m                                                  |                                   |
| Row pitch (back-to-back)                            | 1.0 m (standard), 1.7 m (recliner)                     | Per section                       |
| Riser height per row                                | 0.35 m from row C onward                               | Or a rake profile                 |
| Seat width (centre to centre)                       | 0.55 m                                                 | Per category                      |
| Seats per row segment and aisle widths              | `[4] aisle 1.2 m [12] aisle 1.2 m [4]`                 | Defines `segment_no`              |
| Row curvature                                       | radius or none                                         |                                   |
| Obstacles                                           | pillars, railings, balcony edge with position and size | Become `layout_elements`          |

Imperial input is accepted in the editor and converted (`1 ft = 0.3048 m`) before storage. Only metres are stored.

### 3.2 Row generation

For row `i` (0 = front) in a section:

```
z_i         = firstRowZ + i × rowPitch                       // seat floor reference point (seat centre)
y_i         = Σ_{k ≤ i} riser_k     (or rakeProfile(z_i))     // floor elevation at that row
```

### 3.3 Seat placement within a straight row

Segments separated by aisles. Let a row's units be laid out left→right with widths `w_j` (seat widths, aisle gaps). The total width is `W = Σ w_j`. Seat `j` centre:

```
x_j = −W/2 + Σ_{k<j} w_k + w_j/2      (+ optional row offset for staggered seating)
```

Staggered rows (half-seat offset to improve sightlines between heads) are a per-row `xOffset`.

### 3.4 Curved rows

Curved rows are arcs of radius `R` whose centre of curvature lies on the hall axis, **on the screen side** of the row: `(0, z_c)` with `z_c = z_i − R`. The row's centre seat stays at `z_i`; the ends bend towards the screen, so every seat faces the screen more directly.

```
s_j  = signed arc-length position of seat j from the row centre   (same summation as 3.3, centred)
θ_j  = s_j / R
x_j  = R · sin(θ_j)
z_j  = z_c + R · cos(θ_j)              // = z_i at θ = 0, smaller (closer to screen) at the ends
rotationY_j = θ_j                        // rotating the default −Z facing by θ points the seat at (0, z_c)
```

Check: Three.js rotation about Y by `θ` maps the facing vector `(0, 0, −1)` to `(−sin θ, 0, −cos θ)`, which is exactly the direction from the seat to the centre of curvature.

### 3.5 Eye position

```
eye = ( x_seat,
        y_floor + eyeHeight,              // 1.15 m standard, ~1.00 m recliner, ~1.25 m wheelchair user
        z_seat + backrestOffset )         // ≈ +0.10 m: head is behind seat centre
```

Eye height is per seat type, stored as `seats.eye_height_m`, so the view from a recliner is lower than from a standard seat.

### 3.6 Validation (at save and publish)

| Check              | Rule                                                                                |
| ------------------ | ----------------------------------------------------------------------------------- |
| Bounds             | Every seat footprint inside `[−width/2, width/2] × [0, depth]`                      |
| Overlap            | No two seat footprints intersect (sweep-and-prune, `O(n log n)`)                    |
| In front of screen | `z_seat ≥ planeZ + 1.5 m`                                                           |
| Monotonic rows     | Row `z` increases with `sort_order` within a section                                |
| Ordering           | `seat_index_in_row` increases with `x` (so 2D adjacency matches physical adjacency) |
| Eye sanity         | `eye.y > y_floor` and below ceiling                                                 |
| Labels             | Unique `display_label` per layout                                                   |

The publish step fails with a report listing every violation; a layout with geometry errors cannot be used by a show.

## 4. Technology choice

| Option                                       | Verdict                                                                                                                                                                                                   |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **React Three Fiber + drei (on Three.js)** ✔ | Declarative scene as React components, shares state with the booking UI (Zustand), huge ecosystem (`drei` CameraControls, Instances, BVH, Html labels). Tree-shakeable, lazy-loadable chunk.              |
| Plain Three.js                               | Same renderer, but imperative scene management and manual integration with React state and lifecycle. More code for the same result. R3F has negligible overhead because it does not re-render per frame. |
| Babylon.js                                   | Excellent engine, stronger built-in tooling, but larger bundle and a weaker React integration. Reasonable alternative if the team already knows it.                                                       |
| Unity / Unreal WebGL export                  | 10–30 MB downloads, poor mobile load times, separate toolchain. Rejected.                                                                                                                                 |
| Pre-rendered images per seat                 | Cheap to view but cannot handle layout edits without a render farm, and no interaction. Kept as a _fallback_ (§10).                                                                                       |

Supporting libraries: `@react-three/drei` (CameraControls, Instances, Bvh, `useGLTF`, `Html`), `three-mesh-bvh` (fast raycasts), `@react-three/postprocessing` (optional, off on mobile), `r3f-perf` (dev only).

## 5. Scene architecture

The scene is **generated procedurally** from the layout JSON (`GET /layouts/{id}`). There is no hand-made 3D model per hall. Only reusable props (seat models, textures) are authored assets on the CDN.

```
apps/web/src/features/seat-view-3d/   (lazy-loaded chunk)
├── AuditoriumCanvas.tsx      # <Canvas> setup: frameloop="demand", dpr clamp, color mgmt
├── scene/
│   ├── Hall.tsx              # Floor, walls, ceiling from hall dims + rake (merged geometry)
│   ├── Risers.tsx            # Stepped floor per row (extruded boxes, merged)
│   ├── Screen.tsx            # Flat plane or cylinder segment; emissive texture (poster / trailer frame)
│   ├── Stage.tsx             # For kind = STAGE: box with depth and proscenium
│   ├── SeatInstances.tsx     # One InstancedMesh per seat model type; per-instance colour = state
│   ├── Elements.tsx          # Pillars, railings, balcony edges from layout_elements
│   ├── AudienceHeads.tsx     # Optional instanced head silhouettes in front rows (obstruction preview)
│   └── Lighting.tsx          # Ambient + RectAreaLight from the screen; baked AO texture for walls
├── camera/
│   ├── CameraRig.tsx         # Modes: overview | seat | transition
│   ├── seatCamera.ts         # eye position + look target from venue-geometry
│   └── constraints.ts        # yaw/pitch/distance limits per mode
├── interaction/
│   ├── useSeatPicking.ts     # Raycast on instanced seats (BVH) → seatId
│   └── useKeyboardNav.ts     # Arrow keys move to neighbour seat (accessibility)
├── overlays/
│   └── ViewMetricsPanel.tsx  # Distance, angles, obstruction %, score (DOM, outside canvas)
└── quality/
    └── useQualityTier.ts     # Detects GPU tier → shadows/post-processing/instance detail
```

### Scene graph

```mermaid
flowchart TD
    C[Canvas] --> CR[CameraRig]
    C --> L[Lighting]
    C --> HALL[Hall: floor, walls, ceiling]
    C --> RIS[Risers]
    C --> SCR[Screen or Stage]
    C --> SI[SeatInstances<br/>InstancedMesh × model types]
    C --> EL[Elements: pillars, railings, balcony]
    C --> AH[AudienceHeads optional]
    SI --> HL[Selected / group highlight]
```

### Rendering budget

| Metric                                              | Budget                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------- |
| Lazy chunk (R3F + three + drei subset + scene code) | ≤ 300 KB gzip                                                             |
| Seat model                                          | ≤ 800 triangles (LOD1 ≤ 200)                                              |
| Total triangles                                     | ≤ 150k                                                                    |
| Draw calls                                          | ≤ 40 (instancing + merged static geometry)                                |
| Textures                                            | KTX2/Basis, ≤ 4 MB total GPU memory on mobile tier                        |
| Time to first 3D frame                              | ≤ 2.5 s on mid-range Android over 4G (layout JSON already cached from 2D) |
| Frame loop                                          | `frameloop="demand"`: renders only when the camera moves                  |

## 6. Camera system

### Modes

| Mode           | Position                      | Controls                                     | Limits                                                           |
| -------------- | ----------------------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| **Overview**   | Above and behind the last row | Orbit around hall centre, zoom, click a seat | Polar angle 20°–80°, distance 8–35 m, target clamped inside hall |
| **Seat view**  | At `eye` of the selected seat | Look around only (no translation)            | Yaw ±70° from the screen direction, pitch −25°…+45°              |
| **Transition** | Animated between the two      | None during animation                        | 900 ms ease-in-out; skipped if `prefers-reduced-motion`          |

The seat-view camera **cannot translate**. Letting users drift away from the seat would defeat the point of the feature: the view must be the truth for that seat.

### Viewer controls

| Control                      | Behaviour                                                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Orbit / Seat view toggle** | Switches mode with the animated transition                                                                                                                             |
| **Reset camera**             | Overview: returns to the default overview pose. Seat view: returns to looking straight at the screen centre from the eye position                                      |
| **Full screen**              | Fullscreen API on the viewer container (`requestFullscreen`), with `Esc` to exit; on iOS Safari (no element fullscreen) it falls back to a fixed full-viewport overlay |
| **Previous / next seat**     | Moves to the neighbouring seat in the row (also arrow keys) so users can compare seats quickly                                                                         |
| **Fit screen**               | Temporarily widens the FOV to show the whole screen (labelled, see below)                                                                                              |
| **Show audience**            | Toggles head silhouettes in front rows to preview obstruction                                                                                                          |

### Loading states

1. **Before the chunk loads:** a skeleton with the hall outline drawn in SVG from the already-cached layout, plus a progress label ("Building the auditorium…"). The chunk is prefetched when the seat map becomes idle, so this is usually brief.
2. **Chunk loaded, scene building:** drei `useProgress` drives a progress bar while seat models and textures load.
3. **Ready:** the camera starts in overview and animates to the seat.
4. **Unsupported:** the SVG fallback in §10 replaces the canvas, with an explanation.

### Look target and field of view

```
target = ( screen.centerX,
           screen.bottomElevation + screen.height / 2,
           screen.planeZ )
camera.position = eye
camera.lookAt(target)
```

**Field of view:** a fixed vertical FOV of **50°** (adjusted horizontally by the viewport aspect) is used for every seat. Perspective geometry (how big the screen appears and how skewed it is) is exactly correct for the eye position at any FOV; the FOV only decides how much of the surroundings fit in the frame. Using the _same_ FOV for all seats lets users compare seats honestly: from row A the screen overflows the frame, as it does in reality. A "Fit screen" toggle temporarily widens the FOV to show the whole screen, labelled as such.

Implementation: drei `CameraControls` (camera-controls library) with `setLookAt(eye…, target…, true)` for the transition and its `azimuth/polar` limits for constraints.

## 7. View metrics (computed in `packages/venue-geometry`)

Computed once per seat at layout publish (stored in `seats.view_metrics` and `view_score`), and recomputed client-side for display with the same function.

| Metric                                      | Formula                                                                        | Interpretation                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Distance to screen centre                   | `d = ‖target − eye‖`                                                           |                                                       |
| Distance in screen widths                   | `d / W`                                                                        | 1.0–1.6 W considered ideal for cinema                 |
| Horizontal viewing angle (screen subtended) | angle between vectors `eye→leftEdge` and `eye→rightEdge`                       | SMPTE ≥ 30°, THX ~36–40° ideal; > 60° = "too close"   |
| Off-axis angle                              | angle between screen normal (+Z) and `eye→target` projected on the XZ plane    | ≤ 15° good, > 35° noticeable distortion               |
| Vertical angle to screen top                | `atan2(topY − eye.y, eye.z − planeZ)`                                          | > 35° = neck strain (front rows)                      |
| Obstruction %                               | fraction of sample points on the screen blocked by front-row heads or elements | 0% ideal                                              |
| Sightline clearance (C-value)               | vertical clearance of the sightline over the head of the person in front       | ≥ 0.12 m good, 0.06–0.12 m acceptable with staggering |

### Obstruction analysis

```
samples   = 9 × 5 grid of points on the screen (lower half weighted ×2, subtitles live there)
blockers  = layout_elements where blocks_view
          ∪ head spheres (r = 0.10 m) centred at each *front* seat's eye + 0.08 m (worst case: every seat occupied)
for each sample p:
    ray = eye → p
    blocked if ray intersects any blocker closer than p
obstruction% = weighted blocked / weighted total
```

Only blockers inside the bounding box between `eye` and the screen are tested (spatial pre-filter), giving roughly `O(samples × k)` per seat with small `k`. Publishing a 500-seat layout takes well under a second.

### View score (0–100)

```
score = 100 × ( 0.35·f_angle(HVA) + 0.20·f_offaxis + 0.15·f_neck + 0.30·(1 − obstruction) )
```

Each `f_*` maps a metric to 0..1 with a piecewise-linear curve whose breakpoints are venue-configurable (an IMAX hall prefers larger HVA). The score feeds the group-seating algorithm (doc 06) and the 2D map's optional "best view" heatmap.

## 8. 2D → 3D seat-view rendering flow

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant MAP as 2D SeatMap (features/seat-map)
    participant ST as viewerStore (Zustand)
    participant RT as Router
    participant LZ as Lazy chunk loader
    participant Q as TanStack Query cache
    participant GEO as venue-geometry
    participant R3F as AuditoriumCanvas (R3F)
    participant CAM as CameraRig

    U->>MAP: Tap seat F7 → "View from seat"
    MAP->>ST: setViewSeat(F7)
    ST->>RT: navigate ?view=F7 (shareable, back-button closes)
    RT->>LZ: import('seat-view-3d') (prefetched on map idle)
    LZ-->>RT: module ready
    RT->>Q: getLayout(layoutId) (already cached from 2D)
    Q-->>R3F: layout JSON
    R3F->>GEO: validateLayout + buildSceneData(layout)
    GEO-->>R3F: hall mesh params, seat transforms, screen geometry
    R3F->>R3F: build merged static geometry + InstancedMesh (memoised by geometryHash)
    R3F->>GEO: seatEye(F7), screenTarget()
    GEO-->>CAM: eye, target (validated)
    CAM->>CAM: start in Overview, animate to Seat view (900 ms)
    R3F-->>U: First-person view from F7 + ViewMetricsPanel
    U->>CAM: Drag to look around (yaw/pitch clamped)
    U->>R3F: Toggle "Overview" → orbit, tap G9 in 3D
    R3F->>ST: setViewSeat(G9) (2D map selection stays in sync)
    U->>ST: "Select this seat"
    ST->>MAP: add to selection → hold flow (doc 07)
```

## 9. Consistency guarantees between 2D and 3D

1. Both render from the **same layout payload** (`GET /layouts/{id}`), keyed by immutable layout ID and `geometryHash`.
2. The 3D `InstancedMesh` instance index equals the seat's index in `layout.seats`; a `seatId ↔ instanceId` map is built once.
3. Seat state colours in 3D come from the same seat-state selector as the 2D map (one Zustand selector, two renderers).
4. A contract test in `packages/venue-geometry` asserts, for fixture layouts, that projecting 3D seat positions top-down reproduces 2D positions exactly.
5. A Playwright visual test captures the seat view for canonical seats (front-left, centre, back-right, behind a pillar) of a fixture hall; screenshot diffs catch camera regressions.

## 10. Failure handling and fallbacks

| Situation                                  | Behaviour                                                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| WebGL unavailable / context creation fails | Show a **side-elevation and top-down SVG diagram** with the sightline drawn, plus the metrics panel. Booking is unaffected. |
| WebGL context lost (mobile backgrounding)  | Listen for `webglcontextlost`; remount canvas on restore                                                                    |
| Low-end GPU (detect-gpu tier 0–1)          | No shadows, no post-processing, LOD1 seats, DPR 1                                                                           |
| Invalid seat coordinates in payload        | `validateLayout` fails → log to Sentry with layout ID, show fallback. Never place a camera at `NaN` or outside the hall     |
| Camera eye outside hall / behind screen    | `seatEye()` returns an error result; seat view disabled for that seat with a message; alert raised for admins               |
| Layout fetch fails                         | Retry with backoff; 3D button disabled with tooltip                                                                         |

## 11. Future extensions

- Video texture on the screen (a trailer clip) to judge brightness and size intuitively.
- Stage mode for theatre: focal target is a volume; metrics measure distance to stage front and the visible portion of the stage.
- WebXR "stand in the seat" on supported headsets (same camera rig).
- Server-side headless rendering of seat-view thumbnails for SEO and link previews.

## 12. Implementation notes (Phase 3)

- `packages/venue-geometry` implements §2–§3 and §7: `generateLayout(spec)`, `validateLayout`, `computeViewMetrics`, `viewScore`, `seatEye`, `screenPoint`. Its seat positions are what both the API stores and the 2D map draws.
- **Overlap check:** a sweep-and-prune broad phase plus an exact rotated-rectangle (separating axis) test, with 2 cm tolerance for curved-row approximation.
- **Curved-section clearance:** property-based testing found that a tightly curved, wide row bends into the row in front by its sagitta R(1 − cos(s/R)). The validator rejects such layouts; designers must leave that clearance.
- **Performance:** view metrics for a 3,000-seat hall take about 80 ms, because each seat only tests heads inside its own view frustum. A guard test keeps it under 1.5 s.
- **2D plan:** the SVG `viewBox` is in metres, in hall coordinates. Upper floors (balconies) are drawn as their own labelled band below the floor beneath them (`planZ`), because a pure top-down view would stack them on top of the stalls. Seat coordinates themselves are unchanged, so the 3D view (Phase 5) uses the true positions.

## 13. Implementation notes (Phase 5)

- **Where it lives:** `apps/web/src/features/seat-view-3d/`. Everything that imports Three.js (the canvas, scene components, camera rig and look-around) sits behind one dynamic `import('./AuditoriumCanvas')`, so Vite emits it as its own chunk: about 979 KB minified, **258 KB gzip** (budget 300 KB). The viewer shell, metrics panel, SVG fallback and all scene maths are plain TypeScript in the main bundle. The chunk is prefetched with `requestIdleCallback` once the seat map has drawn, and only when WebGL is available.
- **Pure builders, unit tested:** `scene/seat-instances.ts` (instance transforms copied exactly from `position` and `rotationYDeg`, one group per seat model, invalid seats rejected with a reason), `scene/riser-steps.ts` (stepped floor), `scene/screen-geometry.ts` (picture band from `screenPoint`), `scene/scene-data.ts`, `camera/seatCamera.ts` (eye from `seatEye`, target from `screenCentre`, validation, overview pose, fit-screen FOV) and `camera/constraints.ts` (yaw/pitch limits).
- **Risers without a row pitch in the payload:** a row's step reaches halfway to the neighbouring rows on the same floor. A curved row's radius is recovered from its most-rotated seat (`R = x / sin θ`, §3.4), so steps follow the arc. Upper floors are 0.3 m slabs instead of solid blocks, so the stalls under a balcony stay open.
- **Draw calls:** one each for the room, floor, merged risers, screen, merged elements and the viewed-seat halo, plus one `InstancedMesh` per seat model (standard, recliner, wheelchair space) and one for the optional audience heads: at most 10 draw calls for any hall.
- **Cameras:** drei `CameraControls` is used only for the overview orbit (polar 20°–80°, distance 8–35 m, target boundary = the hall). Seat view is a custom rig: the camera is pinned at the eye and only its direction changes (yaw ±70° from the screen direction, absolute pitch −25°…+45°, widened to include the screen centre for steep balconies). Transitions are flown by the rig itself (eased position, quaternion slerp): 900 ms between overview and a seat, 450 ms between neighbouring seats, a cut with `prefers-reduced-motion`. The page and viewer chrome fade to 15% during the overview-to-seat flight ("house lights down").
- **2D ↔ 3D:** the viewer is opened from a "View from B7" button under the selection panel (the seat last clicked or moved to on the map, the seat last viewed, or the last selected seat) and by `?view=B7`. Opening pushes a history entry; moving between seats replaces it, so one back press closes the viewer. Picking a seat in 3D makes it the viewed seat and the focused seat on the 2D map; "Select B7" in the viewer applies the 2D `toggleSeat` rules (the flow in §8). Seat colours in 3D come from the same `SeatModel` the 2D map draws.
- **Robustness:** WebGL is probed once; without it (or if the renderer throws) the viewer shows the side elevation and plan from `fallback/sightline.ts` with the same metrics. `webglcontextlost` shows a paused message and remounts the canvas on restore or on request. The quality tier is low for software renderers (SwiftShader, llvmpipe), two or fewer cores or 2 GB or less memory: DPR clamped to 1, no antialiasing, fewer curve and head segments; otherwise DPR is clamped to 2. Seat view is refused with a message when the eye would be NaN, outside the hall, or within 0.5 m of (or behind) the picture.
- **Deviations from this document:**
  - No Zustand `viewerStore`: the container's React state plus the URL parameter already give one source of truth.
  - No BVH (`three-mesh-bvh`): instanced raycasting over at most a few thousand seats is fast enough.
  - No `RectAreaLight`: the screen throws a soft spotlight instead (no extra uniforms library in the chunk).
  - No detect-gpu: the tier comes from the WebGL renderer string and `navigator` hints.
  - No authored seat models or textures: seats are merged low-poly boxes, so drei `useProgress` has nothing to report. The progress bar shows the real steps instead (loading the code, building the scene).
  - Screenshots were taken with headless Chrome rather than Playwright visual tests (not yet in the toolchain).
  - Invalid seats are not reported to Sentry or admins (neither exists yet).
