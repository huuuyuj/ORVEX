import {
  createDefaultComponent,
  createDefaultMeshRenderer,
  generateUuidHex,
} from '../../scene/sceneOps';
import type {
  EntityData,
  EnvironmentSettings,
  PrimitiveMeshType,
  SceneDocument,
  Vec3,
  Vec4,
} from '../../core/types';

// ---------------------------------------------------------------------------
// 1. 100-Feature Next-Horizon Upgrade Catalog
// ---------------------------------------------------------------------------

export type HorizonPillar =
  | 'Graphics & Viewport'
  | 'AI Multimodal Studio'
  | '3D Authoring & Anim'
  | 'Physics & Simulation'
  | 'Gameplay & Cutscenes'
  | 'Multiplayer & Collab'
  | 'Export & Cross-Platform'
  | 'Debug & Testing'
  | 'Core & Performance'
  | 'Editor UX & Learning';

export type HorizonPriority = 'P0' | 'P1' | 'P2' | 'P3';

export type HorizonFeatureStatus = 'Active' | 'Planned';

export type HorizonViewId =
  | 'catalog'
  | 'templates'
  | 'gamefeel'
  | 'cutscene'
  | 'quest'
  | 'physics'
  | 'ai'
  | 'collab';

export interface HorizonFeatureEntry {
  id: number; // 1..100
  pillar: HorizonPillar;
  priority: HorizonPriority;
  status: HorizonFeatureStatus;
  title: string;
  summary: string;
  targetView?: HorizonViewId;
}

export const HORIZON_PILLARS: HorizonPillar[] = [
  'Graphics & Viewport',
  'AI Multimodal Studio',
  '3D Authoring & Anim',
  'Physics & Simulation',
  'Gameplay & Cutscenes',
  'Multiplayer & Collab',
  'Export & Cross-Platform',
  'Debug & Testing',
  'Core & Performance',
  'Editor UX & Learning',
];

