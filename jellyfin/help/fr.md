## À quoi sert ce module
**Jellyfin** supervise vos serveurs : lectures en direct, transcodage, bibliothèques et tâches planifiées.

## Mise en route
1. Dans Jellyfin : Tableau de bord → Clés API, créez une clé.
2. Ajoutez une instance avec l'URL et la clé, puis **Tester la connexion**.

## Fonctionnalités
### Lectures en direct
Utilisateur, appareil, progression et mode (Direct Play, Direct Stream, transcodage matériel ou processeur). Pause, reprise, message à l'utilisateur ou arrêt du flux avec un message affiché au client.

### Bibliothèques & ajouts récents
Nombre de films, séries, épisodes et albums, dossiers virtuels et derniers ajouts. **Scanner les bibliothèques** lance l'analyse.

### Tâches planifiées & maintenance
État et dernière exécution de chaque tâche ; **Exécuter maintenant**.

### Widget
Flux en cours par mode ; vue agrégée de plusieurs serveurs.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL de base | Ex. `http://192.168.10.62:8096`. |
| Clé API | Clé créée dans Jellyfin. |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Intervalle de collecte (s) | 15 par défaut. |
| Alerter à partir de N transcodages | 3 par défaut. |

## Dépannage
- **Hors ligne** : serveur arrêté ou URL injoignable depuis OlogicOS.
- **Saisissez la clé API** : nécessaire après un changement d'URL.
- **Beaucoup de transcodage processeur** : vérifiez l'accélération matérielle dans Jellyfin.
