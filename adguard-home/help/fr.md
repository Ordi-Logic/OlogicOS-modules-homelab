## À quoi sert ce module
**AdGuard Home** supervise et administre vos serveurs AdGuard Home : statistiques DNS, journal des requêtes, réécritures locales et listes de filtrage.

## Mise en route
1. Ajoutez une instance : URL de base, utilisateur et mot de passe d'AdGuard Home.
2. **Tester la connexion** : la version, l'état de la protection et le port DNS s'affichent.

## Fonctionnalités
### Tableau de bord
Requêtes et blocages sur 24 h, temps de traitement, menaces, graphique de trafic, classements (domaines, clients, upstreams) et alertes. La protection peut être mise en pause (1, 5, 15 min, 1 h ou sans limite) puis réactivée.

### Journal des requêtes
Recherche par domaine ou client, filtre bloquées/autorisées, actualisation automatique. **Autoriser** ou **Bloquer** ajoute une règle pour le domaine et ses sous-domaines.

### Réécritures DNS
Ajouter, modifier, supprimer. Avec plusieurs instances, répliquez une réécriture ou synchronisez-les toutes (rien n'est supprimé ailleurs).

### Listes & règles
Activer, ajouter, retirer et actualiser les listes ; règles personnalisées (`||domaine^` bloque, `@@||domaine^` autorise) ; services bloqués.

### Widget
Activité DNS et pause de 5 minutes.

Modèles de widget : à l'ajout au bureau, la liste **Modèle** propose, en plus de **Standard** : **Top 10 des domaines**, **Top 10 des postes**, **Top 10 des domaines bloqués**. Le modèle se change ensuite avec le bouton engrenage du widget (**Réglages du widget**). La vue « toutes les instances » n'existe qu'en Standard.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL de base | Ex. `http://192.168.10.10:3000`, sans identifiants. |
| Utilisateur, Mot de passe | Compte AdGuard Home. |
| Ignorer les erreurs de certificat | Activé par défaut (auto-signé). |
| Intervalle de collecte (s) | 15 par défaut. |
| Alerte si la protection reste coupée (min) | 30 par défaut. |

## Dépannage
- **URL de base invalide** : commencez par `http://` ou `https://`.
- **Mot de passe demandé** : après un changement d'URL, il doit être ressaisi.
- **Liste périmée** : utilisez **Actualiser les filtres**.
- **Le service DNS ne tourne pas** : vérifiez AdGuard Home lui-même.
