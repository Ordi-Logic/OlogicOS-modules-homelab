## À quoi sert ce module
**Immich** supervise votre photothèque : statistiques, albums, utilisateurs, bibliothèques externes et files de traitement.

## Mise en route
1. Dans Immich, créez une clé API (administrateur pour voir les statistiques globales).
2. Ajoutez une instance avec l'URL et la clé, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble
Photos, vidéos, espace utilisé, disque et quotas par utilisateur.

### Albums
Créer et supprimer des albums (les photos sont conservées).

### Utilisateurs
Créer un compte (mot de passe de 8 caractères minimum) ou le supprimer ; les données sont purgées après le délai de rétention d'Immich.

### Bibliothèques
Analyser ou retirer une bibliothèque externe (les fichiers sources ne sont pas touchés).

### Jobs
Miniatures, métadonnées, conversion vidéo, visages, doublons… : lancer, mettre en pause, reprendre, vider la file ou purger les échecs.

### Widget
Photos, vidéos, stockage et jobs ; vue agrégée de plusieurs serveurs.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL d'Immich, Clé API | Accès au serveur. |
| Ignorer les erreurs de certificat TLS | Activé par défaut. |
| Intervalle de collecte (s) | 30 par défaut. |
| Seuil d'alerte stockage (%) | 90 par défaut. |

## Dépannage
- **Statistiques indisponibles** : la clé doit appartenir à un administrateur.
- **Saisissez la clé API** : nécessaire après un changement d'URL.
- **Requête refusée** : vérifiez les permissions de la clé.
