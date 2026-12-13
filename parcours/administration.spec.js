// Parcours 6 : un administrateur gère le compte d'une personne du début à la fin ; la personne se connecte entre
// chaque étape pour constater l'effet de ses droits. Sur ordinateur (l'administration se fait au bureau).
const { test, expect, visiter, saisirCode, connecter, deconnecter, onglet } = require("./helpers");

const HUGO = "hugo.parcours@example.org";

async function ouvrirContacts(page) {
  await onglet(page, "Admin");
  await page.getByRole("tab", { name: "Contacts" }).click();
}
async function ouvrirFiche(page) {
  await page.locator("#aq").fill("hugo");
  await page.locator("#admin-list .row", { hasText: HUGO }).locator("[data-act=edit]").click();
  await expect(page.locator("#editor")).toBeVisible();
}
// Droit choisi en touchant son bouton (le bouton radio est caché sous son libellé)
async function droit(page, nom) {
  const fiche = page.locator("#editor");
  await fiche.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp("^" + nom) }) }).click();
  await expect(fiche.getByRole("radio", { name: new RegExp("^" + nom) })).toBeChecked();
}
async function enregistrer(page) {
  await page.locator("#ed-form").getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#editor")).toBeHidden();
}

test("administrateur : nouvelle fiche Leader, puis Paroissien, compte désactivé et réactivé, tout dans l'historique", async ({ page }) => {
  // 1. L'administrateur crée la fiche de Hugo, sans staff ni pôle, avec le droit Leader
  await visiter(page);
  await connecter(page, "admin@example.org");
  await ouvrirContacts(page);
  await page.getByRole("button", { name: /Ajouter un contact/ }).click();
  const fiche = page.locator("#editor");
  await fiche.getByLabel("Prénom", { exact: true }).fill("Hugo");
  await fiche.getByLabel("Nom", { exact: true }).fill("Lambert");
  await fiche.getByLabel(/E-mail/i).fill(HUGO);
  await droit(page, "Leader");
  await enregistrer(page);
  await expect(page.locator("#admin-list .row", { hasText: HUGO })).toContainText("Leader");
  await deconnecter(page);

  // 2. Hugo se connecte : il voit l'annuaire des leaders
  await connecter(page, HUGO);
  await expect(page.locator("#admin-label")).toHaveText("Hugo");
  await onglet(page, "Leaders");
  await expect(page.locator("#serv-view")).toBeVisible();
  await expect(page.locator("#sw-admin")).toBeHidden();
  await deconnecter(page);

  // 3. L'administrateur le repasse Paroissien
  await connecter(page, "admin@example.org");
  await ouvrirContacts(page);
  await ouvrirFiche(page);
  await droit(page, "Paroissien");
  await enregistrer(page);
  await expect(page.locator("#admin-list .row", { hasText: HUGO })).toContainText("Paroissien");
  await deconnecter(page);

  // 4. Hugo n'a plus l'annuaire des leaders, mais garde l'entraide
  await connecter(page, HUGO);
  await expect(page.locator("#sw-serv")).toBeHidden();
  await onglet(page, "Entraide");
  await expect(page.locator("#entr-view")).toBeVisible();
  await deconnecter(page);

  // 5. L'administrateur désactive le compte : Hugo ne peut plus se connecter
  await connecter(page, "admin@example.org");
  await ouvrirContacts(page);
  await ouvrirFiche(page);
  await page.getByRole("button", { name: "Désactiver le compte" }).click();
  await expect(page.locator("#toast")).toContainText("Compte de Hugo désactivé.");
  await page.locator("#ed-form [data-close]").first().click();
  await expect(page.locator("#admin-list .row", { hasText: HUGO })).toContainText("Désactivé");
  await deconnecter(page);
  await page.locator("#admin-link").click();
  await page.getByLabel("Votre adresse e-mail").fill(HUGO);
  await page.locator("#otp-send").click();
  await expect(page.locator("#login-error")).toContainText("Ce compte a été désactivé");
  await expect(page.locator("#otp-code-form")).toBeHidden();

  // 6. L'administrateur le réactive et relit l'historique
  await page.getByLabel("Votre adresse e-mail").fill("admin@example.org");
  await page.locator("#otp-send").click();
  await page.locator("#otp-code").fill("123456");
  await expect(page.locator("#admin-label")).not.toHaveText("Connexion");
  await ouvrirContacts(page);
  await ouvrirFiche(page);
  await page.getByRole("button", { name: /Réactiver/ }).first().click();
  await expect(page.locator("#toast")).toContainText("Compte de Hugo réactivé.");
  await page.getByRole("tab", { name: "Historique" }).click();
  const histo = page.locator("#ed-histo");
  // (les connexions de Hugo n'y figurent pas : le faux serveur ne note que celles de la personne connectée)
  await expect(histo.locator(".hi-it", { hasText: "Droit sur l'annuaire modifié" }).first()).toContainText(/Leader.*Paroissien/);
  for (const evenement of ["Droit sur l'annuaire modifié", "Compte désactivé", "Compte réactivé"])
    await expect(histo.locator(".hi-it", { hasText: evenement }).first()).toContainText("par Admin");
  await histo.locator("[data-close]").first().click();
  await deconnecter(page);

  // 7. Hugo peut de nouveau se connecter, en Paroissien
  await connecter(page, HUGO);
  await expect(page.locator("#sw-entr")).toBeVisible();
  await expect(page.locator("#sw-serv")).toBeHidden();
});
