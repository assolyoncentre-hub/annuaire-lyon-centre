// [module billet] Application Entrées, lot 5 : l'organisateur suit les entrées en direct (tableau de bord, fil et alertes,
// recherche et annulation d'une entrée) et peut scanner aussi.
const { test, expect, aDroite } = require("./helpers");
const { h, donnees: base } = require("./entrees-data");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
// Rassemblement de printemps (b5) : Claire et Sophie entrées aujourd'hui (Marie), Paul hier (Marc) ; Thomas (vendredi seul)
// et Hugo pas encore venus. Passages : un inconnu, Paul laissé entrer, Thomas un autre jour, Sophie en double hors ligne.
function donnees() {
  const d = base();
  d.administrateurs = [{ billetterie_id: "b5", email: "orga@example.org" }];
  d.benevoles[0].vu_le = h(0);
  d.benevoles.push({ id: "v2", billetterie_id: "b5", prenom: "Marc", jeton: "d".repeat(48), rejoint_le: h(-30), vu_le: h(-1), retire_le: null });
  d.participants.push({ id: "pf", commande_id: "c10", tarif_id: "t11", prenom: "Hugo", nom: "Bernard", etat: "valide", code_qr: "qr-pf", code_court: null });
  Object.assign(d.participants.find(x => x.id === "pb"), { controle_le: h(-25) });
  Object.assign(d.participants.find(x => x.id === "pa"), { controle_le: h(-0.2), controle_par: "Marie" });
  Object.assign(d.participants.find(x => x.id === "ps"), { controle_le: h(-0.04), controle_par: "Marie" });
  const x = (id, participant, benevole, par, le, resultat, raison = null, plus = {}) => ({ id, billetterie_id: "b5", participant_id: participant, benevole_id: benevole, par, le: h(le),
    resultat, raison, mode: "scan", hors_ligne: false, doublon: false, annule_le: null, ...plus });
  d.passages = [x("x1", "pa", "v1", "Marie", -0.2, "vert"), x("x2", null, "v1", "Marie", -0.15, "rouge", "inconnu"), x("x3", "pb", "v2", "Marc", -0.1, "laisse", "deja_entre"),
    x("x4", "pc", "v1", "Marie", -0.06, "rouge", "autre_jour"), x("x6", "ps", "v1", "Marie", -0.04, "vert", null, { mode: "recherche" }),
    x("x5", "ps", "v2", "Marc", -0.03, "vert", null, { hors_ligne: true, doublon: true })];
  return d;
}

