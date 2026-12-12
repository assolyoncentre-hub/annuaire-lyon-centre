// [module billet] Back-office, étape 2 : tarifs, options, questions et codes promo d'une billetterie.
const { test, expect } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
const appels = (page, name) => page.evaluate(n => window.__billetCalls.filter(c => c.name === n), name);
const dialogue = page => page.locator("#ba-dialog");

test("catalogue : tarifs vendus, options, questions et codes, onglets @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  await page.getByRole("link", { name: "2. Dates, tarifs et options" }).click();
  await expect(page).toHaveURL(/#b\/b1\/catalogue$/);
  await expect(page.getByRole("link", { name: "2. Dates, tarifs et options" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#ba-tarifs h2")).toHaveText("Tarifs (4)");
  const tarifs = page.locator("#ba-tarifs li");
  await expect(tarifs.filter({ hasText: "Enfant" })).toContainText("5 € · 1 / 10 vendus");
  await expect(tarifs.filter({ hasText: "Soutien" })).toContainText("Prix libre, 15 € minimum");
  await expect(tarifs.filter({ hasText: "Ancien tarif" })).toContainText("Désactivé");
  await expect(page.locator("#ba-options li").first()).toContainText("Vin chaud3 € · Tarifs : Adulte, Soutien");
  await expect(page.locator("#ba-questions li")).toContainText("Posée aux participants : Vin chaud");
  await expect(page.locator("#ba-codes li")).toContainText("−50 % · Tarifs : Adulte · 1 utilisation");
  expect(await audit(page)).toEqual([]);
});

test("ajouter un tarif : prix en euros ; il apparaît sur la page publique", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Ajouter un tarif" }).click();
  await expect(dialogue(page).locator("h2")).toHaveText("Nouveau tarif");
  await expect(page.getByLabel("Minimum (€)")).toBeHidden();
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Le nom est obligatoire.");
  await page.getByLabel("Nom du tarif").fill("Étudiant");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Indiquez le prix (ou choisissez « Gratuit »).");
  await page.getByLabel("Prix (€)").fill("8.5");
  // Quota : dans « 3. Jauges et limites »
  await expect(page.getByRole("spinbutton", { name: /Quantité/ })).toHaveCount(0);
  expect(await audit(page)).toEqual([]);
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(dialogue(page)).toBeHidden();
  await expect(page.locator("#ba-tarifs li").last()).toContainText("Étudiant8,50 € · 0 vendu");
  const [{ arg }] = await appels(page, "adminElementEnregistrer");
  expect(arg).toMatchObject({ type: "tarif", b: "b1", p: { nom: "Étudiant", type: "fixe", montant_centimes: 850, minimum_centimes: null, actif: true } });
  const e = await page.evaluate(() => window.__billetApi.evenement("concert-de-noel"));
  expect(e.tarifs.map(t => t.nom)).toContain("Étudiant");
});

test("tarif déjà vendu : suppression refusée, on le désactive", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Adulte", exact: true }).click();
  page.once("dialog", d => d.accept());
  await page.locator("#ba-d-supprimer").click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Ce tarif a déjà des billets : désactivez-le plutôt.");
  await page.getByLabel("Proposé à la vente").uncheck();
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-tarifs li").filter({ hasText: "Adulte" })).toContainText("Désactivé");
  const e = await page.evaluate(() => window.__billetApi.evenement("concert-de-noel"));
  expect(e.tarifs.map(t => t.nom)).not.toContain("Adulte");
});

test("tarif « Ne pas demander nom et prénom » (places suspendues) : case enregistrée, signalée dans la liste", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Soutien", exact: true }).click();
  await expect(page.getByLabel("Ne pas demander nom et prénom")).not.toBeChecked();
  // The text instead of the names: shown once the box is ticked, prefilled with the default sentence
  const texte = page.getByLabel(/Texte à la place des noms/);
  await expect(texte).toBeHidden();
  await page.getByLabel("Ne pas demander nom et prénom").check();
  await expect(texte).toHaveValue("Nous nous chargeons d'offrir cette place. Merci\u00a0!");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-tarifs li").filter({ hasText: "Soutien" })).toContainText("Sans nom ni prénom");
  const [{ arg }] = await appels(page, "adminElementEnregistrer");
  // Default sentence left as is: not stored (the page writes it)
  expect(arg.p).toMatchObject({ sans_nom: true, sans_nom_texte: null });
  // Own text
  await page.getByRole("button", { name: "Soutien", exact: true }).click();
  await texte.fill("La paroisse offrira cette place à une famille.");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-dialog")).toBeHidden();
  const e = await page.evaluate(() => window.__billetApi.evenement("concert-de-noel"));
  expect(e.tarifs.find(t => t.nom === "Soutien")).toMatchObject({ sans_nom: true, sans_nom_texte: "La paroisse offrira cette place à une famille." });
});