export const HORIZON_100_FEATURES: HorizonFeatureEntry[] = [
  // Group 1: Graphics & Viewport (01–10)
  { id: 1, pillar: 'Graphics & Viewport', priority: 'P1', status: 'Planned', title: '3D Gaussian Splatting Viewer (.splat/.ply)', summary: 'Import phone-scanned photogrammetry splats with crop boxes and PBR mixing.' },
  { id: 2, pillar: 'Graphics & Viewport', priority: 'P0', status: 'Active', title: 'Physical Atmospheric Sky & God-Rays', summary: 'Rayleigh/Mie scattering sky shader linked to sun elevation and horizon fog.', targetView: 'physics' },
  { id: 3, pillar: 'Graphics & Viewport', priority: 'P0', status: 'Active', title: 'Water Shoreline Foam & Contact Ripples', summary: 'Real-time coastal foam bands and radial ripple attenuation over water planes.', targetView: 'physics' },
  { id: 4, pillar: 'Graphics & Viewport', priority: 'P0', status: 'Active', title: 'GPU Instanced Wind & Interactive Grass', summary: 'Multi-blade grass instancing with wind sway and actor trample bending.', targetView: 'physics' },
  { id: 5, pillar: 'Graphics & Viewport', priority: 'P2', status: 'Planned', title: 'TSL / WebGPU Node Material Backend', summary: 'Compile visual shader graphs directly into Three.js NodeMaterial with WebGL2 fallback.' },
  { id: 6, pillar: 'Graphics & Viewport', priority: 'P2', status: 'Planned', title: 'Live Render Portals & CCTV Screens', summary: 'Render-to-texture portals, security monitors, and recursive mirrors.' },
  { id: 7, pillar: 'Graphics & Viewport', priority: 'P1', status: 'Planned', title: 'Before/After Frame Wipe Slider', summary: 'Interactive split slider comparing lighting, LUT, and LOD changes live.' },
  { id: 8, pillar: 'Graphics & Viewport', priority: 'P1', status: 'Planned', title: 'Depth, Overdraw & Texel Density Heatmaps', summary: 'Viewport diagnostic overlays highlighting heavy fragment cost and low-res UVs.' },
  { id: 9, pillar: 'Graphics & Viewport', priority: 'P1', status: 'Planned', title: 'Refractive Glass & Gravity Rain Streaks', summary: 'Physical glass transmission with animated droplet trails for cockpits and horror.' },
  { id: 10, pillar: 'Graphics & Viewport', priority: 'P2', status: 'Planned', title: 'Velocity Motion Blur & Speed Lines', summary: 'Camera- and entity-velocity speed cues for racing and action games.' },

  // Group 2: AI Multimodal Studio (11–20)
  { id: 11, pillar: 'AI Multimodal Studio', priority: 'P0', status: 'Active', title: 'AI Skybox & Atmosphere Synthesizer', summary: 'Generate matched physical sky parameters, fog, sun Kelvin, and mood palettes from prompts.', targetView: 'ai' },
  { id: 12, pillar: 'AI Multimodal Studio', priority: 'P0', status: 'Active', title: 'AI Music & Adaptive Loop Blueprint (Lyria)', summary: 'Compose BPM/key/stem plans and wire Lyria music generation hooks via server proxy.', targetView: 'ai' },
  { id: 13, pillar: 'AI Multimodal Studio', priority: 'P0', status: 'Active', title: 'AI NPC Voice Acting TTS Studio', summary: 'Synthesize expressive WAV voice lines using Gemini 3.8 TTS directly into Dialogue clips.', targetView: 'ai' },
  { id: 14, pillar: 'AI Multimodal Studio', priority: 'P2', status: 'Planned', title: 'AI Cutscene & Teaser Video Generator', summary: 'Turn viewport captures and prompts into short intro/trailer clips (Omni Flash).' },
  { id: 15, pillar: 'AI Multimodal Studio', priority: 'P3', status: 'Planned', title: 'Live Interactive World Sandbox (Genie 4)', summary: 'Prototype gameplay feel in real-time generated video worlds via WebRTC ephemeral token.' },
  { id: 16, pillar: 'AI Multimodal Studio', priority: 'P2', status: 'Planned', title: 'Real-Time Voice Copilot (Gemini Live)', summary: 'Hands-free editor commands while orbiting the 3D scene.' },
  { id: 17, pillar: 'AI Multimodal Studio', priority: 'P1', status: 'Active', title: 'Sketch-to-3D Blockout Converter', summary: 'Upload a hand-drawn floorplan image to spawn structured 3D walls, doors, and props.', targetView: 'ai' },
  { id: 18, pillar: 'AI Multimodal Studio', priority: 'P1', status: 'Planned', title: 'Semantic Asset Search (Embeddings)', summary: 'Find textures, prefabs, and scripts by mood or visual meaning.' },
  { id: 19, pillar: 'AI Multimodal Studio', priority: 'P1', status: 'Active', title: 'Calibrated Scene QA Rubric Scorer', summary: 'Audit lighting contrast, spawn clarity, and navigation risk with Decisions API.', targetView: 'ai' },
  { id: 20, pillar: 'AI Multimodal Studio', priority: 'P2', status: 'Planned', title: 'Dynamic In-Game NPC Dialogue & Lip-Sync', summary: 'Context-aware NPC banter with local caching and token budgets.' },

  // Group 3: 3D Authoring & Anim (21–30)
  { id: 21, pillar: '3D Authoring & Anim', priority: 'P0', status: 'Planned', title: 'In-Browser Poly Modeler (Vertex/Edge/Face)', summary: 'Loop cut, bevel, extrude, inset, and mirror symmetry directly in Viewport3D.' },
  { id: 22, pillar: '3D Authoring & Anim', priority: 'P0', status: 'Active', title: 'Procedural Trees, Rocks & Foliage Builder', summary: 'Grounded multi-part botanical and geological props with varied PBR roughness.', targetView: 'templates' },
  { id: 23, pillar: '3D Authoring & Anim', priority: 'P1', status: 'Planned', title: 'Shape-Grammar Modular Architecture', summary: 'Drag a bounding box to auto-generate floors, windows, balconies, and roofs.' },
  { id: 24, pillar: '3D Authoring & Anim', priority: 'P1', status: 'Planned', title: '2D Profile Lathe / Sweep / Extrude Tool', summary: 'Turn 2D silhouettes into beveled pillars, cups, railings, and hulls.' },
  { id: 25, pillar: '3D Authoring & Anim', priority: 'P1', status: 'Planned', title: '3D Mesh PBR Texture Painting Brush', summary: 'Paint albedo, roughness, metalness, and emission layers directly on UV meshes.' },
  { id: 26, pillar: '3D Authoring & Anim', priority: 'P1', status: 'Planned', title: 'Smart GLB Optimizer & UV Overlap Audit', summary: 'Decimate imported meshes, deduplicate materials, and refresh 3D thumbnails.' },
  { id: 27, pillar: '3D Authoring & Anim', priority: 'P2', status: 'Planned', title: 'Exploded View & Section Clipping Planes', summary: 'Inspect internal mechanical assemblies for engineering or puzzle games.' },
  { id: 28, pillar: '3D Authoring & Anim', priority: 'P2', status: 'Planned', title: 'Auto-Rigging Humanoid & Weight Mirror', summary: 'Place joint landmarks to generate humanoid skeletons and mirrored skin weights.' },
  { id: 29, pillar: '3D Authoring & Anim', priority: 'P1', status: 'Planned', title: 'Animation Retargeting & Upper/Lower Masks', summary: 'Reuse locomotion clips across different character proportions with blend layers.' },
  { id: 30, pillar: '3D Authoring & Anim', priority: 'P2', status: 'Planned', title: 'Audio-Driven Lip-Sync Curve Extractor', summary: 'Convert WAV/TTS speech waveforms into morph-target mouth animation keyframes.' },

  // Group 4: Physics & Simulation (31–40)
  { id: 31, pillar: 'Physics & Simulation', priority: 'P0', status: 'Active', title: 'Coupled Water Buoyancy & Hydrodynamics', summary: 'Multi-point Gerstner wave sampling producing lift, tilt, and drag for boats and crates.', targetView: 'physics' },
  { id: 32, pillar: 'Physics & Simulation', priority: 'P1', status: 'Planned', title: 'Parkour Controller (Vault/Mantle/Wall-Run)', summary: 'Drop-in first/third-person traversal rig with ledge grab and crouch-slide.' },
  { id: 33, pillar: 'Physics & Simulation', priority: 'P1', status: 'Planned', title: 'Live Voronoi Impact Destruction', summary: 'Shatter glass, crates, and walls into physical debris scaled by impact impulse.' },
  { id: 34, pillar: 'Physics & Simulation', priority: 'P2', status: 'Planned', title: 'Destructible Voxel Terrain Tunnels', summary: 'Carve caves and blast craters during Play Mode with live collider rebuild.' },
  { id: 35, pillar: 'Physics & Simulation', priority: 'P0', status: 'Active', title: 'Physical Force Fields (Wind/Vortex/Blast)', summary: 'Composable radial, directional, magnet, and vortex impulse volumes.', targetView: 'physics' },
  { id: 36, pillar: 'Physics & Simulation', priority: 'P1', status: 'Planned', title: 'Articulated Joint & Limit Arc Gizmos', summary: 'Interactive angular limit handles for hinges, drawbridges, cranes, and ragdolls.' },
  { id: 37, pillar: 'Physics & Simulation', priority: 'P1', status: 'Planned', title: 'Grappling Hook & Wrapping Cable Physics', summary: 'Elastic swing ropes that wrap around corners for dynamic action traversal.' },
  { id: 38, pillar: 'Physics & Simulation', priority: 'P2', status: 'Planned', title: 'Physics Sleep State & Island Debugger', summary: 'Color-code active vs sleeping rigidbody clusters during massive collapses.' },
  { id: 39, pillar: 'Physics & Simulation', priority: 'P1', status: 'Planned', title: 'Ballistic Trajectory & Bounce Preview', summary: 'Draw predicted parabolic arcs and ricochet points for grenades and arrows.' },
  { id: 40, pillar: 'Physics & Simulation', priority: 'P2', status: 'Planned', title: 'Boids & Flow-Field Crowd Simulation', summary: 'Smooth obstacle-free steering for hundreds of creatures or flocking birds.' },

  // Group 5: Gameplay & Cutscenes (41–50)
  { id: 41, pillar: 'Gameplay & Cutscenes', priority: 'P0', status: 'Active', title: 'Multi-Track Cutscene Sequencer', summary: 'Coordinate camera cuts, audio cues, subtitles, and gameplay events on one timeline.', targetView: 'cutscene' },
  { id: 42, pillar: 'Gameplay & Cutscenes', priority: 'P0', status: 'Active', title: 'Visual Quest & Objective Graph', summary: 'Author objectives, branches, rewards, and validate cycles or unreachable steps.', targetView: 'quest' },
  { id: 43, pillar: 'Gameplay & Cutscenes', priority: 'P0', status: 'Active', title: 'Game Feel Lab (Coyote/Buffer/Hit-Stop)', summary: 'Tune platformer/action responsiveness with live jump-arc visualization and presets.', targetView: 'gamefeel' },
  { id: 44, pillar: 'Gameplay & Cutscenes', priority: 'P0', status: 'Planned', title: 'Drag-and-Drop HUD Canvas Designer', summary: 'Bind health bars, inventories, and pause menus straight to ECS properties.' },
  { id: 45, pillar: 'Gameplay & Cutscenes', priority: 'P1', status: 'Planned', title: 'Top-Down Mini-Map & Fog-of-War Baker', summary: 'Auto-capture orthographic scene maps with dynamic objective markers.' },
  { id: 46, pillar: 'Gameplay & Cutscenes', priority: 'P2', status: 'Planned', title: 'Monte-Carlo Combat & Economy Simulator', summary: 'Run 1,000 simulated bouts to balance DPS curves and loot drop tables.' },
  { id: 47, pillar: 'Gameplay & Cutscenes', priority: 'P1', status: 'Planned', title: 'Gameplay-Coupled Weather Events', summary: 'Rain reduces tire grip and extinguishes fire; fog shortens AI sight cones.' },
  { id: 48, pillar: 'Gameplay & Cutscenes', priority: 'P1', status: 'Planned', title: 'Dialogue Matrix CSV/JSON Round-Trip', summary: 'Export/import localized scripts with emotion tags without breaking graph links.' },
  { id: 49, pillar: 'Gameplay & Cutscenes', priority: 'P2', status: 'Planned', title: 'Achievements, Leaderboards & Session Stats', summary: 'Built-in unlock triggers and leaderboard hooks for exported web builds.' },
  { id: 50, pillar: 'Gameplay & Cutscenes', priority: 'P1', status: 'Planned', title: 'Accessibility Audit & Motion Presets', summary: 'Check contrast, caption sizing, FOV comfort limits, and one-handed remaps.' },

  // Group 6: Multiplayer & Collab (51–60)
  { id: 51, pillar: 'Multiplayer & Collab', priority: 'P0', status: 'Planned', title: '3D Live Cursors & Peer Camera Frustums', summary: 'See teammates looking and editing inside the same 3D scene via WebSocket.' },
  { id: 52, pillar: 'Multiplayer & Collab', priority: 'P2', status: 'Planned', title: 'WebRTC Spatial Proximity Voice Chat', summary: '3D attenuated peer voice audio inside multiplayer game lobbies.' },
  { id: 53, pillar: 'Multiplayer & Collab', priority: 'P1', status: 'Planned', title: 'Scene Branching & Selective Merge PR UI', summary: 'Test level iterations on branches and cherry-pick individual entity diffs.' },
  { id: 54, pillar: 'Multiplayer & Collab', priority: 'P1', status: 'Active', title: 'XYZ Spatial Review Pins & Notes', summary: 'Pin art, lighting, or collision feedback at exact 3D coordinates with quick focus.', targetView: 'collab' },
  { id: 55, pillar: 'Multiplayer & Collab', priority: 'P1', status: 'Planned', title: 'Multiplayer Lobby & Ready-Check UI Kit', summary: 'Drop-in room browser, ping meters, passwords, and character select screens.' },
  { id: 56, pillar: 'Multiplayer & Collab', priority: 'P2', status: 'Planned', title: 'Spectator Free-Cam & Shareable Replays', summary: 'Export shareable links to replay dramatic match moments from any angle.' },
  { id: 57, pillar: 'Multiplayer & Collab', priority: 'P2', status: 'Planned', title: 'Server-Authoritative Anti-Cheat Rules', summary: 'Validate movement speed, reach, and damage ceilings on the WebSocket server.' },
  { id: 58, pillar: 'Multiplayer & Collab', priority: 'P2', status: 'Planned', title: 'Remote Config & Live Balance Flags', summary: 'Tune boss HP, drop rates, and seasonal toggles without redeploying builds.' },
  { id: 59, pillar: 'Multiplayer & Collab', priority: 'P2', status: 'Planned', title: 'Real-Player Telemetry Heatmaps', summary: 'Overlay death hotspots and choke points collected from live playtest links.' },
  { id: 60, pillar: 'Multiplayer & Collab', priority: 'P1', status: 'Planned', title: 'Shared Team Cloud Prefab Library', summary: 'Versioned prefabs, materials, and scripts synced across projects.' },

  // Group 7: Export & Cross-Platform (61–70)
  { id: 61, pillar: 'Export & Cross-Platform', priority: 'P0', status: 'Planned', title: 'Instant Play Link & Mobile QR Code', summary: 'Generate scannable QR codes to test FPS and touch feel on real phones.' },
  { id: 62, pillar: 'Export & Cross-Platform', priority: 'P0', status: 'Planned', title: 'Virtual Touch Controls Designer', summary: 'Visual drag-and-drop joysticks, action buttons, haptics, and safe areas.' },
  { id: 63, pillar: 'Export & Cross-Platform', priority: 'P1', status: 'Planned', title: 'Gamepad Studio & Auto Glyphs', summary: 'Xbox/PS button prompt switching, analog deadzones, and dual-motor rumble.' },
  { id: 64, pillar: 'Export & Cross-Platform', priority: 'P2', status: 'Planned', title: 'WebXR VR/AR 1:1 Scale Preview', summary: 'Enter headset or phone AR passthrough with teleport and grab testing.' },
  { id: 65, pillar: 'Export & Cross-Platform', priority: 'P0', status: 'Planned', title: 'Auto Asset Compression (Draco/KTX2/Opus)', summary: 'Shrink models, textures, and audio with per-file savings report on export.' },
  { id: 66, pillar: 'Export & Cross-Platform', priority: 'P1', status: 'Planned', title: 'itch.io / CrazyGames Ready ZIP Preset', summary: 'Proper iframe scaling, fullscreen toggle, and deterministic asset loader.' },
  { id: 67, pillar: 'Export & Cross-Platform', priority: 'P2', status: 'Planned', title: 'Tauri / Electron Desktop Packager', summary: 'Borderless window, icon bundling, local save folder, and fullscreen locks.' },
  { id: 68, pillar: 'Export & Cross-Platform', priority: 'P1', status: 'Planned', title: 'Offline-First PWA Game Export', summary: 'Cache scenes and bundles via Service Worker for instant offline launch.' },
  { id: 69, pillar: 'Export & Cross-Platform', priority: 'P1', status: 'Planned', title: 'Automated Store Shots & WebM Trailer', summary: 'Cycle Camera Bookmarks to capture 16:9, 4:3, icon, and promo clips.' },
  { id: 70, pillar: 'Export & Cross-Platform', priority: 'P3', status: 'Planned', title: 'Discord Rich Presence & Feedback Widget', summary: 'Broadcast current level on desktop and embed one-click bug screenshot reporting.' },

  // Group 8: Debug & Testing (71–80)
  { id: 71, pillar: 'Debug & Testing', priority: 'P0', status: 'Planned', title: 'Visual Script Breakpoints & Live Wire Trace', summary: 'Pause execution on any node, illuminate active edges, and inspect live values.' },
  { id: 72, pillar: 'Debug & Testing', priority: 'P1', status: 'Planned', title: 'Reusable Sub-Graph Macro Nodes', summary: 'Collapse complex visual scripts into custom nodes with typed I/O ports.' },
  { id: 73, pillar: 'Debug & Testing', priority: 'P0', status: 'Planned', title: 'Interactive Draw-Call Mesh Highlighter', summary: 'Click any expensive draw call in Profiler to flash the exact mesh in 3D.' },
  { id: 74, pillar: 'Debug & Testing', priority: 'P1', status: 'Planned', title: 'AI Bot Automated Soak Playtester', summary: 'Roam baked NavMesh to flag infinite pits, stuck corners, and runtime exceptions.' },
  { id: 75, pillar: 'Debug & Testing', priority: 'P2', status: 'Planned', title: 'Editor Action Macro Recorder', summary: 'Record repetitive setup sequences and replay them across selected entities.' },
  { id: 76, pillar: 'Debug & Testing', priority: 'P1', status: 'Planned', title: 'GLSL Shader Hot-Reload & Inline Errors', summary: 'Edit shaders during Play Mode with live line-level compiler feedback.' },
  { id: 77, pillar: 'Debug & Testing', priority: 'P1', status: 'Planned', title: 'GPU Memory Leak & Disposal Watchdog', summary: 'Alert when geometries, textures, or render targets grow across scene reloads.' },
  { id: 78, pillar: 'Debug & Testing', priority: 'P1', status: 'Planned', title: 'Per-Viewpoint FPS Bottleneck Report', summary: 'Pinpoint whether shadow maps, overdraw, scripts, or shaders stall each view.' },
  { id: 79, pillar: 'Debug & Testing', priority: 'P2', status: 'Planned', title: 'In-Editor Gameplay Assertion Runner', summary: 'Run pass/fail scenario checks (damage, pickup, trigger) after scene edits.' },
  { id: 80, pillar: 'Debug & Testing', priority: 'P1', status: 'Planned', title: 'One-Click Crash Snapshot Bundle', summary: 'Package scene diff, console log, variable dump, and last frame on error.' },

  // Group 9: Core & Performance (81–90)
  { id: 81, pillar: 'Core & Performance', priority: 'P0', status: 'Planned', title: 'Multi-Core Web Worker Job Pool', summary: 'Offload NavMesh baking, pathfinding, and texture processing off the UI thread.' },
  { id: 82, pillar: 'Core & Performance', priority: 'P1', status: 'Planned', title: 'IndexedDB World Chunk Streaming Cache', summary: 'Stream World Partition cells seamlessly with persistent local browser caching.' },
  { id: 83, pillar: 'Core & Performance', priority: 'P0', status: 'Active', title: 'Auto Hardware & Software-GL Quality Tiering', summary: 'Probe WebGL renderer string to auto-tune pixel ratio, shadows, and grass density.', targetView: 'physics' },
  { id: 84, pillar: 'Core & Performance', priority: 'P1', status: 'Planned', title: 'Zero-GC Object Pool Diagnostics', summary: 'Track projectile, spark, and popup allocation reuse without GC hitches.' },
  { id: 85, pillar: 'Core & Performance', priority: 'P2', status: 'Planned', title: 'OffscreenCanvas Thumbnail Render Worker', summary: 'Generate material and prefab 3D previews silently in the background.' },
  { id: 86, pillar: 'Core & Performance', priority: 'P2', status: 'Planned', title: 'TS ↔ C++20 ↔ WASM Schema Verifier', summary: 'Validate component layout parity across web runtime and native C++ headers.' },
  { id: 87, pillar: 'Core & Performance', priority: 'P1', status: 'Planned', title: 'Adaptive Resolution & Frame Pacing', summary: 'Dynamically scale internal render ratio to hold steady frame times on mobile.' },
  { id: 88, pillar: 'Core & Performance', priority: 'P3', status: 'Planned', title: 'Sandboxed Extension & Plugin SDK', summary: 'Install community tools, nodes, and importers with safe permission isolation.' },
  { id: 89, pillar: 'Core & Performance', priority: 'P1', status: 'Planned', title: 'Binary Delta Undo Compression', summary: 'Cut RAM footprint by orders of magnitude during long terrain sculpting sessions.' },
  { id: 90, pillar: 'Core & Performance', priority: 'P2', status: 'Planned', title: 'Camera-Priority Asset Streaming Queue', summary: 'Stream textures in the camera frustum first and defer behind-camera assets.' },

  // Group 10: Editor UX & Learning (91–100)
  { id: 91, pillar: 'Editor UX & Learning', priority: 'P0', status: 'Active', title: '6 Playable Starter Game Templates', summary: 'Launch FPS, Racing, Platformer, Action RPG, Horror, or Isometric scenes instantly.', targetView: 'templates' },
  { id: 92, pillar: 'Editor UX & Learning', priority: 'P1', status: 'Planned', title: 'Multi-Monitor Pop-Out Panels', summary: 'Detach Inspector, Timeline, Visual Scripting, or Console to a second display.' },
  { id: 93, pillar: 'Editor UX & Learning', priority: 'P0', status: 'Active', title: 'Keymap Presets (Unity/Unreal/Blender/Godot)', summary: 'Switch camera, gizmo, and shortcut conventions to match muscle memory.', targetView: 'collab' },
  { id: 94, pillar: 'Editor UX & Learning', priority: 'P1', status: 'Planned', title: 'Branching Visual Undo History Tree', summary: 'Explore earlier design branches without losing subsequent scene edits.' },
  { id: 95, pillar: 'Editor UX & Learning', priority: 'P0', status: 'Active', title: 'Smart Alignment Guides & Normal Snap', summary: 'Compute edge/center alignment guides and align props flush to arbitrary slopes.', targetView: 'collab' },
  { id: 96, pillar: 'Editor UX & Learning', priority: 'P1', status: 'Planned', title: 'Context-Aware Radial Pie Menus', summary: 'Adaptive command ring tailored to Mesh, Light, Camera, or Terrain selections.' },
  { id: 97, pillar: 'Editor UX & Learning', priority: 'P2', status: 'Planned', title: 'Theme Studio & High-Contrast Mode', summary: 'Customize accent tokens, UI scale, and accessible contrast profiles.' },
  { id: 98, pillar: 'Editor UX & Learning', priority: 'P1', status: 'Planned', title: 'Interactive Guided Editor Quests', summary: 'Step-by-step live spotlights teaching lighting, physics, scripting, and export.' },
  { id: 99, pillar: 'Editor UX & Learning', priority: 'P0', status: 'Active', title: 'Zero-404 Procedural Composite Asset Kit', summary: '10 multi-part PBR props (trees, lamps, buggy, arches, bridges) built purely in code.', targetView: 'templates' },
  { id: 100, pillar: 'Editor UX & Learning', priority: 'P1', status: 'Planned', title: 'Zen Showcase & Portfolio Mode', summary: 'Publish scenes as clean full-viewport 3D showcases with collapsible bottom dock.' },
];