test("en direct : billets entrés, attendus, refus, alertes, formules, options et bénévoles, mis à jour tout seuls @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("#e/b5", { data: donnees(), user: "orga@example.org" });
  await expect(page.getByRole("heading", { name: "En direct", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "En direct" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#en-entres")).toHaveText("3");
  await expect(page.locator(".en-total")).toContainText("/ 5 billets entrés · 60 %");
  const mini = page.locator(".en-mini li");
  await expect(mini.nth(0)).toHaveText("1attendu encore aujourd'hui");
  await expect(mini.nth(1)).toHaveText("2refus (rouge)");
  await expect(mini.nth(2)).toHaveText("4alertes");
  await expect(mini.nth(3)).toHaveText("1téléphone actif");
  await expect(page.getByRole("img", { name: /^Arrivées par quart d'heure, .* : pic de \d entrées? à / })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Jour d'arrivée" })).toBeVisible();
  const formules = page.locator("section", { has: page.getByRole("heading", { name: "Par formule" }) });
  await expect(formules.locator(".en-mrow").first()).toContainText("Samedi + Dimanche3 / 4");
  await expect(formules).toContainText("Vendredi seul0 / 1");
  await expect(page.locator("section", { has: page.getByRole("heading", { name: "Options" }) })).toContainText("Carré Or1 / 1");
  const benevoles = page.locator("section", { has: page.getByRole("heading", { name: "Par bénévole" }) }).locator(".en-ligne");
  await expect(benevoles.first()).toContainText("Marie");
  await expect(benevoles.first()).toContainText("2 entrées · 2 refus");
  await expect(benevoles.first()).toContainText("Actif");
  await expect(benevoles.nth(1)).toContainText("Sans nouvelles");
  expect(await audit(page)).toEqual([]);
  // A door lets Hugo in: the dashboard follows without reloading
  await page.evaluate(() => Object.assign(window.__billetS.participants.find(x => x.id === "pf"), { controle_le: new Date().toISOString(), controle_par: "Marie" }));
  await expect(page.locator("#en-entres")).toHaveText("4", { timeout: 5000 });
  await expect(mini.nth(0)).toHaveText("0attendu encore aujourd'hui");
  // The alerts card leads to the feed
  await page.getByRole("link", { name: /4\s*alertes/ }).click();
  await expect(page.getByRole("heading", { name: "Fil des entrées" })).toBeVisible();
});

test("fil : alertes, passages de toutes les portes, fiche d'un billet et annulation de son entrée @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("#e/b5/fil", { data: donnees(), user: "orga@example.org" });
  const alertes = page.locator("#en-alertes");
  await expect(alertes.getByRole("heading", { name: "4 alertes" })).toBeVisible();
  await expect(alertes).toContainText("Sophie Durand est entré deux fois, à deux portes sans réseau (Marc");
  await expect(alertes).toContainText("Paul Durand a été laissé entrer alors qu'il était déjà entré (Marc");
  await expect(alertes).toContainText("Billet « Tarif normal » de Thomas Petit présenté un autre jour (Marie");
  await expect(alertes).toContainText("Billet inconnu (Marie");
  const fil = page.locator("#en-fil li");
  await expect(fil).toHaveCount(6);
  await expect(fil.first()).toContainText("Sophie Durand · entré deux fois (hors ligne) · Marc");
  await expect(fil.nth(1)).toContainText("Sophie Durand · Tarif normal · à la main · Marie");
  await expect(fil.nth(3)).toContainText("Paul Durand · laissé entrer (déjà entré) · Marc");
  await expect(fil.nth(4)).toContainText("Billet inconnu · Marie");
  await expect(fil.last()).toContainText("Claire Martin · Tarif normal · Carré Or · Marie");
  expect(await audit(page)).toEqual([]);
  // Claire's ticket: entered by Marie; the organiser cancels the entry
  await fil.last().getByRole("button").click();
  const d = page.getByRole("dialog", { name: "Claire Martin" });
  await expect(d).toContainText("Samedi + Dimanche · Tarif normal");
  await expect(d).toContainText("Carré Or");
  await expect(d).toContainText(/Entré le .* validé par Marie/);
  expect(await audit(page)).toEqual([]);
  await aDroite(d.getByRole("button", { name: "Annuler son entrée" }));
  page.once("dialog", x => x.accept());
  await d.getByRole("button", { name: "Annuler son entrée" }).click();
  await expect(d).toContainText("Pas encore entré");
  await expect(d.getByRole("button", { name: "Annuler son entrée" })).toHaveCount(0);
  expect(await page.evaluate(() => window.__billetS.participants.find(x => x.id === "pa").controle_le)).toBeNull();
  await d.getByRole("button", { name: "Fermer" }).click();
  await expect(d).toHaveCount(0);
  await expect(fil.last()).toContainText("Claire Martin · entrée annulée · Marie", { timeout: 5000 });
  // Search on every participant, payer included
  await page.getByLabel("Rechercher un participant").fill("hugo");
  const res = page.locator("#en-o-resultats li");
  await expect(res).toHaveCount(1);
  await expect(res.first()).toContainText("Hugo Bernard");
  await expect(res.first()).toContainText("Pas encore entré");
  await page.getByLabel("Rechercher un participant").fill("1042");
  await expect(res).toHaveCount(6);
  await expect(page.locator("#en-o-resultats")).toContainText("Annulé");
});

test("l'organisateur scanne aussi : son téléphone rejoint l'équipe, avec un retour vers l'événement", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("#e/b5/equipe", { data: donnees(), user: "orga@example.org" });
  await aDroite(page.getByRole("button", { name: "Scanner aussi" }));
  await page.getByRole("button", { name: "Scanner aussi" }).click();
  await expect(page.getByRole("heading", { name: "Prêt à scanner" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Bonjour Orga");
  expect(await page.evaluate(() => window.__billetS.benevoles.filter(v => v.prenom === "Orga").length)).toBe(1);
  await page.locator("#en-retour").click();
  await expect(page.getByRole("heading", { name: "En direct", level: 1 })).toBeVisible();
  // Once more: the same phone is reused, no second member
  await page.getByRole("link", { name: "Équipe" }).click();
  await page.getByRole("button", { name: "Scanner aussi" }).click();
  await expect(page.getByRole("heading", { name: "Prêt à scanner" })).toBeVisible();
  expect(await page.evaluate(() => window.__billetS.benevoles.filter(v => v.prenom === "Orga").length)).toBe(1);
});
