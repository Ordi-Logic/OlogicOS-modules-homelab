## À quoi sert ce module
**Proxmox VE** supervise et administre vos serveurs et clusters Proxmox par leur API REST : nœuds, machines virtuelles, conteneurs LXC, stockage, tâches et mises à jour.

## Mise en route
1. Dans Proxmox, créez un jeton API (`utilisateur@realm!jeton`). Donnez-lui des droits : sans droits (séparation de privilèges), aucune ressource n'est visible.
   Pour créer, modifier ou supprimer des machines, le jeton doit aussi avoir `VM.Allocate`, `VM.Clone`, `VM.Config.*`, `Datastore.AllocateSpace`, `Datastore.Audit` et `SDN.Use` (rôle `PVEAdmin` par exemple).
2. Ajoutez une instance : hôte, identifiant et secret du jeton.
3. **Tester la connexion** : version, nœuds et machines s'affichent.
4. Facultatif : un accès SSH, nécessaire seulement pour installer les mises à jour.

## Fonctionnalités
### Vue d'ensemble
CPU, mémoire, disque système, charge et alertes actives (nœud hors ligne, service arrêté, stockage plein, quorum perdu). La vue « toutes les instances » est consolidée.

### Machines virtuelles & LXC
Recherche et filtres (nœud, état, tag). **Démarrer**, **Éteindre**, **Redémarrer**, **Forcer l'arrêt**. La fiche d'une machine permet de modifier sa configuration, gérer ses snapshots (créer, restaurer, supprimer) et lancer une sauvegarde.

### Créer ou cloner
Le bouton **Créer ou cloner** propose :
- **Conteneur LXC** : modèle OS, stockage, taille, CPU, mémoire, pont, VLAN, DHCP ou adresse statique, mot de passe et/ou clés SSH.
- **Machine virtuelle** : disque vierge, image ISO, système invité, BIOS SeaBIOS ou OVMF (UEFI), TPM 2.0, agent QEMU. Pour installer Windows sans les pilotes virtio : bus de disque `sata` et carte `e1000`.
- **Cloner** : une machine ou un modèle, en clone complet ou lié. Pour une VM dotée d'un lecteur cloud-init : utilisateur, mot de passe, clés SSH et adresse IP, appliqués à la fin du clonage. Un redémarrage d'OlogicOS pendant le clonage annule cette dernière étape : refaites-la depuis la fiche de la machine.

### Déployer une application dans un nouveau LXC
Dans le **Catalogue d'applications**, déployez une application marquée **LXC (Proxmox)** (AdGuard, MySQL, PostgreSQL…) et choisissez la cible **Proxmox — nouveau LXC**. OlogicOS crée un conteneur non privilégié (avec `nesting`), installe l'application (paquets de la distribution, sinon Docker dans le conteneur) et ajoute l'instance si vous le demandez.

À prévoir :
- un modèle Debian ou Ubuntu téléchargé sur le nœud ;
- un conteneur joignable en SSH depuis le serveur OlogicOS ;
- un jeton avec les droits `VM.Allocate`, `VM.Audit`, `VM.PowerMgmt`, `Datastore.AllocateSpace`, `Datastore.Audit` et `SDN.Use`.

Le mot de passe `root` saisi sert à la console Proxmox ; la clé SSH générée est rangée dans votre coffre-fort (`LXC <VMID> — <nom>`). Après un échec, **Nettoyer** détruit le conteneur créé et sa clé.

### Modifier
Les sections de la fiche sont repliées à l’ouverture : cliquez sur un titre pour l’ouvrir.

La fiche d'une machine permet de changer nom, CPU, mémoire, démarrage automatique, notes, et :
- **Disques** : **Ajouter un disque**, **Agrandir** (la réduction est impossible), **Détacher** (le volume est conservé), puis **Supprimer le volume** pour le détruire. Le disque de démarrage ne peut pas être détaché.
- **Cartes réseau** : ajouter, modifier (l'adresse MAC est conservée) ou retirer.
- **ISO** d'une VM : insérer ou éjecter.
- **Cloud-init** : réglages du lecteur cloud-init. Ils s'appliquent au démarrage suivant.

Agrandir un disque n'agrandit pas la partition à l'intérieur d'une VM.

### Supprimer
Réservé aux administrateurs : la machine doit être arrêtée et son nom saisi. Disques détruits, sans retour possible. Les modèles ne sont pas supprimables ici.

### Stockage & tâches
Occupation des stockages et tâches récentes avec leur statut.

### Mises à jour
**Rechercher**, voir les paquets et le changelog, puis **Installer** (`apt-get dist-upgrade`). Le nœud n'est pas redémarré automatiquement.

### Widget
Nœuds en ligne, machines actives, alertes et mises à jour.

Modèles de widget : à l'ajout au bureau, la liste **Modèle** propose, en plus de **Standard** : **Top 10 CPU (VM/CT)**, **Top 10 mémoire (VM/CT)**, **Remplissage des stockages**. Le modèle se change ensuite avec le bouton engrenage du widget (**Réglages du widget**). La vue « toutes les instances » n'existe qu'en Standard.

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
| Droits insuffisants à la création ou modification | Ajoutez au jeton les privilèges listés dans **Mise en route**. |
| Listes de stockages, ponts ou modèles vides | Le jeton ne les voit pas, ou aucun modèle / ISO n'a été téléversé dans Proxmox. |
| Redémarrage nécessaire | Proxmox appliquera le réglage au prochain redémarrage de la machine. |
| apt update a signalé une erreur | Un dépôt est probablement inaccessible : voir les tâches. |

### Extinction d'un nœud (MCP)
L'outil `proxmox_ve_node_power` éteint un nœud après ses invités. Le jeton d'API doit avoir le privilège `Sys.PowerMgmt`.
