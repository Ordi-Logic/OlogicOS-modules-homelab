# netbird (Homelab) — VPN maillé NetBird

Référence : `docs/modules/netbird.md`.

- **Machines cibles** : seulement des machines Linux ou hôtes Docker déjà déclarés (`backend/hosts.js`), jamais d'identifiants dans l'instance. `ctx.federation` / `ctx.dockerHosts` ne filtrent pas par utilisateur : déploiement et installation `ssh`/`docker` restent **admin**.
- **Ressources NetBird** : une seule table (`backend/resources.js`) sert routes et MCP ; l'affichage correspondant est dans `ui/defs.ts`. `secret` = champ jamais rendu à l'IA.
- **Pile** (`backend/stack.js`) : générateur unique pour Compose et API Docker, versions dans `VERSIONS`. Avant de monter de version, comparer avec `getting-started.sh` de la nouvelle version.
- **Clés d'enrôlement** : usage unique, 24 h, par `stdin` (Linux) ou fichier supprimé (Windows).
- Tests : `test/netbird.test.js` (REST, SSH, Docker, WinRM simulés), `ui/netbird.test.tsx`. Aucun essai sur un vrai serveur NetBird à ce jour.