export function filterHorizonFeatures(
  query: string,
  pillar: HorizonPillar | 'All',
  priority: HorizonPriority | 'All',
  status: HorizonFeatureStatus | 'All',
): HorizonFeatureEntry[] {
  const q = query.trim().toLowerCase();
  return HORIZON_100_FEATURES.filter((f) => {
    if (pillar !== 'All' && f.pillar !== pillar) return false;
    if (priority !== 'All' && f.priority !== priority) return false;
    if (status !== 'All' && f.status !== status) return false;
    if (!q) return true;
    return (
      String(f.id).includes(q) ||
      f.title.toLowerCase().includes(q) ||
      f.summary.toLowerCase().includes(q) ||
      f.pillar.toLowerCase().includes(q)
    );
  });
}

// ---------------------------------------------------------------------------
// 2. Helper to build grounded PBR entities cleanly
// ---------------------------------------------------------------------------

function makePart(params: {
  name: string;
  parentId?: string | null;
  meshType?: PrimitiveMeshType;
  position: Vec3;
  rotation?: Vec3;
  scale: Vec3;
  color: Vec4;
  metallic?: number;
  roughness?: number;
  emissiveColor?: Vec3;
  emissiveStrength?: number;
  tag?: string;
  addStaticBox?: boolean;
  addDynamicBox?: boolean;
  addPointLight?: { color: Vec3; intensity: number; range: number };
  addCamera?: { primary: boolean; fov: number };
  addDirectionalLight?: { color: Vec3; intensity: number };
}): EntityData {
  const id = `ent_${generateUuidHex().slice(0, 12)}`;
  const entity: EntityData = {
    id,
    name: params.name,
    parentId: params.parentId ?? null,
    active: true,
    tag: params.tag ?? 'Untagged',
    layer: 'Default',
    transform: {
      position: params.position,
      rotation: params.rotation ?? [0, 0, 0],
      scale: params.scale,
    },
  };

  if (params.meshType) {
    entity.meshRenderer = {
      ...createDefaultMeshRenderer(params.meshType),
      albedoColor: params.color,
      metallic: params.metallic ?? 0.1,
      roughness: params.roughness ?? 0.55,
      emissiveColor: params.emissiveColor ?? [0, 0, 0],
      emissiveStrength: params.emissiveStrength ?? 0,
    };
  }

  if (params.addStaticBox) {
    entity.rigidbody = {
      ...createDefaultComponent('rigidbody').rigidbody!,
      bodyType: 'Static',
      mass: 0,
    };
    entity.collider = {
      ...createDefaultComponent('collider').collider!,
      shape: 'Box',
      size: params.scale,
    };
  } else if (params.addDynamicBox) {
    entity.rigidbody = {
      ...createDefaultComponent('rigidbody').rigidbody!,
      bodyType: 'Dynamic',
      mass: 1.5,
    };
    entity.collider = {
      ...createDefaultComponent('collider').collider!,
      shape: 'Box',
      size: params.scale,
    };
  }

  if (params.addPointLight) {
    entity.pointLight = {
      ...createDefaultComponent('pointLight').pointLight!,
      color: params.addPointLight.color,
      intensity: params.addPointLight.intensity,
      range: params.addPointLight.range,
    };
  }

  if (params.addCamera) {
    entity.camera = {
      ...createDefaultComponent('camera').camera!,
      primary: params.addCamera.primary,
      fov: params.addCamera.fov,
    };
  }

  if (params.addDirectionalLight) {
    entity.directionalLight = {
      ...createDefaultComponent('directionalLight').directionalLight!,
      color: params.addDirectionalLight.color,
      intensity: params.addDirectionalLight.intensity,
      castShadows: true,
    };
  }

  return entity;
}

