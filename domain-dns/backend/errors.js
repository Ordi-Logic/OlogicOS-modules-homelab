// Erreurs du module : seuls des CODES bornés sortent (jamais le texte du fournisseur, une URL ou un secret).
export class DnsError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

export function statusCode(status) {
  if (status === 401) return 'AUTH';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'conflict';
  if (status === 429) return 'RATE_LIMIT';
  if (status === 400 || status === 422) return 'invalid_request';
  return `http_${Number(status) || 0}`;
}
