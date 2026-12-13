// [module billet] Parcours 14 : quand l'achat se passe mal. Un petit atelier de 3 places : le premier acheteur se trompe
// en remplissant le formulaire et revient en arrière, le deuxième ne trouve plus qu'une place, le troisième trouve
// complet. (Le paiement abandonné et « Vider la commande » ne se jouent pas ici : la version de test simule un paiement
// toujours réussi ; ils restent couverts par billet/tests/achat.spec.js.)
const { test, expect } = require("../../parcours/helpers");
const { bureau, creerBilletterie, ouvrirLien } = require("./outils");

const THEME = "Préparer la crèche ensemble";

test("achat difficile : erreurs de saisie, code faux, retour arrière, places qui partent, complet @mobile", async ({ browser, page }) => {
  const gestion = await bureau(browser);
  const { lien } = await creerBilletterie(gestion, { nom: "Atelier de la crèche", slug: "atelier-de-la-creche", theme: THEME,
    tarifs: [["Atelier", "5"]], code: ["ENFANT", "20"], jauge: 3 });

  // 1er acheteur : 3 places affichées
  await ouvrirLien(gestion, page, lien);
  await expect(page.getByRole("heading", { name: THEME })).toBeVisible();
  await expect(page.locator("#bt-places")).toContainText("3 places restantes");
  const toast = page.getByRole("alert");
  // Réserver sans billet
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(toast).toContainText("Choisissez au moins un billet.");
  await page.getByRole("button", { name: "Un billet « Atelier » de plus" }).click();
  await page.getByRole("button", { name: "Un billet « Atelier » de plus" }).click();
  await page.getByRole("button", { name: "Réserver" }).click();
  // Formulaire vide, puis e-mail mal tapé : message, champ fautif marqué et sélectionné
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(toast).toContainText("Ce champ est obligatoire : « Prénom ».");
  await expect(page.locator("#bt-payeur-prenom")).toBeFocused();
  await expect(page.locator("#bt-payeur-prenom")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Prénom", { exact: true }).fill("Paul");
  await page.getByLabel("Nom", { exact: true }).fill("Pressé");
  await page.getByLabel("E-mail").fill("paul.presse@example");
  await page.locator("#bt-p1-prenom").fill("Anne");
  await page.locator("#bt-p1-nom").fill("Pressé");
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(toast).toContainText("L'adresse e-mail n'est pas valide.");
  await expect(page.locator("#bt-payeur-email")).toBeFocused();
  await page.getByLabel("E-mail").fill("paul.presse@example.org");
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-total")).toHaveText("10 €");
  // Code promo inventé : refusé, le total ne change pas
  await page.getByLabel("Code promo (facultatif)").fill("GRATUIT");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.locator("#bt-code-etat")).toHaveText("Ce code n'est pas valable.");
  await expect(page.locator("#bt-total")).toHaveText("10 €");
  // Retour arrière du navigateur : ses informations sont toujours là
  await page.goBack();
  await expect(page.locator("#bt-p1-prenom")).toHaveValue("Anne");
  await expect(page.getByLabel("E-mail")).toHaveValue("paul.presse@example.org");
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Valider et payer" }).click();
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");

  // 2e acheteur, sur le même lien : il ne reste qu'une place, impossible d'en prendre deux
  await page.goto(lien.replace(/^.*\/billet\//, "./billet/"));
  await expect(page.locator("#bt-places")).toContainText("1 place restante");
  const plus = page.getByRole("button", { name: "Un billet « Atelier » de plus" });
  await plus.click();
  await expect(plus).toBeDisabled();
  await page.getByRole("button", { name: "Réserver" }).click();
  await page.getByLabel("Prénom", { exact: true }).fill("Lise");
  await page.getByLabel("Nom", { exact: true }).fill("Dernière");
  await page.getByLabel("E-mail").fill("lise.derniere@example.org");
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Valider et payer" }).click();
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");

  // 3e acheteur : complet, plus rien à choisir
  await page.goto(lien.replace(/^.*\/billet\//, "./billet/"));
  await expect(page.locator("#bt-vente")).toHaveText("Complet : il n'y a plus de place.");
  await expect(page.getByRole("button", { name: "Réserver" })).toHaveCount(0);
  await gestion.context().close();
});
