/**
 * The renderer's public API. Everything outside `src/render` talks to the
 * renderer through this file; it does not depend on the rules core.
 *
 * Hexes are named by their index in the per-hex arrays of `MapData`
 * (`row * width + col`), polities by their index in `MapData.polities`.
 */

import {
  Mesh,
  MeshStandardNodeMaterial,
  PCFShadowMap,
  PlaneGeometry,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import { hexToWorld, indexToOffset, worldToHex } from '../shared/hex.ts';
import { getLanguage } from '../shared/i18n.ts';
import type { Language } from '../shared/i18n.ts';
import { Feature, NO_ZONE, isWaterTerrain } from '../shared/mapData.ts';
import type { MapData } from '../shared/mapData.ts';
import type { RenderBackend } from '../shared/types.ts';
import type { RenderTarget } from 'three/webgpu';
import { color } from 'three/tsl';
import { createAnimator } from './animator.ts';
import {
  CAMERA_FOV,
  DEFAULT_ZOOM,
  cameraLimits,
  cameraPose,
  distanceAtZoom,
  politicalShare,
  screenRay,
  zoomFraction,
} from './cameraRig.ts';
import type { CameraPose, CameraState } from './cameraRig.ts';
import { createCities } from './cities.ts';
import { createClouds } from './clouds.ts';
import type { Part } from './cityGen.ts';
import { latitudeTerms } from './climate.ts';
import { createCameraController } from './controls.ts';
import { createKeyedCache } from './keyed.ts';
import type { GroundArea } from './keyed.ts';
import { createEffects } from './effects.ts';
import { createSurfaceInSteps, mapWorldRect, surfaceHeightAt, unitsPerMetre } from './heightField.ts';
import { createGpuTimer } from './gpuTimer.ts';
import { LINE_FLOAT, createGroundLines } from './groundLines.ts';
import { createHexRaster } from './hexRaster.ts';
import { POLITICAL_NAMES_FROM, createLabels } from './labels.ts';
import { streamedGroundDue } from './lightMath.ts';
import { createLighting } from './lighting.ts';
import { createMapTextures } from './mapTextures.ts';
import { createOverlays } from './overlays.ts';
import { createPartBatch } from './partBatch.ts';
import { pickHexOnRay, pickMarkerOnRay } from './picking.ts';
import { pieceFit, steppedScale } from './pieceLayout.ts';
import { createPieces } from './pieces.ts';
import { placePoliticalNames } from './politicalNames.ts';
import { improvementParts } from './props.ts';
import { liveCounts } from './release.ts';
import { resolveEffects } from './postEffects.ts';
import type { PostEffect } from './postEffects.ts';
import { createPostFx } from './postfx.ts';
import { QUALITY_SETTINGS, createScaleController, renderPixelRatio } from './renderScale.ts';
import type { Quality } from './renderScale.ts';
import type { FrameStats, Renderer, RendererOptions, SceneBuilds } from './scene.ts';
import { createMapUniforms } from './shaderLib.ts';
import { createTerrain } from './terrain.ts';
import { createTerrainMaterial } from './terrainMaterial.ts';
import { createVegetation } from './vegetation.ts';
import { createWater } from './water.ts';

export type { CameraState } from './cameraRig.ts';
export * from './scene.ts';

/** The table the map stands on. */
const TABLE_COLOR = 0x2b2622;

/** The camera stays this far above the ground under it, in hex sizes. */
const CAMERA_CLEARANCE = 0.5;

/** How high the clouds float over the ground, in hex sizes. */
const CLOUD_HEIGHT = 5;

/** Weight of the newest frame in the running averages of the statistics. */
const STATS_BLEND = 0.1;

/** The frame time the adaptive render scale holds: 60 frames per second. */
const TARGET_FRAME_MS = 1000 / 60;
/** Territory borders are at least this wide on screen, in CSS pixels. */
const MIN_BORDER_PIXELS = 1.7;
/** Width of a border on the ground as a fraction of the hex size, as built in `overlays.ts`. */
const BORDER_WIDTH = 0.085;
/** City houses smaller than this on screen are not drawn, in CSS pixels. */
const MIN_HOUSE_PIXELS = 0.8;

const NO_IMPROVEMENTS: ReadonlyMap<number, number> = new Map();

/** A string that changes when the entries of a map do. */
function keyOfMap(map: ReadonlyMap<number, number>): string {
  if (map.size === 0) return '';
  let key = '';
  for (const [hex, value] of map) key += `${hex}:${value},`;
  return key;
}

/**
 * Lets the page take its turn before the work goes on: the loading
 * indicator is redrawn and input is heard. A message, not a timer: a timer
 * is slowed down in a tab that is not in front.
 */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * Starts drawing `mapData` on `canvas`. Resolves once the renderer has
 * picked its backend: WebGPU where the browser has it, WebGL 2 otherwise.
 */
export async function createRenderer(
  canvas: HTMLCanvasElement,
  mapData: MapData,
  options: RendererOptions = {},
): Promise<Renderer> {
  // edges are smoothed by the finish (`postfx.ts`), not by multisampling
  // the GPU's own timing of the passes, where the browser has it, tells the adaptive scale how much room is left
  const renderer = new WebGPURenderer({ canvas, antialias: false, trackTimestamp: true });
  await renderer.init();
  const backend: RenderBackend =
    (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
      ? 'webgpu'
      : 'webgl';
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMappingExposure = 1;
  // a frame is several passes: the counters are reset once per frame by hand
  renderer.info.autoReset = false;

  const layout = mapData.projection.hexLayout;
  // the scene is built in stages with a pause after each: one stage is one task of the page, not all of them together
  const surface = await createSurfaceInSteps(mapData, options.heightmap, breathe);
  const rect = mapWorldRect(mapData);
  const span = Math.max(rect.maxX - rect.minX, rect.maxZ - rect.minZ);
  const limits = cameraLimits(rect, layout.size);

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.1, 100);
  const lighting = createLighting(scene, renderer, span, surface.field.maxY - surface.field.minY);
  await breathe();

  const textures = createMapTextures(mapData, createHexRaster(mapData));
  await breathe();
  const uniforms = createMapUniforms(rect, layout, unitsPerMetre(mapData), textures, latitudeTerms(mapData.projection));
  const terrainMaterial = createTerrainMaterial(uniforms);
  // the table the map stands on, a little below its lowest point
  const tableY = surface.field.minY - 0.35 * layout.size;
  const terrain = createTerrain(surface.field, terrainMaterial, tableY);
  const water = createWater(surface, uniforms, lighting.environment);
  const overlays = createOverlays(surface, uniforms);
  await breathe();
  const tableGeometry = new PlaneGeometry(span * 40, span * 40).rotateX(-Math.PI / 2);
  const tableMaterial = new MeshStandardNodeMaterial({ roughness: 0.9 });
  // The colour is a node on purpose. Three.js refreshes the uniforms of an object in every frame only if
  // its material has a node of its own; for a plain material it does so when the material, the object or
  // the lights change, and the haze of the scene (`scene.fogNode`, whose range follows the camera) is none
  // of them. The table then kept the haze of the view it was first drawn in: the whole of it from the
  // warm-up, which draws from close by, so that it stood pale, and another amount after every change of
  // the quality tier, which draws it anew.
  tableMaterial.colorNode = color(TABLE_COLOR);
  const table = new Mesh(tableGeometry, tableMaterial);
  table.position.set((rect.minX + rect.maxX) / 2, tableY, (rect.minZ + rect.maxZ) / 2);
  table.receiveShadow = true;
  const clouds = createClouds(uniforms, rect, surface.field.maxY + CLOUD_HEIGHT * layout.size);
  const groundLines = createGroundLines(surface, uniforms);
  const vegetation = createVegetation(surface, uniforms);
  const pieces = createPieces(surface, lighting.environment);
  const cities = createCities(surface, uniforms);
  const props = createPartBatch(uniforms, layout.size, 'props');
  const labels = createLabels();
  const effects = createEffects();
  scene.add(terrain.object, water.object, groundLines.object, overlays.object, table, vegetation.object, pieces.shadows, pieces.object, cities.object, props.object, effects.object, clouds.object);
  // with the finish, labels are drawn on their own and laid over the picture
  const labelScene = new Scene();
  renderer.setClearColor(0x000000, 0);
  const postfx = createPostFx(renderer, scene, labelScene, camera);

  const hexCount = mapData.width * mapData.height;
  const map2hex = (row: number, col: number): number => row * mapData.width + col;

  /** The buildings of an improvement, where they stand on the board. */
  const propModels = createKeyedCache<readonly [hex: number, kind: number], Part[]>(
    ([hex]) => hex,
    ([, kind]) => String(kind),
    ([hex, kind]) => {
      const centre = hexToWorld(indexToOffset(hex, mapData.width), layout);
      return improvementParts(kind, hex).map((part) => {
        const x = centre.x + part.x * layout.size;
        const z = centre.z + part.z * layout.size;
        return {
          ...part,
          x,
          y: surfaceHeightAt(surface, x, z) + part.y * layout.size,
          z,
          w: part.w * layout.size,
          h: part.h * layout.size,
          d: part.d * layout.size,
        };
      });
    },
  );
  /**
   * Draws what stands on hexes besides cities: the buildings of improvements.
   * Only the hexes whose improvement changed are built again.
   *
   * @returns the ground on which buildings went or came.
   */
  const showProps = (improvements: ReadonlyMap<number, number>): readonly GroundArea[] => {
    const { built, removed } = propModels.update([...improvements].filter(([hex]) => validHex(hex)));
    if (built.length === 0 && removed.length === 0) return [];
    const changes: [number, readonly Part[] | null][] = removed.map((hex) => [hex, null]);
    for (const hex of built) changes.push([hex, propModels.get(hex) ?? null]);
    return props.update(changes).areas;
  };
  const validHex = (hex: number): boolean => Number.isInteger(hex) && hex >= 0 && hex < hexCount;

  // the owner of every hex as drawn: the map's, the scene's overrides, and what animations changed
  let owners = mapData.owner.slice();
  let language: Language = options.language ?? getLanguage();
  /** The polity of the player (`RenderScene.player`), or -1: its name is placed first. */
  let namedFirst = -1;
  const showNames = (): void => {
    labels.setNames(
      placePoliticalNames(mapData.width, mapData.height, owners, layout).flatMap((placement) => {
        const polity = mapData.polities[placement.polity];
        if (polity === undefined) return [];
        return [
          {
            name: language === 'zh' ? polity.nameZh : polity.nameEn,
            placement,
            // a region nobody rules is named, but quietly
            muted: polity.kind === 'wastelandRegion',
          },
        ];
      }),
      namedFirst,
    );
  };
  showNames();

  let quality: Quality = options.quality ?? 'auto';
  let effectOverrides: Readonly<Partial<Record<PostEffect, boolean>>> = {};
  const applyEffects = (): void => {
    postfx.setState(resolveEffects(quality, backend, effectOverrides));
    (postfx.active ? labelScene : scene).add(labels.object);
    lighting.setToneMapped(postfx.state.toneMapping);
  };
  applyEffects();
  let settings = QUALITY_SETTINGS[quality];
  const scaleController = createScaleController({ targetMs: TARGET_FRAME_MS });
  let renderScale = settings.scale ?? 1;
  let pixelRatio = 1;
  /** Pixels of the picture at render scale 1. */
  let fullPixels = 0;
  terrain.setEdgeFraction(settings.edgeFraction);

  const groundY = (x: number, z: number): number => surfaceHeightAt(surface, x, z);
  const controller = createCameraController(
    canvas,
    limits,
    {
      x: (rect.minX + rect.maxX) / 2,
      z: (rect.minZ + rect.maxZ) / 2,
      // whole provinces in view, and the ground still as terrain
      distance: distanceAtZoom(DEFAULT_ZOOM, limits),
      yaw: 0,
    },
    groundY,
  );

  const resize = (): void => {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    // the render scale lives here, so that a change of size does not undo it
    pixelRatio = renderPixelRatio(window.devicePixelRatio, settings, renderScale);
    const fullRatio = renderPixelRatio(window.devicePixelRatio, settings, 1);
    fullPixels = width * height * fullRatio * fullRatio;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  // the canvas can change size without the window doing so
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  window.addEventListener('resize', resize);

  /**
   * The pose for a camera state: the same numbers drive the camera and
   * picking. A camera that would end up inside a mountain is lifted over it.
   */
  const poseOf = (state: CameraState): CameraPose => {
    const pose = cameraPose(state, limits, groundY(state.x, state.z));
    const [x, y, z] = pose.position;
    const floor = groundY(x, z) + CAMERA_CLEARANCE * layout.size;
    return y >= floor ? pose : { ...pose, position: [x, floor, z] };
  };

  const target = new Vector3();
  const probe = new Vector3();
  const viewHeight = 2 * Math.tan((CAMERA_FOV * Math.PI) / 360);
  /** Something on the ground that casts a shadow changed: the ground's shadow maps are drawn again. */
  let shadowDirty = true;
  /** Where houses went or came since the last frame: the ground maps of the cascades that cover them are drawn again. */
  let shadowAreas: GroundArea[] = [];
  /** The state of the pieces their shadow maps were last drawn for. */
  let piecesDrawn = -1;
  /** Drawn time in seconds: what the drifting light and the clouds follow. */
  let seconds = 0;
  let political = 0;
  let shownLabels = 0;
  let terrainBuilds = 0;
  let shownTrees = 0;
  let treeBuilds = 0;
  /** Terrain or trees came in that the ground's shadow maps do not show yet, and for how many frames. */
  let groundStreamed = false;
  let streamFrames = Infinity;
  let cloudLayer = 0;
  let cityView = { markerShare: 0, markerHalf: 0.5 * layout.size };
  const applyCamera = (state: CameraState, firstFrame: boolean): void => {
    const pose = poseOf(state);
    camera.position.set(...pose.position);
    target.set(...pose.target);
    camera.lookAt(target);
    camera.near = state.distance * 0.08;
    camera.far = state.distance * 12 + span * 0.5;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const height = Math.max(1, canvas.clientHeight);
    const zoom = zoomFraction(state.distance, limits);
    // near, the terrain's own colours carry the picture and the tint is faint;
    // from far away the ground turns into the political map
    political = politicalShare(zoom);
    uniforms.tintStrength.value = 0.07 + 0.07 * zoom;
    uniforms.political.value = political;
    // world units per CSS pixel at the point the camera looks at
    const perPixel = (state.distance * viewHeight) / height;
    uniforms.borderExtra.value = Math.min(
      Math.max(MIN_BORDER_PIXELS * perPixel - BORDER_WIDTH * layout.size, 0),
      0.42 * layout.size,
    );
    props.object.visible = (0.12 * layout.size) / perPixel >= MIN_HOUSE_PIXELS;
    // models near, markers far; and no piece ever smaller than a readable size
    cityView = cities.setView(state.distance, height, political);
    // grown pieces float as high as the lines on the ground do at this distance, and a little higher
    pieces.setFit(
      steppedScale(pieceFit(state.distance, height, layout.size, political)),
      LINE_FLOAT * state.distance * 1.2 + uniforms.borderExtra.value * 0.3,
    );
    const update = terrain.update(camera.position, viewHeight, firstFrame ? Infinity : undefined);
    terrainBuilds = update.builds;
    const grown = vegetation.update(camera.position, firstFrame ? 64 : undefined);
    shownTrees = grown.trees;
    treeBuilds = grown.builds;
    // terrain and forests come in a few patches per frame while the view moves:
    // their shadows follow in steps, and at once when the view rests
    const streamed = update.changed || grown.changed;
    if (streamed) groundStreamed = true;
    streamFrames++;
    if (streamedGroundDue(groundStreamed, streamed, streamFrames)) {
      groundStreamed = false;
      streamFrames = 0;
      shadowDirty = true;
    }
    // a piece that moved casts its shadow elsewhere; the ground's shadow stays as it is
    lighting.update(
      target,
      state.distance,
      pose.tilt,
      { ground: shadowDirty, pieces: pieces.version !== piecesDrawn },
      seconds,
      shadowAreas,
    );
    shadowDirty = false;
    if (shadowAreas.length > 0) shadowAreas = [];
    piecesDrawn = pieces.version;
    uniforms.clock.value = seconds;
    // the cloud that shades a point floats between it and the sun
    const sunward = (surface.field.maxY * 0.5 + CLOUD_HEIGHT * layout.size) / lighting.sunDirection.y;
    uniforms.cloudOffset.value.set(lighting.sunDirection.x * sunward, lighting.sunDirection.z * sunward);
    shownLabels = labels.update(camera, Math.max(1, canvas.clientWidth), height, zoom, political, {
      markers: pieces.markers,
      cityMarkerShare: cityView.markerShare,
      cityMarkerHalf: cityView.markerHalf,
      hexSize: layout.size,
      groundY,
    });
    postfx.update(state.distance, zoom, fullPixels);
    cloudLayer = clouds.update(zoom);
  };

  /** Whether the centre of any of the hexes is in the view, with a margin of one hex. */
  const inView = (hexes: readonly number[]): boolean => {
    for (const hex of hexes) {
      if (!validHex(hex)) continue;
      const p = hexToWorld(indexToOffset(hex, mapData.width), layout);
      probe.set(p.x, surfaceHeightAt(surface, p.x, p.z), p.z).applyMatrix4(camera.matrixWorldInverse);
      const depth = -probe.z;
      if (depth <= camera.near) continue;
      const margin = 1 + (layout.size / depth) * 1.5;
      probe.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(probe.x) <= margin && Math.abs(probe.y) <= margin) return true;
    }
    return false;
  };

  const animator = createAnimator(mapData, {
    surface,
    pieces,
    effects,
    overlays,
    inView,
    owners: () => owners,
    paintOwners(final) {
      textures.setOwners(owners);
      if (!final) return;
      overlays.setOwners(owners);
      showNames();
    },
  });
  let animationSpeed = 1;

  /**
   * Draws one of everything the board can show, near and from far away,
   * before the first frame: every material meets the GPU here, behind the
   * loading indicator, and not in the middle of the game when a piece is
   * first selected, a city first comes into view or the first shot is fired.
   * Nothing of it stays on the board.
   */
  const warmUp = (): void => {
    // a hex with trees on it if there is one, so that the forests are drawn too
    let site = map2hex(Math.floor(mapData.height / 2), Math.floor(mapData.width / 2));
    for (let hex = 0; hex < hexCount; hex++) {
      const feature = mapData.feature[hex];
      if ((feature === Feature.Forest || feature === Feature.Jungle) && !isWaterTerrain(mapData.terrain[hex] as number)) {
        site = hex;
        break;
      }
    }
    const { col, row } = indexToOffset(site, mapData.width);
    const beside = map2hex(row, col + 1 < mapData.width ? col + 1 : col - 1);
    const below = map2hex(row + 1 < mapData.height ? row + 1 : row - 1, col);
    const at = hexToWorld({ col, row }, layout);
    const ground = surfaceHeightAt(surface, at.x, at.z);

    const cityUpdate = cities.setCities([{ hex: site, polity: 0, population: 12, name: '·', walls: true, era: 5, buildings: 9 }]);
    labels.setCities(cityUpdate?.labels ?? []);
    showProps(new Map([[beside, 1]]));
    groundLines.setRoads(new Map([[site, 1], [beside, 2]]));
    groundLines.setRoutes([{ path: [site, below], polity: 0, sea: false }]);
    pieces.setCitySites(new Set([site]));
    pieces.setUnits([{ id: 0, hex: below, polity: 0, character: '兵', unique: false, era: 0, hp: 1 }]);
    overlays.setHighlights([{ hex: site, color: 0xffffff }]);
    labels.setMarkers(overlays.setAids({ reachable: [site, beside], path: { hexes: [site, beside], turnEnds: [1] }, attackTarget: beside }));
    overlays.setSweep([below], 0xffffff, 0.5);
    effects.spawn({ x: at.x, y: ground + layout.size, z: at.z, vx: 0, vy: 0, vz: 0, life: 10, size: layout.size, endSize: layout.size, color: 0xffffff, opacity: 0.5 });
    effects.setProjectiles([{ x: at.x, y: ground + layout.size, z: at.z, dx: 1, dy: 0, dz: 0, length: layout.size, thickness: 0.2 * layout.size, color: 0xffffff }]);

    const draw = (zoom: number): void => {
      applyCamera({ x: at.x, z: at.z, distance: distanceAtZoom(zoom, limits), yaw: 0 }, false);
      effects.update(0, camera);
      if (postfx.active) postfx.render();
      else renderer.render(scene, camera);
    };
    // near, twice: the first frame builds the trees around the site; then from far away, where markers take over
    draw(0.02);
    draw(0.02);
    draw(0.5);
    draw(1);

    cities.setCities([]);
    labels.setCities([]);
    showProps(NO_IMPROVEMENTS);
    groundLines.setRoads(NO_IMPROVEMENTS);
    groundLines.setRoutes([]);
    pieces.setCitySites(new Set());
    pieces.setUnits([]);
    overlays.setHighlights([]);
    labels.setMarkers(overlays.setAids(null));
    overlays.setSweep([], 0xffffff, 0);
    effects.clear();
    effects.setProjectiles([]);
    shadowAreas = [];
    shadowDirty = true;
    renderer.info.reset();
  };

  let stats: FrameStats = {
    frames: 0,
    frameMs: 0,
    cpuMs: 0,
    gpuMs: null,
    drawCalls: 0,
    triangles: 0,
    renderScale,
    pixelRatio,
    political: 0,
    politicalMap: false,
    labels: 0,
    animating: false,
    shadowDraws: 0,
    pieceShadowDraws: 0,
    shadowTriangles: 0,
    trees: 0,
    cloudLayer: 0,
    pieceScale: 1,
    pieceMarkers: 0,
    pieceStacks: 0,
    cityMarkers: 0,
    renderObjects: 0,
    geometries: 0,
    textures: 0,
    pipelines: 0,
    streaming: false,
    sceneBuilds: { cities: 0, props: 0, lines: 0, meshes: 0 },
  };
  const sceneBuilds = (): SceneBuilds => ({
    cities: cities.builds,
    props: propModels.builds,
    lines: groundLines.builds,
    meshes: cities.meshBuilds + props.meshBuilds,
  });
  const listeners = new Set<(stats: FrameStats) => void>();
  let lastTime: number | null = null;
  const gpuTimer = createGpuTimer(renderer);
  /** Time the last frame spent in the frame callback and in `setScene` before it, and the latter as it adds up. */
  let lastCpuMs = 0;
  let sceneMs = 0;
  // the options are not kept: they hold the heightmap samples, which nothing needs once the ground is built
  const maxFps = options.maxFps;
  let disposed = false;
  let paused = options.paused === true;
  // a little slack, so that a cap at the display's own rate does not drop every other frame
  const minFrameMs = maxFps === undefined ? 0 : 1000 / maxFps - 2;
  let ownersKey = '';
  let citySites: ReadonlySet<number> = new Set();
  let citySitesKey = '';
  let fogged = false;
  let improvementsKey = '';
  let roadsKey = '';
  let routesKey = '';

  const frame = (): void => {
    if (disposed) return;
    if (paused) {
      // time does not pass for the camera while nothing is drawn
      lastTime = null;
      return;
    }
    const start = performance.now();
    if (lastTime !== null && start - lastTime < minFrameMs) return;
    const elapsed = lastTime === null ? 0 : start - lastTime;
    lastTime = start;

    // the adaptive scale follows the GPU's time for a frame where it is known and the time between
    // frames where it is not, also while terrain and trees come in. A frame rate capped by the page
    // says nothing about the load.
    if (settings.scale === null && maxFps === undefined && stats.frames > 2) {
      const next = scaleController.sample(elapsed, { gpuMs: gpuTimer.ms, cpuMs: lastCpuMs });
      if (next !== renderScale) {
        renderScale = next;
        resize();
      }
    }

    const moving = animator.frame(start);
    seconds += Math.min(elapsed, 250) / 1000;
    applyCamera(controller.update(elapsed / 1000), stats.frames === 0);
    if (moving) effects.update((elapsed / 1000) * animationSpeed, camera);
    renderer.info.reset();
    if (postfx.active) postfx.render();
    else renderer.render(scene, camera);
    const cpu = performance.now() - start;
    // what held the next frame up on the page's side: this callback, and the scenes set since the last one
    lastCpuMs = cpu + sceneMs;
    sceneMs = 0;
    gpuTimer.frameDone();
    const info = renderer.info.render;
    const first = stats.frames < 2;
    stats = {
      frames: stats.frames + 1,
      frameMs: first ? elapsed : stats.frameMs + (elapsed - stats.frameMs) * STATS_BLEND,
      cpuMs: first ? cpu : stats.cpuMs + (cpu - stats.cpuMs) * STATS_BLEND,
      gpuMs: gpuTimer.ms,
      drawCalls: info.drawCalls,
      triangles: info.triangles,
      renderScale,
      pixelRatio,
      political,
      politicalMap: political >= POLITICAL_NAMES_FROM,
      labels: shownLabels,
      animating: animator.playing,
      shadowDraws: lighting.shadowDraws,
      pieceShadowDraws: lighting.pieceShadowDraws,
      shadowTriangles: lighting.shadowTriangles,
      trees: shownTrees,
      cloudLayer,
      pieceScale: pieces.zoom,
      pieceMarkers: pieces.markers.length,
      pieceStacks: pieces.stacks,
      cityMarkers: cityView.markerShare,
      ...liveCounts(renderer),
      streaming: terrainBuilds > 0 || treeBuilds > 0,
      sceneBuilds: sceneBuilds(),
    };
    for (const listener of listeners) listener(stats);
  };
  // nothing is drawn while rendering is paused from the start: there the first frame warms up as it comes
  await breathe();
  if (!paused) warmUp();
  await renderer.setAnimationLoop(frame);

  /** Greatest distance from a hex to a hex of its zone, per hex asked for. */
  const zoneReach = (hex: number): number | null => {
    const zone = mapData.zone[hex] as number;
    if (zone === NO_ZONE) return null;
    const centre = hexToWorld(indexToOffset(hex, mapData.width), layout);
    let reach = 0;
    for (let i = 0; i < hexCount; i++) {
      if (mapData.zone[i] !== zone) continue;
      const p = hexToWorld(indexToOffset(i, mapData.width), layout);
      reach = Math.max(reach, Math.hypot(p.x - centre.x, p.z - centre.z));
    }
    return reach + layout.size;
  };

  return {
    backend,
    setScene(next) {
      const began = performance.now();
      const valid = validHex;
      for (const unit of next.units) {
        if (!valid(unit.hex)) throw new RangeError(`setScene: unit ${unit.id} is on hex ${unit.hex}`);
      }
      for (const city of next.cities) {
        if (!valid(city.hex)) throw new RangeError(`setScene: city ${city.name} is on hex ${city.hex}`);
      }
      // the new scene is drawn exactly: whatever animations left behind goes
      const repaint = animator.reset();
      // a piece on a city's hex stands before the gate
      citySites = new Set(next.cities.map((city) => city.hex));
      pieces.setCitySites(citySites);
      const sitesKey = [...citySites].join(',');
      if (sitesKey !== citySitesKey) {
        citySitesKey = sitesKey;
        textures.setCities(citySites);
      }
      pieces.setUnits(next.units);
      const cityUpdate = cities.setCities(next.cities);
      if (cityUpdate !== null) {
        labels.setCities(cityUpdate.labels);
        // the pieces have shadow maps of their own, which follow them by themselves
        shadowAreas.push(...cityUpdate.areas);
      }

      // territory is redrawn only when an owner changed
      const overrides = [...next.ownerOverrides].filter(([hex]) => valid(hex));
      const key = overrides.map(([hex, owner]) => `${hex}:${owner}`).join(',');
      const player = next.player ?? -1;
      if (key !== ownersKey || repaint) {
        ownersKey = key;
        namedFirst = player;
        owners = mapData.owner.slice();
        for (const [hex, value] of overrides) owners[hex] = value;
        textures.setOwners(owners);
        overlays.setOwners(owners);
        showNames();
      } else if (player !== namedFirst) {
        namedFirst = player;
        showNames();
      }
      if (next.fog !== null || fogged) textures.setFog(next.fog);
      fogged = next.fog !== null;

      const improvements = next.improvements ?? NO_IMPROVEMENTS;
      const improvementKey = keyOfMap(improvements);
      if (improvementKey !== improvementsKey) {
        improvementsKey = improvementKey;
        textures.setImprovements(improvements);
        shadowAreas.push(...showProps(improvements));
      }
      const roads = next.roads ?? NO_IMPROVEMENTS;
      // which joins of the roads are drawn depends on where the cities are
      const roadKey = roads.size === 0 ? '' : `${keyOfMap(roads)}|${sitesKey}`;
      if (roadKey !== roadsKey) {
        roadsKey = roadKey;
        groundLines.setRoads(roads, citySites);
      }
      const routes = next.routes ?? [];
      const routeKey = routes.length === 0 ? '' : JSON.stringify(routes.map((r) => [r.polity, r.sea, r.path]));
      if (routeKey !== routesKey) {
        routesKey = routeKey;
        groundLines.setRoutes(routes);
      }
      sceneMs += performance.now() - began;
    },
    pickHex(clientX, clientY) {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return null;
      const u = (clientX - bounds.left) / bounds.width;
      const v = (clientY - bounds.top) / bounds.height;
      if (u < 0 || u > 1 || v < 0 || v > 1) return null;
      const ray = screenRay(poseOf(controller.state), CAMERA_FOV, bounds.width / bounds.height, u * 2 - 1, 1 - v * 2);
      // a piece that is drawn larger than its hex, or beside the middle of it, is picked by its face
      const marker = pickMarkerOnRay(pieces.markers, ray, (m) => pieces.zoom > 1 || citySites.has(m.hex));
      return marker === null ? pickHexOnRay(surface, ray) : marker.hex;
    },
    focusHex(hex, focus = {}) {
      if (!Number.isInteger(hex) || hex < 0 || hex >= mapData.width * mapData.height) {
        throw new RangeError(`focusHex: hex index out of range: ${hex}`);
      }
      const p = hexToWorld(indexToOffset(hex, mapData.width), layout);
      let distance = focus.distance;
      if (distance === undefined && focus.frame === 'zone') {
        const reach = zoneReach(hex);
        if (reach !== null) {
          // the zone fits into the shorter side of the view, with some air around it
          const aspect = Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight);
          distance = (2 * reach * 1.25) / (viewHeight * Math.min(1, aspect));
        }
      }
      const to = distance === undefined ? { x: p.x, z: p.z } : { x: p.x, z: p.z, distance };
      // a zone that is framed is centred on its hex: the frame was chosen to fit the zone around it
      controller.moveTo(to, focus.immediate === true, focus.frame === 'zone' && focus.distance === undefined);
    },
    setHighlights(highlights) {
      overlays.setHighlights(highlights);
    },
    setSelectionAids(aids) {
      labels.setMarkers(overlays.setAids(aids));
    },
    setQuality(next) {
      quality = next;
      settings = QUALITY_SETTINGS[next];
      terrain.setEdgeFraction(settings.edgeFraction);
      scaleController.reset();
      renderScale = settings.scale ?? 1;
      resize();
      // choosing a tier means its effects: switches set by hand are dropped
      effectOverrides = {};
      applyEffects();
      shadowDirty = true;
    },
    get quality() {
      return quality;
    },
    setEffects(overrides) {
      effectOverrides = overrides === null ? {} : { ...effectOverrides, ...overrides };
      applyEffects();
    },
    getEffects() {
      return postfx.state;
    },
    setLanguage(next) {
      if (next === language) return;
      language = next;
      showNames();
    },
    play(events, playOptions = {}) {
      // nothing is shown while no frame is drawn: the events are applied at once
      return animator.play(events, playOptions.speed ?? 1, paused || disposed);
    },
    setAnimationSpeed(factor) {
      animationSpeed = Number.isFinite(factor) && factor > 0 ? factor : 1;
      animator.setSpeed(animationSpeed);
    },
    skip() {
      animator.skip();
    },
    getAnimationCounts() {
      return animator.counts();
    },
    getUnitHex(unit) {
      const pose = animator.standing(unit);
      if (pose === null) return null;
      const hex = worldToHex({ x: pose.x, z: pose.z }, layout);
      if (hex.col < 0 || hex.col >= mapData.width || hex.row < 0 || hex.row >= mapData.height) return null;
      return hex.row * mapData.width + hex.col;
    },
    setGridVisible(visible) {
      uniforms.gridOpacity.value = visible ? 1 : 0;
    },
    getCamera() {
      return controller.state;
    },
    setCamera(state, immediate = false) {
      controller.moveTo(state, immediate);
    },
    getBoardLayout() {
      return {
        pieceScale: pieces.zoom,
        markers: pieces.markers.map((m) => ({
          unit: m.id,
          hex: m.hex,
          polity: m.polity,
          x: m.x,
          z: m.z,
          radius: m.radius,
          count: m.count,
          screen: labels.markerRects.get(m.id) ?? null,
        })),
        hiddenMarkers: pieces.hidden,
        cityLabels: [...labels.citySides].map(([hex, side]) => ({ hex, side })),
        cities: [...labels.cityRects].map(([hex, screen]) => ({ hex, screen })),
        names: labels.shownNames,
        hiddenNames: labels.hiddenNames,
        owner: owners,
      };
    },
    async checkGlyphAtlas() {
      const { texture, canvas, glyphs } = pieces.glyphAtlas;
      const size = canvas.width;
      // the texture itself, read through the call that reads a render target's
      const onGpu = (await renderer.readRenderTargetPixelsAsync({ textures: [texture] } as unknown as RenderTarget, 0, 0, size, size)) as Uint8Array;
      const drawn = canvas.getContext('2d')?.getImageData(0, 0, size, size).data;
      if (drawn === undefined) throw new Error('2D canvas is not available');
      // the canvas is flipped on upload, and the backends read rows in different orders: either way up counts
      let upright = 0;
      let flipped = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const value = onGpu[(y * size + x) * 4] as number;
          if (Math.abs(value - (drawn[(y * size + x) * 4] as number)) > 8) upright++;
          if (Math.abs(value - (drawn[((size - 1 - y) * size + x) * 4] as number)) > 8) flipped++;
        }
      }
      return { glyphs, pixels: size * size, mismatched: Math.min(upright, flipped) };
    },
    getStats() {
      // an animation can start and end between two frames, and so can a scene be set
      return { ...stats, animating: animator.playing, sceneBuilds: sceneBuilds() };
    },
    setPaused(value) {
      paused = value;
      // no frame would show the rest of a running animation
      if (value) animator.skip();
    },
    get paused() {
      return paused;
    },
    onFrame(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      animator.dispose();
      void renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      window.removeEventListener('resize', resize);
      listeners.clear();
      controller.dispose();
      gpuTimer.dispose();
      terrain.dispose();
      vegetation.dispose();
      groundLines.dispose();
      water.dispose();
      pieces.dispose();
      cities.dispose();
      props.dispose();
      clouds.dispose();
      labels.dispose();
      effects.dispose();
      overlays.dispose();
      tableGeometry.dispose();
      tableMaterial.dispose();
      terrainMaterial.dispose();
      postfx.dispose();
      textures.dispose();
      lighting.dispose();
      renderer.dispose();
    },
  };
}
