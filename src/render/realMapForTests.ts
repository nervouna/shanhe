/**
 * The committed map of `public/data`, read from disk for the renderer's
 * tests. Only tests import this file; it runs in Node and nowhere else.
 */

import { decodeHeightSamples } from '../shared/heightCodec.ts';
import { parseMapData } from '../shared/mapData.ts';
import type { MapData } from '../shared/mapData.ts';

/** The part of Node's `fs` this file uses: the app's type-check knows no Node types. */
interface FileSystem {
  readFileSync(path: URL): Uint8Array;
  readdirSync(path: URL): string[];
}

/** The part of Node's `zlib` this file uses. */
interface Inflater {
  inflateRawSync(data: Uint8Array): Uint8Array;
}

export interface RealMap {
  readonly map: MapData;
  readonly heightmap: Uint16Array;
}

let loaded: Promise<RealMap> | null = null;

/** The real map and the samples of its heightmap file. Read once per test run. */
export function loadRealMap(): Promise<RealMap> {
  loaded ??= (async () => {
    // a computed name, so that neither the bundler nor the type-check resolves it
    const moduleName = ['node', 'fs'].join(':');
    const fs = (await import(/* @vite-ignore */ moduleName)) as FileSystem;
    const dir = new URL('../../public/data/', import.meta.url);
    const buffers: Record<string, Uint8Array> = {};
    for (const file of fs.readdirSync(dir)) {
      if (file.endsWith('.bin') && file !== 'map.height.bin') buffers[file] = fs.readFileSync(new URL(file, dir));
    }
    const map = parseMapData(new TextDecoder().decode(fs.readFileSync(new URL('map.json', dir))), buffers);
    const zlib = (await import(/* @vite-ignore */ ['node', 'zlib'].join(':'))) as Inflater;
    const packed = fs.readFileSync(new URL(map.heightmap.file, dir));
    const heightmap = decodeHeightSamples(new Uint8Array(zlib.inflateRawSync(packed)), map.heightmap.width, map.heightmap.height);
    return { map, heightmap };
  })();
  return loaded;
}
