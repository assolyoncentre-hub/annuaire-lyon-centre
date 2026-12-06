// [module billet] Parcours d'achat de la page publique (lot 4) : choix des billets, formulaire, commande.
const { test, expect } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
const appels = (page, name) => page.evaluate(n => window.__billetCalls.filter(c => c.name === n), name);

async function payeur(page) {
  await page.getByLabel("Prénom", { exact: true }).fill("Jeanne");
  await page.getByLabel("Nom", { exact: true }).fill("Martin");
  await page.getByLabel("E-mail").fill("Jeanne@Example.org");
}

test("commande payante : options, question, code promo, don ; places réservées en attente du paiement @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=concert-de-noel");
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Choisissez au moins un billet.");
  await page.getByLabel("Nombre de billets « Adulte »").selectOption("2");
  await page.getByLabel("Nombre de billets « Soutien »").selectOption("1");
  await expect(page.locator("#bt-nb")).toHaveText("3 billets choisis");
  await page.getByRole("button", { name: "Réserver" }).click();

  await payeur(page);
  await page.getByLabel("Je participe").check();
  await expect(page.locator("#bt-p0-prenom")).toHaveValue("Jeanne");
  // La question sur les allergies ne porte que sur l'option « Vin chaud »
  const billet1 = page.locator('.bt-billet[data-i="0"]');
  await expect(billet1.getByLabel("Allergies ou régime particulier")).toBeHidden();
  await billet1.getByLabel(/Vin chaud/).check();
  await expect(billet1.getByLabel("Allergies ou régime particulier")).toBeVisible();
  await billet1.getByLabel("Allergies ou régime particulier").fill("Noix");
  await page.locator("#bt-p1-prenom").fill("Paul");
  await page.locator("#bt-p1-nom").fill("Martin");
  await page.locator("#bt-p2-prenom").fill("Louise");
  await page.locator("#bt-p2-nom").fill("Durand");
  await page.locator("#bt-p2-montant").fill("20");
  await expect(page.locator("#bt-total")).toHaveText("47 €");

  await page.locator("#bt-code").fill("faux");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.locator("#bt-code-etat")).toHaveText("Ce code n'est pas valable.");
  await page.locator("#bt-code").fill("chorale");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.locator("#bt-code-etat")).toHaveText("Code CHORALE appliqué : −50 % sur Adulte.");
  // 600 + 300 (vin chaud) + 600 + 2000
  await expect(page.locator("#bt-total")).toHaveText("35 €");
  await page.getByLabel("Ajouter un don").check();
  await expect(page.getByLabel("Montant du don (€)")).toHaveValue("5");
  await expect(page.locator("#bt-total")).toHaveText("40 €");
  expect(await audit(page)).toEqual([]);

  await page.getByRole("button", { name: "Valider et payer 40 €" }).click();
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Commande en attente de paiement");
  await expect(page).toHaveURL(/\?c=[0-9a-f]{48}$/);
  await expect(page.locator(".bt-recap .bt-total")).toContainText("40 €");
  await expect(page.locator(".bt-recap")).toContainText("Don à la paroisse");
  const [{ arg }] = await appels(page, "commander");
  expect(arg.p).toMatchObject({ code: "CHORALE", don_centimes: 500, payeur: { prenom: "Jeanne", nom: "Martin", email: "Jeanne@Example.org" } });
  expect(arg.p.participants[0]).toMatchObject({ tarif_id: "t1", prenom: "Jeanne", options: ["o1"], reponses: { q1: "Noix" } });
  expect(arg.p.participants[2]).toMatchObject({ tarif_id: "t3", montant_centimes: 2000 });
  // Places réservées : 118 → 115
  const e = await page.evaluate(() => window.__billetApi.evenement("concert-de-noel"));
  expect(e.places_restantes).toBe(115);
});

test("inscription gratuite (billetterie privée) : confirmée tout de suite", async ({ ouvrir, page }) => {
  await ouvrir("?e=retraite-des-servants&k=jeton-prive-retraite");
  await page.getByLabel("Nombre de billets « Servant »").selectOption("1");
  await page.getByRole("button", { name: "Réserver" }).click();
  await payeur(page);
  await page.getByRole("button", { name: "Valider l'inscription" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Ce champ est obligatoire : « Prénom du participant ».");
  await expect(page.locator("#bt-p0-prenom")).toBeFocused();
  await page.getByLabel("Je participe").check();
  await page.getByRole("button", { name: "Valider l'inscription" }).click();
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");
  await expect(page.locator("#bt-confirmation")).toContainText("jeanne@example.org");
  const etats = await page.evaluate(() => window.__billetS.participants.filter(p => p.commande_id.startsWith("cmd")).map(p => p.etat));
  expect(etats).toEqual(["valide"]);
  // Le lien secret (dans l'adresse) donne la commande
  const c = await page.evaluate(() => window.__billetApi.commande(new URLSearchParams(location.search).get("c")));
  expect(c).toMatchObject({ etat: "validee", total_centimes: 0, participants: [{ prenom: "Jeanne", nom: "Martin", tarif: "Servant" }] });
});

test("refus de la base affiché : plus assez de billets entre-temps", async ({ ouvrir, page }) => {
  await ouvrir("?e=concert-de-noel");
  await page.getByLabel("Nombre de billets « Enfant (moins de 12 ans) »").selectOption("2");
  await page.getByRole("button", { name: "Réserver" }).click();
  await payeur(page);
  await page.getByLabel("Je participe").check();
  await page.locator("#bt-p1-prenom").fill("Paul");
  await page.locator("#bt-p1-nom").fill("Martin");
  await page.evaluate(() => { window.__billetS.tarifs.find(t => t.id === "t2").quantite_max = 2; });
  await page.getByRole("button", { name: /Valider et payer/ }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Il ne reste plus assez de billets « Enfant (moins de 12 ans) ».");
  // Retour au choix des billets, quantités gardées
  await page.getByRole("button", { name: "← Modifier le choix des billets" }).click();
  await expect(page.getByLabel("Nombre de billets « Enfant (moins de 12 ans) »")).toHaveValue("2");
});

test("vente fermée ou complète : pas de choix de billets", async ({ ouvrir, page }) => {
  await ouvrir("?e=veillee-complete");
  await expect(page.locator(".bt-qte")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Réserver" })).toHaveCount(0);
});

test("lien de commande inconnu", async ({ ouvrir, page }) => {
  await ouvrir("?c=0123456789abcdef0123456789abcdef0123456789abcdef");
  await expect(page.locator("h2")).toHaveText("Commande introuvable");
});
