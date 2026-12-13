// [module billet] Back-office, étape 1 : liste et fiche d'une billetterie.
const { test, expect, data, aDroite, videoWebm } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
const appels = (page, name) => page.evaluate(n => window.__billetCalls.filter(c => c.name === n), name);

test("sans connexion ou sans droit : pas de liste", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("", { user: null });
  await expect(page.locator("h2")).toHaveText("Connexion nécessaire");
  await expect(page.getByRole("link", { name: "Se connecter" })).toHaveAttribute("href", "../#billet");
  await ouvrirAdmin("", { user: "damien@example.org" });
  await expect(page.locator("h2")).toHaveText("Accès réservé");
  expect(await appels(page, "adminListe")).toEqual([]);
});

test("liste : toutes les billetteries, état et billets vendus @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin();
  await expect(page.locator(".ba-barre h2")).toHaveText("Billetteries (5)");
  const lignes = page.locator("#ba-liste li");
  await expect(lignes).toHaveCount(5);
  // La plus lointaine d'abord
  await expect(lignes.nth(0)).toContainText("Kermesse");
  await expect(lignes.nth(0).locator(".ba-etat")).toHaveText("Brouillon");
  await expect(lignes.filter({ hasText: "Concert de Noël" })).toContainText("2 billets");
  await expect(lignes.filter({ hasText: "Retraite" }).locator(".ba-etat")).toHaveText("Privée");
  expect(await audit(page)).toEqual([]);
});

test("gestionnaire d'une seule billetterie : ne voit qu'elle", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("", { user: "concert@example.org" });
  await expect(page.locator("#ba-liste li")).toHaveCount(1);
  await ouvrirAdmin("#b/b2", { user: "concert@example.org" });
  await expect(page.locator("h2")).toHaveText("Impossible d'ouvrir cette page");
});

test("créer une billetterie : adresse proposée d'après le nom, dates, lieu, brouillon par défaut @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin();
  await page.locator("#ba-nouvelle").click();
  await expect(page.locator("#ba-sous-titre")).toHaveText("Nouvelle billetterie");
  await page.getByLabel("Nom de l'événement").fill("Fête de la Saint-Jean !");
  await expect(page.getByLabel("Adresse web")).toHaveValue("fete-de-la-saint-jean");
  await page.getByRole("button", { name: "Créer la billetterie" }).click();
  await expect(page.locator("#ba-erreur")).toHaveText("Indiquez la date et l'heure de début.");
  await page.getByLabel("Début", { exact: true }).fill("2027-06-24T19:30");
  await page.getByLabel("Fin", { exact: true }).fill("2027-06-24T23:00");
  await page.getByLabel("Code postal").fill("69002");
  await page.getByLabel("Ville").fill("Lyon");
  // La jauge ne se règle plus ici, mais dans « 3. Jauges et limites »
  await expect(page.getByLabel("Jauge")).toHaveCount(0);
  expect(await audit(page)).toEqual([]);
  await page.getByRole("button", { name: "Créer la billetterie" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Billetterie créée : ajoutez maintenant ses tarifs");
  // Étape 2 ensuite : tarifs et options
  await expect(page).toHaveURL(/#b\/b6\/catalogue$/);
  await expect(page.locator("#ba-tarifs")).toContainText("Aucun tarif");
  const [{ arg }] = await appels(page, "adminEnregistrer");
  expect(arg.id).toBeUndefined();
  expect(arg.p).toMatchObject({ nom: "Fête de la Saint-Jean !", slug: "fete-de-la-saint-jean", duree: "journee", etat: "brouillon", lieu_ville: "Lyon", don_suggere_centimes: null });
  expect(new Date(arg.p.debut).getTime()).toBe(new Date("2027-06-24T19:30").getTime());
  // Brouillon : rien à diffuser (ni lien ni QR code)
  await page.getByRole("link", { name: "1. La billetterie" }).click();
  await expect(page.getByLabel("Nom de l'événement")).toHaveValue("Fête de la Saint-Jean !");
  await page.getByRole("link", { name: "Diffuser" }).click();
  await expect(page.locator("#ba-non-diffusee")).toContainText("Cette billetterie est un brouillon");
  await expect(page.locator("#ba-lien")).toHaveCount(0);
  await expect(page.locator("#ba-qr")).toHaveCount(0);
});

test("modifier : publier, lien privé à copier, don populaire en euros", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  await expect(page.getByLabel("Nom de l'événement")).toHaveValue("Concert de Noël");
  await expect(page.getByLabel("Adresse web")).toHaveValue("concert-de-noel");
  // Le nom modifié ne change plus l'adresse d'une billetterie existante
  await page.getByLabel("Nom de l'événement").fill("Grand concert de Noël");
  await expect(page.getByLabel("Adresse web")).toHaveValue("concert-de-noel");
  await expect(page.getByLabel("Don populaire")).toHaveValue("5");
  await page.getByLabel("Don populaire").fill("8");
  await page.getByLabel("État").selectOption("prive");
  await page.getByLabel(/^Sous-thème/).fill("ce qui nous rend humains");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  // Plus de lien dans la fiche : il est sur la page Diffuser
  await expect(page.locator("#ba-lien")).toHaveCount(0);
  const [{ arg }] = await appels(page, "adminEnregistrer");
  expect(arg.p).toMatchObject({ nom: "Grand concert de Noël", don_suggere_centimes: 800, etat: "prive", sous_theme: "ce qui nous rend humains" });
  // Sans don proposé, pas de montant
  await page.getByLabel("Proposer un don en plus à la paroisse").uncheck();
  await expect(page.getByLabel("Don populaire")).toBeHidden();
  // Diffuser : le lien privé, avec sa clé
  await page.getByLabel("Proposer un don en plus à la paroisse").check();
  await page.getByRole("link", { name: "Diffuser" }).click();
  await expect(page.locator("#ba-lien")).toHaveValue(/billet\/\?e=concert-de-noel&k=a1b2c3$/);
  await expect(page.getByText("Lien privé")).toBeVisible();
});

test("erreurs : adresse déjà prise, fin avant le début", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b4");
  await page.getByLabel("Adresse web").fill("concert-de-noel");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-erreur")).toHaveText("Cette adresse est déjà prise par une autre billetterie.");
  await page.getByLabel("Adresse web").fill("veillee");
  await page.getByLabel("Fin", { exact: true }).fill("2020-01-01T10:00");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-erreur")).toHaveText("La fin doit être après le début.");
});

