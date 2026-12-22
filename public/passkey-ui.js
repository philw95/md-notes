// Passkeys in the browser (WebAuthn) – used by the login page and by “My account”.
window.Passkey = (() => {
  const { tx } = window.MDN_I18N;
  const dec = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const enc = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const ids = list => (list || []).map(c => ({ ...c, id: dec(c.id) }));
  // Browsers only offer passkeys over HTTPS (or on localhost)
  const supported = () => window.isSecureContext && !!window.PublicKeyCredential && !!navigator.credentials;

  async function run(fn) {
    if (!supported()) throw new Error(tx('Passkeys only work over HTTPS and in an up-to-date browser.'));
    try { return await fn(); }
    catch (e) {
      throw new Error({
        NotAllowedError: tx('Cancelled or timed out. Please try again.'),
        InvalidStateError: tx('This device already has a passkey for your account.'),
        SecurityError: tx('Passkeys don’t work at this address.'),
        NotSupportedError: tx('This device does not support suitable passkeys.'),
        ConstraintError: tx('This device can’t store a passkey with fingerprint, face or PIN.'),
      }[e.name] || `${tx('The passkey could not be used:')} ` + e.message);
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
  // Suggested name so that several passkeys can be told apart
  function deviceName() {
    const ua = navigator.userAgent;
    return (/iPhone/.test(ua) && 'iPhone') || (/iPad/.test(ua) && 'iPad') || (/Android/.test(ua) && 'Android') || (/Windows/.test(ua) && 'Windows') || (/Mac/.test(ua) && 'Mac') || (/Linux/.test(ua) && 'Linux') || 'Passkey';
  }
  return { supported, create, get, deviceName };
})();