test("option gratuite proposée à certains tarifs ; suppression d'une option jamais choisie", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Ajouter une option" }).click();
  // Cochés d'office : les tarifs en vente
  await expect(page.getByRole("checkbox", { name: "Adulte" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Ancien tarif" })).not.toBeChecked();
  await page.getByLabel("Nom de l'option").fill("Place au premier rang");
  await page.getByLabel("Gratuite").check();
  await expect(page.getByLabel("Prix (€)")).toBeHidden();
  await page.getByRole("checkbox", { name: "Enfant (moins de 12 ans)" }).uncheck();
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-options li").last()).toContainText("Gratuite · Tarifs : Adulte, Soutien");
  const [{ arg }] = await appels(page, "adminElementEnregistrer");
  expect(arg.p).toMatchObject({ type: "gratuit", prix_centimes: 0, tarif_ids: ["t1", "t3"] });
  await page.getByRole("button", { name: "Programme imprimé", exact: true }).click();
  page.once("dialog", d => d.accept());
  await page.locator("#ba-d-supprimer").click();
  await expect(page.locator("#ba-toast")).toHaveText("Supprimé");
  await expect(page.locator("#ba-options h2")).toHaveText("Options (2)");
});

test("question à choix : au moins un choix, un par ligne", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await expect(page.getByLabel("Choix proposés")).toBeHidden();
  await page.getByLabel("Question", { exact: true }).fill("Pupitre");
  await page.getByLabel("Type de réponse").selectOption("liste");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Indiquez au moins un choix.");
  await page.getByLabel("Choix proposés").fill("Soprano\nAlto\n\n Ténor \nBasse");
  // New question: required by default
  await expect(page.getByLabel("Réponse obligatoire")).toBeChecked();
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-questions li").last()).toContainText("Liste de choix (Soprano, Alto, Ténor, Basse) · Obligatoire");
  const [{ arg }] = await appels(page, "adminElementEnregistrer");
  expect(arg.p).toMatchObject({ type: "liste", valeurs: ["Soprano", "Alto", "Ténor", "Basse"], obligatoire: true });
});

test("codes promo : majuscules, pourcentage ou euros, code en double refusé", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Ajouter un code" }).click();
  await page.getByLabel("Code", { exact: true }).fill("noel 2027");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Le code : de 1 à 10 lettres ou chiffres, sans espace ni accent.");
  await page.getByLabel("Code", { exact: true }).fill("chorale");
  await page.getByRole("spinbutton", { name: "Pourcentage" }).fill("120");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Le pourcentage va de 1 à 100.");
  await page.getByLabel("En euros").check();
  await page.getByLabel("Montant (€)").fill("2");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Ce code existe déjà pour cette billetterie.");
  await page.getByLabel("Code", { exact: true }).fill("famille");
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-codes li").last()).toContainText("FAMILLE−2 € · Tous les tarifs · 0 utilisation");
  const calls = await appels(page, "adminElementEnregistrer");
  expect(calls.at(-1).arg.p).toMatchObject({ code: "FAMILLE", reduction_type: "euros", valeur: 200, tarif_ids: [] });
  // Code déjà utilisé : suppression refusée
  await page.getByRole("button", { name: "CHORALE", exact: true }).click();
  page.once("dialog", d => d.accept());
  await page.locator("#ba-d-supprimer").click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Ce code a déjà servi : fixez plutôt sa date de fin.");
});

