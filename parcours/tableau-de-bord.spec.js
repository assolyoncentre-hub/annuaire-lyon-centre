// Parcours 9 : le responsable des Conférences Lyon Centre ouvre le tableau de bord depuis le back-office de la
// billetterie, compare les éditions et exporte une liste. Sur ordinateur.
const fs = require("fs");
const { test, expect, visiter, connecter, onglet } = require("./helpers");

test("tableau de bord des billetteries : ouvert depuis le back-office, sélection, revenu, pop-in, exports, retour", async ({ page }) => {
  await visiter(page);
  await connecter(page, "admin@example.org");
  await onglet(page, "Billetterie");
  // Le bouton « Tableau de bord » du back-office (dans son cadre) ouvre le tableau de bord dans l'annuaire
  await page.frameLocator("#billet-cadre").getByRole("link", { name: "Tableau de bord" }).click();
  await expect(page).toHaveURL(/#billetteries$/);
  await expect(page.locator("#bil-view")).toBeVisible();
  await expect(page.locator("#sw-billet")).toHaveAttribute("aria-current", "page");

  // Toutes les conférences cochées au départ ; il en décoche une, la chaîne correspondante disparaît
  const puces = page.locator(".bi-choix .chip");
  await expect(puces.first()).toBeVisible();
  const n = await puces.count();
  expect(n).toBeGreaterThan(1);
  await expect(page.locator(".bi-conf")).toHaveCount(n);
  await puces.last().click();
  await expect(puces.last()).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".bi-conf")).toHaveCount(n - 1);

  // Il passe en revenu, puis revient au nombre de billets
  const vue = page.getByRole("switch", { name: "Afficher le revenu plutôt que le nombre de billets" });
  await vue.click();
  await expect(page.locator(".bi-conf").first().locator(".en-carte", { hasText: "Recettes" })).toContainText("€");
  await vue.click();

  // La carte Billets de la première conférence : le détail, exporté en CSV, puis regroupé par payeur
  await page.locator(".bi-conf").first().locator(".en-carte.conf").click();
  const pop = page.locator("#bi-modal");
  await expect(pop.getByRole("dialog")).toBeVisible();
  const lignes = await pop.locator("tbody tr").count();
  expect(lignes).toBeGreaterThan(0);
  const [csv] = await Promise.all([page.waitForEvent("download"), pop.getByRole("button", { name: "Télécharger (CSV)" }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^billetterie-.+\.csv$/);
  expect(fs.readFileSync(await csv.path(), "utf8").split("\r\n").length).toBeGreaterThan(1);
  await pop.getByRole("switch", { name: "Regrouper par payeur plutôt qu'une ligne par participant" }).click();
  await expect(page.locator("#bi-m-resume")).toContainText("payeur");
  const [csvPayeurs] = await Promise.all([page.waitForEvent("download"), pop.getByRole("button", { name: "Télécharger (CSV)" }).click()]);
  expect(csvPayeurs.suggestedFilename()).toMatch(/-payeurs\.csv$/);
  await page.keyboard.press("Escape");
  await expect(pop.getByRole("dialog")).toBeHidden();

  // Retour au back-office de la billetterie
  await page.getByRole("link", { name: /Toutes les billetteries/ }).click();
  await expect(page).toHaveURL(/#billet$/);
  await expect(page.frameLocator("#billet-cadre").getByRole("link", { name: "Nouvelle billetterie" })).toBeVisible();
});