test("sans date : les champs de date disparaissent et partent vides", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b4");
  await page.getByLabel("Sans date").check();
  await expect(page.getByLabel("Début", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  const [{ arg }] = await appels(page, "adminEnregistrer");
  expect(arg.p).toMatchObject({ duree: "sans", debut: null, fin: null });
});

test("supprimer : seulement sans commande", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  await expect(page.locator("#ba-supprimer")).toBeDisabled();
  // Bouton principal le plus à droite : Supprimer (icône poubelle seule), Annuler, puis Enregistrer
  expect(await page.locator(".ba-barre-haut .btn").evaluateAll(l => l.map(b => b.getAttribute("aria-label") || b.textContent).slice(-3))).toEqual(["Supprimer la billetterie", "Annuler", "Enregistrer"]);
  await expect(page.locator("#ba-supprimer svg.ic")).toHaveCount(1);
  await expect(page.locator("#ba-supprimer")).toHaveText("");
  await ouvrirAdmin("#b/b3");
  page.once("dialog", d => d.accept());
  await page.locator("#ba-supprimer").click();
  await expect(page.locator("#ba-toast")).toHaveText("Billetterie supprimée");
  await expect(page.locator(".ba-barre h2")).toHaveText("Billetteries (4)");
});

test("ce que la fiche enregistre est lu par la page publique", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b3");
  await page.getByLabel("État").selectOption("public");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  await page.getByRole("link", { name: "Diffuser" }).click();
  await expect(page.locator("#ba-voir")).toHaveAttribute("href", /\?e=brouillon-kermesse$/);
  const e = await page.evaluate(() => window.__billetApi.evenement("brouillon-kermesse"));
  expect(e.nom).toBe("Kermesse (brouillon)");
});

// Photo PNG de 600 × 400 px, dessinée dans la page (moitié gauche rouge, moitié droite bleue)
async function photo(page) {
  const b64 = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 600; c.height = 400; const g = c.getContext("2d");
    g.fillStyle = "#d00"; g.fillRect(0, 0, 300, 400); g.fillStyle = "#00d"; g.fillRect(300, 0, 300, 400); return c.toDataURL("image/png").split(",")[1]; });
  return { name: "photo.png", mimeType: "image/png", buffer: Buffer.from(b64, "base64") };
}
// Taille et couleur (centre) d'une image data: de la page
const mesure = (page, src) => page.evaluate(src => new Promise(ok => { const i = new Image(); i.onload = () => {
  const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0);
  const [r, , b] = g.getImageData(i.width / 2, i.height / 2, 1, 1).data; ok({ w: i.width, h: i.height, rouge: r > b }); }; i.src = src; }), src);

