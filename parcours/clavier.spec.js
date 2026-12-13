// Parcours 15 : une personne qui n'utilise pas la souris (clavier seul) écrit à un staff, puis achète un billet.
// À chaque arrêt, l'élément qui a le focus doit être visible et signalé (contour ou ombre). Sur ordinateur.
const { test, expect, visiter } = require("./helpers");

// Tab jusqu'à l'élément voulu (au plus max fois) ; vérifie qu'il est visible et que son focus se voit
async function tabJusqua(page, selecteur, max = 40) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(s => document.activeElement?.matches(s), selecteur)) {
      const e = await page.evaluate(() => {
        const a = document.activeElement, cs = getComputedStyle(a), r = a.getBoundingClientRect();
        return { vu: r.width > 0 && r.height > 0, marque: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none" };
      });
      expect(e, "focus visible sur " + selecteur).toEqual({ vu: true, marque: true });
      return;
    }
  }
  throw new Error("Pas atteint au clavier : " + selecteur);
}
const taper = (page, texte) => page.keyboard.type(texte);

test("au clavier seul : message à un staff depuis l'annuaire public", async ({ page }) => {
  await visiter(page);
  await tabJusqua(page, "#q");
  await taper(page, "bapt");
  await page.waitForTimeout(400); // le temps de lire les résultats
  await tabJusqua(page, ".card summary");
  await page.keyboard.press("Enter");
  // Il attend que les noms s'affichent avant d'aller sur « Message » (voir le bug connu plus bas)
  await expect(page.locator(".card details[open] li").first()).not.toHaveText("Chargement…");
  await tabJusqua(page, ".card .msg");
  await page.keyboard.press("Enter");
  await expect(page.locator("#modal")).toBeVisible();
  // Civilité au clavier (premières lettres), puis les champs dans l'ordre
  await tabJusqua(page, "#m-civ");
  await taper(page, "M.");
  await expect(page.locator("#m-civ")).toHaveValue("Monsieur");
  await tabJusqua(page, "#m-prenom"); await taper(page, "Paul");
  await tabJusqua(page, "#m-nom"); await taper(page, "Clavier");
  await tabJusqua(page, "#m-email"); await taper(page, "paul.clavier@example.org");
  await tabJusqua(page, "#m-msg"); await taper(page, "Bonjour, je voudrais des informations.");
  await tabJusqua(page, "#m-send");
  await page.keyboard.press("Enter");
  await expect(page.locator("#modal")).toBeHidden();
  await expect(page.locator("#toast")).toContainText("Merci");
});

test("au clavier seul : achat d'un billet sur la page publique", async ({ page }) => {
  await page.goto("./billet/?e=concert-de-noel");
  await tabJusqua(page, 'button[aria-label="Un billet « Adulte » de plus"]');
  await page.keyboard.press("Enter");
  await expect(page.locator("#bt-nb")).toHaveText("1 billet choisi");
  await tabJusqua(page, "#bt-reserver");
  await page.keyboard.press("Enter");
  await expect(page.locator("#bt-payeur-prenom")).toBeFocused();
  await taper(page, "Paul");
  await tabJusqua(page, "#bt-payeur-nom"); await taper(page, "Clavier");
  await tabJusqua(page, "#bt-payeur-email"); await taper(page, "paul.clavier@example.org");
  await tabJusqua(page, "#bt-valider");
  await page.keyboard.press("Enter");
  await expect(page.locator("#bt-recap-titre")).toBeFocused();
  await tabJusqua(page, "#bt-valider");
  await page.keyboard.press("Enter");
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");
});

// Bug connu, trouvé par ce parcours : « Message » est affiché pendant le « Chargement… » des noms, puis remplacé à leur
// arrivée ; une personne au clavier qui y est déjà perd le focus (il revient en haut de la page) et Entrée ne fait rien.
// Ce test passera au rouge une fois corrigé : retirer alors test.fail et l'attente des noms du parcours ci-dessus.
test("bug connu : au clavier, « Message » perd le focus à l'arrivée des noms", async ({ page }) => {
  test.fail();
  await visiter(page);
  // Réseau lent : les noms arrivent 1 s après la demande (le faux serveur répond sinon presque tout de suite)
  await page.evaluate(() => { const f = window.__api.contacts; window.__api.contacts = async (...a) => { await new Promise(r => setTimeout(r, 1000)); return f(...a); }; });
  await tabJusqua(page, "#q");
  await taper(page, "bapt");
  await page.waitForTimeout(400);
  await tabJusqua(page, ".card summary");
  await page.keyboard.press("Enter");
  await tabJusqua(page, ".card .msg");
  await expect(page.locator(".card details[open] li").first()).not.toHaveText("Chargement…");
  await expect(page.locator(".card details[open] .msg")).toBeFocused({ timeout: 500 });
});
