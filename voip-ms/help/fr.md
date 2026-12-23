## À quoi sert ce module
**VoIP.ms** suit votre compte de téléphonie : solde, sous-comptes SIP, numéros DID, appels, messagerie vocale et SMS.

## Mise en route
1. Dans le portail VoIP.ms (SOAP and REST/JSON API) : activez l'API, définissez un mot de passe API et ajoutez l'adresse IP publique d'OlogicOS à la liste blanche.
2. Ajoutez une instance avec votre courriel et ce mot de passe, puis **Tester la connexion**.

## Fonctionnalités
### Messagerie SMS
Conversations, nouveau message et diffusion groupée (50 destinataires maximum, numéros nord-américains à 10 chiffres). Le compteur indique le nombre de segments (70 caractères avec des caractères spéciaux). L'envoi demande le rôle opérateur ou administrateur.

### Sous-comptes SIP et numéros DID
Enregistrement, serveur et appareil de chaque sous-compte ; routage des DID, modifiable (sous-compte, renvoi, boîte vocale, IVR, file).

### Journal d'appels et messagerie vocale
Filtres entrants, sortants, manqués ; durée et coût ; écoute des messages.

### Widget
Solde, sous-comptes enregistrés et nouveaux SMS.

## Configuration
| Champ | Rôle |
| --- | --- |
| Courriel API, Mot de passe API | Accès à l'API. |
| DID par défaut (SMS) | Numéro d'envoi proposé. |
| Seuil de solde bas (USD) | 10 par défaut. |
| Synchroniser les SMS | Activé par défaut. |
| Intervalle de collecte (s) | 60 par défaut. |
| Jeton du webhook SMS | Facultatif : réception instantanée. Copiez-le avant d'enregistrer, puis collez l'URL affichée dans « SMS URL Callback » du DID. |

## Dépannage
| Message | Que faire |
| --- | --- |
| IP non autorisée | Ajoutez l'IP publique du serveur à la liste blanche. |
| API désactivée | Activez-la dans le portail. |
| SMS non activé sur ce DID | Activez le SMS du numéro. |
