## À quoi sert ce module
Mettre à jour une VM ou un conteneur Linux sous Proxmox avec un filet de sécurité : instantané avant, vérification après, retour arrière proposé en cas d'échec.

## Mise en route
1. Déclarez le cluster dans **Proxmox VE** et la machine dans le module Linux (accès SSH avec droits de mise à jour).
2. Ouvrez **Mises à jour encadrées** ▸ **Ajouter une machine**, puis associez l'invité Proxmox à l'hôte Linux.
3. Si les deux noms diffèrent, vérifiez qu'il s'agit bien de la même machine avant de confirmer.

## Fonctionnalités
### Mettre à jour
Choisissez **Sécurité seulement** ou **Tous les paquets**. **Redémarrer si nécessaire** est décoché par défaut. Les étapes sont :
1. État initial (services déjà en échec, durée de fonctionnement).
2. Instantané. S'il échoue, rien n'est installé.
3. Fenêtre de maintenance sur l'hôte Linux (ignorée sans Centre d'incidents).
4. Installation, puis redémarrage si demandé.
5. Santé : hôte joignable et aucun nouveau service en échec.

### Suivi par le Co-Pilote
Lancée depuis le Co-Pilote, la mise à jour continue en arrière-plan. Il est réveillé à la fin et vous donne le résultat dans la conversation.

### Protection des machines ajoutées
Le Co-Pilote, les clients MCP et les autres modules ne peuvent pas lancer de mise à jour directe sur une machine ajoutée ici : ils sont renvoyés vers la mise à jour encadrée. Les boutons du module Linux restent utilisables par une personne, sans instantané. Retirez la machine pour lever la protection.

### En cas d'échec
**Revenir à l'instantané** (administrateurs) efface tout ce qui a été écrit depuis l'instantané, puis redémarre l'invité s'il tournait. Rien n'est annulé automatiquement.

### Après une réussite
L'instantané est conservé. Supprimez-le avec **Supprimer l'instantané** quand vous êtes satisfait : il occupe de l'espace.

### Interruption
Si OlogicOS redémarre pendant un traitement, celui-ci passe à **Interrompue** et n'est pas repris. Vérifiez la machine avant de décider.

### Widget
Nombre de machines préparées et dernier résultat.

## Dépannage
- **La tâche Proxmox a échoué** : le stockage de l'invité doit permettre les instantanés.
- **Cet hôte ne distingue pas les mises à jour de sécurité** : choisissez « Tous les paquets ».
- **Ne pas utiliser** la machine qui héberge OlogicOS.
