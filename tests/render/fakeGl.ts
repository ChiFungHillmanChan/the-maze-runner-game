import { WebGLState } from 'three/src/renderers/webgl/WebGLState.js';

/**
 * One call on the fake GL context: its name and arguments, the render target the renderer pointed at (null: the screen),
 * how many draws the renderer had made, and whether the scissor test was on.
 */
export interface GlCall {
  readonly op: string;
  readonly args: readonly unknown[];
  readonly target: unknown;
  readonly drawn: number;
  readonly scissor: boolean;
}

/**
 * A stand-in for a WebGL2 context that three's own WebGLState (its cached colour mask, clear colour and scissor test)
 * runs on in Node, so a test sees what three would really send. It records every call a drawer makes, and keeps the
 * state a real context would: the colour mask, the clear colour, the scissor test, and one pixel of the screen (r, g, b,
 * a) that a clear writes through the mask. `methods` are what each call does (a test may replace one, to make it throw).
 */
export function fakeGl(target: () => unknown, drawn: () => number) {
  const calls: GlCall[] = [];
  const ids = new Map<string, number>();
  const live = {
    colorMask: [true, true, true, true] as boolean[],
    clearColor: [0, 0, 0, 0] as number[],
    scissorTest: false,
    /** The screen pixel: what a clear through the mask leaves. */
    pixel: [0, 0, 0, 0] as number[],
  };
  const SCISSOR_TEST = 0x0c11;
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    colorMask: (...a) => { live.colorMask = a as boolean[]; return undefined; },
    clearColor: (...a) => { live.clearColor = a as number[]; return undefined; },
    enable: (id) => { if (id === SCISSOR_TEST) live.scissorTest = true; return undefined; },
    disable: (id) => { if (id === SCISSOR_TEST) live.scissorTest = false; return undefined; },
    clear: () => {
      for (let i = 0; i < 4; i++) if (live.colorMask[i]) live.pixel[i] = live.clearColor[i];
      return undefined;
    },
    getParameter: (id) => {
      if (id === ids.get('VERSION')) return 'WebGL 2.0';
      if (id === ids.get('SCISSOR_BOX') || id === ids.get('VIEWPORT')) return [0, 0, 300, 150];
      return 8;
    },
    createTexture: () => ({}),
  };
  const gl = new Proxy({ SCISSOR_TEST } as Record<string, unknown>, {
    get(base, name) {
      if (typeof name !== 'string') return undefined;
      if (name === 'SCISSOR_TEST') return SCISSOR_TEST;
      if (/^[A-Z][A-Z0-9_]*$/.test(name)) { // a constant: a number of its own
        if (!ids.has(name)) ids.set(name, 0x10000 + ids.size);
        return ids.get(name);
      }
      if (name in base) return base[name];
      return (...args: unknown[]) => {
        calls.push({ op: name, args, target: target(), drawn: drawn(), scissor: live.scissorTest });
        return methods[name]?.(...args);
      };
    },
  }) as unknown as WebGL2RenderingContext;
  const state = new (WebGLState as unknown as new (g: unknown, ext: unknown) => ThreeState)(gl, { has: () => false, get: () => null });
  calls.length = 0; // what three's own set-up sent is not the test's
  return { gl, state, calls, live, methods };
}

/** The part of three's WebGLState the tests drive. */
export interface ThreeState {
  buffers: {
    color: {
      setMask(on: boolean): void;
      setClear(r: number, g: number, b: number, a: number, premultiplied?: boolean): void;
      reset(): void;
    };
  };
  setScissorTest(on: boolean): void;
}
