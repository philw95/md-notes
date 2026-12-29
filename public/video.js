/* MD Notes – videos from other platforms: ![Title](https://youtu.be/…)
   Used by the interface and by the server (Content Security Policy), so both always know the same platforms.
   Nothing from a note reaches the player except a checked ID and a number of seconds: the address is put together here. */
(root => {
  'use strict';

  // “90”, “90s”, “1m30s”, “1h2m3s” → seconds
  const seconds = t => {
    const m = /^(?:(\d{1,2})h)?(?:(\d{1,3})m)?(?:(\d{1,6})s?)?$/.exec(t || '');
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  };

  // frame: the only addresses the browser may load for this platform (frame-src). The slash at the end means: everything below it
  // find: address → { id, … } if it is a video
  const PLATFORMS = {
    youtube: {
      name: 'YouTube', frame: 'https://www.youtube-nocookie.com/embed/',
      hosts: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'],
      find(u) {
        const p = u.pathname.split('/');
        const id = u.hostname === 'youtu.be' ? p[1] : p[1] === 'watch' ? u.searchParams.get('v') : /^(shorts|embed|live)$/.test(p[1]) ? p[2] : '';
        return /^[\w-]{11}$/.test(id || '') && { id, start: seconds(u.searchParams.get('t') || u.searchParams.get('start')) };
      },
      embed: v => `${v.id}?autoplay=1&rel=0${v.start ? `&start=${v.start}` : ''}`,
      page: v => `https://www.youtube.com/watch?v=${v.id}${v.start ? `&t=${v.start}s` : ''}`,
    },
    vimeo: {
      name: 'Vimeo', frame: 'https://player.vimeo.com/video/',
      hosts: ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'],
      find(u) {
        // Videos that are not listed have a second part: vimeo.com/123456789/abcdef1234
        const m = /^\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,12})(?:\/([0-9a-f]{6,20}))?\/?$/.exec(u.pathname);
        const key = m && (m[2] || u.searchParams.get('h') || '');
        return !!m && { id: m[1], key: /^[0-9a-f]{6,20}$/.test(key) ? key : '', start: seconds((/^#t=(\w+)$/.exec(u.hash) || [])[1]) };
      },
      embed: v => `${v.id}?autoplay=1&dnt=1${v.key ? `&h=${v.key}` : ''}${v.start ? `#t=${v.start}s` : ''}`,
      page: v => `https://vimeo.com/${v.id}${v.key ? `/${v.key}` : ''}${v.start ? `#t=${v.start}s` : ''}`,
    },
  };

  // PeerTube: anyone can run a server, so there is no list of hosts. A video is recognised by the path, its platform is the name
  // of the server – and only servers that an administrator has entered are allowed. Without p2p, viewers don't learn each other's IP address
  const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;   // no IP addresses, nothing that means something else in the security policy
  const PEERTUBE_PATH = /^\/(?:w|videos\/(?:watch|embed))\/([1-9A-HJ-NP-Za-km-z]{22}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/;
  const peertube = host => ({
    name: host, frame: `https://${host}/videos/embed/`,
    find(u) { const m = PEERTUBE_PATH.exec(u.pathname); return !!m && { id: m[1], start: seconds(u.searchParams.get('start')) }; },
    embed: v => `${v.id}?autoplay=1&p2p=0&warningTitle=0${v.start ? `&start=${v.start}` : ''}`,
    page: v => `https://${host}/w/${v.id}${v.start ? `?start=${v.start}s` : ''}`,
  });

  const names = Object.keys(PLATFORMS), known = host => names.find(k => PLATFORMS[k].hosts.includes(host));
  // “youtube”, “vimeo” or the name of a PeerTube server → { name, frame, … }, or null
  const platformOf = key => (names.includes(key) ? PLATFORMS[key] : HOST.test(key) && !known(key) ? peertube(key) : null);

  // Address → { platform, name, start, embed, page }, or null if it is not a video. Whether it may be played is up to the settings
  function parse(address) {
    let u;
    try { u = new URL(String(address)); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
    const platform = known(u.hostname) || u.hostname, p = platformOf(platform), v = p && p.find(u);
    return v ? { platform, name: p.name, start: v.start, embed: p.frame + p.embed(v), page: p.page(v) } : null;
  }

  // Setting “youtube,vimeo,video.example.org” → { allowed, bad }. Servers may also be entered as an address
  function readAllowed(text) {
    const allowed = new Set(), bad = [];
    for (const x of String(text).toLowerCase().split(/[\s,;]+/).filter(Boolean)) {
      let key = x;
      if (!names.includes(x)) try { const u = new URL(/^https?:\/\//.test(x) ? x : 'https://' + x); key = u.port || u.username || u.password ? '' : u.hostname; } catch { key = ''; }
      if (platformOf(key)) allowed.add(key); else bad.push(x);
    }
    return { allowed: [...names.filter(k => allowed.has(k)), ...[...allowed].filter(k => !names.includes(k))], bad };
  }

  const api = { PLATFORMS, platformOf, parse, readAllowed };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MDN_VIDEO = api;
})(this);
