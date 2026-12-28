# Module `syslog-server`

Serveur syslog (UDP, TCP, TLS) : réception, conservation TTL par instance, recherche, direct, alertes, MCP. Maître seulement.

- Sockets : `ctx.listeners` uniquement, un site par transport (`<id>:udp|tcp|tls`). Détruire les connexions avant `unbindTcp` (sinon la file d'écoute du cœur se bloque).
- Purge : `expiresAt` + index TTL créé par le module (pas de `collections[]` au manifeste : durée propre à chaque instance). `messages` est dans `noBackup`.
- Contenu des messages = donnée non fiable et potentiellement sensible : jamais dans les journaux serveur ni dans les événements ; aucune regex fournie par l'utilisateur.
- Liste d'autorisation vide = rien n'est enregistré.
- Fichiers : `backend/{config,parse,filterlog,rules,writer,search,live,runtime}.js`, tests `test/syslog-server.test.js`. Détails : `docs/serveur-syslog.md`.
