// [module billet] Données des tests du scanner de l'application Entrées (scan.spec.js, hors-ligne.spec.js)
const { expect, data } = require("./helpers");
const h = n => new Date(Date.now() + n * 36e5).toISOString();
const JETON = "c".repeat(48);
// Rassemblement de printemps (b5) : « Vendredi » hier, « Samedi + Dimanche » aujourd'hui et demain ; Marie dans l'équipe
function donnees() {
  const d = JSON.parse(JSON.stringify(data));
  Object.assign(d.billetteries.find(b => b.id === "b5"), { debut: h(-24), fin: h(24) });
  Object.assign(d.dates.find(x => x.id === "d1"), { debut: h(-26), fin: h(-24) });
  Object.assign(d.dates.find(x => x.id === "d2"), { debut: h(-1), fin: h(24) });
  d.options.find(o => o.id === "o3").icone = "crown";
  d.controles = [{ billetterie_id: "b5", code: "482913", ouvert_le: h(-30) }];
  d.benevoles = [{ id: "v1", billetterie_id: "b5", prenom: "Marie", jeton: JETON, rejoint_le: h(-2), vu_le: h(-1), retire_le: null }];
  d.commandes.push({ id: "c10", numero: 1042, billetterie_id: "b5", etat: "validee", payeur_prenom: "Sophie", payeur_nom: "Durand", payeur_email: "sophie@example.org" },
    { id: "c11", numero: 1043, billetterie_id: "b5", etat: "en_attente", payeur_prenom: "Léa", payeur_nom: "Durand", payeur_email: "lea@example.org", expire_le: h(1) });
  const p = (id, commande, tarif, prenom, nom, x = {}) => ({ id, commande_id: commande, tarif_id: tarif, prenom, nom, etat: "valide", code_qr: "qr-" + id, code_court: x.court || null, ...x });
  d.participants.push(
    p("pa", "c10", "t11", "Claire", "Martin", { court: "K7PM3QXT" }),
    p("pb", "c10", "t12", "Paul", "Durand", { controle_le: h(-20), controle_par: "Marc" }),
    p("pc", "c10", "t17", "Thomas", "Petit"),
    p("pd", "c10", "t11", "Anne", "Leroy", { etat: "annule" }),
    p("ps", "c10", "t11", "Sophie", "Durand"),
    p("pe", "c11", "t12", "Léa", "Durand", { etat: "en_attente" }));
  d.participants.find(x => x.id === "p3").code_qr = "qr-veillee";
  d.options_choisies.push({ participant_id: "pa", option_id: "o3", montant_centimes: 2000 });
  return d;
}
async function ouvrirScanner(ouvrirEntrees, page, d = donnees()) {
  await page.addInitScript(j => localStorage.setItem("entrees:benevole", JSON.stringify({ jeton: j, benevole: { id: "v1", prenom: "Marie" }, billetterie: { id: "b5", nom: "Rassemblement de printemps" } })), JETON);
  await ouvrirEntrees("#scanner", { data: d });
  await expect(page.locator("#en-camera-msg")).not.toHaveText("Ouverture de la caméra…");
}
const lire = (page, texte) => page.evaluate(t => window.__entreesLu(t), texte);

module.exports = { h, JETON, donnees, ouvrirScanner, lire };
