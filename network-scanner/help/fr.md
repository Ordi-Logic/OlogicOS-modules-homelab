## À quoi sert ce module
**Découverte réseau & scanner de ports** inventorie les hôtes d'un segment, identifie les services et signale les changements (nouvel hôte, port ouvert, port à risque).

## Mise en route
1. Ajoutez une instance par segment avec ses plages IP.
2. **Tester la plage**, enregistrez, puis **Scanner maintenant**.

Ne scannez que des réseaux que vous êtes autorisé à tester ; les plages publiques sont refusées.

## Fonctionnalités
### Inventaire des hôtes
Filtres (en ligne, non approuvés, ports à risque), détail d'un hôte : MAC et constructeur, bail DHCP, historique, nom personnalisé, notes, **Marquer comme approuvé**.

### Alerte « Hôte surveillé hors ligne »
Cochez **Surveiller** sur la fiche d'un hôte puis **Enregistrer** : seuls les hôtes surveillés déclenchent cette alerte. Aucun hôte ne l'est par défaut. Le journal des changements note toutes les disparitions. Les alertes déjà ouvertes restent à fermer à la main.

### Réveil (Wake-on-LAN)
Bouton **Réveiller** sur la fiche d'un hôte, ou dans la liste pour un hôte hors ligne (MAC connue). Le Wake-on-LAN doit être activé dans le BIOS et la carte réseau, et le paquet doit atteindre le réseau local : avec Docker en réseau ponté, utilisez `network_mode: host` ou un satellite sur ce réseau.

### Ports & services, Par services détectés
Matrice des ports ouverts ; les services reconnus peuvent être configurés comme instance d'un module ou ignorés.

Les ports d'impression brute (9100 à 9107) sont seulement signalés comme ouverts : rien ne leur est envoyé, car une imprimante imprimerait la requête. Il n'y a donc ni lien web ni identification du service sur ces ports (par exemple Node exporter).

### Journal des changements
Hôtes apparus ou disparus, ports ouverts ou fermés, services modifiés.

### Scan ad hoc
Une cible privée, sans créer d'instance ni enregistrer le résultat.

### Widget
Hôtes en ligne, ports ouverts et alertes.

Autre modèle de widget, **Nouveautés réseau** (à choisir dans la liste « Modèle », à l'ajout ou depuis l'engrenage) : les derniers changements d'un réseau (appareils apparus ou disparus, ports ouverts ou fermés), actualisés à chaque fin de scan.

## Configuration
| Champ | Rôle |
| --- | --- |
| Plages IP, IP à exclure | CIDR, début-fin ou IP ; /16 au maximum. |
| Moteur de scan | TCP natif, ou nmap s'il est installé. |
| Profil de ports | Homelab rapide, Top 100, 1-1024 ou personnalisé (2000 ports max). |
| Parallélisme, Délai par sonde | 50 et 800 ms. |
| Alertes (hôte, port, port à risque) | Activées par défaut. |
| Scans manqués avant « hors ligne » | 2. |
| Intervalle de scan (s) | 900. |

## Dépannage
- **MAC non visible** : l'hôte est sur un autre segment (VLAN, routeur, conteneur en bridge) ou n'a pas répondu à ARP.
- **UDP absent** : le moteur natif ne le scanne pas.
- **nmap indisponible** : installez-le ou choisissez le moteur natif.
- **Un scan est déjà en cours** : attendez la fin.
