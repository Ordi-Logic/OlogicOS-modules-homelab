# Serveur Syslog

Reçoit les journaux de vos appareils (pare-feu, commutateurs, points d'accès, NAS), les conserve pendant la durée choisie, puis les efface automatiquement.

## Mise en route
1. Créez un serveur : protocoles (UDP et TCP sur 514 par défaut, TLS sur 6514), durée de conservation.
2. Inscrivez les **sources autorisées**, une par ligne : `192.168.1.1 OPNsense` ou `192.168.1.0/24`. **Sans source, rien n'est enregistré.**
3. Configurez l'appareil pour envoyer son journal à l'adresse d'OlogicOS.

Vous ne connaissez pas l'adresse d'un appareil ? Envoyez d'abord, puis ouvrez l'onglet **Sources** : l'adresse refusée apparaît avec un bouton **Autoriser**.

## OPNsense
*System › Settings › Logging*, onglet *Remote*, **Add** :
- *Transport* : UDP(4), TCP(4) ou TLS(4) selon le protocole activé ;
- *Hostname* : adresse d'OlogicOS ; *Port* : celui du serveur ;
- *rfc5424* : coché (recommandé) ou non, les deux formats sont lus.

Puis **Apply**. Les lignes du pare-feu (`filterlog`) sont décodées en colonnes (action, interface, adresses, ports). Pour les recevoir, cochez la journalisation sur les règles voulues.

En TLS, OPNsense peut exiger que le certificat du serveur soit reconnu et qu'un certificat client soit choisi dans la destination ; OlogicOS ne vérifie pas le certificat client.

## Consulter
- Onglet **Journaux** : filtres par période, sévérité, texte, action et port du pare-feu ; **En direct** affiche les nouveaux messages.
- Onglet **Alertes** : une règle (sévérité, source, programme, texte, action) produit un événement à partir de N messages dans une fenêtre, avec un délai de silence. Le message lui-même n'est pas copié dans l'événement.

## Conservation
La durée se règle par serveur et s'applique aussi aux messages déjà reçus. Le nombre maximal de messages est un garde-fou : les plus anciens sont supprimés au-delà. Les journaux ne sont **pas** inclus dans la sauvegarde complète.

## Port 514 refusé
- **Docker** : publiez les ports dans `docker-compose.yml` (`"514:514/udp"`, `"514:514"`, `"6514:6514"`).
- **Installation native** : un processus non root ne peut pas ouvrir un port inférieur à 1024. Choisissez 5514, ou exécutez en root `sysctl -w net.ipv4.ip_unprivileged_port_start=514` (à rendre permanent dans `/etc/sysctl.d/`).

## Confidentialité
L'UDP et le TCP circulent en clair. Les journaux peuvent contenir des données sensibles : partagez le serveur en conséquence.
