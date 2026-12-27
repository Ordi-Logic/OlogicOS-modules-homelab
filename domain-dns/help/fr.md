## À quoi sert ce module
**Domaines & DNS** gère vos enregistrements DNS, le DNS dynamique et suit l'expiration de vos domaines. Il n'achète et ne renouvelle aucun domaine.

## Mise en route
1. Ajoutez une instance : une instance = un fournisseur et un compte.
2. Choisissez le fournisseur et saisissez ses identifiants (voir le tableau).
3. **Tester la connexion**.

| Fournisseur | Identifiants | Ce qui est possible |
| --- | --- | --- |
| AWS Route 53 | Clé d'accès et clé secrète IAM | DNS, expiration des domaines enregistrés chez AWS |
| Azure DNS | Locataire, application, secret, abonnement | DNS |
| Google Cloud DNS | Clé JSON d'un compte de service | DNS |
| GoDaddy | Jeton d'accès personnel | DNS (sans SRV ni CAA), expiration |
| easyDNS | Utilisateur, jeton, clé | DNS (A, AAAA, CNAME, MX, TXT, NS) |
| DNS Made Easy | Clé API et clé secrète | DNS |
| Cloudflare | Jeton API | DNS et proxy |
| DynDNS | Utilisateur et clé « updater » | Mise à jour d'IP seulement |
| DuckDNS | Jeton | Mise à jour d'IP et TXT |

easyDNS et DNS Made Easy n'ont pas encore été validés sur un compte réel : commencez par une zone de test.

## Fonctionnalités
### Domaines
Expiration, jours restants, serveurs de noms. La date vient du registraire quand l'API le permet, sinon du service public RDAP, sinon de votre saisie manuelle. Certaines extensions n'ont pas de RDAP : la date reste « Inconnue ». Une alerte est émise avant l'échéance (30 jours par défaut) et quand les serveurs de noms changent.

### Enregistrements DNS
Un ensemble regroupe toutes les valeurs d'un même nom et type (une par ligne). Les alias et politiques de routage sont en lecture seule.

### DDNS
Met à jour l'IP publique du site. Chez les fournisseurs à zones, l'enregistrement doit déjà exister. Ne suivez pas le même nom avec le module Cloudflare. Chez DynDNS et DuckDNS, un envoi n'a lieu que si l'IP change. Après un refus, les envois sont suspendus : corrigez la configuration ou cliquez sur **Synchroniser maintenant**.

### Journal
Qui a fait quoi, sans les valeurs ni les secrets.

## Dépannage
- **Identifiants refusés** : vérifiez la clé et ses droits.
- **GoDaddy « Droits insuffisants »** : le compte doit détenir au moins un domaine et le jeton les portées requises.
- **easyDNS sans zone** : vérifiez le nom d'utilisateur.
