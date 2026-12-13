# Module « billet » : billetterie de la paroisse

Billetterie des événements de la paroisse (reprise des fonctionnalités de billetterie HelloAsso, périmètre et plan :
documents « Billetterie paroisse – MCD et périmètre fonctionnel » et « Billetterie paroisse – Plan de développement »).

À ne pas confondre avec l'onglet **CLC** (`billetteries.js`, droit `billetteries`), tableau de bord en lecture seule
des billetteries HelloAsso, qui n'appartient pas à ce module.

## Isolation

Tout le module est identifiable et peut être retiré sans toucher au reste de l'annuaire :

- **Code** : tout dans ce dossier `billet/`. Page publique : `…/billet/?e=<slug>` (`&k=<jeton>` pour un lien privé),
  avec le parcours d'achat ; commande vue par son acheteur : `…/billet/?c=<jeton de la commande>` (lien secret).
  Back-office : `…/billet/admin.html`, qui reprend la session de l'annuaire, ouvert dans un cadre par l'onglet
  « Billetterie » de l'annuaire (`#billet`, `billet/onglet.js`) ; réservé aux gestionnaires de `billet.gestionnaires`
  (fonction `billet_mon_droit` : « toutes » ou « gestionnaire ») ; les administrateurs de l'annuaire n'y ont pas accès d'office. Adresses : `#nouvelle`, `#b/<id>` (la billetterie), `#b/<id>/catalogue`
  (tarifs, options, questions et codes promo ; une création mène directement à cette 2e étape), `#b/<id>/limites` (3e
  étape « Jauges et limites » : jauge totale de l'événement (seulement sans dates), places des dates (avec la case
  « Afficher les places restantes des formules »), quota des tarifs (un par nom de tarif, commun à toutes les formules : une ligne par tarif, comme dans la grille des prix), quota
  des options, dans un seul tableau : limite (4 chiffres au plus), vendues, restantes (compte tenu des dates de la formule, ou de la jauge sans dates) et
  contrôles en direct : erreurs bloquantes (limite sous les ventes),
  avertissements (limite sans effet, places jamais vendables, formule complète à cause d'une date) ; ces quantités
  ne se saisissent plus ailleurs ; le maximum par commande d'un tarif n'est plus réglable dans l'interface : 50 billets par commande au plus).
- **Base** : tables dans le schéma `billet` ; fonctions appelables (RPC) dans `public`, toutes nommées `billet_*` ;
  pas de colonne ajoutée aux tables de l'annuaire (les gestionnaires sont dans `billet.gestionnaires`).
- **Fonctions Edge** : nommées `billet-*`, source dans `edge/<nom>/index.ts`. Secrets : `BILLET_*`.
  - `billet-paiement` (verify_jwt désactivé) : paiement Stripe Checkout (`ouvrir`, `verifier`, `annuler` : « Vider la commande », qui ferme d'abord les pages
    Stripe encore ouvertes) et webhook Stripe.
    Secrets : `BILLET_STRIPE_SECRET_KEY` (clé secrète, `sk_test_…` puis `sk_live_…`), `BILLET_STRIPE_WEBHOOK_SECRET`
    (`whsec_…`, facultatif ; webhook Stripe vers `…/functions/v1/billet-paiement`, événements `checkout.session.completed`,
    `checkout.session.async_payment_succeeded`, `checkout.session.expired`). Sans webhook, la commande est confirmée au
    retour de la page Stripe. Une commande confirmée déclenche l'e-mail avec les billets (`billet-email`).
  - `billet-email` (verify_jwt désactivé) : e-mail de confirmation d'une commande par Brevo, avec le billet PDF de chaque
    participant nommé en pièce jointe, une seule fois par commande (`billet_envoi_reserver` / `billet_envoi_resultat`,
    migration 31) ; appelé par `billet-paiement` (paiement confirmé) et par la page d'achat (commande gratuite). Hors
    production (page d'achat autre que `…/annuaire-lyon-centre/billet/` : poste local), l'e-mail part à l'adresse du secret
    `BILLET_EMAIL_TEST`, objet « [TEST] », vrai destinataire rappelé ; sans ce secret, rien ne part. La version de test
    `/dev/` (faux serveur) n'envoie rien. Secrets : `BREVO_API_KEY` et `EXPEDITEUR_EMAIL` (communs avec `envoyer-message` ;
    Brevo gratuit : 300 e-mails par jour, partagés avec les codes de connexion), `BILLET_EMAIL_TEST`. **Déploiement** :
    avec `billet-pdf-dessin.js` (copie conforme de `billet/billet-pdf-dessin.js`, à redéployer quand il change) ; les
    polices sont lues sur le site publié.
- **Crochets hors du dossier** : chaque ligne ajoutée ailleurs porte la mention `[module billet]`.
  `grep -rn "module billet" --exclude-dir=billet --exclude-dir=node_modules .` les liste tous.

| Fichier | Crochet |
| --- | --- |
| `playwright.config.js` | `testMatch` : ajoute `billet/tests/**/*.spec.js` |
| `playwright.parcours.config.js` | `testMatch` : ajoute `billet/parcours/**/*.spec.js` (parcours de bout en bout, `npm run parcours`) |
| `scripts/site.sh` | copie `billet/` (et ses polices `billet/polices/`) dans le site publié et `billet/entrees/` à `…/entrees/` ; en version de test, assemble `billet/demo.js` (aussi chargé par l'application Entrées) |
| `CLAUDE.md` | paragraphe « Billetterie de la paroisse » |
| `index.html` | onglet « Billetterie » (`#sw-billet`), vue `#billet-view` et son cadre, style `.billet-cadre`, script `billet/onglet.js` |
| `app.js` | droit `canBillet` (`api.droitBillet`), adresse `#billet` dans `route()`, couleur `PAGES.billet` |
| `api.js` | `droitBillet` (`billet_mon_droit`) |
| `tests/fake-api.js` | `droitBillet`, `S.billetGestionnaires` (`user.billet` dans les tests) |
| `scripts/demo.js` | `admin@example.org` et les responsables du site gestionnaires en version de test |

## Base de données

Migrations dans `sql/`, dans l'ordre, chacune appliquée avec `apply_migration` sous le nom indiqué en tête du fichier
(la copie ici sert de référence et au retrait ; ne jamais modifier une migration déjà appliquée, en ajouter une) :

1. `01_billet_schema.sql` → `billet_schema` (appliquée le 5 décembre 2026)
2. `02_billet_fonctions_lecture.sql` → `billet_fonctions_lecture` (appliquée le 5 décembre 2026)
3. `03_billet_fonctions_admin.sql` → `billet_fonctions_admin` (back-office, étape 1 ; exécutée le 6 décembre 2026 dans le SQL Editor, donc absente de la liste des migrations)
4. `04_billet_fonctions_catalogue.sql` → `billet_fonctions_catalogue` (back-office, étape 2 : tarifs, options, questions, codes promo ; exécutée le 6 décembre 2026 dans le SQL Editor)
5. `05_billet_fonctions_achat.sql` → `billet_fonctions_achat` (parcours d'achat : `billet_evenement` complété par les options et questions, `billet_code_verifier`, `billet_commander`, `billet_commande` ; exécutée le 6 décembre 2026 dans le SQL Editor)
6. `06_billet_fonctions_paiement.sql` → `billet_fonctions_paiement` (paiement Stripe : fonctions `billet_paiement_*`, réservées à la clé de service, donc à la fonction Edge ; exécutée le 6 décembre 2026 dans le SQL Editor)
7. `07_billet_formules_jauges.sql` → `billet_formules_jauges` (formules et jauges : tables `formules`, `jauges`, `jauges_formules`, colonne `tarifs.formule_id`, déclencheur sur les billets ; exécutée le 6 décembre 2026 dans le SQL Editor)
8. `08_billet_dates.sql` → `billet_dates` (les jauges deviennent les dates de l'événement : tables `dates` (nom, début, fin, quota facultatif) et `formules_dates`, déclencheur `controler_dates`, `billet_admin_date_enregistrer` ; la formule porte ses dates ; `billet_evenement` donne les dates de chaque formule)
9. `09_billet_images.sql` → `billet_images` (photos de bannière et de vignette : espace de stockage public `billet-images`, un dossier par billetterie, dépôt réservé à ceux qui la gèrent via `billet_image_autorisee` ; exécutée le 6 décembre 2026 dans le SQL Editor)
10. `10_billet_commande_50.sql` → `billet_commande_50` (jusqu'à 50 billets par commande au lieu de 20 : `billet_commander` reprise de la 5, seule la limite change ; exécutée le 7 décembre 2026 dans le SQL Editor)
11. `11_billet_options_icone.sql` → `billet_options_icone` (icône facultative d'une option : colonne `options.icone`, nom d'une icône Lucide de `billet/icones.js` ; `billet_admin_option_enregistrer` et `billet_evenement` reprises en base avec un seul ajout chacune ; exécutée le 7 décembre 2026 dans le SQL Editor)
12. `12_billet_droit_gestion.sql` → `billet_droit_gestion` (droit de l'onglet « Billetterie » : `billet.peut_gerer` et `billet_mon_droit` ne donnent plus rien d'office aux administrateurs de l'annuaire ; le compte qui a le droit « billetteries » (CLC) est inscrit gestionnaire de toutes les billetteries, adresse lue en base ; exécutée le 7 décembre 2026 dans le SQL Editor)
13. `13_billet_jauge_sans_dates.sql` → `billet_jauge_sans_dates` (jauge totale seulement sans dates : remise à vide là où il y a des dates, déclencheur `jauge_sans_dates` qui refuse une jauge sur une billetterie avec dates (`billetteries_jauge_dates`), déclencheur `retirer_jauge` qui la remet à vide à l'ajout d'une date ; exécutée le 7 décembre 2026 dans le SQL Editor)
14. `14_billet_quota_par_tarif.sql` → `billet_quota_par_tarif` (quota d'un tarif commun à toutes les formules : `billet.places_prises(billetterie, tarif)` compte les billets de tous les tarifs du même nom, quotas existants harmonisés, déclencheur `quota_par_nom` qui garde le même quota (et l'affichage du reste) sur les tarifs d'un même nom, déclencheur `controler_quota_tarif` qui vérifie le quota billet par billet ; exécutée le 7 décembre 2026 dans le SQL Editor)
15. `15_billet_sous_theme.sql` → `billet_sous_theme` (colonne facultative `sous_theme` de `billet.billetteries`, 200 caractères, enregistrée par `billet_admin_enregistrer`, renvoyée par `billet_evenement` ; affichée sous le thème, plus petite ; Conférence Lyon Centre 2027 : thème « Fragile », sous-thème « ce qui nous rend humains ») — exécutée le 9 décembre 2026.
16. `16_billet_question_cible.sql` → `billet_question_cible` (à qui une question complémentaire est posée : colonne `questions.cible` (`payeur`, `participants` par défaut, `tous`), table `reponses_payeur` (réponses du payeur, une par commande), contrôle commun `billet.reponse_valable` ; `billet_admin_question_enregistrer`, `billet_admin_element_supprimer`, `billet_evenement` et `billet_commander` reprises en base avec ces ajouts) — exécutée le 9 décembre 2026.
17. `17_billet_code_court.sql` → `billet_code_court` (contrôle des entrées, lot 1 : code court de 8 caractères par billet, colonne `participants.code_court`, fonction `billet.nouveau_code_court` ; `billet_commande` renvoie en plus `code_qr` et `code_court` des billets payés ou ajoutés à la main, affichés sur la page de la commande : un billet par participant, avec son QR (dessiné par `qrcode-generator.js`, bibliothèque MIT recopiée telle quelle) et son code court, bouton « Imprimer ») — à exécuter.
18. `18_billet_entrees_equipe.sql` → `billet_entrees_equipe` (contrôle des entrées, lot 2 : tables `administrateurs` (administrateurs de chaque événement, adresses Google), `controles` (code d'équipe à 6 chiffres par billetterie), `benevoles` (prénom et jeton secret du téléphone), `essais_code` (frein aux codes tapés au hasard : 60 faux codes en 10 minutes bloquent les essais) ; fonctions `billet_admin_administrateurs`, `billet_entrees_moi`, `billet_entrees_equipe`, `billet_entrees_ouvrir`, `billet_entrees_nouveau_code`, `billet_entrees_retirer`, `billet_entrees_rejoindre` et `billet_entrees_benevole` (ces deux dernières sans connexion)) — à exécuter.
19. `19_billet_entrees_scan.sql` → `billet_entrees_scan` (contrôle des entrées, lot 3 : table `passages` (chaque scan, avec son identifiant choisi par le téléphone, son résultat vert / orange / laisse / rouge et sa raison), fonctions `billet_entrees_passer` (la base décide ; billet verrouillé : deux portes en même temps, le premier gagne), `billet_entrees_annuler`, `billet_entrees_mes_entrees`, `billet_entrees_chercher` (sans connexion, avec le jeton du bénévole) ; `billet.valable_aujourdhui` d'après les dates de la formule du billet) — à exécuter.
20. `20_billet_entrees_hors_ligne.sql` → `billet_entrees_hors_ligne` (contrôle des entrées, lot 4 : `billet_entrees_liste` (liste des billets pour le téléphone, codes jamais envoyés en clair : seulement leur empreinte SHA-256), `billet_entrees_envoyer` (entrées décidées sans réseau, envoyées au retour ; colonne `passages.doublon` quand deux téléphones ont laissé entrer le même billet)) — à exécuter.
21. `21_billet_entrees_direct.sql` → `billet_entrees_direct` (contrôle des entrées, lot 5 : l'organisateur suit les entrées en direct, relues toutes les 3 secondes : `billet_entrees_direct` (entrés / vendus, attendus aujourd'hui, arrivées par jour et par quart d'heure, par formule, tarif et option, refus, alertes, bénévoles), `billet_entrees_fil` (derniers passages et alertes : doublon hors ligne, laissé entrer, autre jour, inconnu, autre événement), `billet_entrees_orga_chercher`, `billet_entrees_orga_billet`, `billet_entrees_orga_annuler` (annule l'entrée d'un billet), `billet_entrees_orga_scanner` (l'organisateur rejoint l'équipe pour scanner aussi)) — à exécuter.
22. `22_billet_entrees_cloture.sql` → `billet_entrees_cloture` (contrôle des entrées, lot 6 : `billet_entrees_fermer` (le code ne marche plus, les téléphones des bénévoles quittent l'équipe et effacent la liste), `billet_entrees_absents` (bilan), `billet_admin_participants` (onglet « Participants » du back-office : colonne « Entré », « Absent » une fois le contrôle fermé, filtres, sans export)) — à exécuter.

23. `23_billet_commande_options_dates.sql` → `billet_commande_options_dates` (page de la commande : `billet_commande` renvoie en plus, par participant, `options_centimes` (prix de ses options, compté dans sa ligne du récapitulatif) et `dates` (dates de sa formule, écrites sur le billet au lieu du premier jour de l'événement)) — appliquée le 10 décembre 2026.
24. `24_billet_entrees_test_sans_dates.sql` → `billet_entrees_test_sans_dates` (**provisoire, pour les essais** : `billet.code_dans_les_dates` renvoie toujours vrai, le code d'équipe et le scan marchent à toute date ; « billet valable aujourd'hui » inchangé ; appliquée le 10 décembre 2026 ; à annuler avant l'ouverture des entrées en réexécutant la définition de la 18)

24. `24_billet_billet_pdf.sql` → `billet_billet_pdf` (billet PDF A4 : colonne facultative `billetteries.infos_pratiques` (2 000 caractères, champ « Informations pratiques » de l'onglet Paramètres), `billet_admin_enregistrer` reprise de la base avec ce seul ajout, `billet_admin_billet` (données du billet d'un participant, pour ceux qui gèrent la billetterie, billet payé ou ajouté à la main)) — appliquée le 11 décembre 2026.
25. `25_billet_banniere_video.sql` → `billet_banniere_video` (bannière en vidéo : colonne `billetteries.banniere_video_url`, espace de stockage public `billet-videos` (MP4 ou WebM, 50 Mo au plus, plafond de l'offre gratuite de Supabase ; même règle de dépôt que les photos, `billet_image_autorisee`), `billet_admin_enregistrer` et `billet_evenement` reprises de la base avec ce seul ajout) — appliquée le 12 décembre 2026.
26. `26_billet_commande_vider.sql` → `billet_commande_vider` (« Vider la commande » sur l'écran « Commande en attente de paiement » : `billet_commande_annuler(jeton)`, réservée à la fonction Edge `billet-paiement` (action `annuler`, redéployée le 12 décembre 2026), qui ferme d'abord les sessions Stripe ouvertes ; la commande non payée passe à « annulée », ses places et son code promo sont libérés) — appliquée le 12 décembre 2026.
27. `27_billet_tarif_sans_nom.sql` → `billet_tarif_sans_nom` (case « Ne pas demander nom et prénom » d'un tarif, pour les places suspendues : colonne `tarifs.sans_nom` ; à l'achat, ni prénom, ni nom, ni question complémentaire pour ces billets, options gardées, phrase « Nous nous chargeons d'offrir cette place. Merci ! » ; participant enregistré au nom du tarif, prénom vide ; place comptée dans la jauge et les quotas ; pas de QR code pour l'acheteur (`billet_commande`) ; pas d'attribution pour l'instant ; `billet_admin_tarif_enregistrer`, `billet_evenement`, `billet_commander` et `billet_commande` reprises de la base avec ces seuls ajouts) — appliquée le 12 décembre 2026.
28. `28_billet_tarif_sans_nom_texte.sql` → `billet_tarif_sans_nom_texte` (texte affiché à la place des noms pour un tarif « Ne pas demander nom et prénom », réglable dans la fenêtre du tarif : colonne `tarifs.sans_nom_texte`, 300 caractères au plus ; vide, la page d'achat écrit « Nous nous chargeons d'offrir cette place. Merci ! » ; `billet_admin_tarif_enregistrer` et `billet_evenement` reprises de la migration 27 avec ce seul ajout) — appliquée le 12 décembre 2026.
29. `29_billet_commande_infos_pratiques.sql` → `billet_commande_infos_pratiques` (page de la commande : plus de billets ni de récapitulatif, à la place les infos pratiques de l'événement, avec ses dates ; `billet_commande` renvoie en plus `lieu_adresse`, `lieu_code_postal`, `contact_email` et `contact_telephone` de la billetterie, déjà publics sur la page de l'événement ; reprise de la migration 27 avec ce seul ajout) — appliquée le 12 décembre 2026.
30. `30_billet_commande_banniere.sql` → `billet_commande_banniere` (page de la commande : bannière de l'événement en tête, coche animée, « Et maintenant ? » en trois étapes, compte à rebours, « Ajouter à mon agenda » (fichier .ics) et « Itinéraire » ; `billet_commande` renvoie en plus `presentation`, `sous_theme`, `banniere_url` et `banniere_video_url`, déjà publics sur la page de l'événement ; reprise de la migration 29 avec ce seul ajout) — appliquée le 12 décembre 2026.
31. `31_billet_envoi_billets.sql` → `billet_envoi_billets` (e-mail de confirmation avec les billets PDF, une seule fois par commande : colonnes `commandes.billets_envoyes_le`, `billets_envoi_tente_le`, `billets_envoi_erreur` ; `billet_envoi_reserver(jeton)` réserve l'envoi d'une commande confirmée et renvoie de quoi écrire l'e-mail et dessiner les billets, `billet_envoi_resultat(jeton, erreur)` note l'envoi ou l'échec ; réservées à la fonction Edge `billet-email`) — appliquée le 12 décembre 2026.

### Billet PDF

Bouton « PDF » de chaque billet valable dans l'onglet « Participants » du back-office : le billet A4 du participant
(maquette validée : artefact « Billet PDF A4 ») est dessiné dans le navigateur par `billet-pdf.js`, avec jsPDF
(`jspdf.umd.min.js`, MIT, version 4.2.1 recopiée telle quelle) et les polices du site (`polices/*.js` : Phudu, Montserrat,
DM Sans, Google Fonts, Licence SIL OFL 1.1, en base64), chargés à la première demande. Bandeau bleu, or dès que le billet
a une option payante (Carré Or) ; QR et code court du billet ; « Informations pratiques » : blocs séparés par une ligne
vide, la première ligne d'un bloc est son titre. Le dessin est dans `billet-pdf-dessin.js`, sans dépendance au navigateur,
commun avec l'e-mail de confirmation (fonction `billet-email`, où les icônes des options ne sont pas dessinées).

**Mode déconnecté** (`billet/entrees/`) : le téléphone garde la liste des billets (empreintes des codes) et la rafraîchit chaque minute ; sans réseau (automatique, ou bouton « Passer en mode déconnecté »), il décide seul, garde les entrées dans une file et les envoie au retour du réseau. Le service worker `entrees/sw.js` garde l'application pour l'ouvrir sans réseau (versionné par `scripts/site.sh`).

### Application « Entrées » (contrôle des entrées)

Code dans `entrees/` (page, script, styles, manifeste de l'application installable), publié à `…/entrees/` par
`scripts/site.sh`, qui corrige ses chemins `../`. Parcours validé : artefact « Check-in : parcours ».
- Organisateur : « Continuer avec Google » (même session que l'annuaire) ; il voit les événements dont il est
  administrateur (bloc « Contrôle des entrées » des paramètres de la billetterie, une adresse par ligne ; les
  gestionnaires voient les leurs), ouvre le contrôle (`#e/<id>`) : code d'équipe, QR et lien `…/entrees/?code=…#rejoindre`,
  « Changer le code » (les bénévoles déjà là continuent), liste des bénévoles et « Retirer ».
- Bénévole : code et prénom (`#rejoindre`), sans compte ; le jeton est gardé dans le téléphone (`localStorage`,
  `entrees:benevole`) ; le code ne marche que de la veille du premier jour au lendemain du dernier.
- Scanner (`#scanner`) : caméra arrière, lecture du QR par `BarcodeDetector` quand le navigateur l'a, sinon par
  `jsqr.js` (bibliothèque Apache-2.0 recopiée telle quelle, chargée à la demande) ; écran plein vert, orange ou rouge,
  avec son et vibration ; « Laisser entrer quand même » (orange) et « Annuler cette entrée » (vert, 10 s) ; lampe si le
  téléphone le permet. `#chercher` : nom du participant ou du payeur, n° de commande ou code court, puis entrée à la
  main. `#mes-entrees` : les entrées de ce téléphone seulement, annulables. Dans les tests, un QR lu est simulé par
  `window.__entreesLu(texte)`.
- Version de test : `…/dev/entrees/`, faux bouton Google (compte connecté à la version de test de l'annuaire, sinon
  `admin@example.org`) ; un code d'équipe ne marche qu'aux dates de l'événement : mettre la date d'une billetterie à
  aujourd'hui dans le back-office pour essayer.

### Dates et formules

Les **dates** de l'événement (« Vendredi », « Samedi + Dimanche ») ont un début, une fin et un quota de places
facultatif ; elles se règlent en tête de l'étape 2 (« Dates, tarifs et options »). Une **formule** (« Vendredi +
Samedi + Dimanche ») regroupe des tarifs, avec un texte explicatif, et coche la ou les dates qu'elle couvre : chacun
de ses billets prend une place sur chacune de ces dates. Le quota d'un tarif (« PMR : 10 ») reste une limite en plus, commune à toutes les formules : les billets PMR de
chaque formule comptent ensemble (migration 14). Avec des dates, la jauge totale de la billetterie ne sert plus :
masquée dans le back-office, ignorée par la page d'achat, refusée par la base (migration 13).
Avec des formules, les tarifs se saisissent dans une **grille des prix** : un tarif par ligne (« Tarif normal », 
« PMR »), une formule par colonne, le prix dans chaque case (vide : non proposé ; 0 : gratuit). Chaque case remplie est
un tarif en base (nom de la ligne, formule de la colonne) ; « … » ouvre ses réglages (quota, description, prix libre).
Une case vidée supprime le tarif, ou le désactive s'il a déjà des billets.
Dès qu'une billetterie a des formules, la page publique passe en assistant, une page par étape avec « ← Précédent » /
« Suivant » : 1. formule (sans ses dates, qui ne servent qu'aux quotas), 2. tarifs de la formule (quantités), 3. options
proposées avec ces tarifs (« combien avec Carré Or ? », page sautée s'il n'y en a pas) ; à la dernière étape (options, ou tarifs
sans options), le bouton sous la liste est « Ajouter d'autres billets » (secondaire, « Commander » étant le bouton principal) (la sélection rejoint le panier, retour à
la page 1) ; à droite (en dessous sur téléphone), « Votre commande » fait l'addition dès l'étape 2 (panier et sélection en
cours, total) et peut mêler plusieurs formules ; dès la dernière étape (et à la page 1 avec un panier), « Commander » sous
le total y mène au formulaire des participants, sélection en cours comprise. À la page 1, les infos pratiques (lieu,
contact) sont dans cette colonne, en carte au format de « Votre commande », tant que la commande est vide. Si chaque formule n'a qu'un seul tarif, pas d'étapes : le nombre de billets se choisit directement sur chaque formule, puis « Réserver ». Sans
formule, la liste simple des tarifs reste.

## Retrait complet

1. Base : appliquer `sql/desinstaller.sql` comme migration `billet_desinstaller` (**efface toutes les données** de la
   billetterie ; irréversible).
2. Fonctions Edge `billet-*` et secrets `BILLET_*` : les supprimer dans Supabase (quand elles existeront).
   L'onglet CLC lit aussi les billetteries « Conférence Lyon Centre » du schéma `billet` (migration `billetteries_clc_nouvelle_billetterie`) : ses fonctions ne renvoient plus rien une fois le schéma supprimé, sans autre retrait nécessaire.
3. Code : supprimer le dossier `billet/`, puis retirer les lignes marquées `[module billet]` listées par le `grep` ci-dessus.
4. `npm test`.

## Mise en page

- Dans chaque groupe de boutons (back-office et page d'achat), le bouton principal (`btn-primary`) est toujours le plus
  à droite : « Supprimer » puis « Enregistrer », « Annuler » puis « Enregistrer », « ← Précédent » puis « Suivant ».
- Page d'une billetterie dans le back-office : menu `.ba-menu` (comme l'Administration de l'annuaire) Réglages (onglets
  soulignés « 1. La billetterie », « 2. Dates, tarifs et options », « 3. Jauges et limites »), Participants, Check-in
  (application Entrées, dans le même onglet), Diffuser ; en colonne à gauche au-dessus de 860 px, boutons accolés en
  dessous (icône au-dessus du libellé sur téléphone). La barre « ← nom · Supprimer · Annuler · Enregistrer », fixe au
  défilement, est en haut sur toute la largeur (sous le menu, juste au-dessus des onglets de Réglages, sur téléphone) ; le nom n'y
  paraît que dans l'onglet Billetterie de l'annuaire.
- Bannière (Réglages, bloc Personnalisation) : « Image » (photo recadrée en 3 : 1) ou « Vidéo » (MP4 ou WebM, 50 Mo au
  plus, déposée telle quelle : ni recadrage ni compression dans le navigateur, à préparer avant, par exemple 10 à 30 s
  en 1800 × 600). Enregistrer avec « Image » retire la vidéo.
- Photos (bannière, vignette) et vidéo retirées ou remplacées : leur fichier est effacé de `billet-images` ou de
  `billet-videos` (`adminFichierSupprimer`, dossier de la billetterie seulement) : tout de suite pour un fichier envoyé
  mais pas encore enregistré (ou en quittant la fiche sans enregistrer) ; une fois le retrait enregistré pour celui en
  place (« Annuler » le retrouve donc). Une suppression qui échoue laisse le fichier, sans bloquer l'enregistrement. Sur la page d'achat, la vidéo remplace la photo : en boucle,
  sans le son, lue sur place (iPhone compris), exactement au format de la bannière (recadrée pour la remplir), le thème
  écrit dessus, le nom de l'événement en haut à gauche ; sans bouton ; arrêtée sur sa première image si l'appareil demande de réduire les animations. Chaque
  visite télécharge la vidéo : la garder légère (trafic de l'offre gratuite de Supabase : 5 Go par mois). En version de
  test, la vidéo n'est gardée que le temps de la page (adresse `blob:`).
- Diffuser (`#b/<id>/diffuser`) : lien de la page publique (privée : avec sa clé) à copier, « Voir la page » (nouvel
  onglet) et QR code de ce lien (`qrcode-generator.js`, chargé à la première demande), téléchargeable en PNG (1 200 px au
  moins) ; rien à diffuser pour un brouillon ou une billetterie archivée.

## Tests et version de test

- `npx playwright test billet/` : tests du module seuls (faux serveur `fake-api.js`, données `tests/data.js`).
- Version de test : `…/dev/billet/?e=concert-de-noel` (liste simple), `…/dev/billet/?e=rassemblement-de-printemps` (formules) et `…/dev/billet/admin.html` (données fictives gardées dans le
  navigateur, aucun appel à la vraie base ; tout compte connecté à la version de test de l'annuaire gère la billetterie).
