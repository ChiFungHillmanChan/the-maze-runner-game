/**
 * When the walls shared by the journal map and the Husks are worked out again (ruling R13): every `every` seconds,
 * and at once on a frame whose key differs from the last tick's. The key is the timeline's blockingKey, which changes
 * as a vault door or a corridor lock crosses DOOR_BLOCKS_ABOVE (P3-PF17), so no Husk paths through a door or a lock
 * the player already bumps into (M11).
 */
export class WallTick {
  private left = 0;
  private epoch = 0;
  private key: string | null = null;

  constructor(private readonly every: number) {}

  due(dt: number, key: string, epoch = 0): boolean {
    this.left -= dt;
    if (this.left > 0 && key === this.key && epoch === this.epoch) return false;
    this.left = this.every;
    this.key = key;
    this.epoch = epoch;
    return true;
  }

  /** The next frame is due. */
  reset(): void {
    this.left = 0;
  }
}
