## À quoi sert ce module
**Imprimantes réseau** supervise vos imprimantes (SNMP, IPP/IPPS) : consommables, bacs, compteurs, alertes, et impression de rapports PDF.

## Mise en route
Ajoutez une instance par imprimante avec son adresse. Le protocole « auto » essaie SNMP puis IPP. Imprimez la page de test pour valider.

## Fonctionnalités
### Consommables
Niveaux de toner ou d'encre, tambour, bac récupérateur, fusion.

### Matériel & bacs
Modèle, numéro de série, compteur de pages, message de l'écran, erreurs actives, bacs à papier et lien vers l'interface web de l'imprimante.

### File & historique
Évolution des niveaux, pages par jour et travaux envoyés depuis OlogicOS (rapports, rapports planifiés, Co-Pilote, test).

### Widget
État et niveaux de l'imprimante.

## Configuration
| Champ | Rôle |
| --- | --- |
| IP / FQDN, Protocole | `auto`, `snmp` ou `ipp`. |
| Version SNMP, communauté, port | v1/v2c : communauté (`public` par défaut). |
| Utilisateur et clés SNMPv3 | Seulement en v3. |
| Port, chemin IPP, IPPS | 631 et `/ipp/print` par défaut. |
| PDF direct sur le port 9100 | Repli, seulement si l'imprimante accepte le PDF. |
| Autoriser l'impression | Activé par défaut. |
| Papier et recto-verso par défaut, Emplacement | Préférences. |
| Intervalle de collecte (s) | 120 par défaut. |

## Dépannage
| Message | Que faire |
| --- | --- |
| Imprimante injoignable | Vérifiez l'adresse et que SNMP ou IPP est activé. |
| Niveaux non disponibles | L'imprimante ne les publie pas. |
| Format PDF non supporté | Elle n'accepte pas le PDF direct. |
| TLS requis | Activez IPPS. |
| Imprimante bloquée | Réglez le bourrage ou remettez du papier. |
