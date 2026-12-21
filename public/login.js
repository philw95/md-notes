(async () => {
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
  catch { showErr('Server nicht erreichbar.'); return; }

  // Hinweis, wenn die Seite über eine andere Adresse aufgerufen wird als in BASE_URL eingetragen
  if (cfg.baseUrl && cfg.origin && cfg.baseUrl.replace(/\/+$/, '') !== cfg.origin && cfg.oidc) {
    $('#hint').hidden = false;
    $('#hint').textContent = `Hinweis: SSO ist für ${cfg.baseUrl} eingerichtet – du nutzt gerade ${cfg.origin}.`;
  }

  if (cfg.oidc) {
    $('#ssoBox').hidden = false;
    $('#ssoLabel').textContent = `Mit ${cfg.oidc.name} anmelden`;
    $('#ssoBtn').href = '/auth/oidc/start?next=' + encodeURIComponent(next);
  }

  if (cfg.setup) {
    $('#title').textContent = 'Einrichtung';
    $('#sub').textContent = 'Lege den ersten Administrator an.';
    $('#setupFields').hidden = $('#setupFields2').hidden = false;
    $('#password').autocomplete = 'new-password';
    $('#submit').textContent = 'Administrator anlegen';
    $('#form').hidden = false;
    if (cfg.oidc) {
      $('#orLine').textContent = 'oder direkt per SSO';
      $('#hint').hidden = false;
      $('#hint').textContent = `Wer sich zuerst mit ${cfg.oidc.name} anmeldet, wird Administrator.`;
    }
  } else if (cfg.password) {
    $('#form').hidden = false;
  } else {
    $('#sub').textContent = `Melde dich mit deinem ${cfg.oidc ? cfg.oidc.name : ''}-Konto an.`;
  }
  if (!$('#form').hidden) setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) $(cfg.setup ? '#name' : '#username').focus(); }, 50);   // nie den Cursor aus einem Feld wegnehmen

  $('#form').addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    const body = { username: $('#username').value.trim(), password: $('#password').value };
    if (cfg.setup) {
      if (body.password !== $('#password2').value) return showErr('Die Passwörter stimmen nicht überein.');
      body.name = $('#name').value.trim();
    }
    $('#submit').disabled = true;
    try {
      const d = await post(cfg.setup ? '/auth/setup' : '/auth/login', body);
      $('#password').value = ''; if ($('#password2')) $('#password2').value = '';
      showStep2(d);
    } catch (err) {
      showErr(err.message);
      $('#password').select();
    } finally { $('#submit').disabled = false; }
  });

  async function post(url, body) {
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MDN': '1' }, body: JSON.stringify(body) }); }
    catch { throw new Error('Server nicht erreichbar.'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Anmeldung fehlgeschlagen'), { status: r.status });
    return d;
  }

  // ---------- Schritt 2: Code aus der Authenticator-App (oder erstmalige Einrichtung – Pflicht) ----------
  const T = window.TotpUI;
  const head = (title, sub) => { $('#title').textContent = title; $('#sub').textContent = sub; };
  let onStep2 = null, busy = false;
  $('#step2').addEventListener('submit', e => { e.preventDefault(); if (onStep2 && !busy) onStep2(); });
  $('#step2Back').onclick = () => location.reload();

  function showStep2(d) {
    $('#form').hidden = $('#ssoBox').hidden = $('#hint').hidden = true;
    $('#step2').hidden = $('#step2Back').hidden = false;
    if (d.step === 'setup') showSetup(d); else showCode(d);
  }
  async function send(token, input, after) {
    if (busy) return;
    busy = true; showErr(''); $('#step2Btn').disabled = true;
    try { await after(await post('/auth/2fa', { token, code: input.value })); }
    catch (err) {
      if (err.status === 410) {   // Ticket abgelaufen oder zu viele Versuche → von vorn
        try { sessionStorage.setItem('mdn-login-msg', err.message); } catch {}
        location.href = '/login?error=1' + (next !== '/' ? '&next=' + encodeURIComponent(next) : ''); return;
      }
      showErr(err.message); input.value = ''; input.focus();
    } finally { busy = false; if (onStep2) $('#step2Btn').disabled = false; }
  }
  function showCode(d) {
    head('Bestätigen', 'Gib den 6-stelligen Code aus deiner Authenticator-App ein.');
    const body = $('#step2Body'), alt = $('#useRecovery');
    const draw = recovery => {
      showErr('');
      body.innerHTML = recovery
        ? '<label for="code">Wiederherstellungscode</label><input id="code" class="tf-rec" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="xxxx-xxxx-xxxx" maxlength="20" required>'
        : T.codeInput('code', 'Code');
      const go = () => send(d.token, $('#code'), async r => {
        if (r.usedRecovery) try { sessionStorage.setItem('mdn-recovery-left', String(r.recoveryLeft)); } catch {}
        await finish();
      });
      onStep2 = go;
      if (!recovery) T.bindCode($('#code'), go);
      alt.textContent = recovery ? 'Doch den Code aus der App eingeben' : 'Wiederherstellungscode verwenden';
      alt.onclick = () => draw(!recovery);
      setTimeout(() => $('#code').focus(), 30);
    };
    alt.hidden = !d.recoveryLeft;
    $('#step2Btn').textContent = 'Anmelden';
    draw(false);
  }
  function showSetup(d) {
    head('Zwei-Faktor-Anmeldung', 'Zum Schutz deines Kontos brauchst du bei jeder Anmeldung zusätzlich einen Code. Einmal einrichten, fertig.');
    const body = $('#step2Body');
    body.innerHTML = T.setupHtml(d, 'code');
    T.bindSetup(body, d);
    const go = () => send(d.token, $('#code'), r => showRecovery(r.recovery, d.account));
    onStep2 = go; T.bindCode($('#code'), go);
    $('#step2Btn').textContent = 'Einrichten';
  }
  function showRecovery(codes, account) {
    head('Wiederherstellungscodes', 'Die Zwei-Faktor-Anmeldung ist eingerichtet.');
    const body = $('#step2Body'), btn = $('#step2Btn');
    $('#step2Back').hidden = true;
    body.innerHTML = T.recoveryHtml(codes);
    btn.textContent = 'Weiter zu MD Notes';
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
      throw new Error('Die Anmeldung hat geklappt, aber dein Browser hat sie nicht gespeichert (Cookie). '
        + (location.protocol === 'http:' ? 'Ursache ist meist, dass die Seite per http:// aufgerufen wird, der Server aber HTTPS erwartet (COOKIE_SECURE=true). Rufe die Seite über https:// auf oder entferne COOKIE_SECURE.' : 'Bitte Cookies für diese Seite erlauben.'));
    }
    location.href = next;
  }
})();
