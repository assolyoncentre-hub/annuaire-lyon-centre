// [module billet] Application Entrées (contrôle des entrées), lot 2 : administrateurs de l'événement, espace
// organisateur (connexion Google, événements, ouverture du contrôle, code d'équipe) et bénévoles qui rejoignent l'équipe.
const { test, expect, data, aDroite } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
// Concert de Noël (b1) aujourd'hui, Retraite (b2) dans un mois ; orga@example.org administrateur des deux
const maintenant = (h = 0) => new Date(Date.now() + h * 36e5).toISOString();
function donnees({ controle = false } = {}) {
  const d = JSON.parse(JSON.stringify(data));
  Object.assign(d.billetteries.find(b => b.id === "b1"), { debut: maintenant(-1), fin: maintenant(2) });
  d.administrateurs = [{ billetterie_id: "b1", email: "orga@example.org" }, { billetterie_id: "b2", email: "orga@example.org" }];
  if (controle) d.controles = [{ billetterie_id: "b1", code: "482913", ouvert_le: maintenant(-1) }];
  return d;
}

test("organisateur : Google, ses événements, ouverture du contrôle et code d'équipe @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("", { data: donnees(), gestion: {} });
  await expect(page.getByRole("heading", { name: "Espace organisateur" })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.getByRole("button", { name: /Continuer avec Google/ }).click();
  // Only the events they administer, today's first
  const evts = page.locator("#en-evenements li");
  await expect(evts).toHaveCount(2);
  await expect(evts.first()).toContainText("Concert de Noël");
  await expect(evts.first()).toContainText("En cours");
  await expect(evts.nth(1)).toContainText("À venir");
  await expect(page.getByText("Connecté avec orga@example.org")).toBeVisible();
  await evts.first().getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Équipe d'accueil" })).toBeVisible();
  await aDroite(page.getByRole("button", { name: "Ouvrir le contrôle des entrées" }));
  await page.getByRole("button", { name: "Ouvrir le contrôle des entrées" }).click();
  const code = await page.evaluate(() => window.__billetS.controles[0].code);
  expect(code).toMatch(/^\d{6}$/);
  await expect(page.locator("#en-code-equipe")).toHaveText(code.slice(0, 3) + " " + code.slice(3));
  await expect(page.getByRole("img", { name: "QR code pour rejoindre l'équipe" })).toBeVisible();
  await aDroite(page.getByRole("button", { name: "Copier le lien" }));
  await expect(page.getByText("Personne n'a encore rejoint l'équipe.")).toBeVisible();
  expect(await audit(page)).toEqual([]);
  // New code: the old one no longer works
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Changer le code" }).click();
  await expect(page.locator("#en-code-equipe")).not.toHaveText(code.slice(0, 3) + " " + code.slice(3));
  // Sign out
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Espace organisateur" })).toBeVisible();
});

test("adresse Google qui n'administre aucun événement : accès réservé", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("", { data: donnees(), google: "inconnu@example.org", gestion: {} });
  await page.getByRole("button", { name: /Continuer avec Google/ }).click();
  await expect(page.getByRole("heading", { name: "Accès réservé" })).toBeVisible();
  await expect(page.locator("main")).toContainText("inconnu@example.org");
  // Direct address of an event: refused as well
  await page.evaluate(() => { location.hash = "e/b1"; });
  await expect(page.getByRole("heading", { name: "Événement introuvable" })).toBeVisible();
});

test("gestionnaire de toutes les billetteries : tous les événements sauf les brouillons", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("", { data: donnees(), google: "gestion@example.org" });
  await page.getByRole("button", { name: /Continuer avec Google/ }).click();
  await expect(page.locator("#en-evenements li")).toHaveCount(data.billetteries.filter(b => b.etat !== "brouillon").length);
  await expect(page.locator("#en-evenements")).not.toContainText("Kermesse");
});

