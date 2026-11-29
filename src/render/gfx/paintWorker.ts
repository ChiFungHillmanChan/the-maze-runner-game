import { CachedPainter, openPaintCache } from './paintCache';
import { paintAll, type PaintKey } from './painters';

// The paint worker (a module worker, started by textureBank's startPaintWorker): it gets each texture it is asked for,
// by its key (a legacy name or a texture set's), and hands the bytes back, transferring their buffer rather than copying
// it. It keeps the browser's cache of painted textures (paintCache) when the page's first message says so: a key the
// cache holds is read from it, and any other is painted, handed back, and put in it from a copy, so the page's thread
// never clones a texture to or from IndexedDB. A cache that will not open (no IndexedDB, a private window, blocked
// storage, an error, a blocked or slow open) is no cache: the keys are painted. It imports the painters and the
// cache only.

/** The page's first message: whether the worker keeps the cache (not on the dev server's ?nocache=1). */
export interface PaintStart {
  cache: boolean;
}

export interface PaintRequest {
  id: number;
  name: PaintKey;
}

/** The page's last message: nothing more is painted; once its cache writes are in, the worker says so and ends. */
export interface PaintClose {
  close: true;
}

export type PaintMessage = PaintStart | PaintRequest | PaintClose;

export type PaintReply =
  | { id: number; data: Uint8Array<ArrayBuffer>; cached: boolean }
  | { id: number; error: string }
  | { closed: true };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<PaintMessage>) => void) | null;
  postMessage(reply: PaintReply, transfer: Transferable[]): void;
  close(): void;
  readonly indexedDB?: IDBFactory;
};

/** The worker's IndexedDB, or undefined where there is none or the browser will not even say (storage blocked). */
function workerIdb(): IDBFactory | undefined {
  try {
    return scope.indexedDB ?? undefined;
  } catch {
    return undefined;
  }
}

/** No cache until the page's first message says to keep it: a worker never told paints, and touches no IndexedDB. */
let painter = new CachedPainter(Promise.resolve(null), paintAll);

scope.onmessage = ({ data: msg }) => {
  if ('cache' in msg) {
    painter = new CachedPainter(msg.cache ? openPaintCache(workerIdb()) : Promise.resolve(null), paintAll);
    return;
  }
  if ('close' in msg) {
    void painter.close().then(() => {
      scope.postMessage({ closed: true }, []);
      scope.close();
    });
    return;
  }
  const { id, name } = msg;
  painter.get(name).then(
    (got) => {
      if (got) scope.postMessage({ id, data: got.data, cached: got.cached }, [got.data.buffer]);
    },
    (e: unknown) => scope.postMessage({ id, error: String(e) }, []),
  );
};
