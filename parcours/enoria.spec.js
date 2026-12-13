// Parcours 8 : l'administrateur dépose l'export des personnes d'Enoria (fictif) pour vérifier les comptes ; une
// personne vérifiée le voit ensuite dans son profil. Sur ordinateur.
const { test, expect, visiter, connecter, deconnecter, adminListe } = require("./helpers");

// Export fictif au format du skill « Exporter les personnes d'Enoria » (« ; », guillemets, marque UTF-8)
const CSV = "﻿" + [
  ["id", "sexe", "Nom complet", "Nom", "Prénom", "age", "mail", "isdefunt"],
  ["1", "F", "de LAFORÊT Magali", "de LAFORÊT", "Magali", "41 ans", "magali@example.org", "false"],   // prête
  ["2", "M", "GARNIER Antoine", "GARNIER", "Antoine", "29 ans", "antoine@example.org", "false"],      // prêt, mais décoché
  ["3", "F", "ROUX-VANNIER Claire", "ROUX-VANNIER", "Claire", "", "claire@example.org", "false"],     // à examiner : nom différent
  ["4", "M", "BRUNET Jean", "BRUNET", "Jean", "", "jean@example.org", "true"],                        // écarté : décédé
].map(l => l.map(v => '"' + v + '"').join(";")).join("\r\n");

test("administrateur : import Enoria, vérification des comptes choisis, badge dans le profil de la personne", async ({ page }) => {
  await visiter(page);
  await connecter(page, "admin@example.org");
  await adminListe(page, "Enoria");
  await expect(page.getByRole("heading", { name: "Déposez ici l'export Enoria" })).toBeVisible();

  // Il dépose le fichier : résumé par cartes
  await page.locator("#en-fichier").setInputFiles({ name: "personnes-enoria.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.locator(".en-fichier")).toContainText("4 personnes");
  const carte = nom => page.locator(".en-carte", { hasText: nom });
  await expect(carte("Prêts à être vérifiés").locator(".n")).toHaveText("2");
  await expect(carte("À examiner").locator(".n")).toHaveText("1");
  await expect(carte("Écartés").locator(".n")).toHaveText("1");

  // Il examine le cas douteux, puis choisit : Claire oui (même e-mail, nom marital), Antoine non
  await carte("À examiner").click();
  const ligne = email => page.locator(".en-l").filter({ has: page.locator(".qui .en-mail", { hasText: email }) });
  await expect(ligne("claire@example.org").locator("mark")).toHaveText("ROUX-VANNIER");
  await ligne("claire@example.org").locator("input").check();
  await ligne("antoine@example.org").locator("input").uncheck();
  await expect(ligne("jean@example.org").locator("input")).toHaveCount(0); // décédé : pas de case
  await page.getByRole("button", { name: "Vérifier 2 comptes" }).click();
  await expect(page.locator(".en-fin h2")).toHaveText("2 comptes vérifiés");

  // Les contacts vérifiés, et la trace dans l'historique de Magali
  await page.locator('[data-en="voir"]').click();
  await expect(page.locator("#admin-list")).toContainText("magali@example.org");
  await expect(page.locator("#admin-list")).not.toContainText("antoine@example.org");
  await page.locator("#admin-list .row", { hasText: "magali@example.org" }).locator("[data-act=edit]").click();
  await page.getByRole("tab", { name: "Historique" }).click();
  await expect(page.locator("#ed-histo .hi-it", { hasText: "Paroissien·ne vérifié·e" })).toContainText("Import Enoria");
  await page.locator("#ed-histo [data-close]").first().click();
  // En revenant sur l'onglet, le dernier import est rappelé
  await adminListe(page, "Enoria");
  await expect(page.locator(".en-dernier")).toContainText("2 comptes vérifiés");
  await deconnecter(page);

  // Magali se connecte : son profil porte le badge, son nom est verrouillé
  await connecter(page, "magali@example.org");
  await page.locator("#admin-link").click();
  await page.getByRole("link", { name: "Mon profil" }).click();
  await expect(page.locator(".pf-nom .verifie")).toBeVisible();
  await expect(page.locator("#pf-lock")).toContainText("Votre identité a été vérifiée");
});
