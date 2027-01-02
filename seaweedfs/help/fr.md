## À quoi sert ce module
**SeaweedFS** supervise et administre un stockage objet distribué (volumes, buckets, identités S3) et peut l'installer.

## Mise en route
- Cluster existant : indiquez l'URL du maître, et si besoin celles du filer et de la passerelle S3.
- Nouveau cluster : onglet **Installation** (machines Linux déclarées en SSH, root ou sudo).

## Fonctionnalités
### État
Leader, version, serveurs de volumes, occupation, filer et S3, avec les problèmes détectés.

### Volumes
Créer un volume, compacter, voir réplication et lecture seule.

### Buckets et identités S3
Créer ou supprimer (la suppression d'un bucket efface tout son contenu). Une identité peut être limitée à un bucket ; notez ses clés, le secret n'est affiché qu'une fois. **Ajouter au gestionnaire de fichiers** crée la source correspondante (un administrateur ouvre ensuite les accès).

### Installation
Réservée aux administrateurs, y compris par l’IA. Mono-nœud ou cluster, natif (systemd) ou Docker. Placez les rôles : 1, 3 ou 5 maîtres, au moins un serveur de volumes, des filers et des passerelles S3. Plusieurs filers exigent une base PostgreSQL ou MongoDB déjà déclarée. Les binaires natifs sont téléchargés depuis GitHub sans vérification de somme.

### Widget
Santé du ou des clusters.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL du maître, du filer, point d'accès et région S3 | Cluster à superviser. |
| Exécution de weed shell | `external`, `docker` ou `native` ; nécessaire aux actions d'administration. |
| Cible SSH, nom du conteneur, chemin de weed, sudo | Selon le mode. |
| Seuils d'alerte et critique (%) | 80 et 90. |
| Intervalle de collecte | `30s`. |

## Dépannage
- **Action indisponible** : configurez l'exécution de weed shell et la cible SSH.
- **Maître injoignable** : vérifiez l'URL et le port.
- **Port déjà utilisé**, **systemd ou curl absent** : corrigez la machine avant de réinstaller.
- Format de réplication : 3 chiffres (autre centre, autre rack, même rack).
- Le badge « Données datant de … » indique que l'actualisation échoue : l'onglet État affiche les dernières données reçues jusqu'au retour du service.
