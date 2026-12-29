// Videos in notes: only checked addresses, only the players of allowed platforms
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PLATFORMS, parse, platformOf, readAllowed } = require('../public/video');
const { startServer } = require('./helpers');

const YT = 'https://www.youtube-nocookie.com/embed/', VI = 'https://player.vimeo.com/video/', ID = 'aqz-KE-bpKQ';
const PT = 'https://video.example.org/videos/embed/', SHORT = 'kkGMgK9ZtnKfYAgnEtQxbv', UUID = '9c9de5e8-0a1e-484a-b099-e80766180a6d';

test('Addresses of videos in all common forms', () => {
  for (const [address, embed, page] of [
    [`https://www.youtube.com/watch?v=${ID}`, `${YT}${ID}?autoplay=1&rel=0`, `https://www.youtube.com/watch?v=${ID}`],
    [`https://m.youtube.com/watch?app=desktop&v=${ID}&list=PL1`, `${YT}${ID}?autoplay=1&rel=0`],
    [`https://youtu.be/${ID}?si=abc&t=90`, `${YT}${ID}?autoplay=1&rel=0&start=90`, `https://www.youtube.com/watch?v=${ID}&t=90s`],
    [`http://youtube.com/shorts/${ID}`, `${YT}${ID}?autoplay=1&rel=0`],
    [`https://www.youtube.com/live/${ID}?t=1h2m3s`, `${YT}${ID}?autoplay=1&rel=0&start=3723`],
    [`https://www.youtube.com/embed/${ID}?start=5`, `${YT}${ID}?autoplay=1&rel=0&start=5`],
    ['https://vimeo.com/1084537', `${VI}1084537?autoplay=1&dnt=1`, 'https://vimeo.com/1084537'],
    ['https://vimeo.com/123456789/abcdef1234#t=90s', `${VI}123456789?autoplay=1&dnt=1&h=abcdef1234#t=90s`, 'https://vimeo.com/123456789/abcdef1234#t=90s'],
    ['https://player.vimeo.com/video/123456789?h=abcdef1234', `${VI}123456789?autoplay=1&dnt=1&h=abcdef1234`],
    ['https://vimeo.com/channels/staffpicks/123456789', `${VI}123456789?autoplay=1&dnt=1`],
    [`https://video.example.org/w/${SHORT}`, `${PT}${SHORT}?autoplay=1&p2p=0&warningTitle=0`, `https://video.example.org/w/${SHORT}`],
    [`https://VIDEO.example.org/videos/watch/${UUID}?start=1m30s&p2p=1`, `${PT}${UUID}?autoplay=1&p2p=0&warningTitle=0&start=90`, `https://video.example.org/w/${UUID}?start=90s`],
    [`https://video.example.org/videos/embed/${UUID}`, `${PT}${UUID}?autoplay=1&p2p=0&warningTitle=0`],
  ]) {
    const v = parse(address);
    assert.equal(v?.embed, embed, address);
    if (page) assert.equal(v.page, page);
    assert.equal(parse(v.page).embed, v.embed, 'the link in the note leads to the same video');
  }
});

