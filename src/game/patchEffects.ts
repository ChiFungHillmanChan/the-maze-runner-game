import type { World } from '../core/world';
import type { DevSave } from '../story/devlog';
import { vaultWindow } from '../story/patchEffects';
import type { RunSystem } from './system';

// P9's patch in the world (beta 15d, story/patchEffects): each vault's window as this pass's notes have it, set on the
// run's own vaults (Vault.window), which the timeline, the walls, the collision and the look all read. Set again only
// when the count of P9's fixes changes. P10's and P11's are read where they act (game/breaks strikesScale, game/truck topSpeed).

export interface PatchEffectsHost {
  world: Pick<World, 'vaults'>;
  dev(): Pick<DevSave, 'notes'>;
}

export class PatchEffects implements RunSystem {
  private seen = -1;

  constructor(private readonly host: PatchEffectsHost) {}

  step(): void {
    let fixes = 0; // P9's lines this pass, counted without a new array a step
    for (const note of this.host.dev().notes) for (const l of note.lines) if (l.rule === 'P9') fixes++;
    if (fixes === this.seen) return;
    this.seen = fixes;
    const w = vaultWindow(this.host.dev());
    for (const v of this.host.world.vaults) {
      if (w >= 1) delete v.window;
      else v.window = w;
    }
  }

  dispose(): void {}
}
