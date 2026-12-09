// [module billet] Application Entrées, lot 4 : mode déconnecté. La liste des billets est dans le téléphone (empreintes
// des QR et des codes, pas les codes eux-mêmes) ; sans réseau, le téléphone décide et garde ses passages, envoyés au retour
// du réseau. Coupure simulée par S.horsReseau (le faux serveur répond alors comme fetch sans réseau).
const { test, expect } = require("./helpers");
const { donnees, ouvrirScanner, lire, JETON } = require("./entrees-data");

const couper = (page, oui = true) => page.evaluate(o => { window.__billetS.horsReseau = o; }, oui);
const appels = (page, n) => page.evaluate(x => window.__billetCalls.filter(c => c.name === x).length, n);
const reseauRevenu = page => page.evaluate(() => window.dispatchEvent(new Event("online")));

async function pretAvecListe(ouvrirEntrees, page, d = donnees()) {
  await page.addInitScript(j => localStorage.setItem("entrees:benevole", JSON.stringify({ jeton: j, benevole: { id: "v1", prenom: "Marie" }, billetterie: { id: "b5", nom: "Rassemblement de printemps" } })), JETON);
  await ouvrirEntrees("#pret", { data: d });
  await expect(page.locator("#en-liste-etat")).toContainText("Liste des billets téléchargée");
}

test("sans réseau : le téléphone décide avec sa liste, puis envoie tout au retour du réseau @mobile", async ({ ouvrirEntrees, page }) => {
  await pretAvecListe(ouvrirEntrees, page);
  await expect(page.locator("#en-liste-etat")).toContainText("6 billets");
  await expect(page.locator("#en-liste-etat")).toContainText("Prêt déconnecté");
  // The list holds fingerprints, never the QR or short codes themselves
  const liste = await page.evaluate(() => localStorage.getItem("entrees:liste:b5"));
  expect(liste).not.toContain("qr-pa");
  expect(liste).not.toContain("K7PM3QXT");
  await page.getByRole("link", { name: "Ouvrir le scanner" }).click();
  await expect(page.locator("#en-camera-msg")).not.toHaveText("Ouverture de la caméra…");
  await couper(page);
  await lire(page, "qr-pa");
  const res = page.locator("#en-res");
  await expect(res).toHaveClass(/ok/);
  await expect(res).toContainText("Claire Martin");
  await expect(res.locator(".en-or")).toContainText("Carré Or");
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  await expect(page.locator("#en-bandeau")).toHaveText("Déconnecté · 1 entrée à envoyer");
  await expect(page.locator("#en-compteur")).toHaveText("Vous : 1 entrée");
  // Same ticket again: orange, from the phone's own list
  await lire(page, "qr-pa");
  await expect(res).toHaveClass(/warn/);
  await expect(res).toContainText("validé par Marie");
  await page.getByRole("button", { name: "Refuser et scanner le suivant" }).click();
  await lire(page, "qr-pc");
  await expect(res.locator("#en-res-titre")).toHaveText("Pas pour aujourd'hui");
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  await lire(page, "inconnu");
  await expect(res.locator("#en-res-titre")).toHaveText("Billet inconnu");
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  // Search works offline too
  await page.getByRole("link", { name: "Rechercher un nom" }).click();
  await page.getByLabel("Nom, n° de commande ou code du billet").fill("sophie dur");
  await page.locator("#en-resultats .en-choix").filter({ has: page.locator("b", { hasText: /^Sophie Durand$/ }) }).click();
  await page.getByRole("button", { name: "Faire entrer Sophie Durand" }).click();
  await expect(res).toHaveClass(/ok/);
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  await expect(page.locator("#en-bandeau")).toHaveText("Déconnecté · 5 entrées à envoyer");
  expect(await page.evaluate(() => window.__billetS.passages.length)).toBe(0);
  // My entries: those waiting in the phone
  await page.getByRole("link", { name: "Mes entrées" }).click();
  await expect(page.locator(".en-kpi")).toHaveText("2");
  await expect(page.locator(".en-fil")).toContainText("à envoyer");
  // Network back: everything leaves, the server notes the entries
  await couper(page, false);
  await reseauRevenu(page);
  await expect(page.locator("#en-bandeau")).toBeHidden();
  const S = await page.evaluate(() => window.__billetS);
  expect(S.passages.map(x => [x.resultat, x.hors_ligne])).toEqual([["vert", true], ["orange", true], ["rouge", true], ["rouge", true], ["vert", true]]);
  expect(S.participants.find(p => p.id === "pa").controle_par).toBe("Marie");
  expect(S.participants.find(p => p.id === "ps").controle_le).toBeTruthy();
  expect(S.passages.find(x => x.participant_id === "ps").mode).toBe("recherche");
  // Sent twice (lost answer): received once
  await page.evaluate(() => window.__billetApi.entreesEnvoyer("c".repeat(48), { passages: [{ id: window.__billetS.passages[0].id, participant: "pa", resultat: "vert" }] }));
  expect(await page.evaluate(() => window.__billetS.passages.length)).toBe(5);
});