test('Everything else is not a video: other hosts, tricks in the address, wrong IDs', () => {
  for (const address of [
    `https://youtube.com.evil.example/watch?v=${ID}`, `https://evil.example/youtube.com/watch?v=${ID}`, `https://evilyoutube.com/watch?v=${ID}`, `https://evil.youtube.com/watch?v=${ID}`,
    `https://youtube.com@evil.example/watch?v=${ID}`, `https://user:pw@youtube.com/watch?v=${ID}`, `https://youtube.com:8443/watch?v=${ID}`, `https://youtube.com./watch?v=${ID}`,
    `https://evil.example\\@youtube.com/watch?v=${ID}`, `https://youtu.be\\@evil.example/${ID}`, `https://yоutube.com/watch?v=${ID}`,   // the last one with a Cyrillic letter
    `javascript:alert(1)//youtube.com/watch?v=${ID}`, `data:text/html,https://youtu.be/${ID}`, `ftp://youtube.com/watch?v=${ID}`, `//youtu.be/${ID}`, `/watch?v=${ID}`,
    'https://youtu.be/', 'https://youtu.be/short', `https://youtu.be/${ID}x`, `https://youtu.be/${ID}%22onload=`, `https://youtu.be/..%2F..%2Fxxxxx`, `https://youtu.be/${ID}\u2028x`,
    'https://www.youtube.com/watch', 'https://www.youtube.com/watch?v=<script>xxx', 'https://www.youtube.com/watch?v=../redirect', `https://www.youtube.com/redirect?q=https://evil.example&v=${ID}`,
    'https://www.youtube.com/@channel', 'https://vimeo.com/about', 'https://vimeo.com/123456789/../../x', 'https://vimeo.com/12345678901234567890', `https://vimeo.com/${ID}`,
    `https://video.example.org:8443/w/${SHORT}`, `https://me@video.example.org/w/${SHORT}`, `https://192.168.1.5/w/${SHORT}`, `https://[::1]/w/${SHORT}`, `https://localhost/w/${SHORT}`, `https://video.example.org./w/${SHORT}`,
    `https://a"b.example.org/w/${SHORT}`, `https://a;b.example.org/w/${SHORT}`, `https://a'b.example.org/w/${SHORT}`, `https://www.youtube.com/w/${SHORT}`, `https://vimeo.com/w/${SHORT}`,
    `https://video.example.org/w/${SHORT}x`, `https://video.example.org/w/${SHORT}/../../login`, 'https://video.example.org/w/p/' + SHORT, 'https://video.example.org/w/0OIl0OIl0OIl0OIl0OIl0O', 'https://video.example.org/videos/watch/12',
    'constructor', '__proto__', '', null, undefined, {}, 5,
  ]) assert.equal(parse(address), null, String(address));
});

test('Additional parts of an address never reach the player', () => {
  for (const x of ['&autoplay=0&origin=https://evil.example', '&t=1"onload=x', '&t=-5', '&t=99999999999', '&t=1e5', '#"><script>', '&start=%0d%0aX', '&enablejsapi=1&widget_referrer=x'])
    assert.equal(parse(`https://www.youtube.com/watch?v=${ID}${x}`).embed, `${YT}${ID}?autoplay=1&rel=0`, x);
  for (const x of ['?h=<script>', '?h=ABC&api=1', '#t=5s&api=1', '#t=<b>', '?h=abcdef1234%26api%3D1']) assert.equal(parse(`https://vimeo.com/123456789${x}`).embed, `${VI}123456789?autoplay=1&dnt=1`, x);
});

test('A crafted address does not slow anything down', () => {
  const start = process.hrtime.bigint(), long = '1'.repeat(200000);
  for (const a of [`https://youtu.be/${ID}?t=${long}`, `https://vimeo.com/${long}`, `https://vimeo.com/channels/${'a-'.repeat(100000)}/x`, `https://vimeo.com/1/#t=${long}`, `https://youtu.be/${'/'.repeat(200000)}`]) parse(a);
  assert.ok(Number(process.hrtime.bigint() - start) / 1e6 < 500);
});

