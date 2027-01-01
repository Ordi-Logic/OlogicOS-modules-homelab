## À quoi sert ce module
**Surveillance réseau** mesure la disponibilité et la latence de cibles HTTP(S), TCP et ICMP (ping).

## Mise en route
Ajoutez une instance par cible : type de test, hôte, et port pour un test TCP. Le premier résultat arrive en quelques secondes.

## Fonctionnalités
- État de la cible, disponibilité, latence moyenne, 95e centile et maximum.
- Graphique de latence et **Derniers tests**.
- **Vérifier maintenant** lance un test immédiat.
- Alerte quand la cible reste hors service, et retour à la normale signalé.
- Le Co-Pilote peut aussi tester un hôte quelconque sans créer d'instance.

### Widget
État des cibles ; en vue agrégée, le nombre de cibles hors service.

Autre modèle de widget, **Bandes de disponibilité** (à choisir dans la liste « Modèle », à l'ajout ou depuis l'engrenage) : une bande par cible, un segment par contrôle. Elle couvre les 120 derniers contrôles gardés en mémoire, remis à zéro au redémarrage du serveur : ce n'est pas une durée fixe.

## Configuration
| Champ | Rôle |
| --- | --- |
| Type de test | `https` (défaut), `http`, `tcp` ou `icmp`. |
| Hôte ou adresse IP, Port | Cible ; le port est requis en TCP. |
| Chemin (HTTP) | Page interrogée, `/` par défaut. |
| Ignorer la validité du certificat TLS | Pour un certificat auto-signé. |
| Délai maximal | `5s` par défaut. |
| Seuil de lenteur (ms) | Au-delà, la cible est signalée lente (500). |
| Échecs consécutifs avant « hors service » | Évite les fausses alertes (2). |

L'intervalle de test (15 s par défaut) est réglable sur l'instance.

## Dépannage
| Message | Que faire |
| --- | --- |
| Délai dépassé | Cible lente ou filtrée par un pare-feu. |
| Connexion refusée | Aucun service sur ce port. |
| Commande ping indisponible | L'ICMP n'est pas possible sur le serveur : utilisez TCP ou HTTP. |
| Port requis | Renseignez le port pour un test TCP. |
