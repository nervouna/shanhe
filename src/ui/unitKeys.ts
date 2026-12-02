/**
 * Moving the selected piece with the keyboard: six keys for the six
 * neighbours of its hex. They are the letters around H, laid out like the
 * hexes around the piece:
 *
 * ```
 *   Y U        north-west  north-east
 *  G   J          west        east
 *   B N        south-west  south-east
 * ```
 *
 * The directions are those of the screen: with the camera turned, a key
 * still moves the piece towards the side of the screen the key stands for.
 * Keys are read by their place on the keyboard (`KeyboardEvent.code`), so
 * another layout or an input method changes nothing. No DOM here.
 */

import { hexIndex, hexNeighbors, hexToWorld, indexToOffset } from '../shared/hex.ts';
import type { MapData } from '../shared/mapData.ts';

export interface StepKey {
  /** `KeyboardEvent.code` of the key. */
  readonly code: string;
  /** What is printed on the key. */
  readonly label: string;
  /** Where the key points on the screen, in degrees anticlockwise from the right. */
  readonly angle: number;
}

/** The six keys, in the order they are shown: the row above H, H's own row, the row below. */
export const STEP_KEYS: readonly StepKey[] = [
  { code: 'KeyY', label: 'Y', angle: 120 },
  { code: 'KeyU', label: 'U', angle: 60 },
  { code: 'KeyG', label: 'G', angle: 180 },
  { code: 'KeyJ', label: 'J', angle: 0 },
  { code: 'KeyB', label: 'B', angle: 240 },
  { code: 'KeyN', label: 'N', angle: 300 },
];

/**
 * The hex a step key leads to from `hex`, or null: for a key that is no
 * step key, and where the map ends.
 *
 * @param yaw the camera's yaw in radians, as the renderer reports it: at 0 north is up.
 */
export function stepTarget(map: MapData, hex: number, code: string, yaw: number): number | null {
  const key = STEP_KEYS.find((entry) => entry.code === code);
  if (key === undefined) return null;
  const layout = map.projection.hexLayout;
  const from = indexToOffset(hex, map.width);
  const here = hexToWorld(from, layout);
  // on the ground, the camera looks along (−sin yaw, −cos yaw); the right of the screen is (cos yaw, −sin yaw)
  const angle = (key.angle * Math.PI) / 180;
  const wantX = Math.cos(angle);
  const wantY = Math.sin(angle);
  let best: number | null = null;
  let bestDot = -Infinity;
  for (const neighbour of hexNeighbors(from)) {
    const there = hexToWorld(neighbour, layout);
    const dx = there.x - here.x;
    const dz = there.z - here.z;
    const length = Math.hypot(dx, dz);
    const right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / length;
    const up = (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / length;
    const dot = right * wantX + up * wantY;
    if (dot <= bestDot) continue;
    bestDot = dot;
    const inside = neighbour.col >= 0 && neighbour.col < map.width && neighbour.row >= 0 && neighbour.row < map.height;
    best = inside ? hexIndex(neighbour.col, neighbour.row, map.width) : null;
  }
  return best;
}
