// [module billet] Application Entrées, lot 3 : le bénévole scanne (vert, orange, rouge), cherche un nom, voit et annule
// ses entrées. Pas de caméra dans les tests : un QR lu est simulé par window.__entreesLu(texte), comme la caméra le fait.
const { test, expect, data, aDroite } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
const h = n => new Date(Date.now() + n * 36e5).toISOString();
const JETON = "c".repeat(48);
// Rassemblement de printemps (b5) : « Vendredi » hier, « Samedi + Dimanche » aujourd'hui et demain ; Marie dans l'équipe
function donnees() {
  const d = JSON.parse(JSON.stringify(data));
  Object.assign(d.billetteries.find(b => b.id === "b5"), { debut: h(-24), fin: h(24) });
  Object.assign(d.dates.find(x => x.id === "d1"), { debut: h(-26), fin: h(-24) });
  Object.assign(d.dates.find(x => x.id === "d2"), { debut: h(-1), fin: h(24) });
  d.options.find(o => o.id === "o3").icone = "crown";
  d.controles = [{ billetterie_id: "b5", code: "482913", ouvert_le: h(-30) }];
  d.benevoles = [{ id: "v1", billetterie_id: "b5", prenom: "Marie", jeton: JETON, rejoint_le: h(-2), vu_le: h(-1), retire_le: null }];
  d.commandes.push({ id: "c10", numero: 1042, billetterie_id: "b5", etat: "validee", payeur_prenom: "Sophie", payeur_nom: "Durand", payeur_email: "sophie@example.org" },
    { id: "c11", numero: 1043, billetterie_id: "b5", etat: "en_attente", payeur_prenom: "Léa", payeur_nom: "Durand", payeur_email: "lea@example.org", expire_le: h(1) });
  const p = (id, commande, tarif, prenom, nom, x = {}) => ({ id, commande_id: commande, tarif_id: tarif, prenom, nom, etat: "valide", code_qr: "qr-" + id, code_court: x.court || null, ...x });
  d.participants.push(
    p("pa", "c10", "t11", "Claire", "Martin", { court: "K7PM3QXT" }),
    p("pb", "c10", "t12", "Paul", "Durand", { controle_le: h(-20), controle_par: "Marc" }),
    p("pc", "c10", "t17", "Thomas", "Petit"),
    p("pd", "c10", "t11", "Anne", "Leroy", { etat: "annule" }),
    p("ps", "c10", "t11", "Sophie", "Durand"),
    p("pe", "c11", "t12", "Léa", "Durand", { etat: "en_attente" }));
  d.participants.find(x => x.id === "p3").code_qr = "qr-veillee";
  d.options_choisies.push({ participant_id: "pa", option_id: "o3", montant_centimes: 2000 });
  return d;
}
async function ouvrirScanner(ouvrirEntrees, page, d = donnees()) {
  await page.addInitScript(j => localStorage.setItem("entrees:benevole", JSON.stringify({ jeton: j, benevole: { id: "v1", prenom: "Marie" }, billetterie: { id: "b5", nom: "Rassemblement de printemps" } })), JETON);
  await ouvrirEntrees("#scanner", { data: d });
  await expect(page.locator("#en-camera-msg")).not.toHaveText("Ouverture de la caméra…");
}
const lire = (page, texte) => page.evaluate(t => window.__entreesLu(t), texte);