test("photos : recadrer la bannière, aperçu, retirer, enregistrée @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  const PNG = await photo(page);
  await expect(page.locator("#f-banniere_url-apercu")).toBeHidden();
  await page.locator("#f-banniere_url-fichier").setInputFiles(PNG);
  // Fenêtre de recadrage au format de la bannière (3 : 1) ; la photo se déplace au clavier
  const fenetre = page.getByRole("dialog", { name: "Recadrer la bannière" });
  await expect(fenetre).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.getByLabel("Zoom").fill("2");
  const cadre = fenetre.getByRole("img", { name: "Partie gardée de la photo" });
  await cadre.focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press("Shift+ArrowLeft");
  await fenetre.getByRole("button", { name: "Recadrer" }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(page.locator("#ba-toast")).toHaveText("Photo prête : enregistrez pour la publier");
  await expect(page.locator("#f-banniere_url-apercu")).toBeVisible();
  const [{ arg }] = await appels(page, "adminImage");
  expect(arg).toMatchObject({ id: "b1", nom: "banniere", type: "image/jpeg" });
  // Vignette : recadrage annulé (rien n'est envoyé), puis choisie et retirée
  await page.locator("#f-vignette_url-fichier").setInputFiles(PNG);
  await page.getByRole("dialog", { name: "Recadrer la vignette" }).getByRole("button", { name: "Annuler" }).click();
  await expect(page.locator("#f-vignette_url-apercu")).toBeHidden();
  expect(await appels(page, "adminImage")).toHaveLength(1);
  await page.locator("#f-vignette_url-fichier").setInputFiles(PNG);
  await page.getByRole("dialog", { name: "Recadrer la vignette" }).getByRole("button", { name: "Recadrer" }).click();
  await expect(page.locator("#f-vignette_url-apercu")).toBeVisible();
  await page.locator(".ba-image[data-image=vignette_url]").getByRole("button", { name: "Retirer" }).click();
  await expect(page.locator("#f-vignette_url-apercu")).toBeHidden();
  expect(await audit(page)).toEqual([]);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  const b1 = await page.evaluate(() => window.__billetS.billetteries.find(b => b.id === "b1"));
  expect(b1.vignette_url).toBeNull();
  // Bannière au format 3 : 1, et la photo poussée vers la gauche montre sa moitié droite (bleue)
  const m = await mesure(page, b1.banniere_url);
  expect(Math.abs(m.w / m.h - 3)).toBeLessThan(.05);
  expect(m.rouge).toBe(false);
});

test("photos : à la création, la bannière est déposée une fois la billetterie créée", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#nouvelle");
  const PNG = await photo(page);
  await page.getByLabel("Nom de l'événement").fill("Fête paroissiale");
  await page.getByLabel("Début", { exact: true }).fill("2027-06-24T19:30");
  await page.locator("#f-banniere_url-fichier").setInputFiles(PNG);
  await page.getByRole("button", { name: "Recadrer" }).click();
  await expect(page.locator("#f-banniere_url-apercu")).toBeVisible();
  expect(await appels(page, "adminImage")).toHaveLength(0);
  await page.getByRole("button", { name: "Créer la billetterie" }).click();
  await expect(page).toHaveURL(/#b\/b6\/catalogue$/);
  const [{ arg }] = await appels(page, "adminImage");
  expect(arg.id).toBe("b6");
  const b6 = await page.evaluate(() => window.__billetS.billetteries.find(b => b.id === "b6"));
  expect(b6.banniere_url).toMatch(/^data:image\/jpeg/);
});

