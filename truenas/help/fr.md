## À quoi sert ce module
**TrueNAS** supervise et administre vos serveurs TrueNAS SCALE ou CORE : pools ZFS, datasets, disques, snapshots, services et alertes.

## Mise en route
1. Dans TrueNAS, créez une clé d'API.
2. Ajoutez une instance avec l'URL (de préférence HTTPS) et la clé, puis **Tester la connexion**.

## Fonctionnalités
### Pools & Datasets
État, capacité, fragmentation, topologie, historique d'occupation, lancer ou arrêter un scrub ; datasets avec quota et compression, création de snapshot.

### Disques & SMART
Numéro de série, pool, température et état SMART.

### Snapshots & Réplication
Créer (récursif au besoin) et supprimer des snapshots ; lancer les tâches de réplication et Cloud Sync.

### Partages & Services
Démarrer, arrêter, redémarrer les services ; liste des partages SMB et NFS. Agir sur SSH peut vous couper l'accès.

### Alertes
Acquitter ou restaurer les alertes du système.

### Widget
Santé des pools, température maximale et alertes.

Autre modèle de widget, **Tendance des pools** (à choisir dans la liste « Modèle », à l'ajout ou depuis l'engrenage) : le remplissage de chaque pool sur 30 jours et la date de saturation estimée par tendance linéaire. Elle n'est pas estimable avec moins de 7 jours de données, ou si le remplissage ne monte pas.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL de base, Clé d'API | Accès au serveur. |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Intervalle de collecte (s) | 30 par défaut. |

En HTTP, la clé d'API circule en clair : préférez HTTPS.

## Dépannage
- **Saisissez la clé d'API** : requise après un changement d'URL.
- **Action interdite sur ce service** : ce service est protégé par le module.
- **Pool dégradé** : vérifiez l'onglet Disques & SMART.

### Extinction du système (MCP)
L'outil `truenas_shutdown_system` éteint le serveur (validation humaine). La clé d'API doit en avoir le droit.
