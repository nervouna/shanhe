/**
 * Every label on the map in one draw call: city names, the names of the
 * polities on the political map, and the numbered turn markers of a path.
 *
 * The texts are drawn once into one canvas, the atlas. Each label is an
 * instance of one quad: city names and markers face the camera at a fixed
 * size on screen, polity names lie on the ground along their territory.
 * Which labels are shown is decided again only when the camera or the
 * labels changed; labels that would overlap a more important one are hidden.
 */

import { attribute, texture, uv, vec2 } from 'three/tsl';
import {
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three/webgpu';
import type { PerspectiveCamera } from 'three/webgpu';
import {
  PRIORITY_MARKER,
  characterRect,
  cityLabelPriority,
  cityLabelShown,
  declutter,
  discRect,
  pieceRect,
  placeCityLabel,
  squareRect,
  unionRect,
} from './labelLayout.ts';
import { CityTier } from './labelLayout.ts';
import type { CityTierId, LabelBox, LabelSide, ScreenRect } from './labelLayout.ts';
import { CAPITAL_MARKER_FACTOR } from './cityLayout.ts';
import type { DrawnMarker } from './pieces.ts';
import { groundCorners, layOutNames, orderNames } from './nameLayout.ts';
import type { NameWhere, RememberedName, ScreenPoint } from './nameLayout.ts';
import type { NamePlacement } from './politicalNames.ts';

export interface CityLabel {
  readonly name: string;
  /** Colour of the dot in front of the name, as `0xRRGGBB`. */
  readonly color: number;
  /** The city's hex, and the middle of that hex on the ground. */
  readonly hex: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The ground the city covers, in world units: an ellipse `z` south of the middle of the hex (negative: north). */
  readonly footprint: { readonly z: number; readonly halfWidth: number; readonly halfDepth: number };
  /** Height of its tallest roof over the ground, in world units. */
  readonly height: number;
  readonly tier: CityTierId;
  readonly population: number;
}

/** What the labels have to keep off, and how the cities are drawn, in the view they are laid out for. */
export interface LabelView {
  /** The pieces and stacks as drawn: no label covers the character of one. */
  readonly markers: readonly DrawnMarker[];
  /** How far the cities have turned into markers, 0 to 1, and half the side of a marker in world units. */
  readonly cityMarkerShare: number;
  readonly cityMarkerHalf: number;
  readonly hexSize: number;
  /** Height of the ground at a point: a polity's name lies on it. */
  groundY(x: number, z: number): number;
}

/** A polity's name as the last layout wrote it. */
export interface ShownName {
  readonly polity: number;
  /** The corners of the name on screen, in CSS pixels, in order around it. */
  readonly corners: readonly ScreenPoint[];
  /** The same corners on the ground, in world units, and the height of the name there. */
  readonly ground: readonly { readonly x: number; readonly z: number }[];
  readonly tall: number;
  /** On its own territory, or beside it. */
  readonly where: NameWhere;
}

export interface NameLabel {
  readonly name: string;
  readonly placement: NamePlacement;
  /** Drawn fainter: a region nobody rules. */
  readonly muted: boolean;
}

export interface MarkerLabel {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Labels {
  readonly object: InstancedMesh;
  setCities(cities: readonly CityLabel[]): void;
  /** @param first the polity whose name is placed before all others: the player's. */
  setNames(names: readonly NameLabel[], first?: number): void;
  setMarkers(markers: readonly MarkerLabel[]): void;
  /**
   * Lays the labels out for a view. Does nothing if neither the view nor
   * the labels changed since the last call.
   *
   * @param width of the canvas in CSS pixels.
   * @param height of the canvas in CSS pixels.
   * @param zoom zoom fraction, 0 nearest and 1 farthest.
   * @param political how far the view has turned into the political map, 0 to 1.
   * @returns the number of labels shown.
   */
  update(camera: PerspectiveCamera, width: number, height: number, zoom: number, political: number, view: LabelView): number;
  /** Where the city labels of the last layout sit: `below`, `right`, `left` or `above` their city, by the city's hex. */
  readonly citySides: ReadonlyMap<number, LabelSide>;
  /** The names of the polities the last layout wrote, and the polities whose name found no free place in view. */
  readonly shownNames: readonly ShownName[];
  readonly hiddenNames: readonly number[];
  /** What the last layout kept the names off, on screen in CSS pixels: every piece or stack in view by its unit, every city by its hex. */
  readonly markerRects: ReadonlyMap<number, ScreenRect>;
  readonly cityRects: ReadonlyMap<number, ScreenRect>;
  dispose(): void;
}

/** From this share of the political map on, polity names replace city names. */
export const POLITICAL_NAMES_FROM = 0.5;

/** Heights on screen, in CSS pixels. */
const CITY_HEIGHT = 24;
const MARKER_HEIGHT = 22;
const NAME_MIN_HEIGHT = 20;
const NAME_MAX_HEIGHT = 54;
/** A name that has to shrink to find a free place is never smaller than this. */
const NAME_FLOOR_HEIGHT = 15;
/** Atlas pixels per CSS pixel for the labels of fixed size. */
const ATLAS_SCALE = 2;
/** Height of a polity name in the atlas, in pixels. */
const NAME_PIXELS = 72;
const ATLAS_WIDTH = 2048;
const ATLAS_MAX_HEIGHT = 4096;
const GAP = 4;

const CITY_FONT = '600 15px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const MARKER_FONT = '700 13px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const NAME_FAMILY = '"Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", Georgia, serif';

interface Sprite {
  /** Size in atlas pixels. */
  readonly width: number;
  readonly height: number;
  draw(context: CanvasRenderingContext2D, x: number, y: number): void;
}

interface Slot {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

let measureContext: CanvasRenderingContext2D | null = null;
function measure(font: string, text: string): number {
  if (measureContext === null) {
    measureContext = document.createElement('canvas').getContext('2d');
    if (measureContext === null) throw new Error('2D canvas is not available');
  }
  measureContext.font = font;
  return measureContext.measureText(text).width;
}

function citySprite(name: string, color: number): Sprite {
  const dot = 8;
  const padding = 9;
  const width = Math.ceil(measure(CITY_FONT, name)) + padding * 2 + dot + 6;
  return {
    width: width * ATLAS_SCALE,
    height: CITY_HEIGHT * ATLAS_SCALE,
    draw(context, x, y) {
      context.save();
      context.translate(x, y);
      context.scale(ATLAS_SCALE, ATLAS_SCALE);
      context.fillStyle = 'rgb(16 21 28 / 78%)';
      context.beginPath();
      context.roundRect(0, 0, width, CITY_HEIGHT, CITY_HEIGHT / 2);
      context.fill();
      context.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
      context.beginPath();
      context.arc(padding + dot / 2, CITY_HEIGHT / 2, dot / 2, 0, Math.PI * 2);
      context.fill();
      context.font = CITY_FONT;
      context.fillStyle = '#f2ede2';
      context.textAlign = 'left';
      context.textBaseline = 'middle';
      context.fillText(name, padding + dot + 6, CITY_HEIGHT / 2 + 1);
      context.restore();
    },
  };
}

function markerSprite(text: string): Sprite {
  const width = Math.max(MARKER_HEIGHT, Math.ceil(measure(MARKER_FONT, text)) + 12);
  return {
    width: width * ATLAS_SCALE,
    height: MARKER_HEIGHT * ATLAS_SCALE,
    draw(context, x, y) {
      context.save();
      context.translate(x, y);
      context.scale(ATLAS_SCALE, ATLAS_SCALE);
      context.fillStyle = '#f2ede2';
      context.beginPath();
      context.roundRect(0, 0, width, MARKER_HEIGHT, MARKER_HEIGHT / 2);
      context.fill();
      context.strokeStyle = '#b3382a';
      context.lineWidth = 2;
      context.beginPath();
      context.roundRect(1, 1, width - 2, MARKER_HEIGHT - 2, MARKER_HEIGHT / 2 - 1);
      context.stroke();
      context.font = MARKER_FONT;
      context.fillStyle = '#1c1a17';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(text, width / 2, MARKER_HEIGHT / 2 + 1);
      context.restore();
    },
  };
}

/** A polity name: widely spaced letters, light with a dark outline. */
function nameSprite(name: string, muted: boolean): Sprite {
  const cjk = /[⺀-鿿]/u.test(name);
  const text = cjk ? name : name.toUpperCase();
  const size = NAME_PIXELS * (cjk ? 0.8 : 0.62);
  const font = `${cjk ? 900 : 700} ${size}px ${NAME_FAMILY}`;
  const tracking = size * (cjk ? 0.42 : 0.16);
  const letters = [...text];
  const widths = letters.map((letter) => measure(font, letter));
  const margin = 10;
  const width = Math.ceil(widths.reduce((sum, w) => sum + w, 0) + tracking * (letters.length - 1)) + margin * 2;
  return {
    width,
    height: NAME_PIXELS,
    draw(context, x, y) {
      context.save();
      context.font = font;
      context.textAlign = 'left';
      context.textBaseline = 'middle';
      context.lineJoin = 'round';
      context.lineWidth = size * 0.14;
      context.strokeStyle = muted ? 'rgb(20 22 26 / 45%)' : 'rgb(20 22 26 / 80%)';
      context.fillStyle = muted ? 'rgb(246 240 226 / 70%)' : '#fbf6e8';
      let at = x + margin;
      letters.forEach((letter, i) => {
        context.strokeText(letter, at, y + NAME_PIXELS / 2 + 2);
        at += (widths[i] as number) + tracking;
      });
      at = x + margin;
      letters.forEach((letter, i) => {
        context.fillText(letter, at, y + NAME_PIXELS / 2 + 2);
        at += (widths[i] as number) + tracking;
      });
      context.restore();
    },
  };
}

export function createLabels(): Labels {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('2D canvas is not available');

  const makeTexture = (): CanvasTexture => {
    const created = new CanvasTexture(canvas);
    created.colorSpace = SRGBColorSpace;
    created.magFilter = LinearFilter;
    created.minFilter = LinearMipmapLinearFilter;
    created.generateMipmaps = true;
    return created;
  };
  let atlas = makeTexture();

  // per label: where its picture is in the atlas, and its opacity
  const region = attribute('labelRegion', 'vec4');
  const opacity = attribute('labelOpacity', 'float');
  const sample = texture(atlas, vec2(region.x.add(uv().x.mul(region.z)), region.y.add(uv().y.mul(region.w))));
  const material = new MeshBasicNodeMaterial();
  material.colorNode = sample.rgb;
  material.opacityNode = sample.a.mul(opacity);
  material.transparent = true;
  material.depthTest = false;
  material.depthWrite = false;
  material.fog = false;

  const geometry = new PlaneGeometry(1, 1);
  let capacity = 0;
  let mesh = allocate(256);

  function allocate(size: number): InstancedMesh {
    capacity = size;
    geometry.setAttribute('labelRegion', new InstancedBufferAttribute(new Float32Array(size * 4), 4));
    geometry.setAttribute('labelOpacity', new InstancedBufferAttribute(new Float32Array(size), 1));
    const created = new InstancedMesh(geometry, material, size);
    created.name = 'labels';
    created.count = 0;
    created.frustumCulled = false;
    created.renderOrder = 10;
    return created;
  }

  let cities: readonly CityLabel[] = [];
  let names: readonly NameLabel[] = [];
  let markers: readonly MarkerLabel[] = [];
  let slots = new Map<string, Slot>();
  let atlasDirty = true;
  let layoutDirty = true;
  let shown = 0;
  let lastMarkers: readonly DrawnMarker[] | null = null;
  let citySides = new Map<number, LabelSide>();
  let shownNames: ShownName[] = [];
  /** Where each name was written last: a pan keeps the names where they are while their places stay free. */
  const nameMemory = new Map<number, RememberedName>();
  let hiddenNames: number[] = [];
  let markerRects = new Map<number, ScreenRect>();
  let cityRects = new Map<number, ScreenRect>();
  const lastView = new Float64Array(39);

  const cityKey = (label: CityLabel): string => `c:${label.color}:${label.name}`;
  const nameKey = (label: NameLabel): string => `n:${label.muted ? 1 : 0}:${label.name}`;
  const markerKey = (label: MarkerLabel): string => `m:${label.text}`;

  const rebuildAtlas = (): void => {
    const sprites = new Map<string, Sprite>();
    for (const label of names) {
      if (!sprites.has(nameKey(label))) sprites.set(nameKey(label), nameSprite(label.name, label.muted));
    }
    for (const label of cities) {
      if (!sprites.has(cityKey(label))) sprites.set(cityKey(label), citySprite(label.name, label.color));
    }
    for (const label of markers) {
      if (!sprites.has(markerKey(label))) sprites.set(markerKey(label), markerSprite(label.text));
    }
    // shelves: sprites side by side, a new row when one is full
    const placed: { sprite: Sprite; slot: Slot }[] = [];
    slots = new Map();
    let x = GAP;
    let y = GAP;
    let rowHeight = 0;
    for (const [key, sprite] of sprites) {
      const width = Math.min(sprite.width, ATLAS_WIDTH - GAP * 2);
      if (x + width + GAP > ATLAS_WIDTH) {
        x = GAP;
        y += rowHeight + GAP;
        rowHeight = 0;
      }
      // what does not fit any more goes without a label
      if (y + sprite.height + GAP > ATLAS_MAX_HEIGHT) continue;
      const slot = { x, y, width, height: sprite.height };
      slots.set(key, slot);
      placed.push({ sprite, slot });
      x += width + GAP;
      rowHeight = Math.max(rowHeight, sprite.height);
    }
    let height = 256;
    while (height < y + rowHeight + GAP) height *= 2;
    if (canvas.height !== height) {
      canvas.height = height;
      // a texture keeps the size it was first uploaded with
      atlas.dispose();
      atlas = makeTexture();
      sample.value = atlas;
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const { sprite, slot } of placed) sprite.draw(context, slot.x, slot.y);
    atlas.needsUpdate = true;
    atlasDirty = false;
  };

  const matrix = new Matrix4();
  const point = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const forward = new Vector3();
  const xAxis = new Vector3();
  const yAxis = new Vector3();
  const zAxis = new Vector3();

  interface Candidate {
    readonly slot: Slot;
    readonly opacity: number;
    /** Writes the label's matrix. */
    place(): void;
  }

  return {
    get object() {
      return mesh;
    },
    setCities(next) {
      cities = next;
      // the atlas is drawn again only for a name it does not hold yet
      if (next.some((label) => !slots.has(cityKey(label)))) atlasDirty = true;
      layoutDirty = true;
    },
    setNames(next, first = -1) {
      nameMemory.clear();
      names = orderNames(next, first);
      atlasDirty = true;
      layoutDirty = true;
    },
    setMarkers(next) {
      markers = next;
      atlasDirty = true;
      layoutDirty = true;
    },
    get citySides() {
      return citySides;
    },
    get shownNames() {
      return shownNames;
    },
    get hiddenNames() {
      return hiddenNames;
    },
    get markerRects() {
      return markerRects;
    },
    get cityRects() {
      return cityRects;
    },
    update(camera, width, height, zoom, political, labelView) {
      // the same view, the same labels and the same pieces: nothing to do
      let same = !layoutDirty && labelView.markers === lastMarkers;
      lastMarkers = labelView.markers;
      const view = [
        ...camera.matrixWorld.elements,
        ...camera.projectionMatrix.elements,
        width,
        height,
        zoom,
        political,
        labelView.cityMarkerShare,
        labelView.cityMarkerHalf,
        0,
      ];
      let viewChanged = false;
      for (let i = 0; i < view.length; i++) {
        if (lastView[i] !== view[i]) viewChanged = true;
        if (lastView[i] !== view[i]) same = false;
        lastView[i] = view[i] as number;
      }
      if (same) return shown;
      /** The view itself changed: the camera is on its way. */
      const moving = viewChanged;
      layoutDirty = false;
      if (atlasDirty) rebuildAtlas();

      const total = cities.length + names.length + markers.length;
      if (total > capacity) {
        const parent = mesh.parent;
        parent?.remove(mesh);
        mesh.dispose();
        let size = capacity;
        while (size < total) size *= 2;
        mesh = allocate(size);
        parent?.add(mesh);
      }

      camera.matrixWorld.extractBasis(right, up, forward);
      const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
      /** A world point on screen in CSS pixels, with its depth; `null` behind the camera. */
      const project = (x: number, y: number, z: number): { x: number; y: number; depth: number } | null => {
        point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        const depth = -point.z;
        if (depth <= camera.near) return null;
        point.applyMatrix4(camera.projectionMatrix);
        return { x: (point.x * 0.5 + 0.5) * width, y: (0.5 - point.y * 0.5) * height, depth };
      };
      const onScreen = (box: LabelBox): boolean =>
        box.maxX > 0 && box.minX < width && box.maxY > 0 && box.minY < height;

      const boxes: LabelBox[] = [];
      const candidates: Candidate[] = [];

      /** A label that faces the camera, standing on a point, `pixels` high. */
      const billboard = (key: string, x: number, y: number, z: number, pixels: number, lift: number, priority: number, alpha: number): void => {
        const slot = slots.get(key);
        const at = project(x, y, z);
        if (slot === undefined || at === null || alpha <= 0.01) return;
        const widthPixels = (pixels * slot.width) / slot.height;
        const box = {
          minX: at.x - widthPixels / 2,
          maxX: at.x + widthPixels / 2,
          minY: at.y - lift - pixels,
          maxY: at.y - lift,
          priority,
        };
        if (!onScreen(box)) return;
        boxes.push(box);
        candidates.push({
          slot,
          opacity: alpha,
          place() {
            const scale = perPixel * at.depth;
            xAxis.copy(right).multiplyScalar(widthPixels * scale);
            yAxis.copy(up).multiplyScalar(pixels * scale);
            matrix.makeBasis(xAxis, yAxis, forward);
            matrix.setPosition(
              x + up.x * (lift + pixels / 2) * scale,
              y + up.y * (lift + pixels / 2) * scale,
              z + up.z * (lift + pixels / 2) * scale,
            );
          },
        });
      };

      // what stands on the board, on screen: the pieces with their characters, and the cities
      const pixelsPerUnit = 1 / perPixel;
      const near = (rect: ScreenRect): boolean =>
        rect.maxX > -200 && rect.minX < width + 200 && rect.maxY > -200 && rect.minY < height + 200;
      const characters: ScreenRect[] = [];
      const garrisons = new Map<number, DrawnMarker>();
      const pieceRects = new Map<number, ScreenRect>();
      for (const marker of labelView.markers) {
        garrisons.set(marker.hex, marker);
        const rect = characterRect(project, pixelsPerUnit, marker);
        if (rect === null || !near(rect)) continue;
        characters.push(rect);
        const whole = pieceRect(project, pixelsPerUnit, marker);
        if (whole !== null) pieceRects.set(marker.id, whole);
      }
      const asMarkers = labelView.cityMarkerShare >= 0.5;
      const cityAt = new Map<number, ScreenRect>();
      const buildings: ScreenRect[] = [];
      for (const label of cities) {
        // the city as drawn: its marker, which lies north of the middle of the hex, or its houses
        const half = labelView.cityMarkerHalf * (label.tier === CityTier.Capital ? CAPITAL_MARKER_FACTOR : 1);
        const city = asMarkers
          ? squareRect(project, label.x, label.y, label.z - half, half)
          : discRect(
              project,
              { x: label.x, y: label.y, z: label.z + label.footprint.z, radius: label.footprint.halfWidth, radiusZ: label.footprint.halfDepth },
              label.height,
            );
        if (city === null || !near(city)) continue;
        cityAt.set(label.hex, city);
        buildings.push(city);
      }
      markerRects = pieceRects;
      cityRects = cityAt;

      // the turn markers of a path come first: nothing may cover them
      markers.forEach((label, i) => {
        billboard(markerKey(label), label.x, label.y, label.z, MARKER_HEIGHT, -MARKER_HEIGHT / 2, PRIORITY_MARKER - i, 1);
      });

      const politicalNames = political >= POLITICAL_NAMES_FROM;
      /** Labels that are shown whatever the others do: the names of the polities, which have found their own free places. */
      const fixed: Candidate[] = [];
      const written: ShownName[] = [];
      const unwritten: number[] = [];
      if (politicalNames) {
        const alpha = Math.min(1, (political - POLITICAL_NAMES_FROM) / 0.3 + 0.25);
        // a name keeps off every piece, stack and city, off the turn markers and off the names placed before it
        const flat = Math.hypot(right.x, right.z) || 1;
        const requests: { placement: NamePlacement; aspect: number; slot: Slot }[] = [];
        for (const label of names) {
          const slot = slots.get(nameKey(label));
          if (slot !== undefined) requests.push({ placement: label.placement, aspect: slot.width / slot.height, slot });
        }
        const laidOut = layOutNames(
          requests,
          [...pieceRects.values(), ...buildings, ...boxes],
          {
            project,
            perPixel,
            rightX: right.x / flat,
            rightZ: right.z / flat,
            hexSize: labelView.hexSize,
            groundY: labelView.groundY,
            memory: nameMemory,
            hurry: moving,
            width,
            height,
          },
          { min: NAME_MIN_HEIGHT, max: NAME_MAX_HEIGHT, floor: NAME_FLOOR_HEIGHT },
        );
        unwritten.push(...laidOut.hidden);
        // names that were not looked for while the camera moved are looked for in the next frame
        if (laidOut.skipped > 0) layoutDirty = true;
        laidOut.sites.forEach((site, i) => {
          if (site === null) return;
          const { placement, slot } = requests[i] as (typeof requests)[number];
          written.push({ polity: placement.polity, corners: site.quad.corners, ground: groundCorners(site), tall: site.tall, where: site.where });
          fixed.push({
            slot,
            opacity: alpha,
            place() {
              xAxis.set(site.dx * site.wide, 0, site.dz * site.wide);
              yAxis.set(site.dz * site.tall, 0, -site.dx * site.tall);
              zAxis.set(0, 1, 0);
              matrix.makeBasis(xAxis, yAxis, zAxis);
              matrix.setPosition(site.x, site.y, site.z);
            },
          });
        });
      }
      shownNames = written;
      hiddenNames = unwritten;
      // city names fade as the political map comes up
      const cityAlpha = Math.min(1, Math.max(0, 1 - (political - 0.15) / (POLITICAL_NAMES_FROM - 0.15)));
      const sides = new Map<number, LabelSide>();
      if (cityAlpha > 0.01) {
        for (const label of cities) {
          if (!cityLabelShown(label.tier, zoom, politicalNames)) continue;
          const slot = slots.get(cityKey(label));
          const at = project(label.x, label.y, label.z);
          const city = cityAt.get(label.hex);
          if (slot === undefined || at === null || city === undefined) continue;
          // what the label names: the city (or its marker) together with the piece before its gate
          const garrison = garrisons.get(label.hex);
          let around = city;
          if (garrison !== undefined) {
            // the whole piece, from its foot to its face
            around = unionRect(around, discRect(project, garrison));
            around = unionRect(around, discRect(project, { ...garrison, y: garrison.y - garrison.height }));
          }
          const widthPixels = (CITY_HEIGHT * slot.width) / slot.height;
          // off the characters of the pieces, and off the houses of the other cities
          const placed = placeCityLabel(around, widthPixels, CITY_HEIGHT, characters, 3, buildings, city);
          if (placed === null) continue;
          const box = { ...placed.rect, priority: cityLabelPriority(label.tier, label.population) };
          if (!onScreen(box)) continue;
          boxes.push(box);
          const side = placed.side;
          const hex = label.hex;
          candidates.push({
            slot,
            opacity: cityAlpha,
            place() {
              sides.set(hex, side);
              // from the middle of the hex on screen to the middle of the label, in world units at that depth
              const scale = perPixel * at.depth;
              const dx = ((box.minX + box.maxX) / 2 - at.x) * scale;
              const dy = (at.y - (box.minY + box.maxY) / 2) * scale;
              xAxis.copy(right).multiplyScalar(widthPixels * scale);
              yAxis.copy(up).multiplyScalar(CITY_HEIGHT * scale);
              matrix.makeBasis(xAxis, yAxis, forward);
              matrix.setPosition(
                label.x + right.x * dx + up.x * dy,
                label.y + right.y * dx + up.y * dy,
                label.z + right.z * dx + up.z * dy,
              );
            },
          });
        }
      }

      const keep = declutter(boxes);
      const regions = geometry.getAttribute('labelRegion') as InstancedBufferAttribute;
      const opacities = geometry.getAttribute('labelOpacity') as InstancedBufferAttribute;
      let count = 0;
      const shownCandidates = fixed.concat(candidates.filter((_, i) => keep[i] === true));
      shownCandidates.forEach((candidate) => {
        candidate.place();
        mesh.setMatrixAt(count, matrix);
        const { slot } = candidate;
        // the canvas is flipped on upload: its top row is at v = 1
        regions.setXYZW(
          count,
          slot.x / canvas.width,
          1 - (slot.y + slot.height) / canvas.height,
          slot.width / canvas.width,
          slot.height / canvas.height,
        );
        opacities.setX(count, candidate.opacity);
        count++;
      });
      citySides = sides;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      regions.needsUpdate = true;
      opacities.needsUpdate = true;
      shown = count;
      return shown;
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      atlas.dispose();
    },
  };
}
