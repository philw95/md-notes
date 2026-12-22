(async () => {
  const { tx } = window.MDN_I18N;
  const $ = s => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  // nur Pfade auf dieser Seite – „//…“ und „/\…“ wären fremde Adressen
  const next = /^\/(?![\/\\])[^\\\s]*$/.test(params.get('next') || '') ? params.get('next') : '/';
  const showErr = msg => { $('#err').textContent = msg; $('#err').hidden = !msg; };
  // Meldungen kommen vom Server (Cookie) oder von dieser Seite selbst (sessionStorage), nie aus der Adresse:
  // Sonst könnte jeder mit einem Link eigenen Text auf der Login-Seite anzeigen.
  const cookieMsg = (document.cookie.split('; ').find(c => c.startsWith('mdn_msg=')) || '').slice(8);
  if (cookieMsg) {
    document.cookie = 'mdn_msg=; Path=/login; Max-Age=0; SameSite=Lax';
    try { showErr(decodeURIComponent(cookieMsg)); } catch {}
  }
  try { const m = sessionStorage.getItem('mdn-login-msg'); if (m) { sessionStorage.removeItem('mdn-login-msg'); showErr(m); } } catch {}

  let cfg;
  try { cfg = await (await fetch('/auth/config')).json(); }
  catch { showErr(tx('Server nicht erreichbar.')); return; }

  // Hinweis, wenn die Seite über eine andere Adresse aufgerufen wird als in BASE_URL eingetragen
  if (cfg.baseUrl && cfg.origin && cfg.baseUrl.replace(/\/+$/, '') !== cfg.origin && cfg.oidc) {
    $('#hint').hidden = false;
    $('#hint').textContent = tx`Hinweis: SSO ist für ${cfg.baseUrl} eingerichtet – du nutzt gerade ${cfg.origin}.`;
  }

  if (cfg.oidc) {
    $('#ssoBox').hidden = false;
    $('#ssoLabel').textContent = tx`Mit ${cfg.oidc.name} anmelden`;
    $('#ssoBtn').href = '/auth/oidc/start?next=' + encodeURIComponent(next);
  }

  // Direkt mit Passkey anmelden – ohne Benutzername und Passwort
  const K = window.Passkey, passkeys = cfg.passkeys && K.supported();
  if (passkeys && !cfg.setup) {
    $('#pkBox').hidden = false; $('#orLine').hidden = true;
    $('#pkBtn').onclick = async () => {
      showErr(''); $('#pkBtn').disabled = true;
      try { await post('/auth/passkey/login', { passkey: await K.get(await post('/auth/passkey/options', {})) }); await finish(); }
      catch (e) { showErr(e.message); } finally { $('#pkBtn').disabled = false; }
    };
  }

  if (cfg.setup) {
    $('#title').textContent = tx('Einrichtung');
    $('#sub').textContent = tx('Lege den ersten Administrator an.');
    $('#setupFields').hidden = $('#setupFields2').hidden = false;
    $('#password').autocomplete = 'new-password';
    $('#submit').textContent = tx('Administrator anlegen');
    $('#form').hidden = false;
    if (cfg.oidc) {
      $('#orLine').textContent = tx('oder direkt per SSO');
      $('#hint').hidden = false;
      $('#hint').textContent = tx`Wer sich zuerst mit ${cfg.oidc.name} anmeldet, wird Administrator.`;
    }
  } else if (cfg.password) {
    $('#form').hidden = false;
  } else {
    $('#sub').textContent = tx`Melde dich mit deinem ${cfg.oidc ? cfg.oidc.name : ''}-Konto an.`;
  }
  if (!$('#form').hidden) setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) $(cfg.setup ? '#name' : '#username').focus(); }, 50);   // nie den Cursor aus einem Feld wegnehmen

  $('#form').addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    const body = { username: $('#username').value.trim(), password: $('#password').value };
    if (cfg.setup) {
      if (body.password !== $('#password2').value) return showErr(tx('Die Passwörter stimmen nicht überein.'));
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
    catch { throw new Error(tx('Server nicht erreichbar.')); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || tx('Anmeldung fehlgeschlagen')), { status: r.status });
    return d;
  }

  // ---------- Schritt 2: Code aus der App, Passkey oder Wiederherstellungscode (oder erstmalige Einrichtung) ----------
  const T = window.TotpUI;
  const head = (title, sub) => { $('#title').textContent = title; $('#sub').textContent = sub; };
  let onStep2 = null, busy = false;
  $('#step2').addEventListener('submit', e => { e.preventDefault(); if (onStep2 && !busy) onStep2(); });
  $('#step2Back').onclick = () => location.reload();

  function showStep2(d) {
    $('#form').hidden = $('#pkBox').hidden = $('#ssoBox').hidden = $('#hint').hidden = true;
    $('#step2').hidden = $('#step2Back').hidden = false;
    if (d.step === 'setup') showSetup(d); else showCode(d);
  }
  // data: liefert, was an den Server geht (Code oder Passkey) · input: Feld, das nach einem Fehler geleert wird
  async function send(token, data, after, input) {
    if (busy) return;
    busy = true; showErr(''); $('#step2Btn').disabled = true;
    try { await after(await post('/auth/2fa', { token, ...await data() })); }
    catch (err) {
      if (err.status === 410) {   // Ticket abgelaufen oder zu viele Versuche → von vorn
        try { sessionStorage.setItem('mdn-login-msg', err.message); } catch {}
        location.href = '/login?error=1' + (next !== '/' ? '&next=' + encodeURIComponent(next) : ''); return;
      }
      showErr(err.message); if (input) { input.value = ''; input.focus(); }
    } finally { busy = false; if (onStep2) $('#step2Btn').disabled = false; }
  }
  const sendCode = (token, after) => { const i = $('#code'); return send(token, () => ({ code: i.value }), after, i); };
  const options = token => post('/auth/passkey/options', { token });
  // Andere Wege als Links unter dem Knopf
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
      if (r.usedRecovery) try { sessionStorage.setItem('mdn-recovery-left', String(r.recoveryLeft)); } catch {}
      await finish();
    };
    const ways = {
      app: d.totp && { link: tx('Code aus der App eingeben'), sub: tx('Gib den 6-stelligen Code aus deiner Authenticator-App ein.'), html: () => T.codeInput('code', 'Code'), btn: tx('Anmelden'), go: () => sendCode(d.token, done) },
      passkey: d.passkey && passkeys && { link: tx('Passkey verwenden'), sub: tx('Bestätige die Anmeldung mit deinem Passkey.'), html: () => '', btn: tx('Mit Passkey bestätigen'),
        go: () => send(d.token, async () => ({ passkey: await K.get(await options(d.token)) }), done) },
      recovery: d.recoveryLeft && { link: tx('Wiederherstellungscode verwenden'), sub: tx('Gib einen deiner Wiederherstellungscodes ein.'), btn: tx('Anmelden'), go: () => sendCode(d.token, done),
        html: () => `<label for="code">${tx('Wiederherstellungscode')}</label><input id="code" class="tf-rec" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="xxxx-xxxx-xxxx" maxlength="20" required>` },
    };
    const names = Object.keys(ways).filter(k => ways[k]);
    if (!names.length) {
      head(tx('Bestätigen'), tx('Dein Passkey lässt sich unter dieser Adresse oder in diesem Browser nicht benutzen, und Wiederherstellungscodes hast du keine mehr. Bitte einen Administrator, deine 2FA zurückzusetzen.'));
      btn.hidden = true; return;
    }
    const draw = name => {
      const w = ways[name];
      showErr(''); head(tx('Bestätigen'), w.sub);
      body.innerHTML = w.html(); btn.textContent = w.btn; onStep2 = w.go;
      if (name === 'app') T.bindCode($('#code'), w.go);
      links(names.filter(n => n !== name).map(n => [ways[n].link, () => draw(n)]));
      setTimeout(() => ($('#code') || btn).focus(), 30);
    };
    draw(names[0]);
  }
  // Zweiter Faktor ist Pflicht, aber noch nicht eingerichtet: Authenticator-App oder Passkey
  function showSetup(d) {
    const body = $('#step2Body'), btn = $('#step2Btn');
    const done = r => showRecovery(r.recovery, d.account);
    const app = () => {
      showErr(''); head(tx('Zwei-Faktor-Anmeldung'), tx('Dein Konto braucht zum Schutz einen zweiten Schritt bei der Anmeldung. Einmal einrichten, fertig.'));
      body.innerHTML = T.setupHtml(d, 'code');
      T.bindSetup(body, d);
      onStep2 = () => sendCode(d.token, done); T.bindCode($('#code'), onStep2);
      btn.textContent = tx('Einrichten');
      links(d.passkey && passkeys ? [[tx('Stattdessen einen Passkey einrichten'), key]] : []);
    };
    const key = () => {
      showErr(''); head(tx('Passkey einrichten'), tx('Statt eines Codes bestätigst du die Anmeldung mit Fingerabdruck, Gesicht, PIN oder Sicherheitsschlüssel.'));
      body.innerHTML = '';
      onStep2 = () => send(d.token, async () => ({ passkey: await K.create(await options(d.token)), name: K.deviceName() }), done);
      btn.textContent = tx('Passkey einrichten');
      links([[tx('Lieber eine Authenticator-App einrichten'), app]]);
    };
    app();
  }
  function showRecovery(codes, account) {
    head(tx('Wiederherstellungscodes'), tx('Die Zwei-Faktor-Anmeldung ist eingerichtet.'));
    const body = $('#step2Body'), btn = $('#step2Btn');
    $('#step2Back').hidden = true; links([]);
    body.innerHTML = T.recoveryHtml(codes);
    btn.textContent = tx('Weiter zu MD Notes');
    onStep2 = null;
    setTimeout(() => {
      T.bindRecovery(body, codes, account, btn);
      onStep2 = async () => { try { await finish(); } catch (e) { showErr(e.message); } };
    }, 0);
    scrollTo(0, 0);
  }
  async function finish() {
    // Prüfen, ob der Browser das Sitzungs-Cookie wirklich gespeichert hat
    const me = await fetch('/api/me', { cache: 'no-store' });
    if (me.status === 401) {
      throw new Error(`${tx('Die Anmeldung hat geklappt, aber dein Browser hat sie nicht gespeichert (Cookie).')} `
        + (location.protocol === 'http:' ? tx('Ursache ist meist, dass die Seite per http:// aufgerufen wird, der Server aber HTTPS erwartet (COOKIE_SECURE=true). Rufe die Seite über https:// auf oder entferne COOKIE_SECURE.') : tx('Bitte Cookies für diese Seite erlauben.')));
    }
    location.href = next;
  }
})();
