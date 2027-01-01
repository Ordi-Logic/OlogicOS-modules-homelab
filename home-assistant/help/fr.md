## À quoi sert ce module
**Home Assistant** affiche et pilote votre domotique en temps réel : capteurs, prises, thermostats, ouvrants, caméras, scènes, scripts, mises à jour et sauvegardes.

## Mise en route
1. Dans Home Assistant : profil, onglet Sécurité, créez un **jeton d'accès longue durée**.
2. Ajoutez une instance avec l'URL et le jeton, puis **Tester la connexion**.

## Fonctionnalités
### Tableau de bord & Énergie
Puissance totale, température et humidité, commandes rapides par pièce, historique 24 h et entités épinglées.

### Explorateur d'entités
Recherche et filtres par domaine et pièce, attributs et actions. L'étoile **épingle** une entité au widget, avec une étiquette et une catégorie.

### Scènes & Scripts, Caméras & Sécurité
Lancez scènes et scripts ; surveillez portes, fuites, fumée et gaz ; vignettes des caméras.

### Mises à jour et Système
Installer ou ignorer une mise à jour (avec sauvegarde préalable), créer des sauvegardes, vérifier la configuration, redémarrer, gérer les automations. Un redémarrage est refusé si la configuration est invalide.

### Widget
Vos entités épinglées, la puissance, la température et les mises à jour.

En rôle lecteur, les équipements ne sont pas pilotables.

Autre modèle de widget, **Caméra** (à choisir dans la liste « Modèle », à l'ajout ou depuis l'engrenage) : l'image d'une caméra, actualisée toutes les 10 s (en pause si l'onglet est masqué). Les caméras épinglées sont proposées ; sans épingle, toutes. Le choix est mémorisé sur cet appareil.

## Configuration
| Champ | Rôle |
| --- | --- |
| URL de base, Jeton | Accès au serveur. |
| Ignorer les erreurs de certificat | Utile en réseau local auto-signé. |
| Domaines synchronisés | Seuls ces domaines sont chargés. |
| Filtre d'entités | Motifs `*rack*` ou `/regex/`, facultatif. |
| Nombre maximal d'entités | 2000 ; les entités épinglées sont toujours conservées. |

## Dépannage
- **Jeton refusé** : recréez le jeton.
- **Reconnexion…** : le serveur est injoignable ; les derniers états connus restent affichés.
- **Entités ignorées** : augmentez le plafond ou restreignez les domaines.
- **Synchronisation en cours** : patientez avant d'épingler.
- **Saisissez le jeton** : requis après un changement d'URL.