test("barre du haut : Enregistrer et Annuler actifs seulement avec des modifications, dans chaque onglet", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  const enr = page.locator("#ba-enregistrer"), ann = page.locator("#ba-annuler");
  await expect(enr).toBeDisabled();
  await expect(ann).toBeDisabled();
  // Une saisie les active ; revenir à la main à la valeur d'origine les désactive
  await page.getByLabel("Nom de l'événement").fill("Concert");
  await expect(enr).toBeEnabled();
  await page.getByLabel("Nom de l'événement").fill("Concert de Noël");
  await expect(enr).toBeDisabled();
  // Annuler : retour à ce qui est enregistré
  await page.getByLabel("Nom de l'événement").fill("Concert");
  await ann.click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications annulées");
  await expect(page.getByLabel("Nom de l'événement")).toHaveValue("Concert de Noël");
  await expect(enr).toBeDisabled();
  // Quitter l'onglet avec des modifications : confirmation ; refusée, on reste
  await page.getByLabel("Nom de l'événement").fill("Concert");
  page.once("dialog", d => d.dismiss());
  await page.getByRole("link", { name: "3. Jauges et limites" }).click();
  await expect(page.getByLabel("Nom de l'événement")).toHaveValue("Concert");
  await expect(page).toHaveURL(/#b\/b1$/);
  page.once("dialog", d => d.accept());
  await page.getByRole("link", { name: "3. Jauges et limites" }).click();
  // Même barre dans l'onglet des limites
  await expect(page.locator(".ba-limites")).toBeVisible();
  await expect(enr).toBeDisabled();
  await page.locator(".ba-l-champ").first().fill("150");
  await expect(enr).toBeEnabled();
  await enr.click();
  await expect(page.locator("#ba-toast")).toHaveText("Limites enregistrées");
  await expect(enr).toBeDisabled();
});

test("liste : bouton « Tableau de bord » à gauche de « Nouvelle billetterie », si l'annuaire le permet @mobile", async ({ ouvrirAdmin, page }) => {
  await page.addInitScript(() => { window.tableauDeBordBillet = () => true; }); // annuaire autour du cadre : droit « billetteries »
  await ouvrirAdmin();
  await expect(page.locator(".ba-actions a")).toHaveText(["Tableau de bord", "Nouvelle billetterie"]);
  await expect(page.locator("#ba-tdb")).toHaveAttribute("href", "../#billetteries");
  await expect(page.locator("#ba-tdb")).toHaveAttribute("target", "_top");
  await aDroite(page.locator("#ba-nouvelle"));
});

test("liste : pas de « Tableau de bord » sans le droit « billetteries »", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin();
  await expect(page.locator("#ba-nouvelle")).toBeVisible();
  await expect(page.locator("#ba-tdb")).toHaveCount(0);
});

test("menu d'une billetterie : Réglages (étapes 1, 2, 3), Participants, Check-in dans le même onglet, Diffuser", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/catalogue");
  const menu = page.locator(".ba-menu a");
  await expect(menu).toHaveText(["Réglages", "Participants", "Check-in", "Diffuser"]);
  // The bar (back, Cancel, Save) runs across the whole width, above the menu and the settings tabs
  const barre = await page.locator(".ba-barre-haut").boundingBox(), onglets = await page.locator(".ba-onglets").boundingBox(), m = await page.locator(".ba-menu").boundingBox();
  expect(Math.abs(barre.x + 16 - m.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(barre.x + barre.width - 16 - (onglets.x + onglets.width))).toBeLessThanOrEqual(1);
  expect(barre.y + barre.height).toBeLessThanOrEqual(Math.min(onglets.y, m.y));
  // Settings tabs stay right under the bar while scrolling
  await page.mouse.wheel(0, 1500);
  await expect.poll(async () => Math.round((await page.locator(".ba-onglets").boundingBox()).y)).toBe(Math.round((await page.locator(".ba-barre-haut").boundingBox()).height));
  await expect(page.locator(".ba-menu a[aria-current]")).toHaveText("Réglages");
  await expect(page.locator(".ba-onglets a")).toHaveText(["1. La billetterie", "2. Dates, tarifs et options", "3. Jauges et limites"]);
  await expect(page.locator('.ba-onglets a[aria-current="page"]')).toHaveText("2. Dates, tarifs et options");
  await expect(page.locator("#ba-checkin")).toHaveAttribute("target", "_top");
  await menu.nth(1).click();
  await expect(page.locator(".ba-menu a[aria-current]")).toHaveText("Participants");
  await expect(page.locator(".ba-onglets")).toHaveCount(0);
  await menu.nth(0).click();
  await expect(page.locator('.ba-onglets a[aria-current="page"]')).toHaveText("1. La billetterie");
});

