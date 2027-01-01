## À quoi sert ce module
**OPNsense** supervise et configure vos pare-feux par leur API REST : état, réseau, règles, services, certificats, reverse proxy et mises à jour.

## Mise en route
1. Dans OPNsense, créez une clé et un secret d'API pour un utilisateur.
2. Ajoutez une instance : hôte, clé, secret, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble
Ressources, température, états PF, débit WAN, passerelles (latence, perte, gigue).

### Interfaces & Réseau
Interfaces, table ARP, baux DHCP.

### Pare-feu & Alias
Recherche, ajout, modification et activation de règles et d'alias. Les changements restent en attente jusqu'à **Appliquer la configuration**. Les redirections de ports (NAT, OPNsense 26.1+) peuvent être listées et désactivées par le Co-Pilot, après approbation.

### Services & Système
Démarrer, arrêter, redémarrer les services ; journaux ; rechercher et installer les mises à jour (les montées de version majeure se font dans OPNsense) ; redémarrer le pare-feu en saisissant le mot demandé.

### ACME / Certificats SSL
Comptes, méthodes de validation (HTTP-01, DNS-01), certificats, renouvellement et actions associées.

### HAProxy et Nginx
Gestion des serveurs, pools, conditions et règles. La configuration est testée (configtest) avant d'être appliquée. L'**Assistant Publication Rapide** publie un service web en une étape, et annule tout en cas d'échec.

### Widget
État, passerelles et mises à jour.

Modèles de widget : à l'ajout au bureau, la liste **Modèle** propose, en plus de **Standard** : **Passerelles**, **Interfaces réseau**. Le modèle se change ensuite avec le bouton engrenage du widget (**Réglages du widget**). La vue « toutes les instances » n'existe qu'en Standard.

## Configuration
| Champ | Rôle |
| --- | --- |
| Hôte, Port HTTPS | Port 443 par défaut. |
| Clé et secret d'API | Accès à l'API. |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Intervalle de collecte (s) | 30 par défaut. |

## Dépannage
| Message | Que faire |
| --- | --- |
| Plugin non installé | Installez HAProxy, Nginx ou ACME dans OPNsense. |
| Test de configuration en échec | La configuration n'a pas été appliquée : corrigez l'erreur affichée. |
| Objet encore utilisé | Retirez d'abord ce qui y fait référence. |
| Seule une version majeure est disponible | Faites la mise à niveau dans OPNsense. |
| Une opération est déjà en cours | Attendez la fin. |

Une mise à jour ou un redémarrage interrompt tout le trafic qui traverse le pare-feu.