test("bénévole : rejoint avec le lien de l'équipe et son prénom, l'organisateur le voit et peut le retirer @mobile", async ({ ouvrirEntrees, page }) => {
  await ouvrirEntrees("?code=482913#rejoindre", { data: donnees({ controle: true }) });
  await expect(page.getByLabel("Code d'équipe")).toHaveValue("482913");
  await expect(page.getByLabel("Votre prénom")).toBeFocused();
  expect(await audit(page)).toEqual([]);
  await aDroite(page.getByRole("button", { name: "Commencer" }));
  // First name is required
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.locator("#bt-toast")).toContainText("Indiquez votre prénom.");
  await page.getByLabel("Votre prénom").fill("Marie");
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.getByRole("heading", { name: "Prêt à scanner" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Bonjour Marie");
  await expect(page.locator("main")).toContainText("Concert de Noël");
  const jeton = await page.evaluate(() => JSON.parse(localStorage.getItem("entrees:benevole")).jeton);
  expect(jeton).toHaveLength(48);
  // Reopening the app: straight to the volunteer screen
  await page.evaluate(() => { location.hash = ""; });
  await expect(page.getByRole("heading", { name: "Prêt à scanner" })).toBeVisible();
  // Removed by the organiser: the phone leaves the team
  await page.evaluate(() => window.__billetS.benevoles[0].retire_le = new Date().toISOString());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Vous ne faites plus partie de l'équipe" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("entrees:benevole"))).toBeNull();
});

test("organisateur : liste des bénévoles, retrait d'un bénévole", async ({ ouvrirEntrees, page }) => {
  const d = donnees({ controle: true });
  d.benevoles = [{ id: "v1", billetterie_id: "b1", prenom: "Marie", jeton: "a".repeat(48), rejoint_le: maintenant(-1), vu_le: maintenant(0), retire_le: null },
    { id: "v2", billetterie_id: "b1", prenom: "Marc", jeton: "b".repeat(48), rejoint_le: maintenant(-1), vu_le: maintenant(-0.5), retire_le: null }];
  await ouvrirEntrees("#e/b1/equipe", { data: d, user: "orga@example.org" });
  await expect(page.locator("#en-code-equipe")).toHaveText("482 913");
  await expect(page.getByRole("heading", { name: "Bénévoles (2)" })).toBeVisible();
  await expect(page.locator(".en-ligne").first()).toContainText("Marie");
  await expect(page.locator(".en-ligne").first()).toContainText("Vu à l'instant");
  page.once("dialog", dlg => dlg.accept());
  await page.getByRole("button", { name: "Retirer Marc de l'équipe" }).click();
  await expect(page.getByRole("heading", { name: "Bénévoles (1)" })).toBeVisible();
  await expect(page.locator(".en-retire")).toContainText("Retiré de l'équipe");
  // Marc's phone can no longer do anything
  expect(await page.evaluate(() => window.__billetApi.entreesBenevole("b".repeat(48)))).toBeNull();
});

test("code d'équipe faux, ou hors des dates de l'événement : refusé", async ({ ouvrirEntrees, page }) => {
  const d = donnees({ controle: true });
  d.controles.push({ billetterie_id: "b2", code: "111222", ouvert_le: maintenant(-1) }); // retreat in a month
  await ouvrirEntrees("#rejoindre", { data: d });
  await page.getByLabel("Code d'équipe").fill("12345");
  await page.getByLabel("Votre prénom").fill("Marc");
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.locator("#bt-toast")).toContainText("Le code d'équipe a 6 chiffres.");
  await expect(page.getByLabel("Code d'équipe")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Code d'équipe").fill("000000");
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.locator("#bt-toast")).toContainText("Code inconnu, ou contrôle des entrées fermé.");
  await page.getByLabel("Code d'équipe").fill("111 222");
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.locator("#bt-toast")).toContainText("Ce code ne marche que de la veille de l'événement au lendemain de sa fin.");
  expect(await page.evaluate(() => window.__billetS.essais_code.length)).toBe(1);
  await page.getByRole("button", { name: "Fermer" }).click();
  await expect(page.locator("#bt-toast")).toBeHidden();
});

test("back-office : administrateurs de l'événement, une adresse Google par ligne", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1");
  const champ = page.getByLabel(/Administrateurs de l'événement/);
  await expect(champ).toHaveValue("");
  await champ.fill("Orga@Example.org\npas-une-adresse");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#ba-erreur")).toContainText("Adresse d'administrateur invalide : pas-une-adresse");
  await champ.fill("Orga@Example.org\nmarie@example.org");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator(".ba-toast")).toContainText("Modifications enregistrées");
  expect(await page.evaluate(() => window.__billetS.administrateurs.map(a => a.email))).toEqual(["orga@example.org", "marie@example.org"]);
  await expect(page.getByLabel(/Administrateurs de l'événement/)).toHaveValue("marie@example.org\norga@example.org");
});
