## À quoi sert ce module
**Cloudflare** gère vos zones et enregistrements DNS, le DNS dynamique, le cache, la sécurité de zone, les tunnels et le journal d'audit.

## Mise en route
1. Dans Cloudflare, créez un jeton à portée limitée : `Zone:Read` et `DNS:Edit`, plus selon l'usage Cache Purge, Zone Settings:Edit, Analytics:Read et Cloudflare Tunnel:Read.
2. Ajoutez une instance avec ce jeton et, pour les tunnels et l'audit, l'identifiant de compte.
3. **Tester la connexion**.

## Fonctionnalités
### Zones et enregistrements DNS
Liste des zones (avec l'expiration du jeton). Ajouter, modifier, supprimer des enregistrements ; filtre par type ou contenu ; TTL `1` = automatique ; option proxy (orange).

### Réglages & cache
Mode SSL/TLS, HTTPS forcé, mode développement, niveau de sécurité, version TLS minimale, DNSSEC. Purge de tout le cache ou d'URL précises.

### Analytics, Tunnels, Sécurité & audit
Requêtes DNS par type et code de réponse, état des tunnels, règles de pare-feu et journal d'audit. La période disponible dépend de votre offre.

### DDNS
Détecte l'IP publique, **Vérifier (sans modifier)** ou **Synchroniser maintenant**.

### Widget
Zones, enregistrements, tunnels et état du DDNS.

## Configuration
| Champ | Rôle |
| --- | --- |
| Jeton API Cloudflare | Accès à l'API. |
| Identifiant de compte | 32 caractères hexadécimaux, facultatif. |
| Intervalle de collecte (s) | 300 par défaut. |
| Activer le DDNS | Désactivé par défaut. |
| Enregistrements suivis | Noms complets séparés par des virgules ; ils doivent déjà exister. |
| Mettre à jour les AAAA | Pour l'IPv6. |

## Dépannage
- Délai dépassé (`TIMEOUT`) ou connexion impossible : les lectures et mises à jour sont retentées automatiquement deux fois ; une création ou une suppression ne l'est jamais (vérifiez le résultat avant de recommencer).
- **Identifiant de compte manquant** : requis pour les tunnels et l'audit.
- **Analytics indisponibles** : ajoutez `Zone → Analytics → Read` au jeton.
- **Limite de requêtes atteinte** : augmentez l'intervalle de collecte.
- **Ce type ne peut pas être proxifié** : seuls certains types le permettent.
- **Mode Under Attack** : repassez à « Moyen » après l'incident.
