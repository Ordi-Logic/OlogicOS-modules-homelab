## À quoi sert ce module
**Serveur web** publie en HTTP/HTTPS les fichiers d'une source du Gestionnaire de fichiers, avec noms de domaine, certificats, authentification, statistiques et, au besoin, données et API.

## Mise en route
1. Marquez la source **Publication web** dans le Gestionnaire de fichiers.
2. Ajoutez une instance : noms (FQDN), port HTTP ou HTTPS, source, sous-dossier.
3. **Vérifier la configuration**, puis enregistrez.

## Fonctionnalités
### État et Trafic
Écoute, noms, certificat, connexions ; requêtes, erreurs, latence, visiteurs, fichiers et adresses les plus actifs ; export CSV.

### Journal d'accès
Filtre par code HTTP ou chemin.

### Accès (administrateur)
Comptes Basic, jetons d'API (affichés une seule fois) et liens signés temporaires.

### Modèles & données
Les balises `<ol-data …/>` des pages HTML sont remplacées par des données lues dans une base attachée, limitée aux tables et colonnes cochées. Un générateur produit la balise.

### API REST
Endpoints déclarés sur une base (lister, lire, créer, modifier, supprimer), avec documentation OpenAPI. Elle exige un site protégé.

### Publier un dépôt
Onglet **Dépôt** (opérateur ou administrateur), si le module GitHub ou Gitea a une instance : choisissez instance, dépôt, branche et au besoin un sous-dossier (`dist`, `public`…), puis **Publier**. Les fichiers sont copiés dans la source du site (sous son dossier racine) : les fichiers de même nom sont remplacés, rien n'est supprimé, aucun build n'est lancé, les fichiers cachés sont ignorés et les liens symboliques refusés. La source doit autoriser l'écriture pour votre rôle. **Redéployer** recopie la dernière version. Attention : qui peut pousser sur la branche choisit le contenu publié au prochain redéploiement, balises `<ol-data>` comprises.

### Widget
Requêtes par minute, erreurs et échéance du certificat.

### Répartition de charge
Un site répliqué sur plusieurs nœuds et exposé par Traefik est réparti automatiquement. Chaque nœud répond `204` sur `/.well-known/ologicos-health`, sans authentification, pour le contrôle de santé d'un répartiteur.

## Configuration
| Section | Champs |
| --- | --- |
| Identité | Noms de domaine, site par défaut du port. |
| Réseau | Ports, adresse d'écoute, proxys de confiance. |
| TLS | Certificat du coffre-fort ou auto-signé, redirection HTTPS, HSTS. |
| Contenu | Source, sous-dossier, documents par défaut, pages d'erreur, repli SPA, listage, motifs interdits. |
| HTTP | Compression, cache, en-têtes, CORS, téléchargement forcé. |
| Accès | Basic, jeton, portail OlogicOS, formulaire de connexion (modèles ou HTML), chemins publics, filtres IP, limite de débit. |

Sans HTTPS, les identifiants circulent en clair : utilisez le port HTTPS ou un proxy TLS.

## Dépannage
| Message | Que faire |
| --- | --- |
| Source non publiable | Activez « Publication web » ; elle doit être sur le même nœud que le site. |
| Nom déjà utilisé / autre site par défaut | Changez le nom ou le port. |
| Port refusé ou déjà utilisé | Choisissez un autre port autorisé. |
| Certificat requis, invalide ou expiré | Remplacez le certificat ou régénérez l'auto-signé. |
| L'API exige un site protégé | Activez l'authentification. |
- Le badge « Données datant de … » indique que l'actualisation échoue : l'onglet État affiche les dernières données reçues jusqu'au retour du service.
