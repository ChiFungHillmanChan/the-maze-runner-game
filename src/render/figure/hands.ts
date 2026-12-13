import type { Bone } from 'three';
import type { Motion } from '../characters';

// The kit is bound around the existing grip. Only relax the digits for empty
// hands. Nothing here moves the wrist or the frame that locates a carried prop.
function digits(bones: readonly Bone[], side: 'R' | 'L') {
  const joint = (left: string, right: string) => bones.find(b => b.name === (side === 'L' ? left : right));
  const finger = joint('FingerL', 'FingerR'), curl = joint('CurlL', 'CurlR'), tip = joint('TipL', 'TipR');
  const thumb = joint('ThumbL', 'ThumbR'), pad = joint('PadL', 'PadR');
  if (!finger || !curl || !tip || !thumb || !pad) return null;
  const sign = side === 'R' ? 1 : -1;
  let open = -1;
  return (target: number, dt: number) => {
    if (open === target) return;
    // Grip on contact, ease out on release. A figure returning to view snaps
    // to its current gesture even when the animation clock is frozen.
    open = open < 0 || target === 0 ? target : open + Math.max(-6 * dt, Math.min(6 * dt, target - open));
    finger.rotation.z = -sign * .85 * open;
    curl.rotation.z = -sign * 1.02 * open;
    tip.rotation.z = -sign * .76 * open;
    thumb.rotation.set(.10 * open, 0, -sign * .46 * open);
    pad.rotation.set(.49 * open, 0, -sign * .16 * open);
  };
}

/** Cached once per rig. Older kits without the finger joints keep their original pose. */
export function handPose(bones: readonly Bone[]) {
  const left = digits(bones, 'L'), right = digits(bones, 'R');
  if (!left || !right) return null;
  return (motion: Motion, dt: number, holdingRight = false) => {
    const open = motion === 'idle' || motion === 'walk' || motion === 'talk' ? .86
      : motion === 'jog' ? .42 : motion === 'crouchWalk' ? .75 : 0;
    left(open, dt);
    right(holdingRight ? 0 : open, dt);
  };
}
