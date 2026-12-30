Annuaire des propositions de l'Église Lyon Centre.

## Travailler sur un poste (macOS)

Prérequis : `git`, Node.js, `python3` (serveur local), et pour les fonctions Edge la CLI Supabase (`brew install supabase/tap/supabase`).

```bash
git clone https://github.com/assolyoncentre-hub/annuaire-lyon-centre.git
cd annuaire-lyon-centre
git checkout dev
npm ci
npx playwright install chromium
```

### Lancer le site

```bash
npm run local          # http://localhost:8000, comme /dev/ : faux serveur, données fictives
npm run local:prod     # branché sur la vraie base Supabase (vraies données) : avec prudence
```

Version de démo : connexion `admin@example.org` (ou un leader des données de test), code `123456`.
Le site est copié dans `_local/` au lancement : après une modification, relancer la commande (Ctrl+C puis `npm run local`).

### Tester

```bash
npm test
```

### Publier (GitHub Pages)

Travailler et commiter sur `dev`. Chaque push lance les tests puis la publication (workflow `pages.yml`).

```bash
git push origin dev                                    # version de test, …/annuaire-lyon-centre/dev/
```

```bash
git checkout main && git pull && git merge dev && git push origin main && git checkout dev   # production
```

Suivre la publication : `gh run watch` (ou l'onglet Actions du dépôt).

### Fonctions Edge Supabase (`xhjmmzounimrfshlihhx`)

Se connecter une fois avec le compte qui a accès au projet « Annuaire Lyon Centre » : `supabase login`.

Tableau de bord des Conférences Lyon Centre : la fonction `billetteries` (`supabase/functions/billetteries/index.ts`) lit en direct dans
HelloAsso, en lecture seule, les éditions absentes de la base (2027). Clés dans Supabase → Edge Functions → Secrets
(`HELLOASSO_CLIENT_ID`, `HELLOASSO_CLIENT_SECRET`), jamais dans le dépôt. Déploiement :

```bash
supabase functions deploy billetteries --project-ref xhjmmzounimrfshlihhx --no-verify-jwt
```

Les billetteries CLC 2025 et 2026 ont été importées une fois depuis HelloAsso
dans le schéma `helloasso` de la base (commandes, participants, dons, paiements, avec la réponse complète de HelloAsso),
lu par les fonctions `billetteries_liste` / `billetteries_detail`.
Une fonction Edge n'a qu'une version, celle de la prod : la déployer touche aussi le site en production.
La source de `envoyer-message` n'est pas dans le dépôt : `supabase functions download envoyer-message --project-ref xhjmmzounimrfshlihhx` avant de la modifier.
