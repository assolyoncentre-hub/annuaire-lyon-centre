#!/usr/bin/env bash
# Lance le site sur ce poste, préparé comme en ligne par scripts/site.sh, dans _local/ (ignoré par git).
# Usage : scripts/local.sh [demo|prod] [port]   (npm run local, npm run local:prod)
#   demo (par défaut) : comme /dev/, faux serveur des tests et données fictives gardées dans le navigateur ;
#                       connexion admin@example.org, code 123456.
#   prod : branché sur la vraie base Supabase (vraies données, vrais e-mails envoyés) : avec prudence.
# Le dossier est préparé au lancement : après une modification du code, relancer la commande.
set -euo pipefail
mode=${1:-demo} port=${2:-8000}
cd "$(dirname "$0")/.."
dest=_local/$mode
rm -rf "$dest"
case "$mode" in
  demo) bash scripts/site.sh . "$dest" "local-$(date +%s)" demo ;;
  prod) bash scripts/site.sh . "$dest" "local-$(date +%s)" ;;
  *) echo "Mode inconnu : $mode (demo ou prod)" >&2; exit 1 ;;
esac
echo "Site ($mode) : http://localhost:$port/  (Ctrl+C pour arrêter)"
exec python3 -m http.server "$port" --bind 127.0.0.1 --directory "$dest"
