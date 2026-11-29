import kitUrl from './kit.bin?url';

/**
 * Where the page fetches the people's kit (render/kitLoad): Vite serves the file as it is under the dev server, and the
 * build emits it as assets/kit-<hash>.bin, so a new kit is a new URL and an old cached one is never read with a new
 * bundle (Review Focus 5). The build stores it gzipped (vite.config's kit-gzip plugin) and
 * render/kitLoad inflates it by gzip's magic; the dev server's copy is raw.
 */
export const KIT_URL: string = kitUrl;
