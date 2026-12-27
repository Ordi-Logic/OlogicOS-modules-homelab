## À quoi sert ce module
**Serveur FTP / FTPS** publie en FTP (mode passif) des dossiers venant du Gestionnaire de fichiers, chacun avec ses droits, en accès public ou protégé.

## Mise en route
1. Dans le Gestionnaire de fichiers, autorisez la source aux **Serveurs de fichiers**.
2. Ajoutez une instance, choisissez l'accès et au moins un montage.
3. **Vérifier la configuration**, puis enregistrez.
4. Ouvrez le port de contrôle et la plage passive (Docker, pare-feu, NAT).

## Fonctionnalités
### État
Adresse, mode d'accès, TLS, ports passifs, connexions et montages. **Appliquer maintenant**, **Régénérer le certificat**.

### Activité et Authentifications
Connexions, octets lus et écrits, échecs ; journal des connexions avec la raison des refus.

### Widget
Connexions, volumes et échecs.

## Configuration
| Section | Champs |
| --- | --- |
| Serveur | Port (21), adresse d'écoute, message d'accueil. |
| Accès | `guest` (anonyme, lecture seule par défaut), `users` (comptes propres au serveur, 8 caractères minimum) ou `ologicos` (comptes et groupes du portail). |
| Chiffrement FTPS | `off`, `optional` ou `required` ; certificat du coffre-fort ou auto-signé. |
| Mode passif | Plage de ports (50000-50100), adresse annoncée. |
| Limites | Connexions totales, par IP et par minute, inactivité, taille maximale de fichier, IP autorisées et refusées. |
| Montages | Chemin (vide = racine), source, sous-dossier, droits, comptes autorisés, sous-dossier par utilisateur. |

Sans FTPS, les mots de passe circulent en clair. L'option 2FA fait ignorer le second facteur : à éviter.

## Dépannage
- **Adresse passive non configurée** : renseignez l'IP publique, sinon le serveur annonce celle du conteneur.
- **Port déjà utilisé** ou **refusé** : choisissez-en un autre.
- **Source non partageable / en lecture seule** : ajustez ses droits dans le Gestionnaire de fichiers.
- **Compte verrouillé** : trop d'échecs, patientez.
- Le badge « Données datant de … » indique que l'actualisation échoue : l'onglet État affiche les dernières données reçues jusqu'au retour du service.
