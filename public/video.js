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

  // Address → { platform, name, start, embed, page }, or null if it is not a video of a known platform
  function parse(address) {
    let u;
    try { u = new URL(String(address)); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
    const platform = Object.keys(PLATFORMS).find(k => PLATFORMS[k].hosts.includes(u.hostname));
    const p = PLATFORMS[platform], v = p && p.find(u);
    return v ? { platform, name: p.name, start: v.start, embed: p.frame + p.embed(v), page: p.page(v) } : null;
  }

  const api = { PLATFORMS, parse };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MDN_VIDEO = api;
})(this);
