## À quoi sert ce module
**Téléphones** relie des téléphones Android à OlogicOS : présence, batterie, stockage libre, position, réseau et données mobiles, avec alertes.

L'application Android (10 ou plus récent) se télécharge depuis les releases GitHub d'OlogicOS ; le lien est dans **Ajouter un téléphone**. Autorisez l'installation d'applications de cette source.

## Mise à jour de l'application
Quand une version plus récente est publiée, la fiche du téléphone l'indique : **Mettre à jour** l'envoie au téléphone, qui télécharge l'APK depuis votre serveur. L'option **Mettre à jour l'application automatiquement** (configuration du téléphone, désactivée par défaut) le fait sans clic, au plus une fois par jour.

- La première fois, Android demande d'autoriser OlogicOS à installer des applications, puis de confirmer. Touchez la notification. Ensuite, à partir d'Android 12, l'installation peut se faire sans confirmation.
- Une application antérieure à la version 0.4.0 ne sait pas se mettre à jour : installez la nouvelle à la main, une fois.
- Le serveur doit pouvoir joindre GitHub. Android refuse tout APK signé avec une autre clé.

## Mise en route
1. Ouvrez **Téléphones** puis **Ajouter un téléphone**.
2. Vérifiez l'adresse du serveur : c'est celle que le téléphone utilisera, en `https`, joignable aussi hors de chez vous si vous le souhaitez (reverse proxy ou VPN).
3. **Générer le code**, puis scannez-le avec l'application. Le code vaut 5 minutes et ne sert qu'une fois.

Le téléphone devient une instance **privée** du compte qui a généré le code : seuls ce compte et les administrateurs la voient.

## Fonctionnalités
- **Téléphones affichés** : cochez un ou plusieurs téléphones ; chacun a sa colonne (au moins un reste coché).
- Les sections sont fermées à l'ouverture : cliquez sur un titre pour l'ouvrir, colonne par colonne.
- En ligne ou hors ligne, dernière communication, modèle et version Android.
- Batterie, historique de la batterie et stockage libre.
- Alertes : stockage presque plein, batterie faible, téléphone hors ligne (désactivée par défaut).
- **Faire sonner** : le téléphone sonne 30 secondes au volume d'alarme, même en silencieux. La demande est abandonnée s'il reste injoignable 2 minutes.
- **Message** : texte affiché en notification, conservé 7 jours tant que le téléphone est injoignable.
- **Notifications** : vos alertes OlogicOS (avertissement et plus), avec les mêmes droits et préférences que les notifications du navigateur.
- **Approbations** (application 0.6.0) : quand le Co-Pilote attend votre accord, la notification propose **Approuver** et **Refuser**. Approuver demande le déverrouillage du téléphone, s'il en a un. Une action destructive n'offre que **Refuser** : touchez la notification pour voir la demande.
- **Révoquer l'accès** : le téléphone ne peut plus rien envoyer. Supprimer l'instance fait de même et efface son historique.

## Échange de fichiers
Sur la fiche d'un téléphone, **Fichiers accessibles** associe des stockages à **ce téléphone** : tout le stockage ou un seul dossier, en **lecture** ou en **lecture et envoi**. Rien n'est accessible par défaut.

Sur le téléphone (application 0.5.0 ou plus récente) :
- menu **Fichiers** : parcourir, télécharger (dans `Téléchargements/OlogicOS`), envoyer des fichiers, créer un dossier ;
- depuis une autre application : **Partager → OlogicOS**, choisir le dossier, confirmer.

Sécurité :
- Le téléphone ne peut **ni supprimer, ni renommer, ni écraser** : un fichier existant donne « nom (2) ».
- Il n'a jamais plus de droits que son propriétaire. Un opérateur ne voit que les stockages qu'un administrateur lui a ouverts.
- Retirer l'association, révoquer ou désactiver le téléphone coupe l'accès à la requête suivante (un transfert déjà en cours se termine).
- L'application demande le déverrouillage du téléphone, s'il en a un.
- Les envois et téléchargements sont inscrits au journal d'événements.

## Position, réseau et données
Rien n'est transmis sans l'accord donné **sur le téléphone**, catégorie par catégorie (application > État > Données partagées). La console peut seulement restreindre.

- **Carte** : une seule pour tous les téléphones cochés, chacun de sa couleur, avec trajet sur 24 heures, 7 ou 30 jours et zones. Elle cadre toutes les positions ; après un déplacement, **Voir tout** les réaffiche.
- **Position et zones** (par téléphone) : dernière position avec sa précision, **Localiser maintenant** et **Centrer sur le téléphone**. Visible par le propriétaire du téléphone et les administrateurs seulement ; la consultation du téléphone d'autrui est journalisée. **Effacer les positions** supprime l'historique des positions.
- **Zones** : placez la croix de la carte, nommez la zone, choisissez le rayon (50 m au minimum, 10 zones par téléphone). L'entrée et la sortie sont des événements, activables comme alertes dans **Règles d'alertes**.
- **Réseau** : Wi-Fi ou cellulaire, opérateur, génération, signal, consommation du mois. Le nom du Wi-Fi suit les mêmes règles que la position.
- **Fond de carte** (admin) : OpenStreetMap par défaut, relayé par le serveur.

Pour des appareils d'employés, informer les personnes, justifier la collecte et limiter sa durée reste à la charge de l'organisation (Loi 25, RGPD).

### Widget
Batterie et stockage d'un téléphone, ou liste des téléphones.

Autre modèle de widget, **Carte des appareils** (à choisir dans la liste « Modèle », à l'ajout ou depuis l'engrenage) : la dernière position et les zones des appareils choisis sur une seule carte. Seuls les appareils que vous gérez et qui partagent leur position y figurent ; les autres sont comptés sous la carte.

## Configuration
| Champ | Rôle |
| --- | --- |
| Intervalle d'envoi (minutes) | Fréquence demandée à l'application (15). |
| Hors ligne après (minutes) | Silence au-delà duquel le téléphone est signalé hors ligne (120). |
| Historique conservé (jours) | Durée de conservation des mesures, positions comprises (30). |
| Mettre à jour l'application automatiquement | Propose chaque nouvelle version au téléphone (désactivé). |
| Recevoir la position / le réseau / la consommation | Restreint ce que le serveur accepte. |
| Suivi de position de / à | Plage horaire (heure du téléphone) hors de laquelle aucune position n'est enregistrée. Vide : en tout temps. |
| Quota mensuel de données mobiles (Go) | Base de l'alerte de quota (0 : aucune). |

Les seuils des alertes se règlent dans l'onglet **Règles d'alertes** de l'instance.

## Licence
Les téléphones ne comptent pas dans le quota d'instances : 3 en édition Community, sans limite en Pro et Enterprise.

## Dépannage
- **Adresse refusée** : l'adresse doit commencer par `https://`.
- **Code refusé par l'application** : il a expiré ou a déjà servi ; générez-en un autre.
- **Pas de notification** : autorisez les notifications de l'application et son fonctionnement en arrière-plan.
- **Téléphone hors ligne** : vérifiez qu'il joint le serveur et que l'application n'est pas bloquée par l'économie de batterie.
