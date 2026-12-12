// [module billet] Application Entrées, lot 6 : l'organisateur ferme le contrôle, consulte le bilan et les absents ;
// le back-office liste les participants avec leur entrée, et « Absent » une fois le contrôle fermé.
const { test, expect, aDroite } = require("./helpers");
const { h, JETON, donnees: base } = require("./entrees-data");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
// Rassemblement de printemps (b5) : Claire (aujourd'hui) et Paul (hier) entrés ; Thomas et Sophie pas venus
function donnees() {
  const d = base();
  d.administrateurs = [{ billetterie_id: "b5", email: "orga@example.org" }];
  Object.assign(d.participants.find(x => x.id === "pa"), { controle_le: h(-0.2), controle_par: "Marie" });
  Object.assign(d.participants.find(x => x.id === "pb"), { controle_le: h(-25) });
  d.passages = [{ id: "x1", billetterie_id: "b5", participant_id: "pa", benevole_id: "v1", par: "Marie", le: h(-0.2), resultat: "vert", raison: null, mode: "scan", hors_ligne: false, doublon: false, annule_le: null }];
  return d;
}

test("fermer le contrôle : bilan, absents, et le téléphone du bénévole quitte l'équipe @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("#e/b5/equipe", { data: donnees(), user: "orga@example.org" });
  await aDroite(page.getByRole("button", { name: "Fermer le contrôle" }));
  page.once("dialog", x => x.accept());
  await page.getByRole("button", { name: "Fermer le contrôle" }).click();
  await expect(page.locator("main")).toContainText("Le contrôle des entrées est fermé.");
  await expect(page.getByRole("button", { name: "Ouvrir le contrôle des entrées" })).toBeVisible();
  // The volunteer's phone can no longer scan
  await expect(page.evaluate(j => window.__billetApi.entreesListe(j), JETON)).rejects.toThrow(/plus partie de l'équipe/);
  // Report
  await page.getByRole("link", { name: "En direct" }).click();
  await expect(page.getByRole("heading", { name: "Bilan", level: 1 })).toBeVisible();
  await expect(page.locator("#en-taux")).toHaveText("50 %");
  await expect(page.locator(".en-total")).toContainText("des billets entrés · 2 / 4");
  await expect(page.locator(".en-mini li").first()).toHaveText("2absents");
  await expect(page.getByRole("heading", { name: "Jour d'arrivée" })).toBeVisible();
  await page.getByText("Voir les 2 absents").click();
  const absents = page.locator("#en-absents li");
  await expect(absents).toHaveCount(2);
  await expect(absents.first()).toContainText("Sophie Durand");
  await expect(absents.last()).toContainText("Thomas Petit");
  expect(await audit(page)).toEqual([]);
  await absents.first().getByRole("button").click();
  await expect(page.getByRole("dialog", { name: "Sophie Durand" })).toContainText("Pas encore entré");
});

test("événement terminé, contrôle encore ouvert : invitation à le fermer", async ({ ouvrirEntrees, page }) => {
  const d = donnees();
  Object.assign(d.billetteries.find(b => b.id === "b5"), { debut: h(-72), fin: h(-48) });
  await ouvrirEntrees("#e/b5", { data: d, user: "orga@example.org" });
  await expect(page.locator(".en-fin")).toContainText("L'événement est terminé : fermez le contrôle des entrées");
  await page.locator(".en-fin").getByRole("link", { name: "Équipe" }).click();
  await expect(page.getByRole("button", { name: "Fermer le contrôle" })).toBeVisible();
});

test("back-office : participants avec leur entrée, « Absent » après la fermeture, filtres et recherche @mobile", async ({ ouvrirAdmin, page }) => {
  const d = donnees();
  d.controles[0].ferme_le = h(-0.1);
  await ouvrirAdmin("#b/b5/participants", { data: d });
  await expect(page.getByRole("link", { name: "Participants" })).toHaveAttribute("aria-current", "page");
  // Check-in: the Entrées app on this event, in the same tab (out of the annuaire frame)
  await expect(page.getByRole("link", { name: "Check-in" })).toHaveAttribute("href", "../entrees/#e/b5");
  await expect(page.locator("#ba-checkin")).toHaveAttribute("target", "_top");
  await expect(page.locator("main")).toContainText("Contrôle des entrées fermé le");
  await expect(page.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  const lignes = page.locator("#ba-p-corps tr");
  await expect(page.locator("#ba-p-compte")).toHaveText("5 participants");
  await expect(lignes.filter({ hasText: "Claire Martin" })).toContainText("par Marie");
  await expect(lignes.filter({ hasText: "Thomas Petit" })).toContainText("Absent");
  await expect(lignes.filter({ hasText: "Anne Leroy" })).toContainText("Annulé");
  expect(await audit(page)).toEqual([]);
  await page.getByLabel("Afficher").selectOption("absents");
  await expect(lignes).toHaveCount(2);
  await expect(page.getByLabel("Afficher").locator("option:checked")).toHaveText("Absents (2)");
  await page.getByLabel("Rechercher").fill("thomas");
  await expect(lignes).toHaveCount(1);
  await page.getByLabel("Afficher").selectOption("entres");
  await expect(lignes).toHaveText(["Aucun participant."]);
});
