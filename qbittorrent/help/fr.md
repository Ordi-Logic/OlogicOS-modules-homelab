## À quoi sert ce module
**qBittorrent** supervise et pilote vos clients qBittorrent : débits, torrents, mode vitesse alternative, ajout et contrôle.

## Mise en route
1. Activez l'interface web de qBittorrent.
2. Ajoutez une instance avec l'URL, l'utilisateur et le mot de passe, puis **Tester la connexion**.

## Fonctionnalités
### Liste des torrents
Recherche, filtres par état, catégorie et tag ; progression, débits, ratio, temps restant.

### Actions
Reprendre, mettre en pause, supprimer (avec ou sans les fichiers ; il faut saisir `SUPPRIMER` pour effacer les fichiers). **Ajouter** un magnet, une URL ou des fichiers `.torrent` (5 au maximum, 1 Mio chacun), avec catégorie, tags et dossier.

### Détails
Ratio, trackers, pairs et fichiers.

### Mode alternatif (Turtle)
Limite la bande passante en un clic.

### Widget
Débits, mode Turtle, espace libre et torrents en erreur.

Modèles de widget : à l'ajout au bureau, la liste **Modèle** propose, en plus de **Standard** : **Téléchargements en cours**. Le modèle se change ensuite avec le bouton engrenage du widget (**Réglages du widget**). La vue « toutes les instances » n'existe qu'en Standard.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL de base, utilisateur, mot de passe WebUI | Accès au client. |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Intervalle de collecte (s) | 10 par défaut. |
| Alerter sous N Gio d'espace libre | 20 par défaut. |

## Dépannage
- **Adresse IP bannie** : trop d'échecs de connexion ; attendez ou débannissez dans qBittorrent, après avoir corrigé le mot de passe.
- **Conflit** : la catégorie choisie n'existe probablement pas.
- **Saisissez le mot de passe** : requis après un changement d'URL ou de compte.
