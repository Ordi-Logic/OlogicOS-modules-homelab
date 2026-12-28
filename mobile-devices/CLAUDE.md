# mobile-devices

Téléphones Android appairés (une instance par téléphone, hors quota : `instanceQuota`). Protocole de l'application : `docs/modules/mobile-devices.md`.

- **Instances privées** : le cœur ne filtre pas les routes de module. Toute route qui lit ou modifie un téléphone passe par `canSee` / `canManage` (`backend/routes.js`).
- Routes publiques : `/pair` (code à usage unique, haché) et `/device/*` (jeton d'appareil, seul son SHA-256 est en base). Réponse 401 uniforme.
- Aucune donnée personnelle (position, SSID) dans les logs ni dans les charges d'événements.
- Envoi vers le téléphone : toujours par `hub.enqueue` (`backend/hub.js`), qui revérifie le jeton avant d'écrire ; agir sur un téléphone exige `canManage` (routes) ou `mayCommand` (MCP).
- Job `presence` : hors ligne = `degraded`, jamais `down` (le planificateur espacerait les passages).