test("diffuser : lien à copier, voir la page, QR code de la page, téléchargé en PNG @mobile", async ({ ouvrirAdmin, page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ouvrirAdmin("#b/b1/diffuser");
  await expect(page.locator('.ba-menu a[aria-current="page"]')).toHaveText("Diffuser");
  await expect(page).toHaveTitle("Diffuser – Concert de Noël");
  // Read only: no Cancel / Save, no settings tabs, no more « Voir la page » in the bar
  await expect(page.locator("#ba-enregistrer")).toHaveCount(0);
  await expect(page.locator(".ba-onglets")).toHaveCount(0);
  await expect(page.locator(".ba-barre-haut #ba-voir")).toHaveCount(0);
  await expect(page.getByLabel("Lien public")).toHaveValue(/billet\/\?e=concert-de-noel$/);
  await page.getByRole("button", { name: "Copier" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Lien copié");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/billet\/\?e=concert-de-noel$/);
  await expect(page.getByRole("link", { name: "Voir la page" })).toHaveAttribute("href", /billet\/\?e=concert-de-noel$/);
  await expect(page.getByRole("link", { name: "Voir la page" })).toHaveAttribute("target", "_blank");
  // QR code: decoded back to the event's address (jsQR, as in the Entrées app)
  await expect(page.getByRole("img", { name: "QR code de la page de l'événement" })).toBeVisible();
  await page.addScriptTag({ url: "jsqr.js" });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Télécharger le QR code" }).click()]);
  expect(dl.suggestedFilename()).toBe("qr-code-concert-de-noel.png");
  const lu = await page.evaluate(async url => {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height);
    return { w: c.width, texte: window.jsQR(px.data, c.width, c.height)?.data };
  }, "data:image/png;base64," + require("fs").readFileSync(await dl.path()).toString("base64"));
  expect(lu.w).toBeGreaterThanOrEqual(1200);
  expect(lu.texte).toMatch(/billet\/\?e=concert-de-noel$/);
  expect(await audit(page)).toEqual([]);
  // Archived: nothing to share
  await ouvrirAdmin("#b/b1");
  await page.getByLabel("État").selectOption("archive");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  await page.getByRole("link", { name: "Diffuser" }).click();
  await expect(page.locator("#ba-non-diffusee")).toContainText("Cette billetterie est archivée");
});

test("bannière vidéo : choisir Vidéo, déposer, aperçu au format de la bannière, enregistrée ; revenir à Image la retire @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  const WEBM = await videoWebm(page);
  await expect(page.getByLabel("Image", { exact: true })).toBeChecked();
  await expect(page.locator("#ba-video")).toBeHidden();
  await page.getByLabel("Vidéo", { exact: true }).check();
  await expect(page.locator("#ba-video")).toBeVisible();
  await expect(page.locator('[data-image="banniere_url"]')).toBeHidden();
  expect(await audit(page)).toEqual([]);
  // No video yet: Save refuses
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-erreur")).toHaveText("Choisissez une vidéo, ou revenez à une image pour la bannière.");
  // Over 50 MB, or not a video: refused before sending
  const grosse = test.info().outputPath("grosse.mp4");
  require("fs").writeFileSync(grosse, Buffer.alloc(50 * 1024 * 1024 + 1));
  await page.locator("#f-banniere_video_url-fichier").setInputFiles(grosse);
  await expect(page.locator("#ba-erreur")).toHaveText("La vidéo fait 51 Mo : 50 Mo au plus. Raccourcissez-la ou compressez-la.");
  await page.locator("#f-banniere_video_url-fichier").setInputFiles({ name: "film.mov", mimeType: "video/quicktime", buffer: Buffer.from("x") });
  await expect(page.locator("#ba-erreur")).toHaveText("La vidéo doit être au format MP4 ou WebM.");
  expect(await appels(page, "adminVideo")).toHaveLength(0);
  // Sent right away, previewed at the banner's size (3:1)
  await page.locator("#f-banniere_video_url-fichier").setInputFiles(WEBM);
  await expect(page.locator("#ba-toast")).toHaveText("Vidéo prête : enregistrez pour la publier");
  const [{ arg }] = await appels(page, "adminVideo");
  expect(arg).toMatchObject({ id: "b1", type: "video/webm" });
  const apercu = page.locator("#f-banniere_video_url-apercu");
  await expect(apercu).toBeVisible();
  const r = await apercu.boundingBox();
  expect(Math.abs(r.width / r.height - 3)).toBeLessThan(.05);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  const lire = () => page.evaluate(() => window.__billetS.billetteries.find(b => b.id === "b1"));
  expect((await lire()).banniere_video_url).toMatch(/^blob:/);
  // Back on the form: « Vidéo » chosen; switching to « Image » and saving removes the video
  await expect(page.getByLabel("Vidéo", { exact: true })).toBeChecked();
  await page.getByLabel("Image", { exact: true }).check();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  expect((await lire()).banniere_video_url).toBeNull();
});

test("bannière vidéo : à la création, la vidéo est déposée une fois la billetterie créée", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#nouvelle");
  const WEBM = await videoWebm(page);
  await page.getByLabel("Nom de l'événement").fill("Fête paroissiale");
  await page.getByLabel("Début", { exact: true }).fill("2027-06-24T19:30");
  await page.getByLabel("Vidéo", { exact: true }).check();
  await page.locator("#f-banniere_video_url-fichier").setInputFiles(WEBM);
  await expect(page.locator("#f-banniere_video_url-apercu")).toBeVisible();
  expect(await appels(page, "adminVideo")).toHaveLength(0);
  await page.getByRole("button", { name: "Créer la billetterie" }).click();
  await expect(page).toHaveURL(/#b\/b6\/catalogue$/);
  const [{ arg }] = await appels(page, "adminVideo");
  expect(arg.id).toBe("b6");
  const b6 = await page.evaluate(() => window.__billetS.billetteries.find(b => b.id === "b6"));
  expect(b6.banniere_video_url).toMatch(/^blob:/);
});

test("bannière vidéo : le fichier d'une vidéo retirée ou remplacée est supprimé du stockage, l'enregistrée seulement une fois enregistré", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  const WEBM = await videoWebm(page);
  const supprimees = async () => (await appels(page, "adminFichierSupprimer")).map(c => c.arg.adresse);
  const envoyees = async () => (await appels(page, "adminVideo")).length;
  const adresse = () => page.locator("input[name=banniere_video_url]").inputValue();
  await page.getByLabel("Vidéo", { exact: true }).check();
  // Sent, then replaced before saving: the first file goes right away
  await page.locator("#f-banniere_video_url-fichier").setInputFiles(WEBM);
  await expect.poll(envoyees).toBe(1);
  const a = await adresse();
  await page.locator("#f-banniere_video_url-fichier").setInputFiles(WEBM);
  await expect.poll(envoyees).toBe(2);
  const b = await adresse();
  expect(await supprimees()).toEqual([a]);
  // Sent then removed before saving: deleted right away
  await page.locator("#ba-video").getByRole("button", { name: "Retirer" }).click();
  expect(await supprimees()).toEqual([a, b]);
  // Sent then Cancel: deleted
  await page.locator("#f-banniere_video_url-fichier").setInputFiles(WEBM);
  await expect.poll(envoyees).toBe(3);
  const c = await adresse();
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications annulées");
  expect(await supprimees()).toEqual([a, b, c]);
  // Sent and saved: kept
  await page.getByLabel("Vidéo", { exact: true }).check();
  await page.locator("#f-banniere_video_url-fichier").setInputFiles(WEBM);
  await expect.poll(envoyees).toBe(4);
  const d = await adresse();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  expect(await supprimees()).toEqual([a, b, c]);
  // The saved video removed: still there after Cancel, deleted once the removal is saved
  await page.locator("#ba-video").getByRole("button", { name: "Retirer" }).click();
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications annulées");
  expect(await supprimees()).toEqual([a, b, c]);
  await expect(page.locator("#f-banniere_video_url-apercu")).toHaveAttribute("src", d);
  await page.locator("#ba-video").getByRole("button", { name: "Retirer" }).click();
  await page.getByLabel("Image", { exact: true }).check();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  expect(await supprimees()).toEqual([a, b, c, d]);
  expect((await page.evaluate(() => window.__billetS.billetteries.find(x => x.id === "b1"))).banniere_video_url).toBeNull();
});