// ---------------------------------------------------------------------------
// 3. Zero-404 Procedural Composite Asset Kit (#99) — 10 Multi-Part Props
// ---------------------------------------------------------------------------

export type ProceduralPropId =
  | 'pine_tree'
  | 'street_lamp'
  | 'offroad_buggy'
  | 'stone_arch'
  | 'scifi_crates'
  | 'campfire_pit'
  | 'watchtower'
  | 'wooden_bridge'
  | 'wind_turbine'
  | 'park_bench';

export interface ProceduralPropSpec {
  id: ProceduralPropId;
  name: string;
  category: 'Nature' | 'Urban' | 'Vehicle' | 'Architecture' | 'Props';
  description: string;
  partCount: number;
}

export const ZERO_404_PROP_KIT: ProceduralPropSpec[] = [
  { id: 'pine_tree', name: 'Pine Tree', category: 'Nature', description: 'Tapered trunk with 3 tiered matte foliage cones.', partCount: 4 },
  { id: 'street_lamp', name: 'Street Lamp', category: 'Urban', description: 'Grounded plinth, steel pole, curved arm, and warm emissive lantern.', partCount: 5 },
  { id: 'offroad_buggy', name: 'Offroad Buggy', category: 'Vehicle', description: 'Chassis, canopy, roll cage, 4 wheels, and twin headlights.', partCount: 9 },
  { id: 'stone_arch', name: 'Stone Arch Gate', category: 'Architecture', description: 'Weathered twin pillars, carved lintel, and keystone cap.', partCount: 5 },
  { id: 'scifi_crates', name: 'Cargo Crate Stack', category: 'Props', description: 'Stacked industrial containers with metallic trim and hazard beacon.', partCount: 5 },
  { id: 'campfire_pit', name: 'Campfire Pit', category: 'Nature', description: 'Stone ring, crossed logs, ember core, and flickering point light.', partCount: 7 },
  { id: 'watchtower', name: 'Timber Watchtower', category: 'Architecture', description: '4 support legs, raised deck, railing posts, and sloped roof.', partCount: 7 },
  { id: 'wooden_bridge', name: 'Wooden Bridge', category: 'Architecture', description: 'Plank deck, side beams, and balustrade posts.', partCount: 6 },
  { id: 'wind_turbine', name: 'Wind Turbine', category: 'Urban', description: 'Concrete pad, tapered mast, nacelle hub, and 3 rotor blades.', partCount: 6 },
  { id: 'park_bench', name: 'Park Bench', category: 'Urban', description: 'Cast-iron side frames with slatted oak seat and backrest.', partCount: 5 },
];

