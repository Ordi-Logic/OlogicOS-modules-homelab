# domain-dns

DNS, DNS dynamique et suivi d'expiration des domaines. 1 instance = 1 fournisseur + 1 compte. Aucune opération payante.

- **Adaptateurs** `backend/providers/*.js` (contrat dans `index.js`) : hôtes FIXES, un champ secret distinct par fournisseur (`config.provider` est `target: true`). Ajouter un fournisseur = adaptateur + `PROVIDERS` + champs/slot de `module.json` + `FIELDS` de `ui/Settings.tsx` + locales + aide.
- **Modèle commun** `records.js` : ensembles `{ name, type, ttl, values[] }`, valeurs en format « présentation ». Fournisseurs à identifiants : `group` / `syncValues`.
- **DDNS** `ddns.js` : zones = modifie l'existant seulement ; DynDNS/DuckDNS = envoi si IP ou config change, suspension sur code fatal, `911` = 30 min.
- **Suivi** `domains.js` : registraire (Route 53, GoDaddy) → RDAP (liste IANA, HTTPS, cache 24 h) → saisie manuelle.
- **Erreurs** : codes seulement (`errors.js`). Le jeton DuckDNS est dans l'URL : ne jamais la journaliser.
- **Non validé sur compte réel** (aucun adaptateur ne l'est encore). Les moins sûrs : easyDNS (formats repris de lego/easydns-mcp), DNS Made Easy (liste des domaines, pagination, PUT), GoDaddy (PAT sur les routes v1).
- **Tests** : `test/domain-dns.test.js`, `ui/domain-dns.test.tsx`.
