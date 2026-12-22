// Bausteine für die Zwei-Faktor-Anmeldung – genutzt von der Login-Seite und von „Mein Konto“.
// Der QR-Code entsteht hier im Browser (vendor/qrcode.js), der Schlüssel geht also an keinen fremden Dienst.
window.TotpUI = (() => {
  const { tx, locale } = window.MDN_I18N;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function qrSvg(text) {
    const qr = qrcode(0, 'L')   /* wenig Felder = leichter zu scannen; am Bildschirm wird nichts beschädigt */;
    qr.addData(text); qr.make();
    const n = qr.getModuleCount(), q = 4;   // 4 Felder heller Rand – ohne ihn erkennen viele Kameras den Code nicht
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
    const size = n + 2 * q;
    // immer Schwarz auf Weiß, auch in dunklen Designs
    return `<svg class="tf-qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${tx('QR-Code für die Authenticator-App')}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    // ohne HTTPS gibt es navigator.clipboard nicht
    const t = document.createElement('textarea');
    t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    t.remove(); return ok;
  }
  function flash(btn, text) { const old = btn.textContent; btn.textContent = text; setTimeout(() => { btn.textContent = old; }, 1600); }

  const codeInput = (id, label) => `<label for="${id}">${label}</label>
    <input id="${id}" class="tf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" spellcheck="false" required>`;

  // Einrichtung: QR-Code, Schlüssel zum Abtippen, erster Code
  function setupHtml(info, inputId) {
    const key = info.secret.replace(/(.{4})/g, '$1 ').trim();
    return `<ol class="tf-steps">
        <li>${tx('Öffne eine Authenticator-App auf deinem Handy, z. B. Aegis, 2FAS, Google oder Microsoft Authenticator. Viele Passwortmanager können das auch.')}</li>
        <li>${tx('Scanne diesen QR-Code:')}
          <div class="tf-qrbox">${qrSvg(info.uri)}</div>
          <a class="tf-open" href="${esc(info.uri)}">${tx('Auf diesem Gerät in der App öffnen</a>')}
          <details class="tf-manual"><summary>${tx('Scannen geht nicht? Schlüssel eintippen')}</summary>
            <div class="tf-key"><code>${esc(key)}</code><button type="button" class="btn sm" data-copykey>${tx('Kopieren')}</button></div>
            ${tx`<small>Konto: ${esc(info.account)} · zeitbasiert, 6 Ziffern, 30 Sekunden</small>`}</details></li>
        <li>${codeInput(inputId, tx('Gib den Code ein, den die App jetzt anzeigt:'))}</li>
      </ol>`;
  }
  function bindSetup(root, info) {
    const b = root.querySelector('[data-copykey]');
    b.onclick = async () => flash(b, await copy(info.secret) ? tx('Kopiert') : tx('Bitte markieren'));
  }
  // Ziffern-Feld: nur Ziffern, nach der sechsten automatisch absenden
  function bindCode(input, submit) {
    input.addEventListener('input', () => {
      const v = input.value.replace(/\D/g, '').slice(0, 6);
      if (v !== input.value) input.value = v;
      if (v.length === 6) submit();
    });
  }

  function recoveryHtml(codes) {
    return `<p class="tf-text">${tx`Mit diesen Codes kommst du in dein Konto, wenn du dein Handy verlierst. <b>Jeder Code gilt einmal.</b>
        Bewahre sie getrennt vom Handy auf, z. B. ausgedruckt oder im Passwortmanager. Sie werden nur jetzt angezeigt.`}</p>
      <div class="tf-codes">${codes.map(c => `<code>${esc(c)}</code>`).join('')}</div>
      <div class="tf-row"><button type="button" class="btn" data-copycodes>${tx('Kopieren')}</button><button type="button" class="btn" data-savecodes>${tx('Herunterladen')}</button></div>
      <label class="tf-check"><input type="checkbox" data-kept> ${tx('Ich habe die Codes sicher aufbewahrt')}</label>`;
  }
  function bindRecovery(root, codes, account, doneBtn) {
    const text = `${tx`MD Notes – Wiederherstellungscodes für ${account}\nAdresse: ${location.origin}\nErstellt: ${new Date().toLocaleDateString(locale)}\nJeder Code gilt einmal.\n\n${codes.join('\n')}`}\n`;
    const cp = root.querySelector('[data-copycodes]'), sv = root.querySelector('[data-savecodes]'), ck = root.querySelector('[data-kept]');
    cp.onclick = async () => flash(cp, await copy(text) ? tx('Kopiert') : tx('Bitte markieren'));
    sv.onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      a.download = tx('mdnotes-wiederherstellungscodes.txt');
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      flash(sv, tx('Gespeichert'));
    };
    doneBtn.disabled = true;
    ck.onchange = () => { doneBtn.disabled = !ck.checked; };
  }
  return { qrSvg, setupHtml, bindSetup, bindCode, codeInput, recoveryHtml, bindRecovery };
})();
