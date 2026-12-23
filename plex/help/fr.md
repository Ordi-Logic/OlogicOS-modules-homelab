## À quoi sert ce module
**Plex Media Server** supervise vos serveurs : lectures en direct, transcodage, bibliothèques, historique et maintenance.

## Mise en route
1. Récupérez votre jeton `X-Plex-Token`.
2. Ajoutez une instance avec l'URL et le jeton, puis **Tester la connexion**.

## Fonctionnalités
### Lectures en direct
Utilisateur, appareil, progression, mode de diffusion et vitesse de transcodage. **Arrêter le flux** avec un message affiché au client.

### Bibliothèques & ajouts
Contenu de chaque bibliothèque, dernier scan, **Scanner** une bibliothèque ou **Tout scanner**, ajouts récents.

### Historique & bande passante
Courbes de CPU, mémoire, bande passante (local/distant), flux et transcodages.

### Maintenance & outils
Optimiser la base de données (peut ralentir quelques minutes), vider la corbeille d'une bibliothèque, tâches planifiées Plex.

### Widget
Flux en cours et mode de diffusion.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL de base | Ex. `http://192.168.10.60:32400`. |
| Jeton X-Plex-Token | Accès au serveur. |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Intervalle de collecte (s) | 15 par défaut. |
| Alerter à partir de N transcodages | 3 par défaut. |

## Dépannage
- **Vider la corbeille** retire des index les éléments dont les fichiers sont absents : vérifiez d'abord que vos disques sont montés.
- **Saisissez le jeton** : nécessaire après un changement d'URL.
- **Instance désactivée** : réactivez-la dans « Modules & instances ».
