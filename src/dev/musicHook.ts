import type { AudioEngine } from '../audio/audio';
import type { MusicDirector } from '../audio/musicDirector';
import type { PieceLoader } from '../audio/musicLoader';

// The music's dev read (W-MU), for the graphics session's timing of the music on weak machines: main.ts sets
// window.__music to it on the dev server only (import.meta.env.DEV), so a production build has neither. Called by hand
// or by a timing script, never a frame: it reads the probe, which makes a few objects.

/** What window.__music() says of the music as it stands. */
export interface MusicReading {
  /** The music setting's on, as the engine holds it. */
  on: boolean;
  /** The base piece playing now (its index), with when its bytes came and its decode resolved (performance.now() ms), or null. */
  base: { piece: number; fetchedAt: number | null; decodedAt: number | null } | null;
  /** The maze music playing, as probe().music.maze has it; null when it is not (stopped, resolving, never started). */
  maze: { zone: number; tempo: number } | null;
  /** The audio nodes the maze voice's bank holds: 0 with none. */
  mazeNodes: number;
  /** performance.now() (ms) at the maze voice's last bank build, null before any. */
  mazeBuiltAt: number | null;
}

declare global {
  interface Window {
    __music?: () => MusicReading;
  }
}

/** The read window.__music is set to: the page's one engine, director and loader, read each time it is called. */
export function musicReader(
  audio: Pick<AudioEngine, 'musicEnabled' | 'mazeNodes' | 'mazeBuiltAt' | 'probe'>,
  director: Pick<MusicDirector, 'playingPiece'>,
  pieces: Pick<PieceLoader, 'stamps'>,
): () => MusicReading {
  return () => {
    const piece = director.playingPiece, maze = audio.probe().music?.maze ?? null;
    const { fetchedAt, decodedAt } = piece === null ? { fetchedAt: null, decodedAt: null } : pieces.stamps(piece);
    return {
      on: audio.musicEnabled,
      base: piece === null ? null : { piece, fetchedAt, decodedAt },
      maze: maze && { zone: maze.zone, tempo: maze.tempo },
      mazeNodes: audio.mazeNodes,
      mazeBuiltAt: audio.mazeBuiltAt,
    };
  };
}