export function spawnProceduralPropKit(
  propId: ProceduralPropId,
  origin: Vec3 = [0, 0, 0],
): EntityData[] {
  const [ox, oy, oz] = origin;
  const spec = ZERO_404_PROP_KIT.find((p) => p.id === propId);
  const root = makePart({
    name: spec ? spec.name : propId,
    position: [ox, oy, oz],
    scale: [1, 1, 1],
    color: [1, 1, 1, 1],
    tag: 'Prop',
  });
  const p = root.id;

  switch (propId) {
    case 'pine_tree':
      return [
        root,
        makePart({ name: 'Trunk', parentId: p, meshType: 'Cylinder', position: [0, 1.1, 0], scale: [0.38, 2.2, 0.38], color: [0.34, 0.22, 0.14, 1], roughness: 0.92, metallic: 0.02, addStaticBox: true }),
        makePart({ name: 'Foliage_Lower', parentId: p, meshType: 'Cylinder', position: [0, 2.5, 0], scale: [2.2, 1.4, 2.2], color: [0.14, 0.34, 0.18, 1], roughness: 0.88, metallic: 0.0 }),
        makePart({ name: 'Foliage_Mid', parentId: p, meshType: 'Cylinder', position: [0, 3.6, 0], scale: [1.55, 1.3, 1.55], color: [0.17, 0.4, 0.21, 1], roughness: 0.85, metallic: 0.0 }),
        makePart({ name: 'Foliage_Top', parentId: p, meshType: 'Sphere', position: [0, 4.55, 0], scale: [0.95, 1.15, 0.95], color: [0.22, 0.48, 0.24, 1], roughness: 0.82, metallic: 0.0 }),
      ];

    case 'street_lamp':
      return [
        root,
        makePart({ name: 'Plinth', parentId: p, meshType: 'Cylinder', position: [0, 0.2, 0], scale: [0.55, 0.4, 0.55], color: [0.22, 0.24, 0.28, 1], metallic: 0.72, roughness: 0.45, addStaticBox: true }),
        makePart({ name: 'Pole', parentId: p, meshType: 'Cylinder', position: [0, 2.4, 0], scale: [0.14, 4.4, 0.14], color: [0.16, 0.18, 0.22, 1], metallic: 0.85, roughness: 0.32 }),
        makePart({ name: 'Arm', parentId: p, meshType: 'Cube', position: [0.65, 4.45, 0], scale: [1.3, 0.12, 0.14], color: [0.2, 0.22, 0.26, 1], metallic: 0.82, roughness: 0.35 }),
        makePart({ name: 'Lantern_Cap', parentId: p, meshType: 'Cube', position: [1.15, 4.35, 0], scale: [0.46, 0.12, 0.38], color: [0.14, 0.16, 0.2, 1], metallic: 0.88, roughness: 0.28 }),
        makePart({
          name: 'Bulb',
          parentId: p,
          meshType: 'Sphere',
          position: [1.15, 4.18, 0],
          scale: [0.28, 0.22, 0.28],
          color: [1.0, 0.9, 0.7, 1],
          emissiveColor: [1.0, 0.82, 0.48],
          emissiveStrength: 2.2,
          roughness: 0.15,
          addPointLight: { color: [1.0, 0.84, 0.55], intensity: 6.5, range: 14 },
        }),
      ];

    case 'offroad_buggy':
      return [
        root,
        makePart({ name: 'Chassis', parentId: p, meshType: 'Cube', position: [0, 0.72, 0], scale: [2.1, 0.58, 3.8], color: [0.85, 0.36, 0.12, 1], metallic: 0.55, roughness: 0.34, addDynamicBox: true }),
        makePart({ name: 'Cabin', parentId: p, meshType: 'Cube', position: [0, 1.32, -0.2], scale: [1.75, 0.65, 1.85], color: [0.14, 0.17, 0.22, 1], metallic: 0.82, roughness: 0.18 }),
        makePart({ name: 'Roof_Rack', parentId: p, meshType: 'Cube', position: [0, 1.72, -0.25], scale: [1.6, 0.1, 1.4], color: [0.2, 0.22, 0.24, 1], metallic: 0.75, roughness: 0.42 }),
        makePart({ name: 'Wheel_FL', parentId: p, meshType: 'Cylinder', position: [-1.18, 0.48, 1.25], rotation: [0, 0, 90], scale: [0.96, 0.42, 0.96], color: [0.1, 0.1, 0.12, 1], roughness: 0.9, metallic: 0.05 }),
        makePart({ name: 'Wheel_FR', parentId: p, meshType: 'Cylinder', position: [1.18, 0.48, 1.25], rotation: [0, 0, 90], scale: [0.96, 0.42, 0.96], color: [0.1, 0.1, 0.12, 1], roughness: 0.9, metallic: 0.05 }),
        makePart({ name: 'Wheel_RL', parentId: p, meshType: 'Cylinder', position: [-1.18, 0.48, -1.25], rotation: [0, 0, 90], scale: [0.96, 0.46, 0.96], color: [0.1, 0.1, 0.12, 1], roughness: 0.9, metallic: 0.05 }),
        makePart({ name: 'Wheel_RR', parentId: p, meshType: 'Cylinder', position: [1.18, 0.48, -1.25], rotation: [0, 0, 90], scale: [0.96, 0.46, 0.96], color: [0.1, 0.1, 0.12, 1], roughness: 0.9, metallic: 0.05 }),
        makePart({ name: 'Headlight_L', parentId: p, meshType: 'Sphere', position: [-0.68, 0.78, 1.92], scale: [0.24, 0.18, 0.12], color: [1, 0.98, 0.88, 1], emissiveColor: [1, 0.95, 0.8], emissiveStrength: 2.5, roughness: 0.1 }),
        makePart({ name: 'Headlight_R', parentId: p, meshType: 'Sphere', position: [0.68, 0.78, 1.92], scale: [0.24, 0.18, 0.12], color: [1, 0.98, 0.88, 1], emissiveColor: [1, 0.95, 0.8], emissiveStrength: 2.5, roughness: 0.1 }),
      ];

    case 'stone_arch':
      return [
        root,
        makePart({ name: 'Pillar_Left', parentId: p, meshType: 'Cube', position: [-2.2, 2.2, 0], scale: [1.1, 4.4, 1.2], color: [0.56, 0.54, 0.5, 1], roughness: 0.88, metallic: 0.04, addStaticBox: true }),
        makePart({ name: 'Pillar_Right', parentId: p, meshType: 'Cube', position: [2.2, 2.2, 0], scale: [1.1, 4.4, 1.2], color: [0.56, 0.54, 0.5, 1], roughness: 0.88, metallic: 0.04, addStaticBox: true }),
        makePart({ name: 'Lintel', parentId: p, meshType: 'Cube', position: [0, 4.65, 0], scale: [6.0, 0.95, 1.35], color: [0.62, 0.59, 0.54, 1], roughness: 0.84, metallic: 0.05, addStaticBox: true }),
        makePart({ name: 'Keystone', parentId: p, meshType: 'Cube', position: [0, 5.25, 0], scale: [1.2, 0.5, 1.5], color: [0.46, 0.44, 0.4, 1], roughness: 0.9, metallic: 0.08 }),
        makePart({ name: 'Plinth_Trim', parentId: p, meshType: 'Cube', position: [0, 0.18, 0], scale: [5.8, 0.36, 1.6], color: [0.42, 0.41, 0.38, 1], roughness: 0.92, metallic: 0.04 }),
      ];

    case 'scifi_crates':
      return [
        root,
        makePart({ name: 'Crate_Base_A', parentId: p, meshType: 'Cube', position: [-0.85, 0.65, 0], scale: [1.5, 1.3, 1.5], color: [0.24, 0.3, 0.38, 1], metallic: 0.65, roughness: 0.38, addDynamicBox: true }),
        makePart({ name: 'Crate_Base_B', parentId: p, meshType: 'Cube', position: [0.85, 0.55, 0.25], rotation: [0, 12, 0], scale: [1.2, 1.1, 1.2], color: [0.62, 0.4, 0.18, 1], metallic: 0.35, roughness: 0.56, addDynamicBox: true }),
        makePart({ name: 'Crate_Top', parentId: p, meshType: 'Cube', position: [-0.6, 1.75, 0.05], rotation: [0, -18, 0], scale: [1.05, 0.9, 1.05], color: [0.2, 0.24, 0.3, 1], metallic: 0.72, roughness: 0.32, addDynamicBox: true }),
        makePart({ name: 'Trim_Strip', parentId: p, meshType: 'Cube', position: [-0.85, 1.05, 0.76], scale: [1.3, 0.12, 0.06], color: [0.95, 0.68, 0.15, 1], metallic: 0.4, roughness: 0.45 }),
        makePart({ name: 'Status_Beacon', parentId: p, meshType: 'Sphere', position: [-0.6, 2.28, 0.05], scale: [0.16, 0.16, 0.16], color: [0.1, 0.85, 0.95, 1], emissiveColor: [0.1, 0.85, 0.95], emissiveStrength: 2.0, roughness: 0.15 }),
      ];

    case 'campfire_pit':
      return [
        root,
        makePart({ name: 'Stone_1', parentId: p, meshType: 'Sphere', position: [0.9, 0.18, 0], scale: [0.46, 0.36, 0.4], color: [0.45, 0.44, 0.42, 1], roughness: 0.92 }),
        makePart({ name: 'Stone_2', parentId: p, meshType: 'Sphere', position: [-0.9, 0.18, 0], scale: [0.44, 0.34, 0.42], color: [0.42, 0.42, 0.4, 1], roughness: 0.92 }),
        makePart({ name: 'Stone_3', parentId: p, meshType: 'Sphere', position: [0, 0.18, 0.9], scale: [0.48, 0.36, 0.38], color: [0.48, 0.46, 0.44, 1], roughness: 0.9 }),
        makePart({ name: 'Stone_4', parentId: p, meshType: 'Sphere', position: [0, 0.18, -0.9], scale: [0.44, 0.34, 0.4], color: [0.4, 0.39, 0.38, 1], roughness: 0.94 }),
        makePart({ name: 'Log_A', parentId: p, meshType: 'Cylinder', position: [0, 0.2, 0], rotation: [20, 0, 75], scale: [0.18, 1.35, 0.18], color: [0.28, 0.17, 0.1, 1], roughness: 0.95 }),
        makePart({ name: 'Log_B', parentId: p, meshType: 'Cylinder', position: [0, 0.24, 0], rotation: [-20, 60, 75], scale: [0.18, 1.3, 0.18], color: [0.24, 0.14, 0.08, 1], roughness: 0.95 }),
        makePart({
          name: 'Flame_Core',
          parentId: p,
          meshType: 'Sphere',
          position: [0, 0.58, 0],
          scale: [0.42, 0.68, 0.42],
          color: [1.0, 0.56, 0.15, 1],
          emissiveColor: [1.0, 0.45, 0.08],
          emissiveStrength: 3.0,
          roughness: 0.2,
          addPointLight: { color: [1.0, 0.55, 0.18], intensity: 8.0, range: 16 },
        }),
      ];

    case 'watchtower':
      return [
        root,
        makePart({ name: 'Leg_FL', parentId: p, meshType: 'Cylinder', position: [-1.4, 2.5, 1.4], scale: [0.26, 5.0, 0.26], color: [0.36, 0.24, 0.14, 1], roughness: 0.9, addStaticBox: true }),
        makePart({ name: 'Leg_FR', parentId: p, meshType: 'Cylinder', position: [1.4, 2.5, 1.4], scale: [0.26, 5.0, 0.26], color: [0.36, 0.24, 0.14, 1], roughness: 0.9, addStaticBox: true }),
        makePart({ name: 'Leg_RL', parentId: p, meshType: 'Cylinder', position: [-1.4, 2.5, -1.4], scale: [0.26, 5.0, 0.26], color: [0.36, 0.24, 0.14, 1], roughness: 0.9, addStaticBox: true }),
        makePart({ name: 'Leg_RR', parentId: p, meshType: 'Cylinder', position: [1.4, 2.5, -1.4], scale: [0.26, 5.0, 0.26], color: [0.36, 0.24, 0.14, 1], roughness: 0.9, addStaticBox: true }),
        makePart({ name: 'Platform_Deck', parentId: p, meshType: 'Cube', position: [0, 4.9, 0], scale: [3.8, 0.32, 3.8], color: [0.46, 0.31, 0.18, 1], roughness: 0.85, addStaticBox: true }),
        makePart({ name: 'Roof_Canopy', parentId: p, meshType: 'Cylinder', position: [0, 7.6, 0], scale: [4.4, 1.4, 4.4], color: [0.38, 0.2, 0.14, 1], roughness: 0.82 }),
        makePart({ name: 'Beacon_Lantern', parentId: p, meshType: 'Sphere', position: [0, 6.2, 0], scale: [0.3, 0.35, 0.3], color: [1.0, 0.88, 0.62, 1], emissiveColor: [1.0, 0.78, 0.38], emissiveStrength: 2.2, roughness: 0.18, addPointLight: { color: [1.0, 0.8, 0.45], intensity: 7, range: 18 } }),
      ];

    case 'wooden_bridge':
      return [
        root,
        makePart({ name: 'Deck', parentId: p, meshType: 'Cube', position: [0, 0.25, 0], scale: [3.0, 0.25, 8.0], color: [0.48, 0.33, 0.2, 1], roughness: 0.88, addStaticBox: true }),
        makePart({ name: 'Beam_Left', parentId: p, meshType: 'Cube', position: [-1.45, 0.16, 0], scale: [0.24, 0.42, 8.2], color: [0.34, 0.22, 0.12, 1], roughness: 0.9 }),
        makePart({ name: 'Beam_Right', parentId: p, meshType: 'Cube', position: [1.45, 0.16, 0], scale: [0.24, 0.42, 8.2], color: [0.34, 0.22, 0.12, 1], roughness: 0.9 }),
        makePart({ name: 'Rail_Left', parentId: p, meshType: 'Cube', position: [-1.42, 1.15, 0], scale: [0.14, 0.14, 8.0], color: [0.38, 0.25, 0.15, 1], roughness: 0.85 }),
        makePart({ name: 'Rail_Right', parentId: p, meshType: 'Cube', position: [1.42, 1.15, 0], scale: [0.14, 0.14, 8.0], color: [0.38, 0.25, 0.15, 1], roughness: 0.85 }),
        makePart({ name: 'Post_Pair', parentId: p, meshType: 'Cube', position: [-1.42, 0.72, 3.6], scale: [0.18, 1.1, 0.18], color: [0.28, 0.18, 0.1, 1], roughness: 0.92 }),
      ];

    case 'wind_turbine':
      return [
        root,
        makePart({ name: 'Foundation', parentId: p, meshType: 'Cylinder', position: [0, 0.25, 0], scale: [2.4, 0.5, 2.4], color: [0.58, 0.6, 0.62, 1], roughness: 0.9, addStaticBox: true }),
        makePart({ name: 'Mast', parentId: p, meshType: 'Cylinder', position: [0, 5.5, 0], scale: [0.55, 10.5, 0.55], color: [0.92, 0.93, 0.95, 1], metallic: 0.35, roughness: 0.32, addStaticBox: true }),
        makePart({ name: 'Nacelle', parentId: p, meshType: 'Cube', position: [0, 10.8, -0.3], scale: [1.05, 0.95, 2.2], color: [0.88, 0.9, 0.93, 1], metallic: 0.4, roughness: 0.28 }),
        makePart({ name: 'Blade_1', parentId: p, meshType: 'Cube', position: [0, 13.4, 0.95], scale: [0.28, 5.0, 0.08], color: [0.96, 0.97, 0.98, 1], roughness: 0.25, metallic: 0.2 }),
        makePart({ name: 'Blade_2', parentId: p, meshType: 'Cube', position: [2.25, 9.5, 0.95], rotation: [0, 0, -120], scale: [0.28, 5.0, 0.08], color: [0.96, 0.97, 0.98, 1], roughness: 0.25, metallic: 0.2 }),
        makePart({ name: 'Blade_3', parentId: p, meshType: 'Cube', position: [-2.25, 9.5, 0.95], rotation: [0, 0, 120], scale: [0.28, 5.0, 0.08], color: [0.96, 0.97, 0.98, 1], roughness: 0.25, metallic: 0.2 }),
      ];

    case 'park_bench':
    default:
      return [
        root,
        makePart({ name: 'Seat', parentId: p, meshType: 'Cube', position: [0, 0.48, 0], scale: [2.2, 0.1, 0.62], color: [0.54, 0.35, 0.19, 1], roughness: 0.82, addStaticBox: true }),
        makePart({ name: 'Backrest', parentId: p, meshType: 'Cube', position: [0, 0.92, -0.28], rotation: [-12, 0, 0], scale: [2.2, 0.52, 0.08], color: [0.54, 0.35, 0.19, 1], roughness: 0.82 }),
        makePart({ name: 'Leg_L', parentId: p, meshType: 'Cube', position: [-0.92, 0.24, 0], scale: [0.1, 0.48, 0.56], color: [0.15, 0.16, 0.18, 1], metallic: 0.82, roughness: 0.35 }),
        makePart({ name: 'Leg_R', parentId: p, meshType: 'Cube', position: [0.92, 0.24, 0], scale: [0.1, 0.48, 0.56], color: [0.15, 0.16, 0.18, 1], metallic: 0.82, roughness: 0.35 }),
        makePart({ name: 'Crossbar', parentId: p, meshType: 'Cube', position: [0, 0.2, 0], scale: [1.84, 0.06, 0.06], color: [0.15, 0.16, 0.18, 1], metallic: 0.82, roughness: 0.35 }),
      ];
  }
}

