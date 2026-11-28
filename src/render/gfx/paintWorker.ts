import { paintAll, type PaintKey } from './painters';

// The paint worker (a module worker, started by textureBank's startPaintWorker): it paints each texture it is asked
// for, by its key (a legacy name or a texture set's), and hands the bytes back, transferring their buffer rather than
// copying it. It imports the painters only.

export interface PaintRequest {
  id: number;
  name: PaintKey;
}

export type PaintReply = { id: number; data: Uint8Array<ArrayBuffer> } | { id: number; error: string };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<PaintRequest>) => void) | null;
  postMessage(reply: PaintReply, transfer: Transferable[]): void;
};

scope.onmessage = ({ data: { id, name } }) => {
  let data: Uint8Array<ArrayBuffer>;
  try {
    data = paintAll(name);
  } catch (e) {
    scope.postMessage({ id, error: String(e) }, []);
    return;
  }
  scope.postMessage({ id, data }, [data.buffer]);
};
