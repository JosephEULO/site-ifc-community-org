// Route table, closed by default: a route must declare its module and access rule, or the Worker refuses to start.
export function createRouter(routes) {
  for (const r of routes) {
    if (typeof r.allow !== 'function') throw new Error(`Route ${r.method} ${r.path} has no access rule`);
    if (!r.module) throw new Error(`Route ${r.method} ${r.path} has no module`);
    if (typeof r.handler !== 'function') throw new Error(`Route ${r.method} ${r.path} has no handler`);
    // Parameter names are lowercase (a-z and _): anything else would be read as literal text and the route never match.
    if (/:(?![a-z_]+(?:\/|$))/.test(r.path)) throw new Error(`Route ${r.method} ${r.path} has a parameter name that isn't lowercase`);
  }
  const compiled = routes.map((r) => ({
    ...r,
    re: new RegExp('^' + r.path.replace(/:[a-z_]+/g, '([^/]+)') + '$'),
    keys: [...r.path.matchAll(/:([a-z_]+)/g)].map((m) => m[1]),
  }));
  return {
    routes: compiled,
    match(method, pathname) {
      let pathFound = false;
      for (const r of compiled) {
        const m = r.re.exec(pathname);
        if (!m) continue;
        pathFound = true;
        if (r.method !== method) continue;
        let params;
        try {
          params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        } catch {
          return { route: null, pathFound: true, badPath: true }; // a malformed %-escape: 400, never a thrown error
        }
        return { route: r, params };
      }
      return { route: null, pathFound };
    },
  };
}
