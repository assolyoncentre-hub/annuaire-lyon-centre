# Module « billet » : billetterie de la paroisse

Billetterie des événements de la paroisse (reprise des fonctionnalités de billetterie HelloAsso, périmètre et plan :
documents « Billetterie paroisse – MCD et périmètre fonctionnel » et « Billetterie paroisse – Plan de développement »).

À ne pas confondre avec l'onglet **CLC** (`billetteries.js`, droit `billetteries`), tableau de bord en lecture seule
des billetteries HelloAsso, qui n'appartient pas à ce module.

## Isolation

Tout le module est identifiable et peut être retiré sans toucher au reste de l'annuaire :

- **Code** : tout dans ce dossier `billet/`. Page publique : `…/billet/?e=<slug>` (`&k=<jeton>` pour un lien privé).
- **Base** : tables dans le schéma `billet` ; fonctions appelables (RPC) dans `public`, toutes nommées `billet_*` ;
  pas de colonne ajoutée aux tables de l'annuaire (les gestionnaires sont dans `billet.gestionnaires`).
- **Fonctions Edge** (à venir : paiement Stripe, e-mails Brevo) : nommées `billet-*`. Secrets : `BILLET_*`.
- **Crochets hors du dossier** : chaque ligne ajoutée ailleurs porte la mention `[module billet]`.
  `grep -rn "module billet" --exclude-dir=billet --exclude-dir=node_modules .` les liste tous.

| Fichier | Crochet |
| --- | --- |
| `playwright.config.js` | `testMatch` : ajoute `billet/tests/**/*.spec.js` |
| `scripts/site.sh` | copie `billet/` dans le site publié ; en version de test, assemble `billet/demo.js` |
| `CLAUDE.md` | paragraphe « Billetterie de la paroisse » |

## Base de données

Migrations dans `sql/`, dans l'ordre, chacune appliquée avec `apply_migration` sous le nom indiqué en tête du fichier
(la copie ici sert de référence et au retrait ; ne jamais modifier une migration déjà appliquée, en ajouter une) :

1. `01_billet_schema.sql` → `billet_schema` (appliquée le 5 décembre 2026)
2. `02_billet_fonctions_lecture.sql` → `billet_fonctions_lecture` (appliquée le 5 décembre 2026)

## Retrait complet

1. Base : appliquer `sql/desinstaller.sql` comme migration `billet_desinstaller` (**efface toutes les données** de la
   billetterie ; irréversible).
2. Fonctions Edge `billet-*` et secrets `BILLET_*` : les supprimer dans Supabase (quand elles existeront).
3. Code : supprimer le dossier `billet/`, puis retirer les lignes marquées `[module billet]` listées par le `grep` ci-dessus.
4. `npm test`.

## Tests et version de test

- `npx playwright test billet/` : tests du module seuls (faux serveur `fake-api.js`, données `tests/data.js`).
- Version de test : `…/dev/billet/?e=concert-de-noel` (données fictives, aucun appel à la vraie base).
