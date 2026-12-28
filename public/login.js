(async () => {
  const { tx } = window.MDN_I18N;
  const $ = s => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  // only paths on this site – “//…” and “/\…” would be other addresses
  const next = /^\/(?![\/\\])[^\\\s]*$/.test(params.get('next') || '') ? params.get('next') : '/';
  const showErr = msg => { $('#err').textContent = msg; $('#err').hidden = !msg; };
  // Messages come from the server (cookie) or from this page itself (sessionStorage), never from the address:
  // otherwise anyone could show their own text on the login page with a link.
  const cookieMsg = (document.cookie.split('; ').find(c => c.startsWith('mdn_msg=')) || '').slice(8);
  if (cookieMsg) {
    document.cookie = 'mdn_msg=; Path=/login; Max-Age=0; SameSite=Lax';
    try { showErr(decodeURIComponent(cookieMsg)); } catch {}
  }
  try { const m = sessionStorage.getItem('mdn-login-msg'); if (m) { sessionStorage.removeItem('mdn-login-msg'); showErr(m); } } catch {}

  let cfg;
  try { cfg = await (await fetch('/auth/config')).json(); }
  catch { showErr(tx('Server not reachable.')); return; }

  // Hint if the page was opened via a different address than the one in BASE_URL
  if (cfg.baseUrl && cfg.origin && cfg.baseUrl.replace(/\/+$/, '') !== cfg.origin && cfg.oidc) {
    $('#hint').hidden = false;
    $('#hint').textContent = tx`Note: SSO is configured for ${cfg.baseUrl} – you are currently using ${cfg.origin}.`;
  }

  if (cfg.oidc) {
    $('#ssoBox').hidden = false;
    $('#ssoLabel').textContent = tx`Sign in with ${cfg.oidc.name}`;
    $('#ssoBtn').href = '/auth/oidc/start?next=' + encodeURIComponent(next);
  }

  // One-time link from an administrator: say which account it is for, then continue at the provider. If it doesn't work, the normal page follows.
  if (params.has('link')) {
    const token = location.hash.slice(1);
    try {
      const { username } = await post('/auth/link', { token });
      $('#title').textContent = tx('Link your account');
      $('#sub').textContent = tx`Sign in with ${cfg.oidc.name} once. After that, the account “${username}” in MD Notes belongs to you.`;
      $('#orLine').hidden = true;
      $('#ssoBtn').onclick = async e => {
        e.preventDefault(); showErr('');
        try { location.href = (await post('/auth/link/start', { token })).url; } catch (x) { showErr(x.message); }
      };
      return;
    } catch (e) { showErr(e.message); }
  }

  // passkeys: as the second step or to set one up · passkeyLogin: sign in directly, without username and password
  // start: passwords are turned off, yours only serves to set up the first passkey
  const K = window.Passkey, passkeys = cfg.passkeys && K.supported();
  const passkeyError = cfg.passkeyProblem || (cfg.start && !K.supported() ? tx('Passkeys only work over HTTPS and in an up-to-date browser.') : '');
  if (passkeyError) showErr(passkeyError);
  if (cfg.passkeyLogin && K.supported() && !cfg.setup) {
    $('#pkBox').hidden = false; $('#orLine').hidden = true;
    if (!cfg.password) $('#pkBox .or').hidden = true;
    $('#pkBtn').onclick = async () => {
      showErr(''); $('#pkBtn').disabled = true;
      try { await post('/auth/passkey/login', { passkey: await K.get(await post('/auth/passkey/options', {})) }); await finish(); }
      catch (e) { showErr(e.message); } finally { $('#pkBtn').disabled = false; }
    };
  }

  const firstAdmin = () => (cfg.oidc.adminGroup ? tx`With ${cfg.oidc.name}, only members of the administrator group become administrators.`
    : tx`Whoever signs in with ${cfg.oidc.name} first becomes the administrator.`);
  if (cfg.setup && !(cfg.password || cfg.start && !passkeyError)) {
    if (cfg.oidc) $('#sub').textContent = firstAdmin();
    else if (!passkeyError) showErr(tx('Only SSO is allowed here, but it is not set up. Please check the settings on the server.'));
    $('#orLine').hidden = true;
  } else if (cfg.setup) {
    $('#title').textContent = tx('Setup');
    $('#sub').textContent = tx('Create the first administrator.');
    $('#setupFields').hidden = $('#setupFields2').hidden = false;
    $('#password').autocomplete = 'new-password';
    $('#submit').textContent = tx('Create administrator');
    $('#form').hidden = false;
    if (cfg.start) {
      $('#hint').hidden = false;
      $('#hint').textContent = tx('You only need the password until your passkey is set up in the next step.');
    }
    if (cfg.oidc) {
      $('#orLine').textContent = tx('or directly via SSO');
      $('#hint').hidden = false;
      $('#hint').textContent = firstAdmin();
    }
  } else if (cfg.password) {
    $('#form').hidden = false;
  } else if (cfg.start && !passkeyError) {
    if (!cfg.oidc) $('#sub').textContent = tx('Sign in with your passkey.');
    $('#startBtn').hidden = false;
    $('#startBtn').onclick = () => {
      $('#startBtn').hidden = true; $('#form').hidden = $('#pkBox .or').hidden = false; showErr('');
      $('#sub').textContent = tx('With your password you set up your first passkey. After that, the password is deleted.');
      $('#submit').textContent = tx('Continue'); $('#username').focus();
    };
  } else if (cfg.oidc) {
    $('#sub').textContent = tx`Sign in with your ${cfg.oidc.name} account.`;
    $('#orLine').hidden = true;
  }
  if (!$('#form').hidden) setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) $(cfg.setup ? '#name' : '#username').focus(); }, 50);   // never take the cursor away from a field

  $('#form').addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    const body = { username: $('#username').value.trim(), password: $('#password').value };
    if (cfg.setup) {
      if (body.password !== $('#password2').value) return showErr(tx('The passwords do not match.'));
      body.name = $('#name').value.trim();
    }
    $('#submit').disabled = true;
    try {
      const d = await post(cfg.setup ? '/auth/setup' : '/auth/login', body);
      $('#password').value = ''; if ($('#password2')) $('#password2').value = '';
      if (d.step) showStep2(d); else await finish();
    } catch (err) {
      showErr(err.message);
      $('#password').select();
    } finally { $('#submit').disabled = false; }
  });

  async function post(url, body) {
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MDN': '1' }, body: JSON.stringify(body) }); }
    catch { throw new Error(tx('Server not reachable.')); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || tx('Sign-in failed')), { status: r.status });
    return d;
  }

  // ---------- Step 2: code from the app, passkey or recovery code (or first-time setup) ----------
  const T = window.TotpUI;
  const head = (title, sub) => { $('#title').textContent = title; $('#sub').textContent = sub; };
  let onStep2 = null, busy = false;
  $('#step2').addEventListener('submit', e => { e.preventDefault(); if (onStep2 && !busy) onStep2(); });
  $('#step2Back').onclick = () => location.reload();

  function showStep2(d) {
    $('#form').hidden = $('#pkBox').hidden = $('#ssoBox').hidden = $('#hint').hidden = $('#startBtn').hidden = true;
    $('#step2').hidden = $('#step2Back').hidden = false;
    if (d.step === 'setup') showSetup(d); else if (d.step === 'passkey') showFirstPasskey(d); else showCode(d);
  }
  // data: returns what goes to the server (code or passkey) · input: field that is cleared after an error
  async function send(token, data, after, input) {
    if (busy) return;
    busy = true; showErr(''); $('#step2Btn').disabled = true;
    try { await after(await post('/auth/2fa', { token, ...await data() })); }
    catch (err) {
      if (err.status === 410) {   // ticket expired or too many attempts → start over
        try { sessionStorage.setItem('mdn-login-msg', err.message); } catch {}
        location.href = '/login?error=1' + (next !== '/' ? '&next=' + encodeURIComponent(next) : ''); return;
      }
      showErr(err.message); if (input) { input.value = ''; input.focus(); }
    } finally { busy = false; if (onStep2) $('#step2Btn').disabled = false; }
  }
  const sendCode = (token, after) => { const i = $('#code'); return send(token, () => ({ code: i.value }), after, i); };
  const options = token => post('/auth/passkey/options', { token });
  // Other ways as links below the button
  function links(list) {
    $('#step2Alt').replaceChildren(...list.map(([text, go]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'linkbtn'; b.textContent = text; b.onclick = () => { if (!busy) go(); };
      return b;
    }));
  }
  function showCode(d) {
    const body = $('#step2Body'), btn = $('#step2Btn');
    const done = async r => {
      if (r.step === 'passkey') return showFirstPasskey(r);
      if (r.usedRecovery) try { sessionStorage.setItem('mdn-recovery-left', String(r.recoveryLeft)); } catch {}
      await finish();
    };
    const ways = {
      app: d.totp && { link: tx('Enter a code from the app'), sub: tx('Enter the 6-digit code from your authenticator app.'), html: () => T.codeInput('code', 'Code'), btn: tx('Sign in'), go: () => sendCode(d.token, done) },
      passkey: d.passkey && passkeys && { link: tx('Use a passkey'), sub: tx('Confirm the sign-in with your passkey.'), html: () => '', btn: tx('Confirm with passkey'),
        go: () => send(d.token, async () => ({ passkey: await K.get(await options(d.token)) }), done) },
      recovery: d.recoveryLeft && { link: tx('Use a recovery code'), sub: tx('Enter one of your recovery codes.'), btn: tx('Sign in'), go: () => sendCode(d.token, done),
        html: () => `<label for="code">${tx('Recovery code')}</label><input id="code" class="tf-rec" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="xxxx-xxxx-xxxx" maxlength="20" required>` },
    };
    const names = Object.keys(ways).filter(k => ways[k]);
    if (!names.length) {
      head(tx('Confirm'), tx('Your passkey can’t be used at this address or in this browser, and you have no recovery codes left. Ask an administrator to reset your 2FA.'));
      btn.hidden = true; return;
    }
    const draw = name => {
      const w = ways[name];
      showErr(''); head(tx('Confirm'), w.sub);
      body.innerHTML = w.html(); btn.textContent = w.btn; onStep2 = w.go;
      if (name === 'app') T.bindCode($('#code'), w.go);
      links(names.filter(n => n !== name).map(n => [ways[n].link, () => draw(n)]));
      setTimeout(() => ($('#code') || btn).focus(), 30);
    };
    draw(names[0]);
  }
  // Passwords are turned off: the first passkey replaces the password
  function showFirstPasskey(d) {
    showErr(''); links([]);
    head(tx('Set up a passkey'), tx('From now on you sign in with your fingerprint, face, PIN or security key. After this, your password is deleted.'));
    $('#step2Body').innerHTML = '';
    $('#step2Btn').textContent = tx('Set up a passkey');
    onStep2 = () => send(d.token, async () => ({ passkey: await K.create(await options(d.token)), name: K.deviceName() }), finish);
  }
  // The second factor is required but not set up yet: authenticator app or passkey
  function showSetup(d) {
    const body = $('#step2Body'), btn = $('#step2Btn');
    const done = r => showRecovery(r.recovery, d.account);
    const app = () => {
      showErr(''); head(tx('Two-factor authentication'), tx('To protect your account, signing in needs a second step. Set it up once, done.'));
      body.innerHTML = T.setupHtml(d, 'code');
      T.bindSetup(body, d);
      onStep2 = () => sendCode(d.token, done); T.bindCode($('#code'), onStep2);
      btn.textContent = tx('Set up');
      links(d.passkey && passkeys ? [[tx('Set up a passkey instead'), key]] : []);
    };
    const key = () => {
      showErr(''); head(tx('Set up a passkey'), tx('Instead of a code, you confirm the sign-in with your fingerprint, face, PIN or security key.'));
      body.innerHTML = '';
      onStep2 = () => send(d.token, async () => ({ passkey: await K.create(await options(d.token)), name: K.deviceName() }), done);
      btn.textContent = tx('Set up a passkey');
      links([[tx('Set up an authenticator app instead'), app]]);
    };
    app();
  }
  function showRecovery(codes, account) {
    head(tx('Recovery codes'), tx('Two-factor authentication is set up.'));
    const body = $('#step2Body'), btn = $('#step2Btn');
    $('#step2Back').hidden = true; links([]);
    body.innerHTML = T.recoveryHtml(codes);
    btn.textContent = tx('Continue to MD Notes');
    onStep2 = null;
    setTimeout(() => {
      T.bindRecovery(body, codes, account, btn);
      onStep2 = async () => { try { await finish(); } catch (e) { showErr(e.message); } };
    }, 0);
    scrollTo(0, 0);
  }
  async function finish() {
    // Check whether the browser really saved the session cookie
    const me = await fetch('/api/me', { cache: 'no-store' });
    if (me.status === 401) {
      throw new Error(`${tx('You were signed in, but your browser did not save it (cookie).')} `
        + (location.protocol === 'http:' ? tx('Usually this is because the page is opened over http:// but the server expects HTTPS (COOKIE_SECURE=true). Open the page over https:// or remove COOKIE_SECURE.') : tx('Please allow cookies for this page.')));
    }
    location.href = next;
  }
})();
