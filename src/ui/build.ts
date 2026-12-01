// The build the page is: the first seven characters of the commit it was built from (vite.config.ts's define), or 'dev'
// where the page was built outside a git checkout. The title shows it and a problem report carries it.
declare const __BUILD__: string | undefined;

export const BUILD: string = typeof __BUILD__ === 'string' && __BUILD__ !== '' ? __BUILD__ : 'dev';
