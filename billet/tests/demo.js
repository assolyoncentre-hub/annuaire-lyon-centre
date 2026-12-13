// [module billet] Corps de billet/demo.js (version de test /dev/billet/), assemblé par scripts/site.sh après
// billet/fake-api.js (fake) et billet/tests/data.js (data). Données gardées dans ce navigateur (localStorage).
// Connexion : celle de la version de test de l'annuaire (même navigateur) ; tout compte connecté y gère la billetterie.
const KEY = "billet-dev:donnees-v3";
let saved = null, moi = null;
try { saved = JSON.parse(localStorage.getItem(KEY)); moi = localStorage.getItem("annuaire-dev:session"); } catch { /* stockage indisponible */ }
// Application Entrées : faux bouton Google (moi, sinon admin@example.org), connexion gardée dans ce navigateur
const CLE_ENTREES = "entrees-dev:session";
let organisateur = null;
try { organisateur = localStorage.getItem(CLE_ENTREES); } catch { /* stockage indisponible */ }
const google = (moi || "admin@example.org").toLowerCase();
fake.exports({ data: saved || data.exports, user: moi || organisateur, gestion: { [google]: "toutes" }, google });
window.__billetApi.onAuth(e => { try { if (e) localStorage.setItem(CLE_ENTREES, e); else localStorage.removeItem(CLE_ENTREES); } catch { /* stockage indisponible */ } });
const garder = () => { try { localStorage.setItem(KEY, JSON.stringify(window.__billetS)); } catch { /* stockage indisponible */ } };
for (const nom of ["adminEnregistrer", "adminSupprimer", "adminElementEnregistrer", "adminElementSupprimer", "adminOrdonner", "commander", "verifierPaiement",
  "adminAdministrateurs", "entreesOuvrir", "entreesNouveauCode", "entreesRetirer", "entreesRejoindre", "entreesBenevole",
  "entreesPasser", "entreesAnnuler", "entreesEnvoyer", "entreesOrgaAnnuler", "entreesOrgaScanner", "entreesFermer"]) {
  const fn = window.__billetApi[nom];
  window.__billetApi[nom] = async (...args) => { const r = await fn.apply(window.__billetApi, args); garder(); return r; };
}
// Paiement simulé : pas de page Stripe, la session est aussitôt « payée » et on revient sur la commande
const payer = window.__billetApi.payer;
window.__billetApi.payer = async jeton => {
  const r = await payer(jeton);
  window.__billetS.stripe_payees.push(r.url.split("/").pop());
  garder();
  return { url: location.pathname + "?c=" + encodeURIComponent(jeton) + "&paiement=ok" };
};
