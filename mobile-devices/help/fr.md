## À quoi sert ce module
**Téléphones** relie des téléphones Android à OlogicOS : présence, batterie et stockage libre, avec alertes.

L'application Android (10 ou plus récent) se télécharge depuis les releases GitHub d'OlogicOS ; le lien est dans **Ajouter un téléphone**. Autorisez l'installation d'applications de cette source.

## Mise en route
1. Ouvrez **Téléphones** puis **Ajouter un téléphone**.
2. Vérifiez l'adresse du serveur : c'est celle que le téléphone utilisera, en `https`, joignable aussi hors de chez vous si vous le souhaitez (reverse proxy ou VPN).
3. **Générer le code**, puis scannez-le avec l'application. Le code vaut 5 minutes et ne sert qu'une fois.

Le téléphone devient une instance **privée** du compte qui a généré le code : seuls ce compte et les administrateurs la voient.

## Fonctionnalités
- En ligne ou hors ligne, dernière communication, modèle et version Android.
- Batterie, historique de la batterie et stockage libre.
- Alertes : stockage presque plein, batterie faible, téléphone hors ligne (désactivée par défaut).
- **Faire sonner** : le téléphone sonne 30 secondes au volume d'alarme, même en silencieux. La demande est abandonnée s'il reste injoignable 2 minutes.
- **Message** : texte affiché en notification, conservé 7 jours tant que le téléphone est injoignable.
- **Notifications** : vos alertes OlogicOS (avertissement et plus), avec les mêmes droits et préférences que les notifications du navigateur.
- **Révoquer l'accès** : le téléphone ne peut plus rien envoyer. Supprimer l'instance fait de même et efface son historique.

### Widget
Batterie et stockage d'un téléphone, ou liste des téléphones.

## Configuration
| Champ | Rôle |
| --- | --- |
| Intervalle d'envoi (minutes) | Fréquence demandée à l'application (15). |
| Hors ligne après (minutes) | Silence au-delà duquel le téléphone est signalé hors ligne (120). |
| Historique conservé (jours) | Durée de conservation des mesures (30). |

Les seuils des alertes se règlent dans l'onglet **Règles d'alertes** de l'instance.

## Licence
Les téléphones ne comptent pas dans le quota d'instances : 3 en édition Community, sans limite en Pro et Enterprise.

## Dépannage
- **Adresse refusée** : l'adresse doit commencer par `https://`.
- **Code refusé par l'application** : il a expiré ou a déjà servi ; générez-en un autre.
- **Pas de notification** : autorisez les notifications de l'application et son fonctionnement en arrière-plan.
- **Téléphone hors ligne** : vérifiez qu'il joint le serveur et que l'application n'est pas bloquée par l'économie de batterie.
