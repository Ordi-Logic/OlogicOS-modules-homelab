## À quoi sert ce module
Il crée et renouvelle des certificats TLS (Let's Encrypt, autorité interne ou auto-signés) et les range dans le coffre-fort. Le serveur Web, le serveur FTP, Traefik et l'interface OlogicOS les y prennent.

## Mise en route
1. Ajoutez un **émetteur** (une instance) et choisissez son type :
   - **Autorité interne** : pour le réseau local. Vous installez l'autorité une fois sur vos postes.
   - **Let's Encrypt** : certificats publics reconnus partout. Renseignez le courriel, acceptez les conditions, commencez en « staging » pour vos essais.
   - **Auto-signé** : un certificat isolé par service ; le navigateur affichera un avertissement.
2. Ouvrez le module et cliquez sur **Nouveau certificat**.
3. Dans le service à sécuriser (site Web, serveur FTP), choisissez « Certificat TLS du site » depuis le coffre-fort et sélectionnez le certificat.

Au renouvellement, les services liés sont mis à jour et relancés automatiquement (les sessions FTP en cours sont coupées).

## Fonctionnalités
### Certificats
Liste des certificats : noms, état, échéance, renouvellement automatique, **Renouveler**, **Supprimer**. Un certificat utilisé par un service ne peut pas être supprimé. Le renouvellement a lieu 30 jours avant l'échéance (au dernier tiers pour les certificats courts).

### Validation Let's Encrypt
| Méthode | Quand l'utiliser |
| --- | --- |
| DNS automatique (DNS-01) | Compte DNS ajouté dans Domaines & DNS ou Cloudflare. Seule méthode automatique pour les jokers `*.`. |
| Serveur Web, port 80 (HTTP-01) | Le domaine pointe vers ce serveur et le port 80 est joignable d'Internet (à publier avec Docker : `"80:80"`). |
| DNS manuel | Fournisseur sans API : créez les TXT affichés puis cliquez sur **Valider**, à chaque renouvellement. |

### HTTPS de l'interface (administrateurs)
Choisissez un certificat du coffre : OlogicOS répond alors aussi en HTTPS, port 3443 par défaut (`OLOGICOS_HTTPS_PORT`). L'accès HTTP reste ouvert.

### Traefik
Activez « Utiliser les certificats OlogicOS » dans l'instance Traefik : les certificats partagés y sont installés et mis à jour.

### Widget
Nombre de certificats par émetteur, prochaine échéance et points à vérifier.

Autre modèle de widget, **Échéancier des certificats** (à choisir dans la liste « Modèle », à l'ajout ou depuis l'engrenage) : tous les certificats des émetteurs choisis, triés par jours restants. Les échecs et validations manuelles sont en tête, signalés « À vérifier ».

## Configuration
| Champ | Rôle |
| --- | --- |
| Type d'émetteur | Autorité interne (défaut), Let's Encrypt ou auto-signé. |
| Nom de l'autorité interne | Nom affiché dans les magasins de certificats. |
| Courriel, environnement, conditions | Compte Let's Encrypt. « staging » n'est pas reconnu par les navigateurs. |
| Durée des certificats locaux | 397 jours par défaut (maximum pour l'autorité interne). |

## Dépannage
- **Validation refusée** : vérifiez que le domaine pointe au bon endroit (HTTP-01) ou que le compte DNS gère bien la zone.
- **Quota atteint** : Let's Encrypt limite les essais ; utilisez « staging » pour tester. Les reprises automatiques s'espacent (1 h à 24 h).
- **Avertissement du navigateur avec l'autorité interne** : l'autorité n'est pas installée sur ce poste.
- **Suppression d'un émetteur** : ses certificats restent dans le coffre-fort mais ne sont plus renouvelés.
