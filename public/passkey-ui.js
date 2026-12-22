// Passkeys im Browser (WebAuthn) – genutzt von der Login-Seite und von „Mein Konto“.
window.Passkey = (() => {
  const { tx } = window.MDN_I18N;
  const dec = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const enc = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const ids = list => (list || []).map(c => ({ ...c, id: dec(c.id) }));
  // Browser bieten Passkeys nur über HTTPS (oder auf localhost) an
  const supported = () => window.isSecureContext && !!window.PublicKeyCredential && !!navigator.credentials;

  async function run(fn) {
    if (!supported()) throw new Error(tx('Passkeys funktionieren nur über HTTPS und in einem aktuellen Browser.'));
    try { return await fn(); }
    catch (e) {
      throw new Error({
        NotAllowedError: tx('Abgebrochen oder Zeit abgelaufen. Bitte versuch es noch einmal.'),
        InvalidStateError: tx('Auf diesem Gerät gibt es schon einen Passkey für dein Konto.'),
        SecurityError: tx('Passkeys funktionieren unter dieser Adresse nicht.'),
        NotSupportedError: tx('Dieses Gerät unterstützt keine passenden Passkeys.'),
        ConstraintError: tx('Dieses Gerät kann keinen Passkey mit Fingerabdruck, Gesicht oder PIN speichern.'),
      }[e.name] || `${tx('Der Passkey konnte nicht benutzt werden:')} ` + e.message);
    }
  }
  const create = o => run(async () => {
    const c = await navigator.credentials.create({ publicKey: { ...o, challenge: dec(o.challenge), user: { ...o.user, id: dec(o.user.id) }, excludeCredentials: ids(o.excludeCredentials) } });
    return { id: enc(c.rawId), clientDataJSON: enc(c.response.clientDataJSON), attestationObject: enc(c.response.attestationObject), transports: c.response.getTransports ? c.response.getTransports() : [] };
  });
  const get = o => run(async () => {
    const c = await navigator.credentials.get({ publicKey: { ...o, challenge: dec(o.challenge), allowCredentials: ids(o.allowCredentials) } }), r = c.response;
    return { id: enc(c.rawId), clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature), userHandle: r.userHandle && r.userHandle.byteLength ? enc(r.userHandle) : null };
  });
  // Vorschlag für den Namen, damit man mehrere Passkeys auseinanderhalten kann
  function deviceName() {
    const ua = navigator.userAgent;
    return (/iPhone/.test(ua) && 'iPhone') || (/iPad/.test(ua) && 'iPad') || (/Android/.test(ua) && 'Android') || (/Windows/.test(ua) && 'Windows') || (/Mac/.test(ua) && 'Mac') || (/Linux/.test(ua) && 'Linux') || 'Passkey';
  }
  return { supported, create, get, deviceName };
})();
