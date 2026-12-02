import propsUrl from './props.bin?url';

/**
 * Where the page fetches the hand tools (render/propsFile): Vite serves the file as it is under the dev server, and the
 * build emits it as assets/props-<hash>.bin, so a new file is a new URL and an old cached one is never read with a new
 * bundle. The file is not gzipped by the build (the kit's is): its bytes are mostly JPEG, which gzip does not shrink.
 */
export const PROPS_URL: string = propsUrl;