// ---------------------------------------------------------------------------
// 4. Starter Game Templates (#91) — 6 Ready-to-Play 3D Scenes
// ---------------------------------------------------------------------------

export type StarterTemplateId =
  | 'fps_arena'
  | 'arcade_racing'
  | 'platformer_3d'
  | 'action_rpg_village'
  | 'horror_corridor'
  | 'isometric_tactics';

export interface StarterTemplateSpec {
  id: StarterTemplateId;
  name: string;
  genre: string;
  summary: string;
  recommendedGameFeel: GameFeelPresetId;
  timeOfDayHours: number;
  fogDensity: number;
}

export const STARTER_GAME_TEMPLATES: StarterTemplateSpec[] = [
  { id: 'fps_arena', name: 'Tactical FPS Arena', genre: 'Shooter', summary: 'Symmetrical cover blocks, elevated catwalk, steel lighting, and crate stacks.', recommendedGameFeel: 'tactical_fps', timeOfDayHours: 14.5, fogDensity: 0.008 },
  { id: 'arcade_racing', name: 'Coastal Arcade Track', genre: 'Racing', summary: 'Sweeping waterfront deck, ocean plane, offroad buggy, gates, and sunlit lamps.', recommendedGameFeel: 'racing_punch', timeOfDayHours: 17.2, fogDensity: 0.01 },
  { id: 'platformer_3d', name: 'Sky Island Platformer', genre: 'Platformer', summary: 'Floating stepped islands, golden checkpoint orbs, bridges, and warm sky.', recommendedGameFeel: 'snappy_platformer', timeOfDayHours: 11.0, fogDensity: 0.006 },
  { id: 'action_rpg_village', name: 'Action RPG Outpost', genre: 'RPG', summary: 'Campfire center, watchtower, stone arch gate, pine grove, and wooden bridge.', recommendedGameFeel: 'heavy_soulslike', timeOfDayHours: 18.1, fogDensity: 0.014 },
  { id: 'horror_corridor', name: 'Abandoned Corridor', genre: 'Horror', summary: 'Narrow concrete hallway, flickering sodium lamps, deep night fog, and tension lighting.', recommendedGameFeel: 'heavy_soulslike', timeOfDayHours: 23.2, fogDensity: 0.032 },
  { id: 'isometric_tactics', name: 'Isometric Tactics Grid', genre: 'Strategy', summary: 'Elevated tile diorama, central stone arch, wind turbines, and clear orthographic angle.', recommendedGameFeel: 'arcade_float', timeOfDayHours: 13.0, fogDensity: 0.005 },
];

