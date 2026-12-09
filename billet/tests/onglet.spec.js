// [module billet] Onglet « Billetterie » de l'annuaire (#billet) : réservé aux gestionnaires de la billetterie
// (billet_mon_droit), même un administrateur de l'annuaire ne l'a pas d'office ; le back-office s'ouvre dans un cadre.
const { test, expect, ADMIN } = require("../../tests/helpers");

test("onglet Billetterie : visible avec le droit, le back-office dans un cadre @mobile", async ({ open, page }) => {
  await open({ user: { ...ADMIN, billet: true }, hash: "#billet" });
  await expect(page.locator("#sw-billet")).toBeVisible();
  await expect(page.locator("#sw-billet")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#h1")).toHaveText("Billetterie");
  const cadre = page.locator("#billet-cadre");
  await expect(cadre).toHaveAttribute("src", /^billet\/admin\.html\?v=/);
  expect((await cadre.boundingBox()).height).toBeGreaterThanOrEqual(480);
  // Plus de lien vers le back-office dans l'Administration
  await page.goto(page.url().replace(/#.*$/, "#admin"));
  await expect(page.locator("#admin-body")).toBeVisible();
  await expect(page.locator("#billet-lien")).toHaveCount(0);
});

test("onglet Billetterie : absent sans le droit, même pour un administrateur", async ({ open, page }) => {
  await open({ user: { ...ADMIN, billetteries: true }, hash: "#billet" });
  await expect(page.locator("#sw-billet")).toBeHidden();
  await expect(page.locator("#billet-view")).toBeHidden();
  await expect(page.locator("#admin-denied")).toBeVisible();
  await expect(page.locator("#denied-what")).toHaveText("ne gère pas la billetterie de la paroisse.");
  await expect(page.locator("#billet-cadre")).not.toHaveAttribute("src", /./);
});

test("onglet Billetterie : tableau de bord ouvert depuis l'onglet, réservé au droit « billetteries » @mobile", async ({ open, page }) => {
  await open({ user: { ...ADMIN, billet: true, billetteries: true }, hash: "#billet" });
  // Le back-office (cadre) demande à l'annuaire s'il doit montrer le bouton « Tableau de bord » (lien vers #billetteries)
  expect(await page.evaluate(() => window.tableauDeBordBillet())).toBe(true);
  await page.evaluate(() => { location.hash = "#billetteries"; });
  await expect(page.locator("#bil-view")).toBeVisible();
  await expect(page.locator("#sw-billet")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#h1")).toHaveText("Billetterie");
  await page.locator("#bil-view .bi-retour").click();
  await expect(page).toHaveURL(/#billet$/);
  await expect(page.locator("#billet-view")).toBeVisible();
});

test("onglet Billetterie : pas de tableau de bord sans le droit « billetteries »", async ({ open, page }) => {
  await open({ user: { ...ADMIN, billet: true }, hash: "#billet" });
  expect(await page.evaluate(() => window.tableauDeBordBillet())).toBe(false);
});