const frames = async (s, target, cookie) => /frame-src ([^;]*)/.exec((await s.get(target, cookie)).headers.get('content-security-policy'))[1];
test('Security policy: only the players of the allowed platforms, changes apply at once, never on the login page', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), set = v => s.put('/api/settings/general', { videoEmbeds: v }, admin.cookie);
  assert.equal(await frames(s, '/', admin.cookie), `${YT} ${VI}`);
  assert.equal(await frames(s, '/login'), "'none'");
  const old = (await s.get('/', admin.cookie)).headers.get('etag');
  assert.equal((await set('youtube')).status, 200);
  const r = await s.get('/', admin.cookie, { 'If-None-Match': old });
  assert.equal(r.status, 200, 'the browser must not keep the page with the old policy');
  assert.equal(await frames(s, '/', admin.cookie), YT);
  await set('off');
  assert.equal(await frames(s, '/', admin.cookie), "'none'");
  assert.equal((await s.get('/api/me', admin.cookie)).body.videoEmbeds, 'off');
  for (const bad of ['evil', '*', "youtube; script-src *", ['youtube'], { a: 1 }, '', ' ', 5, 'youtube,off', 'youtube.com', '*.example.org', 'video.example.org:8443', '192.168.1.5', 'localhost', "'self'", 'data:', 'a'.repeat(1001)]) assert.equal((await set(bad)).status, 400, String(bad));
  assert.equal(await frames(s, '/', admin.cookie), "'none'");
  const bob = await s.addUser(admin, 'bob');
  assert.equal((await s.put('/api/settings/general', { videoEmbeds: 'youtube' }, bob.cookie)).status, 403);
});

test('VIDEO_EMBEDS and settings.json: unknown values allow nothing', async () => {
  const start = o => startServer(o).then(async s => { const admin = await s.setupAdmin(); return [await frames(s, '/', admin.cookie), (await s.put('/api/settings/general', { videoEmbeds: 'youtube,vimeo' }, admin.cookie)).status]; });
  const env = v => start({ env: { VIDEO_EMBEDS: v } }), file = v => start({ files: { 'settings.json': { videoEmbeds: v } } });
  assert.deepEqual(await Promise.all([env('off'), env('Vimeo'), env('vimeo, youtube'), env("'self' * data: ; script-src *"), env('true'), env('constructor,__proto__'), file('*'), file(['youtube'])]),
    [["'none'", 409], [VI, 409], [`${YT} ${VI}`, 409], ["'none'", 409], [`${YT} ${VI}`, 409], ["'none'", 409], ["'none'", 200], [`${YT} ${VI}`, 200]]);
});

test('PeerTube: only servers an administrator has entered', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), set = v => s.put('/api/settings/general', { videoEmbeds: v }, admin.cookie), now = async () => (await s.get('/api/me', admin.cookie)).body.videoEmbeds;
  assert.equal(await now(), 'youtube,vimeo', 'none by default');
  assert.equal((await set(' https://Video.Example.org/w/abc, vimeo  tube.example.com,video.example.org ')).status, 200);
  assert.equal(await now(), 'vimeo,video.example.org,tube.example.com');
  assert.equal(await frames(s, '/', admin.cookie), `${VI} ${PT} https://tube.example.com/videos/embed/`);
  assert.equal(await frames(s, '/login'), "'none'");
  assert.match((await set('video.example.org,no-server')).body.error, /no-server/);
  assert.equal((await set('t\u00fcbe.example')).status, 200);
  assert.equal(await now(), new URL('https://t\u00fcbe.example').hostname);
  await s.stop();
  const later = await startServer({ dir: s.dir, env: { SECRET_KEY: s.key, VIDEO_EMBEDS: 'video.example.org nonsense *' } });
  assert.equal(await frames(later, '/', admin.cookie), PT);
});

test('Names of servers can not add anything to the security policy', () => {
  for (const x of [' ', ';', "'", '"', '*', ',', '/', '\\', '\n', '%3b', '\u2028', ':', '@', '?', '#', '<', '|']) for (const host of [`a${x}b.example.org`, `${x}example.org`, `example.org${x}script-src`]) {
    assert.equal(platformOf(host), null, JSON.stringify(host));
    for (const k of readAllowed(host).allowed) assert.match(platformOf(k).frame, /^https:\/\/[a-z0-9.-]+\/videos\/embed\/$/);
  }
  for (const k of ['constructor', '__proto__', 'toString', 'off', 'youtube.com', 'player.vimeo.com', 'a.b', '1.2.3.4', '-a.example', 'a-.example', '.example.org', 'a..example.org', '']) assert.equal(platformOf(k), null, k);
});