export function buildStarterTemplateEntities(templateId: StarterTemplateId): {
  entities: EntityData[];
  envPatch: Partial<EnvironmentSettings>;
} {
  const spec = STARTER_GAME_TEMPLATES.find((t) => t.id === templateId)!;
  const sun = makePart({
    name: 'Sun_KeyLight',
    position: [12, 22, 10],
    rotation: [45, 32, 0],
    scale: [1, 1, 1],
    color: [1, 1, 1, 1],
    addDirectionalLight: {
      color: templateId === 'horror_corridor' ? [0.45, 0.52, 0.72] : templateId === 'arcade_racing' || templateId === 'action_rpg_village' ? [1.0, 0.88, 0.72] : [1.0, 0.96, 0.9],
      intensity: templateId === 'horror_corridor' ? 0.55 : 2.2,
    },
  });

  const cam = makePart({
    name: 'Main_Camera',
    position: templateId === 'isometric_tactics' ? [16, 16, 16] : templateId === 'horror_corridor' ? [0, 1.8, 12] : [0, 5.5, 16],
    rotation: templateId === 'isometric_tactics' ? [-35, 45, 0] : [-16, 0, 0],
    scale: [1, 1, 1],
    color: [1, 1, 1, 1],
    addCamera: { primary: true, fov: templateId === 'isometric_tactics' ? 38 : 60 },
  });

  const entities: EntityData[] = [sun, cam];

  if (templateId === 'fps_arena') {
    entities.push(
      makePart({ name: 'Arena_Floor', meshType: 'Plane', position: [0, 0, 0], scale: [36, 1, 36], color: [0.3, 0.32, 0.35, 1], roughness: 0.78, addStaticBox: true }),
      makePart({ name: 'Center_Block', meshType: 'Cube', position: [0, 1.1, 0], scale: [4.2, 2.2, 4.2], color: [0.58, 0.62, 0.66, 1], roughness: 0.55, metallic: 0.25, addStaticBox: true }),
      makePart({ name: 'Cover_North', meshType: 'Cube', position: [0, 0.85, -8], scale: [6.0, 1.7, 1.0], color: [0.76, 0.42, 0.2, 1], roughness: 0.6, addStaticBox: true }),
      makePart({ name: 'Cover_South', meshType: 'Cube', position: [0, 0.85, 8], scale: [6.0, 1.7, 1.0], color: [0.22, 0.52, 0.76, 1], roughness: 0.6, addStaticBox: true }),
      makePart({ name: 'Wall_West', meshType: 'Cube', position: [-18, 2.4, 0], scale: [1.0, 4.8, 36], color: [0.38, 0.41, 0.46, 1], roughness: 0.82, addStaticBox: true }),
      makePart({ name: 'Wall_East', meshType: 'Cube', position: [18, 2.4, 0], scale: [1.0, 4.8, 36], color: [0.38, 0.41, 0.46, 1], roughness: 0.82, addStaticBox: true }),
      ...spawnProceduralPropKit('scifi_crates', [-8.5, 0, -4]),
      ...spawnProceduralPropKit('scifi_crates', [8.5, 0, 4]),
    );
  } else if (templateId === 'arcade_racing') {
    entities.push(
      makePart({ name: 'Ocean_Water', meshType: 'WaterPlane', position: [0, -0.6, 0], scale: [90, 1, 90], color: [0.06, 0.38, 0.52, 0.92], roughness: 0.1 }),
      makePart({ name: 'Highway_Deck', meshType: 'Cube', position: [0, -0.1, 0], scale: [14, 0.4, 48], color: [0.18, 0.19, 0.22, 1], roughness: 0.76, addStaticBox: true }),
      makePart({ name: 'Curb_Left', meshType: 'Cube', position: [-6.8, 0.18, 0], scale: [0.6, 0.28, 48], color: [0.85, 0.25, 0.2, 1], roughness: 0.6 }),
      makePart({ name: 'Curb_Right', meshType: 'Cube', position: [6.8, 0.18, 0], scale: [0.6, 0.28, 48], color: [0.92, 0.92, 0.94, 1], roughness: 0.6 }),
      ...spawnProceduralPropKit('offroad_buggy', [0, 0.1, 6]),
      ...spawnProceduralPropKit('street_lamp', [-6.2, 0.1, -6]),
      ...spawnProceduralPropKit('street_lamp', [6.2, 0.1, 6]),
      ...spawnProceduralPropKit('stone_arch', [0, 0.1, -14]),
    );
  } else if (templateId === 'platformer_3d') {
    entities.push(
      makePart({ name: 'Start_Island', meshType: 'Cube', position: [0, 0, 6], scale: [8, 1.5, 8], color: [0.3, 0.62, 0.36, 1], roughness: 0.85, addStaticBox: true }),
      makePart({ name: 'Step_1', meshType: 'Cube', position: [0, 1.4, -1.5], scale: [4.2, 0.8, 3.6], color: [0.34, 0.68, 0.4, 1], roughness: 0.82, addStaticBox: true }),
      makePart({ name: 'Step_2', meshType: 'Cube', position: [4.2, 2.8, -6.5], scale: [4.2, 0.8, 3.6], color: [0.38, 0.72, 0.42, 1], roughness: 0.82, addStaticBox: true }),
      makePart({ name: 'Goal_Island', meshType: 'Cube', position: [0, 4.2, -13], scale: [8, 1.5, 8], color: [0.85, 0.74, 0.35, 1], roughness: 0.45, metallic: 0.25, addStaticBox: true }),
      makePart({ name: 'Checkpoint_Orb', meshType: 'Sphere', position: [0, 6.2, -13], scale: [1.1, 1.1, 1.1], color: [1.0, 0.85, 0.25, 1], emissiveColor: [1.0, 0.76, 0.15], emissiveStrength: 2.4, roughness: 0.12 }),
      ...spawnProceduralPropKit('pine_tree', [-2.4, 0.75, 4.4]),
      ...spawnProceduralPropKit('wooden_bridge', [2.1, 2.1, -4.0]),
    );
  } else if (templateId === 'action_rpg_village') {
    entities.push(
      makePart({ name: 'Village_Ground', meshType: 'Plane', position: [0, 0, 0], scale: [46, 1, 46], color: [0.24, 0.34, 0.2, 1], roughness: 0.92, addStaticBox: true }),
      ...spawnProceduralPropKit('campfire_pit', [0, 0, 0]),
      ...spawnProceduralPropKit('watchtower', [-9, 0, -6]),
      ...spawnProceduralPropKit('stone_arch', [0, 0, -11]),
      ...spawnProceduralPropKit('pine_tree', [7.5, 0, -4]),
      ...spawnProceduralPropKit('pine_tree', [10.5, 0, 2]),
      ...spawnProceduralPropKit('pine_tree', [-6.5, 0, 6]),
      ...spawnProceduralPropKit('park_bench', [3.2, 0, 1.5]),
    );
  } else if (templateId === 'horror_corridor') {
    entities.push(
      makePart({ name: 'Corridor_Floor', meshType: 'Cube', position: [0, -0.25, 0], scale: [6.4, 0.5, 36], color: [0.16, 0.17, 0.18, 1], roughness: 0.72, addStaticBox: true }),
      makePart({ name: 'Corridor_Ceiling', meshType: 'Cube', position: [0, 4.6, 0], scale: [6.4, 0.4, 36], color: [0.13, 0.14, 0.16, 1], roughness: 0.9 }),
      makePart({ name: 'Wall_Left', meshType: 'Cube', position: [-3.2, 2.2, 0], scale: [0.4, 4.8, 36], color: [0.22, 0.23, 0.24, 1], roughness: 0.88, addStaticBox: true }),
      makePart({ name: 'Wall_Right', meshType: 'Cube', position: [3.2, 2.2, 0], scale: [0.4, 4.8, 36], color: [0.22, 0.23, 0.24, 1], roughness: 0.88, addStaticBox: true }),
      makePart({ name: 'End_Door', meshType: 'Cube', position: [0, 1.8, -17.6], scale: [2.2, 3.6, 0.3], color: [0.28, 0.14, 0.12, 1], roughness: 0.65, metallic: 0.35 }),
      makePart({ name: 'Sodium_Light_1', meshType: 'Sphere', position: [0, 4.1, 6], scale: [0.35, 0.18, 0.35], color: [1.0, 0.72, 0.35, 1], emissiveColor: [1.0, 0.65, 0.22], emissiveStrength: 2.6, addPointLight: { color: [1.0, 0.68, 0.28], intensity: 6.0, range: 11 } }),
      makePart({ name: 'Sodium_Light_2', meshType: 'Sphere', position: [0, 4.1, -6], scale: [0.35, 0.18, 0.35], color: [0.7, 0.86, 1.0, 1], emissiveColor: [0.55, 0.78, 1.0], emissiveStrength: 2.2, addPointLight: { color: [0.55, 0.78, 1.0], intensity: 4.5, range: 10 } }),
    );
  } else {
    // isometric_tactics
    entities.push(
      makePart({ name: 'Diorama_Base', meshType: 'Cube', position: [0, -0.6, 0], scale: [22, 1.2, 22], color: [0.26, 0.3, 0.34, 1], roughness: 0.85, addStaticBox: true }),
      makePart({ name: 'High_Ground_Tile', meshType: 'Cube', position: [-5, 0.6, -5], scale: [8, 1.2, 8], color: [0.38, 0.44, 0.36, 1], roughness: 0.82, addStaticBox: true }),
      makePart({ name: 'Water_Moat', meshType: 'WaterPlane', position: [4, 0.05, 4], scale: [9, 1, 9], color: [0.08, 0.48, 0.6, 0.88], roughness: 0.12 }),
      ...spawnProceduralPropKit('stone_arch', [-2, 1.2, -5]),
      ...spawnProceduralPropKit('wind_turbine', [7, 0, -7]),
      ...spawnProceduralPropKit('wooden_bridge', [4, 0, 4]),
      ...spawnProceduralPropKit('scifi_crates', [-6, 0, 5]),
    );
  }

  return {
    entities,
    envPatch: {
      timeOfDayHours: spec.timeOfDayHours,
      fogDensity: spec.fogDensity,
      fogEnabled: true,
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Game Feel Lab (#43) — Curves, Presets & Jump Arc Math
// ---------------------------------------------------------------------------

export type GameFeelPresetId =
  | 'snappy_platformer'
  | 'tactical_fps'
  | 'heavy_soulslike'
  | 'arcade_float'
  | 'racing_punch';

export interface GameFeelConfig {
  presetId: GameFeelPresetId | 'custom';
  coyoteTimeSec: number;
  jumpBufferSec: number;
  hitStopMs: number;
  cameraRecoilPitchDeg: number;
  cameraShakeTrauma: number;
  fovKickDeg: number;
  airControl: number;
  gravityScale: number;
  jumpVelocity: number;
}

export const GAME_FEEL_PRESETS: Record<GameFeelPresetId, { label: string; config: GameFeelConfig }> = {
  snappy_platformer: {
    label: 'Snappy Platformer',
    config: { presetId: 'snappy_platformer', coyoteTimeSec: 0.13, jumpBufferSec: 0.15, hitStopMs: 45, cameraRecoilPitchDeg: 0.4, cameraShakeTrauma: 0.25, fovKickDeg: 4, airControl: 0.92, gravityScale: 1.45, jumpVelocity: 11.5 },
  },
  tactical_fps: {
    label: 'Tactical FPS',
    config: { presetId: 'tactical_fps', coyoteTimeSec: 0.06, jumpBufferSec: 0.08, hitStopMs: 28, cameraRecoilPitchDeg: 2.8, cameraShakeTrauma: 0.42, fovKickDeg: 9, airControl: 0.45, gravityScale: 1.1, jumpVelocity: 7.4 },
  },
  heavy_soulslike: {
    label: 'Heavy Action RPG',
    config: { presetId: 'heavy_soulslike', coyoteTimeSec: 0.08, jumpBufferSec: 0.18, hitStopMs: 95, cameraRecoilPitchDeg: 1.4, cameraShakeTrauma: 0.65, fovKickDeg: 6, airControl: 0.28, gravityScale: 1.65, jumpVelocity: 8.0 },
  },
  arcade_float: {
    label: 'Arcade Float',
    config: { presetId: 'arcade_float', coyoteTimeSec: 0.18, jumpBufferSec: 0.2, hitStopMs: 60, cameraRecoilPitchDeg: 0.8, cameraShakeTrauma: 0.35, fovKickDeg: 7, airControl: 0.85, gravityScale: 0.78, jumpVelocity: 10.2 },
  },
  racing_punch: {
    label: 'Racing Punch',
    config: { presetId: 'racing_punch', coyoteTimeSec: 0.0, jumpBufferSec: 0.0, hitStopMs: 35, cameraRecoilPitchDeg: 0.6, cameraShakeTrauma: 0.55, fovKickDeg: 16, airControl: 0.15, gravityScale: 1.8, jumpVelocity: 0 },
  },
};

export function sampleJumpArc(config: GameFeelConfig, durationSec = 1.6, steps = 28): Array<{ t: number; y: number }> {
  const g = 9.81 * Math.max(0.2, config.gravityScale);
  const v0 = Math.max(0, config.jumpVelocity);
  const pts: Array<{ t: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * durationSec;
    const y = Math.max(0, v0 * t - 0.5 * g * t * t);
    pts.push({ t, y });
  }
  return pts;
}

// ---------------------------------------------------------------------------
// 6. Multi-Track Cutscene Sequencer (#41)
// ---------------------------------------------------------------------------

export type CutsceneTrackKind = 'camera' | 'audio' | 'subtitle' | 'event';

export interface CutsceneKeyframe {
  id: string;
  track: CutsceneTrackKind;
  timeSec: number;
  label: string;
  easing: 'linear' | 'smooth' | 'step';
  position?: Vec3;
  target?: Vec3;
  fov?: number;
  text?: string;
}

export interface EvaluatedCutsceneState {
  cameraPos: Vec3;
  cameraTarget: Vec3;
  fov: number;
  activeSubtitle: string;
  activeAudio: string;
  activeEvents: string[];
}

function easeT(t: number, mode: 'linear' | 'smooth' | 'step'): number {
  if (mode === 'step') return t >= 1 ? 1 : 0;
  if (mode === 'smooth') return t * t * (3 - 2 * t);
  return t;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function evaluateCutsceneAtTime(keyframes: CutsceneKeyframe[], timeSec: number): EvaluatedCutsceneState {
  const cams = keyframes.filter((k) => k.track === 'camera').sort((a, b) => a.timeSec - b.timeSec);
  let cameraPos: Vec3 = [0, 4, 12];
  let cameraTarget: Vec3 = [0, 1, 0];
  let fov = 58;

  if (cams.length === 1) {
    cameraPos = cams[0].position ?? cameraPos;
    cameraTarget = cams[0].target ?? cameraTarget;
    fov = cams[0].fov ?? fov;
  } else if (cams.length >= 2) {
    const first = cams[0];
    const last = cams[cams.length - 1];
    if (timeSec <= first.timeSec) {
      cameraPos = first.position ?? cameraPos;
      cameraTarget = first.target ?? cameraTarget;
      fov = first.fov ?? fov;
    } else if (timeSec >= last.timeSec) {
      cameraPos = last.position ?? cameraPos;
      cameraTarget = last.target ?? cameraTarget;
      fov = last.fov ?? fov;
    } else {
      for (let i = 0; i < cams.length - 1; i++) {
        const a = cams[i];
        const b = cams[i + 1];
        if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
          const span = Math.max(0.0001, b.timeSec - a.timeSec);
          const u = easeT((timeSec - a.timeSec) / span, a.easing);
          cameraPos = lerpVec3(a.position ?? cameraPos, b.position ?? cameraPos, u);
          cameraTarget = lerpVec3(a.target ?? cameraTarget, b.target ?? cameraTarget, u);
          fov = (a.fov ?? fov) + ((b.fov ?? fov) - (a.fov ?? fov)) * u;
          break;
        }
      }
    }
  }

  const activeSub = keyframes
    .filter((k) => k.track === 'subtitle' && k.timeSec <= timeSec && timeSec - k.timeSec < 3.5)
    .sort((a, b) => b.timeSec - a.timeSec)[0];

  const activeAud = keyframes
    .filter((k) => k.track === 'audio' && k.timeSec <= timeSec && timeSec - k.timeSec < 4.0)
    .sort((a, b) => b.timeSec - a.timeSec)[0];

  const activeEvents = keyframes
    .filter((k) => k.track === 'event' && Math.abs(k.timeSec - timeSec) < 0.12)
    .map((k) => k.label);

  return {
    cameraPos,
    cameraTarget,
    fov,
    activeSubtitle: activeSub?.text ?? activeSub?.label ?? '',
    activeAudio: activeAud?.label ?? '',
    activeEvents,
  };
}

// ---------------------------------------------------------------------------
// 7. Visual Quest & Objective Graph (#42)
// ---------------------------------------------------------------------------

export type QuestObjectiveKind = 'Kill' | 'Collect' | 'Reach' | 'Talk' | 'Custom';

export interface QuestNode {
  id: string;
  title: string;
  kind: QuestObjectiveKind;
  target: string;
  requiredCount: number;
  currentCount: number;
  rewardXp: number;
  nextIds: string[];
  status: 'Locked' | 'Active' | 'Completed';
}

export interface QuestValidationResult {
  valid: boolean;
  orphanNodeIds: string[];
  cycleNodeIds: string[];
}

export function validateQuestGraph(nodes: QuestNode[]): QuestValidationResult {
  const map = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Set<string>();
  for (const n of nodes) {
    for (const nextId of n.nextIds) {
      if (map.has(nextId)) incoming.add(nextId);
    }
  }
  const roots = nodes.filter((n) => !incoming.has(n.id));
  const orphanNodeIds = nodes.length > 1 ? roots.slice(1).map((r) => r.id) : [];

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cycleSet = new Set<string>();

  const dfs = (id: string) => {
    if (visiting.has(id)) {
      cycleSet.add(id);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    const node = map.get(id);
    if (node) {
      for (const nx of node.nextIds) {
        if (map.has(nx)) dfs(nx);
      }
    }
    visiting.delete(id);
    visited.add(id);
  };

  for (const n of nodes) dfs(n.id);

  return {
    valid: orphanNodeIds.length === 0 && cycleSet.size === 0,
    orphanNodeIds,
    cycleNodeIds: Array.from(cycleSet),
  };
}

export function advanceQuestObjective(nodes: QuestNode[], nodeId: string, delta = 1): QuestNode[] {
  const next = nodes.map((n) => ({ ...n, nextIds: [...n.nextIds] }));
  const target = next.find((n) => n.id === nodeId);
  if (!target || target.status !== 'Active') return next;
  target.currentCount = Math.min(target.requiredCount, Math.max(0, target.currentCount + delta));
  if (target.currentCount >= target.requiredCount) {
    target.status = 'Completed';
    for (const nextId of target.nextIds) {
      const child = next.find((c) => c.id === nextId);
      if (child && child.status === 'Locked') {
        child.status = 'Active';
      }
    }
  }
  return next;
}

// ---------------------------------------------------------------------------
// 8. Buoyancy (#31) & Force Field Physics Solver (#35)
// ---------------------------------------------------------------------------

export type ForceFieldKind = 'Wind' | 'Explosion' | 'Vortex' | 'Magnet' | 'BlackHole';

export interface ForceFieldParams {
  kind: ForceFieldKind;
  origin: Vec3;
  direction?: Vec3;
  radius: number;
  strength: number;
}

export function sampleForceFieldAtPoint(field: ForceFieldParams, point: Vec3): Vec3 {
  const dx = point[0] - field.origin[0];
  const dy = point[1] - field.origin[1];
  const dz = point[2] - field.origin[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist > field.radius || field.radius <= 0) return [0, 0, 0];

  const falloff = 1 - dist / field.radius;
  const safeDist = Math.max(0.05, dist);
  const nx = dx / safeDist;
  const ny = dy / safeDist;
  const nz = dz / safeDist;

  switch (field.kind) {
    case 'Wind': {
      const d = field.direction ?? [1, 0, 0];
      const dl = Math.hypot(d[0], d[1], d[2]) || 1;
      return [(d[0] / dl) * field.strength * falloff, (d[1] / dl) * field.strength * falloff, (d[2] / dl) * field.strength * falloff];
    }
    case 'Explosion':
      return [nx * field.strength * falloff * falloff, Math.max(0.25, ny) * field.strength * falloff * falloff, nz * field.strength * falloff * falloff];
    case 'Magnet':
      return [-nx * field.strength * falloff, -ny * field.strength * falloff, -nz * field.strength * falloff];
    case 'BlackHole': {
      const pull = field.strength / Math.max(0.35, dist * dist);
      return [-nx * pull, -ny * pull, -nz * pull];
    }
    case 'Vortex':
    default: {
      // Tangential swirl around Y axis + gentle inward pull
      return [(-nz - nx * 0.2) * field.strength * falloff, 0.15 * field.strength * falloff, (nx - nz * 0.2) * field.strength * falloff];
    }
  }
}

export function sampleBuoyancyLift(params: {
  waterLevelY: number;
  bodyY: number;
  bodyRadius: number;
  velocityY: number;
  waveHeight: number;
  timeSec: number;
  bodyX?: number;
  bodyZ?: number;
  fluidDensity?: number;
}): { waveY: number; submergedRatio: number; netForceY: number } {
  const x = params.bodyX ?? 0;
  const z = params.bodyZ ?? 0;
  const waveY =
    params.waterLevelY +
    Math.sin(x * 0.35 + params.timeSec * 1.4) * params.waveHeight * 0.6 +
    Math.cos(z * 0.42 + params.timeSec * 1.1) * params.waveHeight * 0.4;
  const r = Math.max(0.1, params.bodyRadius);
  const depth = waveY - (params.bodyY - r);
  const submergedRatio = Math.max(0, Math.min(1, depth / (2 * r)));
  const density = params.fluidDensity ?? 1.25;
  const buoyancyUp = submergedRatio * density * 9.81 * 1.6;
  const drag = submergedRatio * -params.velocityY * 3.2;
  return { waveY, submergedRatio, netForceY: buoyancyUp + drag };
}

// ---------------------------------------------------------------------------
// 9. Spatial Review Pins (#54), Smart Align (#95) & Keymaps (#93)
// ---------------------------------------------------------------------------

export interface SpatialReviewPin {
  id: string;
  position: Vec3;
  author: string;
  category: 'Lighting' | 'Collision' | 'Art' | 'Gameplay' | 'Audio';
  note: string;
  status: 'Open' | 'Resolved';
  createdAt: string;
}

export function computeSurfaceNormalEulerDeg(normal: Vec3): Vec3 {
  const len = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nx = normal[0] / len;
  const ny = Math.max(-1, Math.min(1, normal[1] / len));
  const nz = normal[2] / len;
  const pitch = Math.atan2(nz, ny) * (180 / Math.PI);
  const roll = -Math.asin(Math.max(-1, Math.min(1, nx))) * (180 / Math.PI);
  return [Number(pitch.toFixed(2)), 0, Number(roll.toFixed(2))];
}

export type KeymapProfileId = 'ORVEX' | 'Unity' | 'Unreal' | 'Blender' | 'Godot';

export const KEYMAP_PROFILES: Record<
  KeymapProfileId,
  { label: string; orbit: string; pan: string; move: string; rotate: string; scale: string; focus: string; play: string }
> = {
  ORVEX: { label: 'ORVEX Default', orbit: 'Alt + LMB', pan: 'MMB', move: 'W', rotate: 'E', scale: 'R', focus: 'F', play: 'Ctrl+P' },
  Unity: { label: 'Unity', orbit: 'Alt + LMB', pan: 'MMB / Q', move: 'W', rotate: 'E', scale: 'R', focus: 'F', play: 'Ctrl+P' },
  Unreal: { label: 'Unreal Engine', orbit: 'RMB + Drag', pan: 'MMB', move: 'W', rotate: 'E', scale: 'R', focus: 'F', play: 'Alt+P' },
  Blender: { label: 'Blender', orbit: 'MMB', pan: 'Shift + MMB', move: 'G', rotate: 'R', scale: 'S', focus: 'Numpad .', play: 'Space' },
  Godot: { label: 'Godot', orbit: 'MMB', pan: 'Shift + MMB', move: 'W', rotate: 'E', scale: 'R', focus: 'F', play: 'F5' },
};

// ---------------------------------------------------------------------------
// 10. Auto Hardware Quality Tiering (#83)
// ---------------------------------------------------------------------------

export interface DetectedQualityTier {
  tier: 'SoftwareSafe' | 'Balanced' | 'High' | 'Ultra';
  gpuRenderer: string;
  isSoftwareGl: boolean;
  recommendedPixelRatio: number;
  recommendedShadows: boolean;
  grassInstanceCount: number;
  postProcessing: boolean;
}

export function detectHardwareQualityTier(gpuRendererOverride?: string): DetectedQualityTier {
  let gpu = gpuRendererOverride ?? 'Unknown GPU';
  if (!gpuRendererOverride && typeof document !== 'undefined') {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        gpu = String(gl.getParameter(param) || 'WebGL2');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } else {
        gpu = 'Software Fallback (no WebGL2)';
      }
    } catch {
      gpu = 'WebGL2 Restricted';
    }
  }
  const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  if (isSoftwareGl) {
    return { tier: 'SoftwareSafe', gpuRenderer: gpu, isSoftwareGl: true, recommendedPixelRatio: 1, recommendedShadows: false, grassInstanceCount: 400, postProcessing: false };
  }
  if (/RTX|Radeon RX 7|Radeon RX 6|Apple M[234] (Pro|Max|Ultra)/i.test(gpu)) {
    return { tier: 'Ultra', gpuRenderer: gpu, isSoftwareGl: false, recommendedPixelRatio: 2, recommendedShadows: true, grassInstanceCount: 4000, postProcessing: true };
  }
  if (/GTX|Apple M[1234]|Arc|Iris Xe|Radeon/i.test(gpu)) {
    return { tier: 'High', gpuRenderer: gpu, isSoftwareGl: false, recommendedPixelRatio: 1.5, recommendedShadows: true, grassInstanceCount: 2000, postProcessing: true };
  }
  return { tier: 'Balanced', gpuRenderer: gpu, isSoftwareGl: false, recommendedPixelRatio: 1.25, recommendedShadows: true, grassInstanceCount: 1000, postProcessing: false };
}

export function mergeTemplateIntoScene(
  prev: SceneDocument,
  templateId: StarterTemplateId,
  mode: 'replace' | 'append',
): SceneDocument {
  const { entities, envPatch } = buildStarterTemplateEntities(templateId);
  return {
    ...prev,
    sceneName:
      mode === 'replace'
        ? STARTER_GAME_TEMPLATES.find((t) => t.id === templateId)?.name ?? prev.sceneName
        : prev.sceneName,
    entities: mode === 'replace' ? entities : [...prev.entities, ...entities],
    environment: prev.environment
      ? {
          ...prev.environment,
          ...envPatch,
        }
      : undefined,
  };
}
