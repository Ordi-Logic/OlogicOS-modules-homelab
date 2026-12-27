/** Erreur à code : seul le code sort du module (jamais de secret ni de réponse distante). */
export class CertError extends Error {
  constructor(code, statusCode = 400) { super(code); this.name = 'CertError'; this.code = code; this.statusCode = statusCode; }
}

/** Code exposable d'une erreur quelconque. */
export const codeOf = (e) => (typeof e?.code === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(e.code) ? e.code : 'error');
