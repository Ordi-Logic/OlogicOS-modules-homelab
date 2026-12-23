## À quoi sert ce module
**Proxmox VE** supervise et administre vos serveurs et clusters Proxmox par leur API REST : nœuds, machines virtuelles, conteneurs LXC, stockage, tâches et mises à jour.

## Mise en route
1. Dans Proxmox, créez un jeton API (`utilisateur@realm!jeton`). Donnez-lui des droits : sans droits (séparation de privilèges), aucune ressource n'est visible.
2. Ajoutez une instance : hôte, identifiant et secret du jeton.
3. **Tester la connexion** : version, nœuds et machines s'affichent.
4. Facultatif : un accès SSH, nécessaire seulement pour installer les mises à jour.

## Fonctionnalités
### Vue d'ensemble
CPU, mémoire, disque système, charge et alertes actives (nœud hors ligne, service arrêté, stockage plein, quorum perdu). La vue « toutes les instances » est consolidée.

### Machines virtuelles & LXC
Recherche et filtres (nœud, état, tag). **Démarrer**, **Éteindre**, **Redémarrer**, **Forcer l'arrêt**. La fiche d'une machine permet de modifier sa configuration, gérer ses snapshots (créer, restaurer, supprimer) et lancer une sauvegarde.

### Stockage & tâches
Occupation des stockages et tâches récentes avec leur statut.

### Mises à jour
**Rechercher**, voir les paquets et le changelog, puis **Installer** (`apt-get dist-upgrade`). Le nœud n'est pas redémarré automatiquement.

### Widget
Nœuds en ligne, machines actives, alertes et mises à jour.

## Configuration
| Champ | Rôle |
| --- | --- |
| Hôte, Port HTTPS | Port 8006 par défaut. |
| Identifiant et secret du jeton | Accès à l'API. |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Intervalle de collecte (s) | 15 par défaut. |
| Seuil d'alerte d'utilisation (%) | 85 par défaut. |
| Utilisateur, port, mot de passe ou clé SSH | Mises à jour des nœuds ; `root` ou sudo sans mot de passe. |

## Dépannage
| Message | Que faire |
| --- | --- |
| Aucune ressource visible | Décochez « Privilege Separation » ou donnez des droits au jeton. |
| Impossible de lire les mises à jour | Ajoutez le privilège `Sys.Modify` sur `/nodes`. |
| La clé d'hôte SSH du nœud a changé | Vérifiez qu'il s'agit de votre serveur, puis **Oublier la clé d'hôte**. |
| Une mise à jour est déjà en cours | Attendez sa fin. |
| apt update a signalé une erreur | Un dépôt est probablement inaccessible : voir les tâches. |
