// [module billet] Page publique d'un événement.
const { test, expect, data, quantite, videoWebm } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}

test("événement public : présentation, infos pratiques et tarifs actifs @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=concert-de-noel");
  await expect(page).toHaveTitle(/Concert de Noël/);
  // Bandeau : le nom de la paroisse, rien d'autre
  await expect(page.locator("#bt-hero")).toHaveText("Paroisse Lyon Centre - Ste Blandine");
  await expect(page.getByRole("heading", { level: 1, name: /chorale/ })).toHaveClass("bt-theme");
  await expect(page.locator(".bt-infos")).toContainText("69002 Lyon");
  await expect(page.locator(".bt-infos a")).toHaveAttribute("href", "mailto:billetterie@example.org");
  // 120 places, 2 billets vendus
  await expect(page.locator("#bt-places")).toHaveText("118 places restantes");
  // Jusqu'à 50 billets par commande (sans maximum propre au tarif)
  await expect(page.getByLabel("Nombre de billets « Adulte »")).toHaveAttribute("data-max", "50");
  const tarifs = page.locator("#bt-tarifs li");
  await expect(tarifs).toHaveCount(3); // l'ancien tarif, désactivé, n'apparaît pas
  await expect(tarifs.nth(0)).toContainText("Adulte");
  await expect(tarifs.nth(0).locator(".bt-prix")).toHaveText("12 €");
  await expect(tarifs.nth(1)).toContainText("9 restants");
  // A small flame before each number of remaining places (decorative, hidden from screen readers)
  await expect(page.locator("#bt-places svg.ic-urgence[aria-hidden=true]")).toHaveCount(1);
  await expect(tarifs.nth(1).locator(".bt-reste svg.ic-urgence")).toHaveCount(1);
  await expect(tarifs.nth(2).locator(".bt-prix")).toHaveText("Prix libre, dès 15 €");
  expect(await audit(page)).toEqual([]);
});

test("billetterie privée : seulement avec son jeton", async ({ ouvrir, page }) => {
  await ouvrir("?e=retraite-des-servants");
  await expect(page.locator("h2")).toHaveText("Événement introuvable");
  await ouvrir("?e=retraite-des-servants&k=jeton-prive-retraite");
  await expect(page).toHaveTitle(/Retraite des servants/);
  await expect(page.locator("#bt-tarifs li")).toContainText("Gratuit");
});

test("brouillon, adresse inconnue ou sans événement : introuvable", async ({ ouvrir, page }) => {
  for (const q of ["?e=brouillon-kermesse", "?e=nimporte-quoi", ""]) {
    await ouvrir(q);
    await expect(page.locator("h2")).toHaveText("Événement introuvable");
  }
  expect(await audit(page)).toEqual([]);
});

test("jauge atteinte : complet, et tarif épuisé marqué complet", async ({ ouvrir, page }) => {
  await ouvrir("?e=veillee-complete");
  await expect(page.locator("#bt-vente")).toHaveText("Complet : il n'y a plus de place.");
  const d = JSON.parse(JSON.stringify(data));
  d.tarifs.find(t => t.id === "t2").quantite_max = 1;
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page.locator("#bt-tarifs li").nth(1).locator(".bt-prix")).toHaveText("Complet");
});

test("billetterie avec des dates : la jauge totale est ignorée", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.billetteries.find(b => b.id === "b5").jauge = 3;
  await ouvrir("?e=rassemblement-de-printemps", { data: d });
  await expect(page.locator("#bt-vente")).toHaveCount(0);
  await expect(page.locator("#bt-places")).toHaveCount(0);
});

test("vente pas encore ouverte, ou événement passé", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.billetteries[0].vente_debut = new Date(Date.now() + 3 * 864e5).toISOString();
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page.locator("#bt-vente")).toContainText("La vente ouvre le");
  d.billetteries[0].vente_debut = null;
  d.billetteries[0].debut = d.billetteries[0].fin = new Date(Date.now() - 864e5).toISOString();
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page.locator("#bt-vente")).toHaveText("La vente est terminée.");
});

test("le nom est échappé, la couleur n'est reprise que si elle est valide", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.billetteries[0].nom = "<img src=x onerror=alert(1)>";
  d.billetteries[0].presentation = "<b>gras</b>";
  d.billetteries[0].couleur = "red;background:url(x)";
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page).toHaveTitle(/<img src=x onerror=alert\(1\)>/);
  await expect(page.locator("#bt-main img[src=x]")).toHaveCount(0);
  await expect(page.locator(".bt-theme b")).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--page").trim())).toBe("#0060aa");
});

