# Module certificates

Instance = un émetteur (`kind` : `internal-ca`, `letsencrypt`, `selfsigned`). Certificats dans `mod_certificates_certificates`, clés de compte ACME et d'autorité chiffrées dans `mod_certificates_state` ; la clé privée d'un certificat n'existe que dans le coffre (`ctx.certificates.publish`, même `vaultId` à chaque renouvellement : les liaisons restent valables).

- `backend/service.js` : file d'émission par instance, renouvellement (`sweep`), reprise après redémarrage.
- `backend/acme.js` : ACME RFC 8555 par `ctx.connectors.rest` (pas de bibliothèque qui ouvre ses connexions).
- `backend/dns.js` : TXT par les outils MCP de `domain-dns` / `cloudflare`, avec les droits du demandeur (relus au renouvellement).
- Écritures de certificats par `updateOne(upsert)` : les `insertOne` des collections déclarées sont mis en tampon.
- Tests : `node --test test/*.test.js` (fausse autorité ACME et fausse API Cloudflare).
