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
  await ouvrirAdmin("#b/b5/limites", { data: d });
  await expect(page.locator('.ba-onglets a[aria-current="page"]')).toHaveText("3. Jauges et limites");
  await expect(page.locator(".ba-l-groupe th")).toHaveText(["Événement", "Dates", "Tarifs · Samedi + Dimanche", "Tarifs · Vendredi + Samedi + Dimanche", "Tarifs · Vendredi seul", "Options"]);
  // Restantes : sans jauge, chaque tarif est limité par les places de ses dates
  await expect(ligne(page, "jauge").locator(".ba-l-n")).toHaveText("Sans limite");
  await expect(ligne(page, "t:t17").locator(".ba-l-n")).toHaveText("4");
  await expect(ligne(page, "t:t17").locator(".ba-l-par")).toHaveText("limité par « Vendredi »");
  await expect(ligne(page, "t:t11").locator("td").first()).toHaveText("2");
  expect(await audit(page)).toEqual([]);

  // Jauge de 200 : la date de 300 places devient sans effet
  await page.getByLabel("Limite : Jauge totale").fill("200");
  await expect(ligne(page, "d:d2").locator(".ba-l-msg")).toHaveText("Plus de places que la jauge totale (200) : la jauge limitera d'abord.");
  await expect(ligne(page, "d:d2").locator(".ba-l-n")).toHaveText("200");
  await expect(ligne(page, "d:d2").locator(".ba-l-par")).toHaveText("limité par la jauge");
  // Erreurs : quota plus bas que les ventes, maximum par commande trop grand
  await page.getByLabel("Limite : Samedi + Dimanche · Tarif normal").fill("1");
  await expect(ligne(page, "t:t11").locator(".ba-l-msg .erreur")).toHaveText("Déjà 2 vendu(e)s : la limite ne peut pas être plus basse.");
  await expect(page.getByLabel("Limite : Samedi + Dimanche · Tarif normal")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Maximum par commande : Vendredi seul · PMR").fill("60");
  await expect(ligne(page, "t:t19").locator(".ba-l-msg .erreur")).toHaveText("Pas plus de 50 billets par commande.");
  await expect(page.locator("#ba-l-bilan .erreur")).toHaveText("2 erreurs à corriger avant d'enregistrer.");
  await page.getByRole("button", { name: "Enregistrer les limites" }).click();
  await expect(page.locator("#ba-l-erreur")).toHaveText("Corrigez les limites en rouge avant d'enregistrer.");
  expect(await appels(page, "adminElementEnregistrer")).toEqual([]);
  expect(await appels(page, "adminEnregistrer")).toEqual([]);
  expect(await audit(page)).toEqual([]); // messages d'erreur et d'avertissement lisibles
  // Corrigé : enregistré, avertissement compris
  await page.getByLabel("Limite : Samedi + Dimanche · Tarif normal").fill("10");
  await page.getByLabel("Maximum par commande : Vendredi seul · PMR").fill("3");
  await page.getByLabel("Afficher le reste : Samedi + Dimanche · Tarif normal").check();
  await expect(page.locator("#ba-l-bilan .erreur")).toHaveCount(0);
  await page.getByRole("button", { name: "Enregistrer les limites" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Limites enregistrées");
  const S = await page.evaluate(() => window.__billetS);
  expect(S.billetteries.find(b => b.id === "b5").jauge).toBe(200);
  expect(S.tarifs.find(t => t.id === "t11")).toMatchObject({ quantite_max: 10, quantite_restante_affichee: true });
  expect(S.tarifs.find(t => t.id === "t19").max_par_commande).toBe(3);
  // Seul ce qui a changé est envoyé
  expect((await appels(page, "adminElementEnregistrer")).map(c => c.arg.id)).toEqual(["t11", "t19"]);
  await expect(page.getByLabel("Limite : Jauge totale")).toHaveValue("200");
});

test("jauges et limites : places jamais vendables, formule complète à cause d'une date", async ({ ouvrirAdmin, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  // Les 4 places du vendredi sont prises
  for (let i = 0; i < 4; i++) d.participants.push({ id: "pv" + i, commande_id: "c1", tarif_id: "t17", etat: "valide" });
  await ouvrirAdmin("#b/b5/limites", { data: d });
  await expect(ligne(page, "d:d1").locator(".ba-l-n")).toHaveText("0");
  await expect(ligne(page, "d:d1").locator(".ba-l-barre > span")).toHaveClass("plein");
  // Une seule fois par formule, sur son premier tarif
  await expect(ligne(page, "t:t14").locator(".ba-l-msg")).toHaveText("Formule « Vendredi + Samedi + Dimanche » complète : « Vendredi » n'a plus de place.");
  await expect(ligne(page, "t:t15").locator(".ba-l-msg")).toHaveText("");
  // Samedi + Dimanche (300 places) : pris par les six tarifs des deux premières formules ; si tous ont un quota de 10,
  // 240 places ne seront jamais vendues
  for (const t of ["t11", "t12", "t13", "t14", "t15", "t16"]) await page.locator('.ba-l-champ[data-cle="t:' + t + '"]').fill("10");
  await expect(ligne(page, "d:d2").locator(".ba-l-msg")).toHaveText("240 place(s) jamais vendable(s) : les quotas de ses tarifs ne font que 60.");
  await expect(page.locator("#ba-l-bilan .attention")).toContainText("avertissements");
  // Avertissements : enregistrable
  await page.getByRole("button", { name: "Enregistrer les limites" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Limites enregistrées");
});
