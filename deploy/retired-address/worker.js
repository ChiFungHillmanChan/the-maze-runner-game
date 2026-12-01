// The game's first address, retired (2026-12-01). The game moved when its Worker was renamed from "shiftwall" to
// "maze-of-forgotten-names" (wrangler.jsonc). This Worker takes the old name and sends every request on to the same
// path and query at the new address, so an old link still opens the game.
//
// The new address is worked out from the request's own host (only the first label changes), so no account name is
// written here. The redirect is a 302, not a 301: browsers do not keep it for good, so the old address can still serve
// a page of its own later (one that carries saves made there across, say), as saves stay with the address they were
// made at.

const OLD = 'shiftwall.';
const NEW = 'maze-of-forgotten-names.';

export default {
  /** @param {Request} request */
  fetch(request) {
    const url = new URL(request.url);
    if (!url.hostname.startsWith(OLD)) return new Response('Not found', { status: 404 });
    url.hostname = NEW + url.hostname.slice(OLD.length);
    return Response.redirect(url.toString(), 302);
  },
};