test("ordre des tarifs : monter et descendre", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  const noms = () => page.locator("#ba-tarifs .ba-lien").allTextContents();
  expect(await noms()).toEqual(["Ancien tarif", "Adulte", "Enfant (moins de 12 ans)", "Soutien"]);
  await page.getByRole("button", { name: "Monter « Soutien »" }).click();
  await expect(page.locator("#ba-tarifs .ba-lien").nth(2)).toHaveText("Soutien");
  await page.getByRole("button", { name: "Descendre « Ancien tarif »" }).click();
  expect(await noms()).toEqual(["Adulte", "Ancien tarif", "Soutien", "Enfant (moins de 12 ans)"]);
  const e = await page.evaluate(() => window.__billetApi.evenement("concert-de-noel"));
  expect(e.tarifs.map(t => t.nom)).toEqual(["Adulte", "Soutien", "Enfant (moins de 12 ans)"]);
});

test("gestionnaire d'une autre billetterie : catalogue refusé", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b2/catalogue", { user: "concert@example.org" });
  await expect(page.locator("h2")).toHaveText("Impossible d'ouvrir cette page");
  expect(await appels(page, "adminCatalogue")).toEqual([]);
});

test("icône d'une option : choisie dans une grille Lucide, en or dans la liste et côté acheteur @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Vin chaud", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Aucune" })).toBeChecked();
  await page.getByRole("radio", { name: "Café" }).check();
  expect(await audit(page)).toEqual([]);
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(dialogue(page)).toBeHidden();
  const [{ arg }] = await appels(page, "adminElementEnregistrer");
  expect(arg.p.icone).toBe("coffee");
  // Dans la liste des options, l'icône précède le nom, en or
  const icone = page.locator("#ba-options li").first().locator("svg.ic-or");
  await expect(icone).toHaveCount(1);
  expect(await icone.evaluate(x => getComputedStyle(x).color)).toBe("rgb(184, 134, 11)");
  // Côté acheteur, l'option arrive avec son icône ; on peut la retirer (« Aucune »)
  const e = await page.evaluate(() => window.__billetApi.evenement("concert-de-noel"));
  expect(e.options.find(o => o.nom === "Vin chaud").icone).toBe("coffee");
  await page.getByRole("button", { name: "Vin chaud", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Café" })).toBeChecked();
  await page.getByRole("radio", { name: "Aucune" }).check();
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-options li").first().locator("svg")).toHaveCount(0);
});

test("question posée au payeur : ni tarifs ni options ; au payeur et aux participants", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByLabel("Question", { exact: true }).fill("Comment nous avez-vous connus ?");
  await expect(page.getByLabel("Aux participants", { exact: true })).toBeChecked();
  await expect(dialogue(page).getByText("Posée aux participants des tarifs")).toBeVisible();
  await page.getByLabel("Au payeur", { exact: true }).check();
  await expect(dialogue(page).getByText("Posée aux participants des tarifs")).toBeHidden();
  // Required by default, can be unchecked case by case
  await page.getByLabel("Réponse obligatoire").uncheck();
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-questions li").last()).toContainText("Posée au payeur");
  await expect(page.locator("#ba-questions li").last()).toContainText("Facultative");
  let [{ arg }] = await appels(page, "adminElementEnregistrer");
  expect(arg.p).toMatchObject({ cible: "payeur", tarif_ids: [], option_ids: [] });

  await page.getByRole("button", { name: "Comment nous avez-vous connus ?", exact: true }).click();
  await expect(page.getByLabel("Au payeur", { exact: true })).toBeChecked();
  await page.getByLabel("Au payeur et aux participants").check();
  await dialogue(page).getByLabel("Adulte").check();
  await dialogue(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-questions li").last()).toContainText("Posée au payeur et aux participants : Adulte");
});
