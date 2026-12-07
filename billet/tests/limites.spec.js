// [module billet] Back-office, étape 3 : jauges et limites d'une billetterie, dans un seul tableau.
const { test, expect, data } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");
const audit = async page => {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run({ runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
};
const appels = (page, name) => page.evaluate(n => window.__billetCalls.filter(c => c.name === n), name);
const ligne = (page, cle) => page.locator('tr[data-ligne="' + cle + '"]');

test("jauges et limites : un seul tableau, restantes, erreurs et avertissements, enregistrement @mobile", async ({ ouvrirAdmin, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  // Deux billets « Samedi + Dimanche · Tarif normal » déjà vendus
  d.participants.push({ id: "px1", commande_id: "c1", tarif_id: "t11", etat: "valide" }, { id: "px2", commande_id: "c1", tarif_id: "t11", etat: "valide" });
  // Une jauge totale restée en base : avec des dates, elle n'est plus affichée et part à vide à l'enregistrement
  d.billetteries.find(b => b.id === "b5").jauge = 700;
  await ouvrirAdmin("#b/b5/limites", { data: d });
  await expect(page.locator('.ba-onglets a[aria-current="page"]')).toHaveText("3. Jauges et limites");
  await expect(page.locator(".ba-l-groupe th")).toHaveText(["Dates", "Tarifs", "Options"]);
  // Pas de jauge totale avec des dates ; l'affichage des places restantes porte sur les formules
  await expect(ligne(page, "jauge")).toHaveCount(0);
  await expect(page.getByLabel("Afficher les places restantes des formules")).toBeChecked();
  // Une ligne par tarif, commune à ses formules ; restantes : au plus les places de la formule la moins remplie
  await expect(page.locator('tr[data-ligne^="t:"] .ba-l-nom')).toHaveText(["Tarif normal", "Tarif moins de 30 ans", "PMR"]);
  await expect(ligne(page, "d:d2").locator(".ba-l-n")).toHaveText("298");
  await expect(ligne(page, "t:t11").locator(".ba-l-n")).toHaveText("298");
  await expect(ligne(page, "t:t11").locator(".ba-l-par")).toHaveText("limité par les dates");
  await expect(ligne(page, "t:t11").locator("td.num")).toHaveText("2");
  // Quota plus grand que les places de toutes ses dates (4 + 300)
  await page.getByLabel("Limite : Tarif normal").fill("400");
  await expect(ligne(page, "t:t11").locator(".ba-l-msg")).toHaveText("Quota supérieur aux places de ses dates (304) : sans effet.");
  expect(await audit(page)).toEqual([]);

  // Erreurs : quota plus bas que les ventes ; le maximum par commande ne se règle plus ici
  await expect(page.getByLabel(/^Maximum par commande/)).toHaveCount(0);
  // Colonnes : la limite, puis les vendues
  await expect(page.locator(".ba-limites thead th")).toHaveText(["Limite", "Maximum", "Vendues", "Restantes"]);
  await page.getByLabel("Limite : Tarif normal").fill("1");
  await expect(ligne(page, "t:t11").locator(".ba-l-msg .erreur")).toHaveText("Déjà 2 vendu(e)s : la limite ne peut pas être plus basse.");
  await expect(page.getByLabel("Limite : Tarif normal")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#ba-l-bilan .erreur")).toHaveText("1 erreur à corriger avant d'enregistrer.");
  await page.getByRole("button", { name: "Enregistrer les limites" }).click();
  await expect(page.locator("#ba-l-erreur")).toHaveText("Corrigez les limites en rouge avant d'enregistrer.");
  expect(await appels(page, "adminElementEnregistrer")).toEqual([]);
  expect(await appels(page, "adminEnregistrer")).toEqual([]);
  expect(await audit(page)).toEqual([]); // messages d'erreur et d'avertissement lisibles
  // Corrigé : enregistré, avertissement compris
  await page.getByLabel("Limite : Tarif normal").fill("10");
  await page.getByLabel("Afficher le reste : Tarif normal").check();
  await expect(page.locator("#ba-l-bilan .erreur")).toHaveCount(0);
  await page.getByRole("button", { name: "Enregistrer les limites" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Limites enregistrées");
  const S = await page.evaluate(() => window.__billetS);
  expect(S.billetteries.find(b => b.id === "b5").jauge).toBe(null);
  // Un seul envoi ; le quota vaut pour le tarif normal de chaque formule
  for (const id of ["t11", "t14", "t17"]) expect(S.tarifs.find(t => t.id === id)).toMatchObject({ quantite_max: 10, quantite_restante_affichee: true });
  // Seul ce qui a changé est envoyé
  expect((await appels(page, "adminElementEnregistrer")).map(c => c.arg.id)).toEqual(["t11"]);
  expect((await appels(page, "adminEnregistrer")).map(c => c.arg.p)).toEqual([{ jauge: null }]);
  // La base refuse une jauge sur une billetterie qui a des dates
  expect(await page.evaluate(() => window.__billetApi.adminEnregistrer("b5", { jauge: 100 }).then(() => "ok", e => e.message))).toBe("billetteries_jauge_dates");
});

test("jauge totale : seulement pour une billetterie sans dates @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/limites");
  await expect(page.locator(".ba-l-groupe th").first()).toHaveText("Événement");
  await expect(page.getByLabel("Limite : Jauge totale")).toHaveValue("120");
  await expect(page.getByLabel("Afficher les places restantes : Jauge totale")).toBeChecked();
  // Un quota de tarif plus grand que la jauge est sans effet ; le tarif est limité par la jauge
  await page.getByLabel("Limite : Adulte").fill("300");
  await expect(ligne(page, "t:t1").locator(".ba-l-msg")).toHaveText("Quota supérieur à la jauge totale (120) : sans effet.");
  await expect(ligne(page, "t:t1").locator(".ba-l-par")).toHaveText("limité par la jauge");
  expect(await audit(page)).toEqual([]);
  await page.getByLabel("Limite : Jauge totale").fill("150");
  await page.getByRole("button", { name: "Enregistrer les limites" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Limites enregistrées");
  expect(await page.evaluate(() => window.__billetS.billetteries.find(b => b.id === "b1").jauge)).toBe(150);
});

test("jauges et limites : places jamais vendables, formules complètes à cause d'une date", async ({ ouvrirAdmin, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  // Les 4 places du vendredi sont prises
  for (let i = 0; i < 4; i++) d.participants.push({ id: "pv" + i, commande_id: "c1", tarif_id: "t17", etat: "valide" });
  await ouvrirAdmin("#b/b5/limites", { data: d });
  await expect(ligne(page, "d:d1").locator(".ba-l-n")).toHaveText("0");
  await expect(ligne(page, "d:d1").locator(".ba-l-barre > span")).toHaveClass("plein");
  // Sur la date pleine : les formules qui la couvrent sont complètes
  await expect(ligne(page, "d:d1").locator(".ba-l-msg")).toHaveText("Plus de place : formules « Vendredi + Samedi + Dimanche », « Vendredi seul » complètes.");
  // Samedi + Dimanche (300 places) : prise par les trois tarifs ; si chacun a un quota de 10, 270 places ne seront
  // jamais vendues
  for (const t of ["t11", "t12", "t13"]) await page.locator('.ba-l-champ[data-cle="t:' + t + '"]').fill("10");
  await expect(ligne(page, "d:d2").locator(".ba-l-msg")).toHaveText("270 place(s) jamais vendable(s) : les quotas de ses tarifs ne font que 30.");
  await expect(page.locator("#ba-l-bilan .attention")).toContainText("avertissements");
  // Avertissements : enregistrable
  await page.getByRole("button", { name: "Enregistrer les limites" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Limites enregistrées");
});
