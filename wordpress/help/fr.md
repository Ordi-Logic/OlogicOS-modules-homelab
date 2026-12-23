## À quoi sert ce module
**WordPress** surveille et gère vos sites par leur API REST native : santé, latence, articles, brouillons, commentaires et extensions.

## Mise en route
1. Dans WordPress : Utilisateurs › Profil › **Mots de passe d'application**, créez-en un.
2. Ajoutez une instance : URL du site, nom d'utilisateur, mot de passe d'application, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble
Santé, latence, compte et rôle, nombre d'articles, brouillons, pages, commentaires en attente et extensions actives.

### Contenu & modération
Recherche et filtre des articles, **Brouillon rapide**, publier, mettre à la corbeille ; approuver ou rejeter les commentaires.

### Extensions
Liste, version et activation (rôle opérateur requis).

### Widget
Disponibilité, articles, brouillons, commentaires et latence.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL du site | Préférez `https://`. |
| Nom d'utilisateur, Mot de passe d'application | Le rôle du compte détermine les sections visibles. |
| Délai d'attente (ms) | 10000 par défaut. |
| Intervalle de collecte (s) | 300 par défaut. |

## Dépannage
| Message | Que faire |
| --- | --- |
| API REST introuvable | Vérifiez les permaliens et qu'aucune extension ne bloque l'API. |
| Section indisponible | Le compte n'a pas les droits suffisants. |
| Réponse invalide (pas du JSON) | Une extension de sécurité ou un cache intercepte l'appel. |
| Limite de requêtes | Augmentez l'intervalle. |
