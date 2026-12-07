# Fortinet FortiGate

Suivez votre pare-feu [FortiGate](https://www.fortinet.com/products/next-generation-firewall)
depuis Gladys, sur votre réseau local : sachez qui est à la maison d'après les
appareils que voit le FortiGate, surveillez son processeur, sa mémoire et ses
sessions, et soyez prévenu quand un appareil inconnu rejoint le réseau ou
quand le FortiGate ne répond plus. Lecture seule : l'intégration ne modifie
jamais rien sur le FortiGate.

> **Développée sans le matériel : vos retours sont les bienvenus.** Cette
> intégration a été construite et testée sur les réponses documentées de
> l'API REST de FortiOS (FortiOS 6.x et 7.x), pas sur un vrai FortiGate. Si
> quelque chose ne marche pas comme décrit, dites-le sur le
> [forum Gladys](https://community.gladysassistant.com) ou dans les
> [issues](https://github.com/guim31/gladys-fortinet/issues).

Cette intégration n'est pas affiliée à Fortinet. Fortinet, FortiGate et
FortiOS sont des marques de Fortinet, Inc.

## Ce qu'il faut

- Gladys Assistant 5.1.0 ou plus récent.
- Un FortiGate (ou FortiWiFi) sous FortiOS 6.x ou 7.x, joignable depuis
  Gladys sur son port d'administration HTTPS.
- Le jeton d'un **administrateur REST API**, avec un profil d'accès en
  lecture seule.
- Pour la présence : la **détection des appareils** activée sur les
  interfaces du LAN (active par défaut sur le LAN de la plupart des modèles) :
  l'intégration lit l'inventaire des appareils de FortiOS (Dashboard → Assets /
  Device Inventory).

## Mise en place

### Un profil d'accès en lecture seule

Dans FortiOS, **System → Admin Profiles → Create New** : donnez-lui un nom
(par exemple `gladys-read`) et mettez toutes les permissions sur **Read**, ou
au moins **System** et **User & Device**. **None** partout ailleurs convient.

### L'administrateur REST API

**System → Administrators → Create New → REST API Admin** :

- **Administrator profile** : le profil en lecture seule ci-dessus ;
- **Trusted Hosts** : l'adresse IP de la machine où tourne Gladys (par
  exemple `192.168.1.20/32`). FortiOS refuse le jeton venant de toute autre
  adresse ;
- **Virtual domains** (seulement avec des VDOM) : le VDOM à lire.

FortiOS affiche le jeton d'API **une seule fois**, quand vous cliquez sur OK :
copiez-le.

### La configuration

Dans Gladys, **Intégrations → Fortinet FortiGate → Configuration** :

- **Adresse du FortiGate** : son adresse IP locale ou son nom d'hôte, comme
  `192.168.1.99`. HTTPS est utilisé sauf si vous tapez `http://`. Une URL
  complète avec un port, comme `https://192.168.1.99:8443`, marche aussi.
- **Port HTTPS** : le port de l'interface d'administration (`admin-sport`),
  443 sauf si vous l'avez changé.
- **Jeton d'API** : le jeton copié plus haut.
- **Accepter un certificat auto-signé** : cochez-le, sauf si vous avez
  installé un certificat auquel Gladys fait confiance : un FortiGate sert son
  interface d'administration avec son propre certificat d'usine, que Gladys ne
  peut pas vérifier.
- **VDOM** : seulement avec des domaines virtuels, le VDOM dont lire les
  appareils. Vide : le VDOM par défaut de l'administrateur.
- **Intervalle de rafraîchissement** : de 10 secondes à 1 minute (30 secondes
  par défaut).
- **Délai de départ (minutes)** : voir les capteurs de présence plus bas.
- **Langue des noms** : la langue des noms d'appareils et de fonctionnalités,
  fixés quand un appareil est ajouté à Gladys.

Puis **Tester la connexion** : elle lit le FortiGate et affiche son modèle et
sa version de FortiOS, combien d'appareils de son inventaire sont en ligne,
et ce que le jeton ne peut pas lire. Ouvrez ensuite l'onglet **Découverte**.

## Les appareils

Tous les appareils sont en lecture seule, et viennent de l'onglet
**Découverte**.

### Le FortiGate

- **Charge du processeur** et **Mémoire utilisée**, en % ;
- **Sessions actives** : le nombre de sessions de la table des sessions ;
- **Version de FortiOS**, avec le numéro de build.

### Capteurs de présence

L'onglet Découverte liste l'inventaire des appareils du FortiGate, les
appareils en ligne d'abord. Ajoutez ceux à suivre (surtout les téléphones) :
chacun devient un appareil avec :

- **Présence** : présent tant que FortiOS voit l'appareil en ligne, absent
  une fois hors ligne depuis plus que le **Délai de départ (minutes)**
  (5 minutes par défaut : un téléphone en veille quitte le Wi-Fi quelques
  minutes) ;
- **Adresse IP** et **Interface** : les dernières que FortiOS a indiquées ;
- **Vu pour la dernière fois** : quand l'appareil a été vu en ligne pour la
  dernière fois, en heure locale. Tant que l'appareil est présent, elle avance
  par pas de 10 minutes ; une fois absent, elle donne la minute exacte où il a
  été vu pour la dernière fois.

Un appareil est identifié par son adresse MAC. FortiOS 7.x regroupe les
adresses d'un même appareil (Wi-Fi et câble, par exemple) sous une adresse
MAC principale : l'intégration suit celle-là. Un téléphone qui utilise une
**adresse Wi-Fi privée** montre une MAC différente par réseau, et parfois une
nouvelle avec le temps : désactivez l'adresse privée pour le réseau de la
maison.

## Tableau de bord

Deux widgets :

- **FortiGate** : processeur, mémoire et sessions, puis la version de
  FortiOS, le modèle et les appareils en ligne. Le réglage **Afficher
  version, modèle et appareils en ligne** masque la seconde partie.
- **Appareils présents** : les appareils suivis, les présents d'abord, avec
  depuis combien de temps les absents sont partis. Son réglage **Afficher**
  propose **Tous les appareils suivis** ou **Les présents seulement**.

## Scènes

### Déclencheurs

- **Appareil inconnu connecté** : une adresse MAC jamais vue apparaît en
  ligne dans l'inventaire des appareils. La première lecture apprend le
  réseau tel qu'il est, sans déclencher. Filtre : **Interface (vide :
  toutes)** (le nom que donne FortiOS, comme `internal`, `lan` ou `wifi`).
  Variables : **Adresse MAC**, **Adresse IP**, **Nom d'hôte**, **Interface**.
- **FortiGate injoignable** : le FortiGate ne répond plus, deux lectures de
  suite (coupure de courant, redémarrage, problème réseau). Variable :
  **Raison**. Il ne se déclenche que pour un FortiGate qui répondait avant, et
  pas pour un jeton refusé.
- **FortiGate de nouveau joignable** : il répond de nouveau. Variable :
  **Coupure (minutes)**.

### Actions

- **Qui est là (FortiGate)** : lit le FortiGate maintenant, et donne
  **Appareils présents** (combien d'appareils suivis sont présents) et **Noms
  des appareils présents** (leurs noms dans Gladys, séparés par des
  virgules). Elle échoue quand aucun appareil n'est suivi ou quand le
  FortiGate ne peut pas être lu.

### Idées de scènes

- Chaque soir à 22 h, **Qui est là (FortiGate)**, puis si **Appareils
  présents** vaut 0, armer l'alarme.
- **Appareil inconnu connecté** sur l'interface invités : envoyer un message
  avec le **Nom d'hôte** et l'**Adresse IP**.
- **FortiGate injoignable** : passer une lampe en rouge, ou envoyer un
  message par un canal qui ne dépend pas de ce pare-feu.

## Fréquence de lecture du FortiGate

Chaque lecture fait trois requêtes GET (état du système, usage des
ressources, inventaire des appareils), à l'**Intervalle de
rafraîchissement**. Gladys n'interroge pas les appareils : l'intégration lit
le FortiGate avec son propre minuteur et n'envoie que les valeurs qui ont
changé (et chaque valeur de nouveau toutes les quelques heures, pour que
Gladys ne l'affiche jamais comme ancienne). Un jeton refusé n'est réessayé
que toutes les 5 minutes, pour que la protection de connexion de FortiOS ne
bloque pas l'adresse de Gladys.

## Dépannage

- **Le FortiGate ne répond pas** : vérifiez l'adresse et le **Port HTTPS**,
  et que l'accès d'administration HTTPS est activé sur l'interface que Gladys
  joint.
- **Certificat refusé** : cochez **Accepter un certificat auto-signé**.
- **Jeton refusé** : le jeton est faux, ou l'adresse de Gladys n'est pas dans
  les **Trusted Hosts** de l'administrateur REST API (FortiOS répond de la
  même façon dans les deux cas).
- **Il manque un droit de lecture** : le profil d'accès doit avoir **Read** sur
  **System** et **User & Device**. Sans **User & Device**, le FortiGate est lu
  mais pas la présence.
- **Introuvable : vérifiez le nom du VDOM** : le **VDOM** n'existe pas, ou
  l'administrateur n'y appartient pas.
- **Aucun appareil dans l'onglet Découverte** : activez la détection des
  appareils sur les interfaces du LAN (Network → Interfaces → l'interface →
  **Device detection**).

## Limites

- Lecture seule : l'intégration n'envoie jamais que des requêtes GET.
- La présence dépend de la détection des appareils de FortiOS : un appareil
  qui ne passe jamais par le FortiGate (même switch, aucun trafic routé) peut
  apparaître hors ligne.
- FortiOS 6.0 et 6.2 n'ont pas d'indicateur « en ligne » : un appareil compte
  comme en ligne s'il a été vu il y a moins de 3 minutes (comme dans
  l'intégration Home Assistant).
- Un seul FortiGate par intégration. FortiManager et FortiCloud ne sont pas
  utilisés.
- Développée à partir de la documentation de FortiOS et de
  l'[intégration Home Assistant](https://www.home-assistant.io/integrations/fortios/),
  sans vrai FortiGate.
