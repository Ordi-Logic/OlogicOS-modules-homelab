## À quoi sert ce module
La **Boîte à Outils TI** réunit des utilitaires réseau, sécurité et développement, sans aucun service tiers.

## Mise en route
Rien à configurer : ouvrez le module et choisissez un outil. **Ctrl+K** recherche, l'étoile ajoute aux favoris.

## Fonctionnalités
### Réseau & infrastructure
Sous-réseaux IPv4/IPv6 (avec découpage VLSM en IPv4), adresses MAC, certificat X.509, expressions cron, calculateur RAID/ZFS, résolution DNS, inspecteur TLS distant, test de ports TCP.

### Sécurité & identifiants
Mots de passe et passphrases (avec entropie), clés SSH, hash, décodeur JWT. Un résultat peut être **enregistré dans le Coffre-Fort**.

### Développement & données
JSON/YAML/XML, encodeurs, testeur de regex, convertisseur de timestamps, comparateur de texte.

### Widget
Vos outils favoris.

Le badge de chaque outil indique s'il s'exécute **dans le navigateur** ou par une **requête au serveur**. Les outils qui interrogent le serveur sont réservés aux administrateurs et opérateurs. Le test de ports vise les réseaux privés uniquement, sauf configuration contraire.

## Configuration
Aucun champ.

## Dépannage
- **Trop de requêtes** : réessayez dans une minute.
- **Signature JWT** : le décodeur affiche le contenu sans la vérifier.
- **Clé privée SSH** : générée sur le serveur, non conservée et sans passphrase ; enregistrez-la aussitôt.
- **Certificat X.509** : collez le certificat seul, jamais la clé privée.
- **Regex interrompue** : le motif provoque un retour arrière excessif.