test("photos : le fichier d'une photo retirée ou remplacée est supprimé du stockage, l'enregistrée seulement une fois enregistré", async ({ ouvrirAdmin, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.billetteries.find(x => x.id === "b1").vignette_url = "https://exemple.supabase.co/storage/v1/object/public/billet-images/b1/vignette-1.jpg";
  await ouvrirAdmin("#b/b1", { data: d });
  const PNG = await photo(page);
  const supprimees = async () => (await appels(page, "adminFichierSupprimer")).map(c => c.arg.adresse);
  const deposer = async () => {
    await page.locator("#f-banniere_url-fichier").setInputFiles(PNG);
    await page.getByRole("dialog", { name: "Recadrer la bannière" }).getByRole("button", { name: "Recadrer" }).click();
    await expect(page.locator("#ba-toast")).toHaveText("Photo prête : enregistrez pour la publier");
    return page.locator("input[name=banniere_url]").inputValue();
  };
  // Sent then removed before saving: deleted right away
  const a = await deposer();
  await page.locator('.ba-image[data-image="banniere_url"]').getByRole("button", { name: "Retirer" }).click();
  expect(await supprimees()).toEqual([a]);
  // The saved thumbnail removed: kept until saved, then deleted
  await page.locator('.ba-image[data-image="vignette_url"]').getByRole("button", { name: "Retirer" }).click();
  expect(await supprimees()).toEqual([a]);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  expect(await supprimees()).toEqual([a, "https://exemple.supabase.co/storage/v1/object/public/billet-images/b1/vignette-1.jpg"]);
});

test("codes promo : copier le code sans l'ouvrir ; champs des dialogues à la largeur de leur contenu @mobile", async ({ ouvrirAdmin, page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ouvrirAdmin("#b/b1/catalogue");
  const code = page.locator("#ba-codes .ba-element").first();
  const nom = (await code.locator("[data-modifier]").textContent()).trim();
  // Right next to the code
  const [bl, bc] = [await code.locator("[data-modifier]").boundingBox(), await code.getByRole("button", { name: "Copier le code « " + nom + " »" }).boundingBox()];
  expect(bc.x - (bl.x + bl.width)).toBeLessThan(12);
  expect(Math.abs((bc.y + bc.height / 2) - (bl.y + bl.height / 2))).toBeLessThan(3);
  await code.getByRole("button", { name: "Copier le code « " + nom + " »" }).click();
  await expect(page.locator("#ba-toast")).toHaveText("Code " + nom + " copié");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(nom);
  await expect(page.locator("#ba-dialog")).not.toBeVisible();
  // Dialog: the code field is short, the number field shorter still, the dates fit their content
  await page.getByRole("button", { name: "Ajouter un code" }).click();
  const largeur = sel => page.locator(sel).evaluate(e => e.getBoundingClientRect().width);
  const dialogue = await largeur("#ba-d-form");
  expect(await largeur("#f-code")).toBeLessThanOrEqual(11 * 16 + 1);
  expect(await largeur("#f-valeur")).toBeLessThanOrEqual(9 * 16 + 1);
  expect(await largeur("#f-cdebut")).toBeLessThanOrEqual(15 * 16 + 1);
  expect(await largeur("#f-code")).toBeLessThan(dialogue / 2);
  await expect(page.locator("#f-cdebut")).toBeVisible();
  expect(await audit(page)).toEqual([]);
});

test("titres de section : partout le titre bleu au-dessus de sa carte blanche, à 10 px, comme sur la page d'achat @mobile", async ({ ouvrirAdmin, page }) => {
  for (const h of ["#b/b1", "#b/b1/diffuser"]) {
    await ouvrirAdmin(h);
    // Seul le # change d'une page à l'autre (pas de rechargement) : attendre que la page demandée soit dessinée
    const sections = page.locator(".ba-form > fieldset:not(.ba-choix):not(.ba-cases):not(.ba-icones)");
    await expect.poll(() => sections.evaluateAll(l => l.filter(f => f.offsetParent).length)).toBeGreaterThan(1);
    const ecarts = await sections.evaluateAll(l => l.filter(f => f.offsetParent).map(f => {
      const t = f.querySelector(":scope > legend"), cs = getComputedStyle(t);
      return [Math.round(f.getBoundingClientRect().top - t.getBoundingClientRect().bottom), Math.round(t.getBoundingClientRect().left - f.getBoundingClientRect().left), cs.letterSpacing, cs.fontSize];
    }));
    expect(ecarts.length).toBeGreaterThan(1);
    for (const e of ecarts) expect(e).toEqual([10, 0, "1.3px", "13px"]);
  }
});
