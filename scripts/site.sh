#!/usr/bin/env bash
# Prépare un dossier de publication du site.
# Usage : scripts/site.sh <source> <destination> <version> [demo]
#   demo : version de test (/dev/) branchée sur le faux serveur des tests (tests/fake-api.js) et ses
#   données fictives (tests/data.js), avec un badge « DEV ». Aucun appel à la vraie base.
set -euo pipefail
src=$1 dest=$2 version=$3 demo=${4:-}
mkdir -p "$dest"
for f in "$src"/*.html "$src"/*.js "$src"/*.svg "$src"/*.png; do
  case "$(basename "$f")" in playwright.config.js) continue ;; esac
  cp "$f" "$dest"/
done
# [module billet] Billetterie de la paroisse : dossier billet/ (page publique), sans ses tests ni son SQL
mkdir -p "$dest/billet"
cp "$src"/billet/*.html "$src"/billet/*.js "$src"/billet/*.css "$dest/billet/"
rm -f "$dest/billet/fake-api.js"
# [module billet] Polices du billet PDF (billet/billet-pdf.js)
cp -R "$src"/billet/polices "$dest/billet/"
# [module billet] Application « Entrées » (contrôle des entrées) : billet/entrees/ publiée à …/entrees/, chemins corrigés
mkdir -p "$dest/entrees"
cp "$src"/billet/entrees/* "$dest/entrees/"
perl -pi -e 's#"\.\./\.\./#"__RACINE__/#g; s#"\.\./(billet\.css|api\.js|qrcode-generator\.js|icones\.js|jsqr\.js|demo\.js)#"../billet/$1#g; s#"__RACINE__/#"../#g' "$dest/entrees/index.html" "$dest/entrees/manifest.webmanifest" "$dest/entrees/sw.js"
# Numéro de version dans les liens des scripts : le navigateur recharge les fichiers à chaque déploiement
# (perl plutôt que sed -i, dont la syntaxe diffère entre Linux et macOS : le script tourne aussi sur un Mac)
perl -pi -e "s/__VERSION__/$version/g" "$dest"/*.html "$dest"/billet/*.html "$dest"/entrees/*.html "$dest"/entrees/sw.js

if [ "$demo" = demo ]; then
  {
    echo "// Version de test : faux serveur et données fictives, généré par scripts/site.sh. Ne pas modifier."
    echo "(function () {"
    echo "const fake = { exports: {} }, data = { exports: {} };"
    echo "(function (module) {"; cat "$src/tests/fake-api.js"; echo "})(fake);"
    echo "(function (module) {"; cat "$src/tests/data.js"; echo "})(data);"
    cat "$src/scripts/demo.js"
    echo "})();"
  } > "$dest/demo.js"
  # Le faux serveur doit exister avant api.js et app.js
  perl -pi -e "s|<script src=\"api.js|<script src=\"demo.js?v=$version\"></script>\n<script src=\"api.js|" "$dest/index.html"
  grep -q 'src="demo.js' "$dest/index.html"
  # [module billet] Faux serveur et données fictives de la billetterie, avant billet/api.js
  {
    echo "// Version de test de la billetterie : faux serveur et données fictives, généré par scripts/site.sh. Ne pas modifier."
    echo "(function () {"
    echo "const fake = { exports: {} }, data = { exports: {} };"
    echo "(function (module) {"; cat "$src/billet/fake-api.js"; echo "})(fake);"
    echo "(function (module) {"; cat "$src/billet/tests/data.js"; echo "})(data);"
    cat "$src/billet/tests/demo.js"
    echo "})();"
  } > "$dest/billet/demo.js"
  for page in index admin; do
    perl -pi -e "s|<script src=\"api.js|<script src=\"demo.js?v=$version\"></script>\n<script src=\"api.js|" "$dest/billet/$page.html"
    grep -q 'src="demo.js' "$dest/billet/$page.html"
  done
  # [module billet] Application Entrées : même faux serveur
  perl -pi -e "s|<script src=\"../billet/api.js|<script src=\"../billet/demo.js?v=$version\"></script>\n<script src=\"../billet/api.js|" "$dest/entrees/index.html"
  grep -q 'billet/demo.js' "$dest/entrees/index.html"
fi
