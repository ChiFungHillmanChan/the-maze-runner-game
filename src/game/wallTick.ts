/**
 * When the walls shared by the journal map and the Husks are worked out again (ruling R13): every `every` seconds,
 * and at once on the frame a vault door crosses DOOR_BLOCKS_ABOVE, so no Husk paths through a door the player already
 * bumps into (M11). `doors` is openVaultsAt for the frame.
 */
export class WallTick {
  private left = 0;
  private doors = -1;

  constructor(private readonly every: number) {}

  due(dt: number, doors: number): boolean {
    this.left -= dt;
    if (this.left > 0 && doors === this.doors) return false;
    this.left = this.every;
    this.doors = doors;
    return true;
  }

  /** The next frame is due. */
  reset(): void {
    this.left = 0;
  }
}