test("bannière : tout en haut du contenu, pas dans le bandeau du haut", async ({ ouvrir, page }) => {
  const d = { ...data, billetteries: data.billetteries.map(b => (b.id === "b1" ? { ...b, banniere_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" } : b)) };
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page.locator("#bt-hero img")).toHaveCount(0);
  await expect(page.locator("#bt-main > :first-child")).toHaveClass("bt-banniere avec-theme");
  // Le thème s'écrit sur la photo, en blanc
  await expect(page.locator(".bt-banniere .bt-theme")).toHaveText(/chorale/);
  expect(await page.locator(".bt-banniere .bt-theme").evaluate(h => getComputedStyle(h).color)).toBe("rgb(255, 255, 255)");
  // Sur le formulaire aussi : la bannière, puis le thème en titre
  await quantite(page, "Adulte", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(page.locator("#bt-main > :first-child")).toHaveClass("bt-banniere avec-theme");
  await expect(page.locator(".bt-banniere .bt-theme")).toHaveText(/chorale/);
});

test("sous-thème : sous le thème, plus petit, sur la photo comme sans photo", async ({ ouvrir, page }) => {
  const d = { ...data, billetteries: data.billetteries.map(b => (b.id === "b1" ? { ...b, presentation: "Fragile", sous_theme: "ce qui nous rend humains", banniere_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" } : b)) };
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page.locator(".bt-banniere .bt-theme + .bt-sous-theme + .bt-dates")).toHaveCount(1);
  await expect(page.locator(".bt-sous-theme")).toHaveText("ce qui nous rend humains");
  const taille = sel => page.locator(sel).evaluate(x => parseFloat(getComputedStyle(x).fontSize));
  expect(await taille(".bt-sous-theme")).toBeLessThan(await taille(".bt-theme"));
  expect(await page.locator(".bt-sous-theme").evaluate(x => getComputedStyle(x).color)).toBe("rgb(255, 255, 255)");
  // Sans sous-thème, rien en plus
  await ouvrir("?e=veillee-complete");
  await expect(page.locator(".bt-sous-theme")).toHaveCount(0);
});

test("description d'un tarif : sauts de ligne gardés, le prix reste dans le cadre @mobile", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.tarifs.find(t => t.id === "t1").description = "Offrez à une personne n'ayant pas les moyens de prendre un billet, la chance d'assister à la conférence !\nVotre billet sera attribué par nos soins.";
  await ouvrir("?e=concert-de-noel", { data: d });
  const desc = page.locator(".bt-tarif-desc").first();
  expect(await desc.evaluate(x => getComputedStyle(x).whiteSpace)).toBe("pre-line");
  const ligne = await page.locator(".bt-tarifs li").first().boundingBox(), plus = await page.getByRole("button", { name: "Un billet « Adulte » de plus" }).boundingBox();
  expect(plus.x + plus.width).toBeLessThanOrEqual(ligne.x + ligne.width);
});

test("sans thème, le nom de l'événement sert de titre (une seule fois, même avec une vidéo)", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.billetteries[0].presentation = "";
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page.locator(".bt-tete .bt-theme")).toHaveText("Concert de Noël");
  d.billetteries[0].banniere_video_url = "https://videos.example.org/boucle.webm";
  await ouvrir("?e=concert-de-noel", { data: d });
  await expect(page.locator(".bt-banniere .bt-theme")).toHaveText("Concert de Noël");
  await expect(page.locator(".bt-banniere-nom")).toHaveCount(0);
});

test("dates sous le thème, compactes et en bon français", async ({ ouvrir, page }) => {
  const cas = [
    [{ debut: "2027-05-28T08:00:00Z", fin: "2027-05-30T15:00:00Z" }, "28 mai → 30 mai 2027"],
    [{ debut: "2027-06-01T18:00:00Z", fin: "2027-06-01T20:00:00Z" }, "1er juin 2027"],
    [{ debut: "2026-12-30T18:00:00Z", fin: "2027-01-02T12:00:00Z" }, "30 décembre 2026 → 2 janvier 2027"],
  ];
  for (const [d, attendu] of cas) {
    const data2 = JSON.parse(JSON.stringify(data));
    Object.assign(data2.billetteries[0], d, { banniere_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" });
    await ouvrir("?e=concert-de-noel", { data: data2 });
    await expect(page.locator(".bt-banniere .bt-theme + .bt-dates")).toHaveText(attendu);
  }
  // Sans photo, les dates suivent le thème
  const sans = JSON.parse(JSON.stringify(data));
  Object.assign(sans.billetteries[0], cas[0][0]);
  await ouvrir("?e=concert-de-noel", { data: sans });
  await expect(page.locator(".bt-tete .bt-dates")).toHaveText("28 mai → 30 mai 2027");
});

test("bannière vidéo : à la place de la photo, en boucle sans le son, exactement à la taille de la bannière @mobile", async ({ ouvrir, page }) => {
  // The video is served from an https address, as from the « billet-videos » storage
  const URL_VIDEO = "https://videos.example.org/boucle.webm";
  await page.goto("about:blank");
  const WEBM = await videoWebm(page);
  await page.route(URL_VIDEO, r => r.fulfill({ status: 200, contentType: "video/webm", body: WEBM.buffer }));
  // The test project asks for reduced motion everywhere (playwright.config.js): here, no preference
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const d = { ...data, billetteries: data.billetteries.map(b => (b.id === "b1" ? { ...b, banniere_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", banniere_video_url: URL_VIDEO } : b)) };
  await ouvrir("?e=concert-de-noel", { data: d });
  const banniere = page.locator("#bt-main > :first-child"), video = banniere.locator("video");
  await expect(banniere).toHaveClass("bt-banniere avec-video avec-theme");
  await expect(banniere.locator("img")).toHaveCount(0);
  await expect(video).toHaveAttribute("src", URL_VIDEO);
  expect(await video.evaluate(v => [v.loop, v.muted, v.autoplay, v.playsInline])).toEqual([true, true, true, true]);
  // Strictly the banner's size (3:1), the video cropped to fill it
  const [rb, rv] = [await banniere.boundingBox(), await video.boundingBox()];
  expect([rv.x, rv.y, rv.width, rv.height].map(Math.round)).toEqual([rb.x, rb.y, rb.width, rb.height].map(Math.round));
  expect(Math.abs(rb.width / rb.height - 3)).toBeLessThan(.05);
  expect(await video.evaluate(v => getComputedStyle(v).objectFit)).toBe("cover");
  // The theme stays written over it; it plays, with no control over it
  await expect(banniere.locator(".bt-theme")).toHaveText(/chorale/);
  await expect.poll(() => video.evaluate(v => !v.paused && v.currentTime > 0)).toBe(true);
  await expect(banniere.locator("button")).toHaveCount(0);
  // The event name top left, above the theme without overlapping it
  const nom = banniere.locator(".bt-banniere-nom");
  await expect(nom).toHaveText(/Concert de Noël/i);
  const [bn, bb, bt] = [await nom.boundingBox(), await banniere.boundingBox(), await banniere.locator(".bt-theme").boundingBox()];
  expect(Math.abs(bn.x - bb.x)).toBeLessThan(1);
  expect(Math.abs(bn.y - bb.y)).toBeLessThan(1);
  const finTexte = await nom.evaluate(n => n.getBoundingClientRect().bottom - parseFloat(getComputedStyle(n).paddingBottom));
  // On phone a theme this long already overflows the 3:1 banner (as over a photo): checked on computer only
  if (test.info().project.name !== "téléphone") expect(finTexte).toBeLessThanOrEqual(bt.y);
  await audit(page).then(v => expect(v).toEqual([]));
});

test("bannière vidéo : arrêtée au départ quand l'appareil demande de réduire les animations", async ({ ouvrir, page }) => {
  const URL_VIDEO = "https://videos.example.org/boucle.webm";
  await page.goto("about:blank");
  const WEBM = await videoWebm(page);
  await page.route(URL_VIDEO, r => r.fulfill({ status: 200, contentType: "video/webm", body: WEBM.buffer }));
  await page.emulateMedia({ reducedMotion: "reduce" }); // as everywhere in the tests (playwright.config.js), said here
  const d = { ...data, billetteries: data.billetteries.map(b => (b.id === "b1" ? { ...b, banniere_video_url: URL_VIDEO } : b)) };
  await ouvrir("?e=concert-de-noel", { data: d });
  const video = page.locator(".bt-banniere video");
  await expect(video).toHaveCount(1);
  expect(await video.evaluate(v => v.autoplay)).toBe(false);
  await page.waitForTimeout(300);
  expect(await video.evaluate(v => v.paused)).toBe(true);
});
