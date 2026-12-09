// [module billet] Onglet « Billetteries » de l'annuaire (#billet) : réservé aux gestionnaires de la billetterie
// (billet_mon_droit), même un administrateur de l'annuaire ne l'a pas d'office ; le back-office s'ouvre dans un cadre.
const { test, expect, ADMIN } = require("../../tests/helpers");

test("onglet Billetteries : visible avec le droit, le back-office dans un cadre @mobile", async ({ open, page }) => {
  await open({ user: { ...ADMIN, billet: true }, hash: "#billet" });
  await expect(page.locator("#sw-billet")).toBeVisible();
  await expect(page.locator("#sw-billet")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#h1")).toHaveText("Billetteries");
  const cadre = page.locator("#billet-cadre");
  await expect(cadre).toHaveAttribute("src", "billet/admin.html");
  expect((await cadre.boundingBox()).height).toBeGreaterThanOrEqual(480);
  // Plus de lien vers le back-office dans l'Administration
  await page.goto(page.url().replace(/#.*$/, "#admin"));
  await expect(page.locator("#admin-body")).toBeVisible();
  await expect(page.locator("#billet-lien")).toHaveCount(0);
});

test("onglet Billetteries : absent sans le droit, même pour un administrateur", async ({ open, page }) => {
  await open({ user: { ...ADMIN, billetteries: true }, hash: "#billet" });
  await expect(page.locator("#sw-billet")).toBeHidden();
  await expect(page.locator("#billet-view")).toBeHidden();
  await expect(page.locator("#admin-denied")).toBeVisible();
  await expect(page.locator("#denied-what")).toHaveText("ne gère pas la billetterie de la paroisse.");
  await expect(page.locator("#billet-cadre")).not.toHaveAttribute("src", /./);
});
