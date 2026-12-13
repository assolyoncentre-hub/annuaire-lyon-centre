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

// Parcours 7 : l'administrateur fait vivre l'annuaire (nouveau staff, leader, masquer) ; le public et la personne
// concernée voient chaque changement.
const STAFF = "Chorale des jeunes";
const carteStaff = page => page.locator(".card", { has: page.getByRole("heading", { name: STAFF, exact: true }) });

test("administrateur : nouveau staff et son leader, vérification, staff masqué puis réaffiché, vus par le public", async ({ page }) => {
  await visiter(page);
  await connecter(page, "admin@example.org");
  await onglet(page, "Admin");

  // Nouveau staff dans le pôle Jeunes
  await page.getByRole("button", { name: "Ajouter un staff" }).click();
  await page.getByLabel("Nom du staff").fill(STAFF);
  await page.getByLabel("Pôle", { exact: true }).selectOption({ label: "Jeunes" });
  await page.getByLabel(/Description/).fill("Chanter à la messe des jeunes, un dimanche sur deux.");
  await page.getByLabel(/Pour qui/).fill("Les 15-25 ans");
  await enregistrer(page);
  await expect(page.locator("#toast")).toHaveText("Staff ajouté.");

  // Magali en devient leader, et l'administrateur la marque vérifiée
  await page.getByRole("tab", { name: "Contacts" }).click();
  await page.locator("#aq").fill("magali");
  await page.locator("#admin-list .row", { hasText: "magali@example.org" }).locator("[data-act=edit]").first().click();
  await page.locator("#pe-svc").click();
  await page.locator(".msel-panel label", { hasText: STAFF }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#pe-svc")).toContainText(STAFF);
  await page.getByRole("checkbox", { name: /^Paroissien·ne vérifié·e/ }).check();
  await enregistrer(page);
  await deconnecter(page);

  // Un visiteur trouve le nouveau staff dans le pôle Jeunes, avec Magali à contacter
  await onglet(page, "Propositions");
  await page.getByPlaceholder("Rechercher un staff, une personne…").fill("chorale");
  const carte = carteStaff(page);
  await expect(carte).toContainText("Les 15-25 ans");
  await expect(carte.locator(".tag")).toHaveText("Jeunes");
  await carte.getByText("Qui contacter ?").click();
  await expect(carte.locator(".contact li").first()).toContainText("Magali");

  // Magali se connecte : son identité vérifiée verrouille son nom dans Mon profil
  await connecter(page, "magali@example.org");
  await page.locator("#admin-link").click();
  await page.getByRole("link", { name: "Mon profil" }).click();
  await expect(page.locator("#pf-lock")).toContainText("Votre identité a été vérifiée");
  await expect(page.locator(".pf-li")).toContainText(STAFF);
  await deconnecter(page);

  // L'administrateur masque le staff : il disparaît de l'annuaire public, puis revient une fois réaffiché
  const masquer = async oui => {
    await connecter(page, "admin@example.org");
    await onglet(page, "Admin");
    await page.getByRole("tab", { name: "Staffs" }).click();
    await page.locator("#admin-list .row", { hasText: STAFF }).locator("[data-act=edit]").click();
    await page.getByLabel("Masquer ce staff").setChecked(oui);
    await enregistrer(page);
    await expect(page.locator("#admin-list .row", { hasText: STAFF }).locator(".badge.masked")).toHaveCount(oui ? 1 : 0);
    await deconnecter(page);
    await onglet(page, "Propositions");
    await page.getByPlaceholder("Rechercher un staff, une personne…").fill("chorale");
  };
  await masquer(true);
  await expect(page.locator("#count")).toHaveText("Aucun résultat pour cette recherche.");
  await masquer(false);
  await expect(carteStaff(page)).toBeVisible();
});