test("vert : billet valable, entrée notée, options en bandeau doré ; puis orange au 2e scan @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirScanner(ouvrirEntrees, page);
  // No camera in the tests: the message says what to do instead
  await expect(page.locator("#en-camera-msg")).toContainText(/recherchez le nom du participant/);
  await lire(page, "qr-pa");
  const res = page.locator("#en-res");
  await expect(res).toHaveClass(/ok/);
  await expect(res.locator("#en-res-titre")).toHaveText("Valide");
  await expect(res).toContainText("Claire Martin");
  await expect(res).toContainText("Samedi + Dimanche · Tarif normal");
  await expect(res.locator(".en-or")).toContainText("Carré Or");
  await expect(res).toContainText("remettre le badge");
  await expect(page.getByRole("button", { name: "Scanner le suivant" })).toBeFocused();
  await aDroite(page.getByRole("button", { name: "Scanner le suivant" }));
  expect(await audit(page)).toEqual([]);
  const pa = await page.evaluate(() => window.__billetS.participants.find(p => p.id === "pa"));
  expect(pa.controle_par).toBe("Marie");
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  await expect(res).toHaveCount(0);
  await expect(page.locator("#en-compteur")).toHaveText("Vous : 1 entrée");
  // Same ticket again: orange, entered today by Marie
  await page.evaluate(() => { window.__billetS.passages.forEach(x => { x.le = x.le; }); });
  await lire(page, "qr-pa");
  await expect(res).toHaveClass(/warn/);
  await expect(res.locator("#en-res-titre")).toHaveText("Déjà entré");
  await expect(res).toContainText("Entré aujourd'hui à");
  await expect(res).toContainText("validé par Marie");
  expect(await audit(page)).toEqual([]);
  // Let in anyway: noted, without a second place
  await page.getByRole("button", { name: "Laisser entrer quand même" }).click();
  await expect(res.locator("#en-res-titre")).toHaveText("Entrée notée");
  const passages = await page.evaluate(() => window.__billetS.passages.map(x => x.resultat));
  expect(passages).toEqual(["vert", "orange", "laisse"]);
});

test("orange : entré un autre jour, validé par un autre bénévole ; refuser et scanner le suivant", async ({ ouvrirEntrees, page }) => {
  await ouvrirScanner(ouvrirEntrees, page);
  await lire(page, "qr-pb");
  await expect(page.locator("#en-res")).toHaveClass(/warn/);
  await expect(page.locator("#en-res")).toContainText("validé par Marc");
  await page.getByRole("button", { name: "Refuser et scanner le suivant" }).click();
  await expect(page.locator("#en-res")).toHaveCount(0);
});

test("rouge : autre jour, annulé, non payé, autre événement, inconnu @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirScanner(ouvrirEntrees, page);
  const res = page.locator("#en-res");
  const cas = [["qr-pc", "Pas pour aujourd'hui", "Valable : Vendredi"], ["qr-pd", "Billet annulé", "accueil"], ["qr-pe", "Paiement non terminé", "pas été payée"],
    ["qr-veillee", "Autre événement", "« Veillée de prière »"], ["https://example.org/faux", "Billet inconnu", "Cherchez le nom"]];
  for (const [qr, titre, texte] of cas) {
    await lire(page, qr);
    await expect(res).toHaveClass(/ko/);
    await expect(res.locator("#en-res-titre")).toHaveText(titre);
    await expect(res).toContainText(texte);
    if (qr === "qr-pc") expect(await audit(page)).toEqual([]);
    await page.getByRole("button", { name: "Scanner le suivant" }).click();
    await expect(res).toHaveCount(0);
  }
  expect(await page.evaluate(() => window.__billetS.participants.filter(p => p.controle_le && p.id !== "pb").length)).toBe(0);
});

