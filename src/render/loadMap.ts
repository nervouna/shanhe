/**
 * Loads the generated map from `data/map.json` next to the page, or falls
 * back to the fixture map when the pipeline has not produced one. Nothing
 * is fetched but the site's own files.
 */

import { createFixtureMap } from '../shared/fixtureMap.ts';
import { decodeHeightSamples } from '../shared/heightCodec.ts';
import { parseMapData } from '../shared/mapData.ts';
import type { MapData } from '../shared/mapData.ts';

export interface LoadedMap {
  readonly map: MapData;
  /** Samples of the heightmap file, if the map has one that could be read. */
  readonly heightmap?: Uint16Array;
  /** `file` for the generated map, `fixture` for the built-in one. */
  readonly source: 'file' | 'fixture';
}

const MAP_FILE = 'data/map.json';

interface MapFileHeader {
  readonly format?: unknown;
  readonly layers?: Readonly<Record<string, { readonly file?: unknown } | undefined>>;
}

async function fetchBytes(url: URL): Promise<Uint8Array | null> {
  const response = await fetch(url);
  // a development server answers a missing file with the page itself
  if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html')) return null;
  return new Uint8Array(await response.arrayBuffer());
}

/** What `loadMap` is doing, for whoever shows it. */
export type LoadStage = 'map' | 'relief';

/** Undoes the DEFLATE stage of the heightmap file with the browser's own decompressor. */
async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * @param source `fixture` skips the file and returns the built-in map.
 * @param onStage called when a stage begins.
 * @throws if `data/map.json` is a map file but it, one of its buffers or
 *   its heightmap cannot be read. A heightmap file that is not there at
 *   all is not an error: the relief is then built from the hex elevations.
 *   One that is there and does not unpack to the samples the map describes is.
 */
export async function loadMap(source: 'file' | 'fixture' = 'file', onStage?: (stage: LoadStage) => void): Promise<LoadedMap> {
  if (source === 'fixture') return { map: createFixtureMap(), source: 'fixture' };
  onStage?.('map');
  const base = new URL(MAP_FILE, document.baseURI);
  const response = await fetch(base);
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.includes('json')) return { map: createFixtureMap(), source: 'fixture' };

  const json = await response.text();
  const header = JSON.parse(json) as MapFileHeader;
  if (header.format !== 'shanhe-map') throw new Error(`${MAP_FILE} is not a shanhe-map file`);

  const buffers: Record<string, Uint8Array> = {};
  await Promise.all(
    Object.values(header.layers ?? {}).map(async (layer) => {
      const file = layer?.file;
      if (typeof file !== 'string') return;
      const bytes = await fetchBytes(new URL(file, base));
      if (bytes !== null) buffers[file] = bytes;
    }),
  );
  const map = parseMapData(json, buffers);

  const { file, width, height } = map.heightmap;
  const packed = await fetchBytes(new URL(file, base));
  if (packed === null) return { map, source: 'file' };
  onStage?.('relief');
  let heightmap: Uint16Array;
  try {
    heightmap = decodeHeightSamples(await inflateRaw(packed), width, height);
  } catch (error) {
    throw new Error(`${file} does not hold the heightmap ${MAP_FILE} describes: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  return { map, heightmap, source: 'file' };
}
