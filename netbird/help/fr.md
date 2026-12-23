## À quoi sert ce module
**NetBird** déploie, configure et surveille votre VPN maillé WireGuard, et relie des sites satellites à OlogicOS.

## Mise en route
- **Serveur existant** (auto-hébergé ou Cloud) : indiquez l'URL (vide = NetBird Cloud) et un jeton d'accès (Utilisateurs → jeton personnel ou de compte de service).
- **À déployer** : choisissez une machine déclarée (Linux SSH ou hôte Docker), enregistrez, puis déployez depuis l'onglet **Serveur**. Un domaine public doit pointer vers elle ; ports 443 et 80 TCP, 3478 UDP.

## Fonctionnalités
### Pairs, Accès, Réseaux, DNS
Pairs (approbation, SSH, expiration), groupes, clés de configuration, politiques d'accès, contrôles de posture, réseaux, ressources, passerelles et serveurs DNS. Un avertissement signale la politique ouverte « All ↔ All ».

### Enrôler
Linux déclaré, hôte Docker, Windows (WinRM) ou commande à copier (clé à usage unique valable 24 h).

### Satellites
Prépare les groupes et la politique pour qu'un site atteigne OlogicOS, ou crée une passerelle vers le réseau local d'un site.

### Utilisateurs, Audit, Serveur
Comptes, invitations, jetons (affichés une seule fois), journal d'audit ; déployer, mettre à jour, sauvegarder et consulter les journaux du serveur.

### Widget
Pairs en ligne, passerelles et pairs à approuver.

## Configuration
| Champ | Rôle |
| --- | --- |
| Nom, Serveur | Serveur existant ou à déployer. |
| URL du serveur, Jeton d'accès | Accès à l'API. |
| Expiration du jeton | Permet d'être averti à temps. |
| Type de machine, Machine | Cible du déploiement. |
| Pairs surveillés | Pairs ou groupes (virgules, `*` = tous). |

## Dépannage
| Message | Que faire |
| --- | --- |
| Le serveur ne répond pas | Vérifiez le domaine et les ports. |
| Droits root ou sudo requis | Utilisez un compte avec sudo sans mot de passe. |
| Docker ou Compose absent | Installez-le sur la machine. |
| Port déjà utilisé | Libérez 80, 443 ou 3478. |
| Une installation existe déjà | Rattachez-la comme serveur existant. |