test("billet oublié : recherche par nom, payeur, n° de commande ou code, puis entrée à la main @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirScanner(ouvrirEntrees, page);
  await page.getByRole("link", { name: "Rechercher un nom" }).click();
  const q = page.getByLabel("Nom, n° de commande ou code du billet");
  await q.fill("dur");
  const lignes = page.locator("#en-resultats li");
  await expect(lignes).toHaveCount(5); // the Durands, and every ticket Sophie Durand paid for; not Léa's unpaid order
  await expect(lignes.filter({ hasText: "Léa" })).toHaveCount(0);
  await expect(lignes.filter({ hasText: "Paul Durand" })).toContainText("Entré");
  await expect(lignes.filter({ hasText: "Anne Leroy" })).toContainText("Annulé");
  await expect(lignes.filter({ hasText: "Anne Leroy" }).getByRole("button")).toBeDisabled();
  const nom = n => lignes.filter({ has: page.locator("b", { hasText: new RegExp("^" + n + "$") }) });
  await expect(nom("Sophie Durand")).toContainText("Faire entrer");
  expect(await audit(page)).toEqual([]);
  await q.fill("1042");
  await expect(lignes).toHaveCount(5);
  await q.fill("k7pm 3qxt");
  await expect(lignes).toHaveCount(1);
  await expect(lignes).toContainText("Claire Martin");
  await q.fill("sophie");
  await expect(lignes).toHaveCount(5);
  await nom("Sophie Durand").getByRole("button").click();
  await aDroite(page.getByRole("button", { name: "Faire entrer Sophie Durand" }));
  await page.getByRole("button", { name: "Faire entrer Sophie Durand" }).click();
  await expect(page.locator("#en-res")).toHaveClass(/ok/);
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  await expect(page).toHaveURL(/#scanner$/);
  expect(await page.evaluate(() => window.__billetS.passages.map(x => x.mode))).toEqual(["recherche"]);
});

test("mes entrées : seulement les miennes, annulation d'une erreur", async ({ ouvrirEntrees, page }) => {
  const d = donnees();
  d.benevoles.push({ id: "v2", billetterie_id: "b5", prenom: "Marc", jeton: "d".repeat(48), rejoint_le: h(-2), vu_le: h(-1) });
  d.passages = [{ id: "x-marc", billetterie_id: "b5", participant_id: "pb", benevole_id: "v2", par: "Marc", le: h(-20), resultat: "vert", mode: "scan" }];
  await ouvrirScanner(ouvrirEntrees, page, d);
  await lire(page, "qr-pa");
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  await lire(page, "qr-ps");
  await page.getByRole("button", { name: "Scanner le suivant" }).click();
  await page.getByRole("link", { name: "Mes entrées" }).click();
  await expect(page.locator(".en-kpi")).toHaveText("2");
  const lignes = page.locator(".en-fil li");
  await expect(lignes).toHaveCount(2);
  await expect(lignes.first()).toContainText("Sophie Durand");
  await expect(page.locator(".en-fil")).not.toContainText("Paul Durand");
  expect(await audit(page)).toEqual([]);
  page.once("dialog", dlg => dlg.accept());
  await lignes.filter({ hasText: "Claire Martin" }).getByRole("button").click();
  await expect(page.locator(".en-kpi")).toHaveText("1");
  await expect(lignes.filter({ hasText: "Claire Martin" })).toContainText("Annulée");
  expect(await page.evaluate(() => window.__billetS.participants.find(p => p.id === "pa").controle_le)).toBeNull();
  // Cancelled: the ticket can be scanned again, green
  await page.getByRole("link", { name: "Retour au scanner" }).click();
  await expect(page.locator("#en-camera-msg")).not.toHaveText("Ouverture de la caméra…");
  await lire(page, "qr-pa");
  await expect(page.locator("#en-res")).toHaveClass(/ok/);
  // « Annuler cette entrée » right after a green
  await page.getByRole("button", { name: "Annuler cette entrée" }).click();
  await expect(page.locator("#en-res")).toHaveCount(0);
  expect(await page.evaluate(() => window.__billetS.participants.find(p => p.id === "pa").controle_le)).toBeNull();
});

test("bénévole retiré pendant qu'il scanne : plus rien ne passe", async ({ ouvrirEntrees, page }) => {
  await ouvrirScanner(ouvrirEntrees, page);
  await page.evaluate(() => { window.__billetS.benevoles[0].retire_le = new Date().toISOString(); });
  await lire(page, "qr-pa");
  await expect(page.getByRole("heading", { name: "Vous ne faites plus partie de l'équipe" })).toBeVisible();
  expect(await page.evaluate(() => window.__billetS.passages.length)).toBe(0);
});
