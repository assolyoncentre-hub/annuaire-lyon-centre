// Parcours 4 et 5 : un leader met à jour son profil (téléphone, photo) et le retrouve partout ; un leader cherche
// et copie les coordonnées d'une équipe depuis son téléphone.
const { test, expect, adminListe, visiter, connecter, deconnecter, onglet } = require("./helpers");

// Petite image PNG (2 × 2 pixels)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");

async function monProfil(page) {
  await page.locator("#admin-link").click();
  await page.getByRole("link", { name: "Mon profil" }).click();
  await expect(page).toHaveURL(/#profil$/);
  await expect(page.locator("#h1")).toHaveText("Mon profil");
}

test("leader : Mon profil, nouveau téléphone et photo, visibles dans l'annuaire des leaders et la fiche admin @mobile", async ({ page }) => {
  await visiter(page);
  await connecter(page, "jean@example.org");
  await monProfil(page);
  // Ses responsabilités sont rappelées, l'e-mail ne se change pas ici
  await expect(page.locator(".pf-li li")).toHaveText([/Leader du staff\s*Sacristie/, /Responsable du pôle\s*Solidarité/]);
  await expect(page.locator("#pf-email")).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "Enregistrer" })).toBeDisabled();

  // Nouveau numéro, mal tapé d'abord, puis nouvelle photo
  const tel = page.getByLabel(/Téléphone/).first();
  await tel.fill("06 39 98");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#pf-tel-err")).toContainText("Numéro incomplet");
  await tel.fill("06 39 98 77 66");
  // Pas encore de photo : le bouton ouvre directement le choix du fichier
  const [choix] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Ajouter ma photo" }).click()]);
  await choix.setFiles({ name: "jean.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator("#pf-photo-prev img")).toBeVisible();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#toast")).toHaveText("Profil enregistré.");

  // Dans l'annuaire des leaders : sa carte a le nouveau numéro et la photo
  await onglet(page, "Leaders");
  const carte = page.locator(".serv-card", { hasText: "BRUNET" });
  await expect(carte.locator(".coords a").first()).toHaveAttribute("href", "tel:+33639987766");
  await expect(carte.locator("img.avatar")).toBeVisible();
  await deconnecter(page);

  // L'administrateur voit le même numéro sur sa fiche contact
  await connecter(page, "admin@example.org");
  await adminListe(page, "Contacts");
  await page.getByLabel("Filtrer la liste").fill("brunet");
  await page.locator("#admin-list .row", { hasText: "jean@example.org" }).locator("[data-act=edit]").first().click();
  await expect(page.locator("#pe-tel")).toHaveValue("06 39 98 77 66");
  await page.locator("#ed-form [data-close]").first().click();
  await deconnecter(page);

  // Une personne vérifiée ne peut pas changer son nom elle-même
  await connecter(page, "damien@example.org");
  await monProfil(page);
  await expect(page.locator("#pf-lock")).toContainText("Votre identité a été vérifiée");
  await expect(page.locator("#pf-prenom")).toHaveAttribute("readonly", "");
  await expect(page.locator("#pf-nom")).toHaveAttribute("readonly", "");
});

test("leader sur téléphone : filtre par pôle et par staff, copie des coordonnées, retour aux propositions @mobile", async ({ page }) => {
  // Presse-papiers simulé (le navigateur de test n'y donne pas accès partout)
  await page.addInitScript(() => {
    window.__copie = [];
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async t => { window.__copie.push(t); } }, configurable: true });
  });
  await visiter(page);
  await connecter(page, "damien@example.org");
  await onglet(page, "Leaders");
  await expect(page.locator("#scount")).toHaveText(/\d+ leaders/);

  // Il cherche les leaders de la Louange, dans le pôle Le dimanche
  await page.locator(".filt-toggle[aria-controls='sfilters']").click();
  await page.locator("#sfilters .opt", { hasText: "Le dimanche" }).locator("input").click();
  await page.locator(".filt-toggle[aria-controls='sstaff']").click();
  await page.locator("#sstaff .opt", { hasText: "Louange" }).locator("input").click();
  await page.keyboard.press("Escape");
  const cartes = page.locator(".serv-card");
  const n = await cartes.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) await expect(cartes.nth(i).locator(".roles")).toContainText(/Louange|Le dimanche/);

  // Il copie les coordonnées de toute la liste pour les coller dans un message
  await page.locator("#scopy").click();
  await expect(page.locator("#scopy")).toHaveText("Copié");
  const copie = await page.evaluate(() => window.__copie[0]);
  expect(copie.split("\n\n")).toHaveLength(n);
  expect(copie).toContain("@example.org");

  // Il revient à l'annuaire public : les noms des leaders n'y sont pas affichés
  await onglet(page, "Propositions");
  await expect(page.locator("#dir-view")).toBeVisible();
  await expect(page.locator("#grid")).not.toContainText("@example.org");
});
