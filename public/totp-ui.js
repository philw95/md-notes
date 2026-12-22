// Building blocks for two-factor authentication – used by the login page and by “My account”.
// The QR code is created here in the browser (vendor/qrcode.js), so the key is not sent to any third-party service.
window.TotpUI = (() => {
  const { tx, locale } = window.MDN_I18N;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function qrSvg(text) {
    const qr = qrcode(0, 'L')   /* few modules = easier to scan; nothing gets damaged on a screen */;
    qr.addData(text); qr.make();
    const n = qr.getModuleCount(), q = 4;   // 4 modules of light margin – without it many cameras don't recognise the code
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
    const size = n + 2 * q;
    // always black on white, even in dark designs
    return `<svg class="tf-qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${tx('QR code for the authenticator app')}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    // navigator.clipboard does not exist without HTTPS
    const t = document.createElement('textarea');
    t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    t.remove(); return ok;
  }
  function flash(btn, text) { const old = btn.textContent; btn.textContent = text; setTimeout(() => { btn.textContent = old; }, 1600); }

  const codeInput = (id, label) => `<label for="${id}">${label}</label>
    <input id="${id}" class="tf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" spellcheck="false" required>`;

  // Setup: QR code, key to type in, first code
  function setupHtml(info, inputId) {
    const key = info.secret.replace(/(.{4})/g, '$1 ').trim();
    return `<ol class="tf-steps">
        <li>${tx('Open an authenticator app on your phone, e.g. Aegis, 2FAS, Google or Microsoft Authenticator. Many password managers can do this too.')}</li>
        <li>${tx('Scan this QR code:')}
          <div class="tf-qrbox">${qrSvg(info.uri)}</div>
          <a class="tf-open" href="${esc(info.uri)}">${tx('Open in the app on this device</a>')}
          <details class="tf-manual"><summary>${tx('Can’t scan? Type in the key')}</summary>
            <div class="tf-key"><code>${esc(key)}</code><button type="button" class="btn sm" data-copykey>${tx('Copy')}</button></div>
            ${tx`<small>Account: ${esc(info.account)} · time-based, 6 digits, 30 seconds</small>`}</details></li>
        <li>${codeInput(inputId, tx('Enter the code the app is showing now:'))}</li>
      </ol>`;
  }
  function bindSetup(root, info) {
    const b = root.querySelector('[data-copykey]');
    b.onclick = async () => flash(b, await copy(info.secret) ? tx('Copied') : tx('Please select it'));
  }
  // Digit field: digits only, submits automatically after the sixth
  function bindCode(input, submit) {
    input.addEventListener('input', () => {
      const v = input.value.replace(/\D/g, '').slice(0, 6);
      if (v !== input.value) input.value = v;
      if (v.length === 6) submit();
    });
  }

  function recoveryHtml(codes) {
    return `<p class="tf-text">${tx`These codes get you into your account if you lose your phone. <b>Each code works once.</b>
        Keep them separate from your phone, e.g. printed or in a password manager. They are only shown now.`}</p>
      <div class="tf-codes">${codes.map(c => `<code>${esc(c)}</code>`).join('')}</div>
      <div class="tf-row"><button type="button" class="btn" data-copycodes>${tx('Copy')}</button><button type="button" class="btn" data-savecodes>${tx('Download')}</button></div>
      <label class="tf-check"><input type="checkbox" data-kept> ${tx('I have stored the codes safely')}</label>`;
  }
  function bindRecovery(root, codes, account, doneBtn) {
    const text = `${tx`MD Notes – recovery codes for ${account}\nAddress: ${location.origin}\nCreated: ${new Date().toLocaleDateString(locale)}\nEach code works once.\n\n${codes.join('\n')}`}\n`;
    const cp = root.querySelector('[data-copycodes]'), sv = root.querySelector('[data-savecodes]'), ck = root.querySelector('[data-kept]');
    cp.onclick = async () => flash(cp, await copy(text) ? tx('Copied') : tx('Please select it'));
    sv.onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      a.download = tx('mdnotes-recovery-codes.txt');
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      flash(sv, tx('Saved'));
    };
    doneBtn.disabled = true;
    ck.onchange = () => { doneBtn.disabled = !ck.checked; };
  }
  return { qrSvg, setupHtml, bindSetup, bindCode, codeInput, recoveryHtml, bindRecovery };
})();
