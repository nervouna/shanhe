/** Wires the layers: rules core, renderer and UI. */

import type { GameState } from './core/game.ts';
import { createRenderer } from './render/api.ts';
import type { CameraState, FrameStats, Renderer } from './render/api.ts';
import { loadMap } from './render/loadMap.ts';
import { setLanguage, t } from './shared/i18n.ts';
import type { RenderBackend } from './shared/types.ts';
import { createApp } from './ui/app.ts';
import type { Board, StartOptions, UiSnapshot } from './ui/app.ts';
import type { RunReport } from './ui/host.ts';
import { loadLanguage } from './ui/language.ts';

declare global {
  interface Window {
    /** Handle for automated checks. Set once the renderer has started. */
    __shanhe?: {
      readonly backend: RenderBackend;
      /** The current game state. Read it; the page never changes a state in place. */
      readonly state: GameState;
      readonly render: {
        /** The hex index under a point of the page, or `null`. */
        pickHex(clientX: number, clientY: number): number | null;
        /** The camera state being drawn. */
        readonly camera: CameraState;
        readonly stats: FrameStats;
        /** The whole renderer, for moving the camera and changing the scene. */
        readonly renderer: Renderer;
      };
      /**
       * What the interface shows: screen, open panel and overlay, main button, minimap lens, interface size,
       * the kit on screen, nation select with its difficulty level, the settings, the sound engine, the aids
       * for an order, the fog of war on the board, the details card of a hex, the target a tap left pending,
       * the city sites marked for a selected settler, the choice of an eliminated player (`fallen`), the
       * question before a war (`confirm`) and the autosave's counter and cost (`autosave`).
       */
      readonly ui: UiSnapshot;
      /** Starts a new game; without a nation, or with `observe`, in observer mode. */
      startGame(options?: StartOptions): Promise<void>;
      /** Ends the current turn. Resolves to false if no game is running. */
      endTurn(): Promise<boolean>;
      /** Ends up to `turns` turns, stopping at a result; resolves when done. */
      runTurns(turns: number): Promise<RunReport>;
    };
  }
}

const uiRoot = document.querySelector<HTMLElement>('#ui');
if (document.querySelector('#map') === null || uiRoot === null) throw new Error('index.html is missing #map or #ui');

const query = new URLSearchParams(window.location.search);
/**
 * A browser driven by automation renders in software on every core: the
 * frame rate is capped there. `?render=off` draws nothing at all.
 */
const automated = navigator.webdriver;
const AUTOMATION_FPS = 4;
const renderOff = query.get('render') === 'off';

/**
 * The loading indicator of `index.html`, which is on screen from the first
 * paint, in both languages until the page knows which one is the reader's.
 * It says what is being done and goes when the first frame is drawn.
 */
const loading = document.querySelector<HTMLElement>('#loading');
const showLoading = (key: 'loading.map' | 'loading.relief' | 'loading.board'): void => {
  const text = loading?.querySelector<HTMLElement>('#loading-text');
  if (text === null || text === undefined) return;
  text.textContent = t(key);
  text.dataset.stage = key;
};
const endLoading = (): void => {
  loading?.remove();
};

/**
 * Loads a map and starts a renderer for it on a canvas of its own, which takes the place of the current one.
 *
 * @param onStage called as the stages of loading begin.
 */
async function loadBoard(
  source: 'file' | 'fixture',
  previous?: Board,
  onStage?: (key: 'loading.map' | 'loading.relief' | 'loading.board') => void,
): Promise<Board> {
  const loaded = await loadMap(source, (stage) => onStage?.(stage === 'map' ? 'loading.map' : 'loading.relief'));
  onStage?.('loading.board');
  previous?.renderer.dispose();
  const old = document.querySelector<HTMLCanvasElement>('#map');
  if (old === null) throw new Error('index.html is missing #map');
  // a canvas keeps its graphics context for good, so a new renderer gets a new canvas
  const canvas = previous === undefined ? old : document.createElement('canvas');
  if (canvas !== old) {
    canvas.id = 'map';
    old.replaceWith(canvas);
  }
  const renderer = await createRenderer(
    canvas,
    loaded.map,
    {
      ...(loaded.heightmap === undefined ? {} : { heightmap: loaded.heightmap }),
      ...(automated ? { maxFps: AUTOMATION_FPS } : {}),
      paused: renderOff,
    },
  );
  // what the relief is built from, for automated checks: the heightmap file, or the hex elevations without one
  canvas.dataset.relief = loaded.heightmap === undefined ? 'hexes' : 'heightmap';
  return { map: loaded.map, source: loaded.source, renderer, canvas };
}

let board: Board;
// the indicator speaks the reader's language from here on
setLanguage(loadLanguage());
showLoading('loading.map');
try {
  board = await loadBoard(query.get('map') === 'fixture' ? 'fixture' : 'file', undefined, showLoading);
} catch (error) {
  endLoading();
  uiRoot.className = 'fatal';
  uiRoot.textContent = t('error.renderer', { message: error instanceof Error ? error.message : String(error) });
  throw error;
}
const app = createApp({
  root: uiRoot,
  board,
  renderOff,
  // a frame takes seconds under automation: nothing is animated there, and nothing sounds
  animate: !automated,
  sound: !automated,
  loadBoard: (source) => loadBoard(source, board),
  onBoard: (next) => {
    board = next;
  },
});

if (query.get('demo') === 'render') {
  // the demo is a tool: its code is fetched only when it is asked for
  const { attachDemoControls, attachFrameReadout, createDemoScene } = await import('./render/demo.ts');
  app.hide();
  attachDemoControls(board.renderer, board.map, createDemoScene(board.map));
  attachFrameReadout(board.renderer);
}

// the indicator goes with the first frame; with rendering off there is none to wait for
if (renderOff || board.renderer.getStats().frames > 0) endLoading();
else {
  const stop = board.renderer.onFrame(() => {
    stop();
    endLoading();
  });
}

window.__shanhe = {
  get backend() {
    return board.renderer.backend;
  },
  get state() {
    return app.state;
  },
  render: {
    pickHex: (clientX, clientY) => board.renderer.pickHex(clientX, clientY),
    get camera() {
      return board.renderer.getCamera();
    },
    get stats() {
      return board.renderer.getStats();
    },
    get renderer() {
      return board.renderer;
    },
  },
  get ui() {
    return app.ui;
  },
  startGame: (options) => app.startGame(options),
  endTurn: () => app.endTurn(),
  runTurns: (turns) => app.runTurns(turns),
};