test("deux portes hors ligne : le même billet entré deux fois est marqué doublon à l'envoi", async ({ ouvrirEntrees, page }) => {
  await ouvrirScanner(ouvrirEntrees, page);
  await page.goto(page.url().replace(/#.*/, "#pret"));
  await expect(page.locator("#en-liste-etat")).toContainText("Liste des billets téléchargée");
  await couper(page);
  await page.evaluate(() => { location.hash = "scanner"; });
  await expect(page.locator("#en-camera-msg")).not.toHaveText("Ouverture de la caméra…");
  await lire(page, "qr-pa");
  await expect(page.locator("#en-res")).toHaveClass(/ok/);
  // Meanwhile, another door let Claire in
  await page.evaluate(() => Object.assign(window.__billetS.participants.find(p => p.id === "pa"), { controle_le: new Date().toISOString(), controle_par: "Marc" }));
  await couper(page, false);
  await reseauRevenu(page);
  await expect.poll(() => page.evaluate(() => window.__billetS.passages.map(x => x.doublon))).toEqual([true]);
  expect(await page.evaluate(() => window.__billetS.participants.find(p => p.id === "pa").controle_par)).toBe("Marc");
});

test("mode déconnecté forcé : aucun appel au serveur pendant les scans, envoi en repassant en ligne", async ({ ouvrirEntrees, page }) => {
  await pretAvecListe(ouvrirEntrees, page);
  await page.getByRole("button", { name: "Passer en mode déconnecté" }).click();
  await expect(page.locator("#en-bandeau")).toHaveText("Mode déconnecté");
  await expect(page.locator("#en-liste-etat")).toContainText("pas de mise à jour en mode déconnecté");
  await page.getByRole("link", { name: "Ouvrir le scanner" }).click();
  await expect(page.locator("#en-camera-msg")).not.toHaveText("Ouverture de la caméra…");
  await lire(page, "qr-pa");
  await expect(page.locator("#en-res")).toHaveClass(/ok/);
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  // Wrong entry: cancelled before it was sent, nothing will leave
  await lire(page, "qr-ps");
  await page.getByRole("button", { name: "Annuler cette entrée" }).click();
  await expect(page.locator("#en-bandeau")).toHaveText("Mode déconnecté · 1 entrée à envoyer");
  expect(await appels(page, "entreesPasser")).toBe(0);
  await page.getByRole("link", { name: "Retour" }).click();
  await page.getByRole("button", { name: "Repasser en ligne" }).click();
  await expect(page.locator("#en-bandeau")).toBeHidden();
  expect(await page.evaluate(() => window.__billetS.passages.map(x => x.participant_id))).toEqual(["pa"]);
  expect(await page.evaluate(() => window.__billetS.participants.find(p => p.id === "ps").controle_le || null)).toBeNull();
});

test("réseau coupé avant d'avoir la liste : message clair ; quitter l'équipe efface la liste", async ({ ouvrirEntrees, page }) => {
  await ouvrirScanner(ouvrirEntrees, page);
  await page.evaluate(() => localStorage.removeItem("entrees:liste:b5"));
  await couper(page);
  await lire(page, "qr-pa");
  await expect(page.locator("#bt-toast")).toContainText("la liste des billets n'est pas encore dans ce téléphone");
  await couper(page, false);
  await page.evaluate(() => { location.hash = "pret"; });
  await expect(page.locator("#en-liste-etat")).toContainText("Liste des billets téléchargée");
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Quitter l'équipe" }).click();
  await expect(page.getByRole("heading", { name: "Espace organisateur" })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("entrees:")))).toEqual([]);
});
