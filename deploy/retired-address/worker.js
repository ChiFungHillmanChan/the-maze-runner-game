// The game's old addresses, retired. The game moved when its Worker was renamed: from "shiftwall" to
// "maze-of-forgotten-names" (2026-12-01), then to "unsupervised" (2026-12-04; wrangler.jsonc). This Worker is deployed
// under each old name and sends every request on to the same path and query at the new address, so an old link still
// opens the game.
//
// The new address is worked out from the request's own host (only the first label changes), so no account name is
// written here. The redirect is a 302, not a 301: browsers do not keep it for good, so an old address can still serve
// a page of its own later (one that carries saves made there across, say), as saves stay with the address they were
// made at.

const OLD = ['shiftwall.', 'maze-of-forgotten-names.'];
const NEW = 'unsupervised.';

export default {
  /** @param {Request} request */
  fetch(request) {
    const url = new URL(request.url);
    const old = OLD.find((o) => url.hostname.startsWith(o));
    if (old === undefined) return new Response('Not found', { status: 404 });
    url.hostname = NEW + url.hostname.slice(old.length);
    return Response.redirect(url.toString(), 302);
  },
};
