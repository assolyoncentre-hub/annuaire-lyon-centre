// [module billet] Dates et formules : parcours d'achat en étapes (formule, tarif, option, panier) et quotas par date.
const { test, expect, data, quantite, aDroite } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
const formule = (page, nom) => page.getByRole("radio", { name: new RegExp("^" + nom.replace(/[+]/g, "\\+")) });
const PAYEUR = { prenom: "A", nom: "B", email: "a@example.org" };

test("description de l'événement en tête de la colonne de droite, sans titre (au-dessus des formules sur téléphone) @mobile", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.billetteries.find(x => x.slug === "rassemblement-de-printemps").description = "Un week-end pour se ressourcer.";
  await ouvrir("?e=rassemblement-de-printemps", { data: d });
  const desc = page.locator(".bt-cote > .bt-desc-cote:first-child");
  await expect(desc).toHaveText("Un week-end pour se ressourcer.");
  await expect(desc.locator("h2")).toHaveCount(0);
  await expect(page.locator(".bt-gauche .bt-description")).toHaveCount(0);
  const [boite, formule] = [await desc.boundingBox(), await page.locator(".bt-formule").first().boundingBox()];
  if (test.info().project.name === "téléphone") expect(boite.y + boite.height).toBeLessThan(formule.y);
  else expect(boite.x).toBeGreaterThan(formule.x + formule.width);
});

test("parcours en étapes : formule, tarifs, Carré Or, panier, puis commande @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=rassemblement-de-printemps");
  // Étape 1 : les trois formules, avec leur texte et leurs places
  const cartes = page.locator(".bt-formule");
  await expect(cartes).toHaveCount(3);
  await expect(cartes.nth(0)).toContainText("Samedi + Dimanche");
  await expect(cartes.nth(0)).toContainText("Repas non compris.");
  // Les dates couvertes par une formule ne sont pas affichées à l'acheteur
  await expect(cartes.nth(1)).not.toContainText("19:00");
  await expect(cartes.nth(0)).toContainText("À partir de 40 €");
  await expect(cartes.nth(2)).toContainText("Vendredi seul");
  await expect(cartes.nth(2)).toContainText("4 places restantes");
  await expect(page.locator(".bt-qte")).toHaveCount(0);
  // Assistant : rien de choisi, pas encore de « Votre commande » ; « Suivant » exige une formule
  await expect(page.locator("#bt-panier")).toBeHidden();
  // Un seul titre à l'étape 1 (pas de « Billets » au-dessus)
  await expect(page.locator("#bt-etape-formule legend")).toHaveText("Billetterie : choisissez votre formule");
  await expect(page.locator("#bt-billets-titre")).toHaveCount(0);
  // Infos pratiques dans la colonne de droite, au format de « Votre commande » (1re étape seulement)
  const infos = page.locator(".bt-cote .bt-infos-cote");
  await expect(infos.getByRole("heading", { name: "Infos pratiques" })).toBeVisible();
  await expect(infos).toContainText("69890 La Tour-de-Salvagny");
  await expect(page.locator(".bt-gauche .bt-infos")).toHaveCount(0);
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Choisissez une formule.");

  // Page 2 : les tarifs de la formule, seuls à l'écran
  await formule(page, "Samedi + Dimanche").check();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(infos).toBeHidden();
  await page.getByRole("button", { name: "← Précédent" }).click();
  await expect(infos).toBeVisible();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-etape-tarif legend")).toHaveText("Billetterie : choisissez vos billets · Samedi + Dimanche");
  await expect(page.locator("#bt-etape-formule")).toHaveCount(0);
  // Le thème reste en tête ; titre « Billets » et infos pratiques seulement sur la 1re étape
  await expect(page.locator(".bt-theme")).toHaveText("Trois jours de louange, d'enseignements et de rencontres.");
  await expect(page.locator("#bt-billets-titre")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Un billet « Tarif normal » de plus" })).toBeFocused();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Choisissez au moins un billet.");
  // Quantités au « + » / « − » (« − » grisé à 0, « + » grisé au maximum)
  await expect(page.getByRole("button", { name: "Un billet « Tarif normal » de moins" })).toBeDisabled();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Un billet « Tarif normal » de plus" }).click();
  await page.getByRole("button", { name: "Un billet « Tarif normal » de moins" }).click();
  await expect(page.getByLabel("Nombre de billets « Tarif normal »")).toHaveText("2");
  await quantite(page, "Tarif moins de 30 ans", 1);
  // « Votre commande », à droite, fait l'addition dès l'étape 2
  await expect(page.getByRole("heading", { name: "Votre commande" })).toBeVisible();
  // Regroupée par formule, puis une ligne par tarif
  await expect(page.locator(".bt-cmd-formule")).toHaveText(["Samedi + Dimanche"]);
  await expect(page.locator("#bt-panier li")).toHaveText(["Tarif normal × 2120 €", "Tarif moins de 30 ans × 140 €"]);
  await expect(page.locator("#bt-panier-total")).toHaveText("160 €");
  // Sur ordinateur, la carte « Votre commande » est alignée sur la liste des tarifs
  if ((page.viewportSize()?.width || 0) >= 900) {
    const [a, b] = [await page.locator("#bt-panier").boundingBox(), await page.locator("#bt-etape-tarif .bt-tarifs").boundingBox()];
    expect(Math.abs(a.y - b.y)).toBeLessThan(1);
  }
  // Choix pas terminé : ni « Commander » ni « Paiement sécurisé »
  await expect(page.locator("#bt-panier").getByRole("button", { name: "Commander" })).toHaveCount(0);
  await expect(page.locator(".bt-securise")).toHaveCount(0);
  // Précédent garde le choix
  await page.getByRole("button", { name: "← Précédent" }).click();
  await expect(formule(page, "Samedi + Dimanche")).toBeChecked();
  await expect(formule(page, "Samedi + Dimanche")).toBeFocused();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.getByLabel("Nombre de billets « Tarif normal »")).toHaveText("2");

  // Page 3 : le Carré Or sur une partie des billets
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-etape-options legend")).toHaveText("Billetterie : choisissez vos options · Samedi + Dimanche");
  await expect(page.locator("#bt-etape-tarif")).toHaveCount(0);
  await page.getByLabel("Billets « Tarif normal » avec « Carré Or »").selectOption("1");
  expect(await audit(page)).toEqual([]);
  // Dernière étape du choix : « Commander » sous le total, et « Ajouter d'autres billets » en bouton principal sous la liste
  await expect(page.locator("#bt-panier").getByRole("button", { name: "Commander" })).toBeVisible();
  await expect(page.locator("#bt-panier .bt-securise")).toBeVisible();
  await expect(page.locator("#bt-suivant")).toHaveText("Ajouter d'autres billets");
  await expect(page.locator("#bt-suivant")).toHaveClass(/btn-ghost/);
  await expect(page.locator("#bt-suivant")).not.toHaveClass(/btn-primary/);
  await page.getByRole("button", { name: "Ajouter d'autres billets" }).click();
  // Retour à la page 1, avec le panier : plus d'infos pratiques
  await expect(page.getByRole("heading", { name: "Votre commande" })).toBeFocused();
  await expect(page.locator(".bt-infos-cote")).toBeHidden();
  // Page 1 with a basket: « Suivant » is the main button, « Commander » secondary
  await expect(page.locator("#bt-suivant")).toHaveClass(/btn-primary/);
  await expect(page.locator("#bt-continuer")).toHaveClass(/btn-ghost/);
  await expect(page.locator("#bt-continuer")).not.toHaveClass(/btn-primary/);
  await expect(formule(page, "Samedi + Dimanche")).not.toBeChecked();
  const lignes = page.locator("#bt-panier li");
  await expect(lignes).toHaveCount(3);
  await expect(lignes).toHaveText(["Tarif normal × 1+ Carré OrRetirer80 €", "Tarif normal × 1Retirer60 €", "Tarif moins de 30 ans × 1Retirer40 €"]);
  // Two "Tarif normal × 1" lines: their buttons are told apart by the option
  await expect(page.getByRole("button", { name: "Retirer Samedi + Dimanche · Tarif normal × 1 + Carré Or" })).toHaveCount(1);
  await expect(page.locator("#bt-panier-total")).toHaveText("180 €");

  // Une autre formule dans le même panier, sans Carré Or ; on peut retirer une ligne
  await formule(page, "Vendredi seul").check();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(lignes).toHaveCount(3);
  await quantite(page, "PMR", 1);
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Ajouter d'autres billets" }).click();
  await expect(page.locator("#bt-panier-total")).toHaveText("195 €");
  await expect(page.locator(".bt-cmd-formule")).toHaveText(["Samedi + Dimanche", "Vendredi seul"]);
  await page.getByRole("button", { name: "Retirer Samedi + Dimanche · Tarif moins de 30 ans × 1" }).click();
  await expect(lignes).toHaveCount(3);
  await expect(page.locator("#bt-panier-total")).toHaveText("155 €");
  expect(await audit(page)).toEqual([]);

  // Formulaire : un bloc par billet, Carré Or rappelé (sans case à cocher) là où il a été choisi
  await page.getByRole("button", { name: "Commander" }).click();
  await expect(page.locator(".bt-billet > legend")).toHaveText(["Billet 1 · Samedi + Dimanche · Tarif normal", "Billet 2 · Samedi + Dimanche · Tarif normal", "Billet 3 · Vendredi seul · PMR"]);
  await expect(page.locator('.bt-billet[data-i="0"] .bt-options-fixes li')).toHaveText([/Carré Or/]);
  await expect(page.locator('.bt-billet[data-i="1"] .bt-options-fixes')).toHaveCount(0);
  await expect(page.locator("#bt-form input[name^=opt-]")).toHaveCount(0);
  await expect(page.locator("#bt-total")).toHaveText("155 €");
  // Retour au choix : le panier est gardé
  await page.getByRole("button", { name: "← Modifier le choix des billets" }).click();
  await expect(page.locator("#bt-panier-total")).toHaveText("155 €");
  await page.getByRole("button", { name: "Commander" }).click();

  await page.getByLabel("Prénom", { exact: true }).fill("Jeanne");
  await page.getByLabel("Nom", { exact: true }).fill("Martin");
  await page.getByLabel("E-mail").fill("jeanne@example.org");
  for (const [i, p] of [[1, "Paul"], [2, "Louise"]]) {
    await page.locator("#bt-p" + i + "-prenom").fill(p);
    await page.locator("#bt-p" + i + "-nom").fill("Martin");
  }
  const envoyees = [];
  await page.exposeFunction("__noter", a => envoyees.push(JSON.parse(a)));
  await page.evaluate(() => { const f = window.__billetApi.commander; window.__billetApi.commander = async (...a) => { await window.__noter(JSON.stringify(a)); return f(...a); }; });
  await page.route("https://checkout.stripe.com/**", r => r.fulfill({ contentType: "text/html", body: "<title>Stripe</title>" }));
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Valider et payer" }).click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  const [[, , p]] = envoyees;
  expect(p.participants.map(x => [x.tarif_id, x.options])).toEqual([["t11", ["o3"]], ["t11", []], ["t19", []]]);
});

test("quota par date : le billet des trois jours compte aussi pour le vendredi", async ({ ouvrir, page }) => {
  await ouvrir("?e=rassemblement-de-printemps");
  const commander = tarifs => page.evaluate(([t, payeur]) => window.__billetApi.commander("rassemblement-de-printemps", null,
    { payeur, participants: t.map(tarif_id => ({ tarif_id, prenom: "X", nom: "Y" })) }).then(r => r.etat, e => e.message), [tarifs, PAYEUR]);
  expect(await commander(["t14", "t14", "t15"])).toBe("en_attente");
  let ev = await page.evaluate(() => window.__billetApi.evenement("rassemblement-de-printemps"));
  expect(ev.formules.map(f => [f.nom, f.restants])).toEqual([["Samedi + Dimanche", 297], ["Vendredi + Samedi + Dimanche", 1], ["Vendredi seul", 1]]);
  expect(await commander(["t17", "t18"])).toBe("Il ne reste plus assez de places « Vendredi ».");
  expect(await commander(["t17"])).toBe("en_attente");
  ev = await page.evaluate(() => window.__billetApi.evenement("rassemblement-de-printemps"));
  expect(ev.formules.map(f => f.complet)).toEqual([false, true, true]);
  await ouvrir("?e=rassemblement-de-printemps", { data: await page.evaluate(() => window.__billetS) });
  await expect(formule(page, "Vendredi seul")).toBeDisabled();
  await expect(formule(page, "Vendredi + Samedi + Dimanche")).toBeDisabled();
  await expect(page.locator(".bt-formule").nth(2)).toContainText("Complet");
  await expect(formule(page, "Samedi + Dimanche")).toBeEnabled();
});

test("quota d'un tarif commun à toutes les formules : « PMR : 3 » pour les trois", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  for (const id of ["t13", "t16", "t19"]) Object.assign(d.tarifs.find(t => t.id === id), { quantite_max: 3, quantite_restante_affichee: true });
  await ouvrir("?e=rassemblement-de-printemps", { data: d });
  const commander = tarifs => page.evaluate(([t, payeur]) => window.__billetApi.commander("rassemblement-de-printemps", null,
    { payeur, participants: t.map(tarif_id => ({ tarif_id, prenom: "X", nom: "Y" })) }).then(r => r.etat, e => e.message), [tarifs, PAYEUR]);
  // Deux PMR du samedi-dimanche et deux PMR du vendredi : 4 pour un quota commun de 3
  expect(await commander(["t13", "t13", "t19", "t19"])).toBe("Il ne reste plus assez de billets « PMR ».");
  expect(await commander(["t13", "t19"])).toBe("en_attente");
  const ev = await page.evaluate(() => window.__billetApi.evenement("rassemblement-de-printemps"));
  expect(ev.tarifs.filter(t => t.nom === "PMR").map(t => t.restants)).toEqual([1, 1, 1]);
  expect(await commander(["t16"])).toBe("en_attente");
  expect((await page.evaluate(() => window.__billetApi.evenement("rassemblement-de-printemps"))).tarifs.filter(t => t.nom === "PMR").map(t => t.complet)).toEqual([true, true, true]);
});

test("formule désactivée : n'est plus proposée ni vendue", async ({ ouvrir, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.formules.find(f => f.id === "f3").actif = false;
  await ouvrir("?e=rassemblement-de-printemps", { data: d });
  await expect(page.locator(".bt-formule")).toHaveCount(2);
  const r = await page.evaluate(p => window.__billetApi.commander("rassemblement-de-printemps", null, { payeur: p, participants: [{ tarif_id: "t17", prenom: "X", nom: "Y" }] })
    .catch(e => e.message), PAYEUR);
  expect(r).toBe("La formule « Vendredi seul » n'est plus proposée.");
});

test("back-office : dates de l'événement, formules et tarifs rattachés @mobile", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b5/catalogue");
  await expect(page.locator("#ba-dates h2")).toHaveText("Dates (2)");
  await expect(page.locator("#ba-dates li").first()).toContainText("Vendredi");
  await expect(page.locator("#ba-dates li").first()).toContainText("19:00 – 23:00 · 0 / 4 places prises · Formules : Vendredi + Samedi + Dimanche, Vendredi seul");
  await expect(page.locator("#ba-formules h2")).toHaveText("Formules (3)");
  await expect(page.locator("#ba-formules li").nth(1)).toContainText("Dates : Vendredi, Samedi + Dimanche · 3 tarifs");
  await expect(page.locator(".ba-grille thead th")).toHaveText(["Tarif", "Samedi + Dimanche", "Vendredi + Samedi + Dimanche", "Vendredi seul"]);
  await expect(page.locator(".ba-grille tbody th")).toHaveText(["Tarif normal", "Tarif moins de 30 ans", "PMR", ""]);
  await expect(page.getByLabel("Prix « Tarif normal », « Samedi + Dimanche » (€)")).toHaveValue("60");
  await expect(page.locator("#ba-options li")).toContainText("Samedi + Dimanche · Tarif normal");
  expect(await audit(page)).toEqual([]);

  // Nouvelle date sans quota, puis une formule qui la couvre, puis un tarif de cette formule
  await page.getByRole("button", { name: "Ajouter une date" }).click();
  expect(await audit(page)).toEqual([]);
  await page.getByLabel("Nom de la date").fill("Dimanche");
  await page.locator("#ba-dialog").getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Indiquez le jour et l'heure de début.");
  await page.getByLabel("Début (jour et heure)").fill("2030-05-12T10:00");
  await page.getByLabel(/^Fin/).fill("2030-05-12T09:00");
  await page.locator("#ba-dialog").getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("La fin doit être après le début.");
  await page.getByLabel(/^Fin/).fill("2030-05-12T14:00");
  await page.locator("#ba-dialog").getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.locator("#ba-dates li").last()).toContainText(/dim\. 12 mai 2030, \d\d:00 – \d\d:00 · 0 place prise, sans limite · Aucune formule/);

  await page.getByRole("button", { name: "Ajouter une formule" }).click();
  await page.getByLabel("Nom de la formule").fill("Dimanche seul");
  await page.getByLabel(/Texte explicatif/).fill("Messe et repas partagé.");
  // Date name alone, no date range in brackets
  await page.getByRole("checkbox", { name: "Dimanche", exact: true }).check();
  await page.locator("#ba-dialog").getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.locator("#ba-formules li").last()).toContainText("Dates : Dimanche · 0 tarif");
  // La nouvelle formule a sa colonne dans la grille
  await page.getByLabel("Prix « Tarif normal », « Dimanche seul » (€)").fill("15");
  await aDroite(page.locator("#ba-enregistrer"));
  await page.locator("#ba-enregistrer").click();
  await expect(page.locator("#ba-toast")).toHaveText("Prix enregistrés");
  await expect(page.getByLabel("Prix « Tarif normal », « Dimanche seul » (€)")).toHaveValue("15");
  const e = await page.evaluate(() => window.__billetApi.evenement("rassemblement-de-printemps"));
  expect(e.formules.find(f => f.nom === "Dimanche seul").dates).toEqual([{ nom: "Dimanche", debut: expect.any(String), fin: expect.any(String) }]);

  // Une formule qui a des tarifs ne se supprime pas ; une date, si
  await page.getByRole("button", { name: "Dimanche seul", exact: true }).click();
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.locator("#ba-d-erreur")).toHaveText("Cette formule a encore des tarifs : rattachez-les à une autre formule, ou désactivez-la plutôt.");
  await page.locator("#ba-d-annuler").click();
  await page.getByRole("button", { name: "Dimanche", exact: true }).click();
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.locator("#ba-dates h2")).toHaveText("Dates (2)");
  await expect(page.locator("#ba-formules li").last()).toContainText("Aucune date · 1 tarif");
});

test("grille des prix : modifier, retirer, ajouter une ligne, régler une case @mobile", async ({ ouvrirAdmin, page }) => {
  const d = JSON.parse(JSON.stringify(data));
  d.participants.push({ id: "px", commande_id: "c1", tarif_id: "t13", etat: "valide" });
  await ouvrirAdmin("#b/b5/catalogue", { data: d });
  expect(await audit(page)).toEqual([]);
  await page.getByLabel("Prix « Tarif normal », « Vendredi seul » (€)").fill("27.5");
  await page.getByLabel("Prix « Tarif moins de 30 ans », « Vendredi seul » (€)").fill("");
  await page.getByLabel("Prix « PMR », « Samedi + Dimanche » (€)").fill("");
  await page.getByLabel("Prix du nouveau tarif, « Vendredi seul » (€)").fill("0");
  await page.locator("#ba-enregistrer").click();
  await expect(page.locator("#ba-g-erreur")).toHaveText("Donnez un nom au nouveau tarif.");
  await page.getByLabel("Nom d'un nouveau tarif").fill("Accompagnateur");
  await page.locator("#ba-enregistrer").click();
  await expect(page.locator("#ba-toast")).toHaveText("Prix enregistrés");
  const tarifs = await page.evaluate(() => window.__billetS.tarifs.filter(t => t.billetterie_id === "b5"));
  const de = (nom, f) => tarifs.find(t => t.nom === nom && t.formule_id === f);
  expect(de("Tarif normal", "f3")).toMatchObject({ montant_centimes: 2750, type: "fixe" });
  expect(de("Tarif moins de 30 ans", "f3")).toBeUndefined(); // rien vendu : supprimé
  expect(de("PMR", "f1")).toMatchObject({ actif: false }); // déjà vendu : désactivé
  expect(de("Accompagnateur", "f3")).toMatchObject({ type: "gratuit", montant_centimes: 0 });
  await expect(page.locator(".ba-grille tbody th")).toHaveText(["Tarif normal", "Tarif moins de 30 ans", "PMR", "Accompagnateur", ""]);
  await expect(page.getByLabel("Prix « PMR », « Samedi + Dimanche » (€)")).toHaveValue("");
  // Sur la page publique, la case vide n'est plus proposée
  const e = await page.evaluate(() => window.__billetApi.evenement("rassemblement-de-printemps"));
  expect(e.tarifs.filter(t => t.formule_id === "f1").map(t => t.nom)).toEqual(["Tarif normal", "Tarif moins de 30 ans"]);
  // « … » : la description d'une case
  await page.getByRole("button", { name: "Réglages de « PMR », « Vendredi seul »" }).click();
  await page.getByLabel("Description").fill("Accès de plain-pied");
  await page.locator("#ba-dialog").getByRole("button", { name: "Enregistrer", exact: true }).click();
  expect((await page.evaluate(() => window.__billetS.tarifs.find(t => t.id === "t19"))).description).toBe("Accès de plain-pied");
});

test("un seul tarif par formule : le nombre de billets se choisit sur la formule @mobile", async ({ ouvrir, page }) => {
  const d = { ...data, tarifs: data.tarifs.filter(t => t.billetterie_id !== "b5" || ["t11", "t14", "t17"].includes(t.id)) };
  await ouvrir("?e=rassemblement-de-printemps", { data: d });
  const cartes = page.locator(".bt-formule");
  await expect(cartes).toHaveCount(3);
  // Pas de choix de formule ni d'étape 2 : une liste de quantité par formule, avec son prix
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.locator(".bt-qte")).toHaveCount(3);
  await expect(cartes.nth(1)).toContainText("80 €");
  await expect(cartes.nth(2)).toContainText("4 places restantes");
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Choisissez au moins un billet.");
  await quantite(page, "Vendredi + Samedi + Dimanche", 2);
  await quantite(page, "Vendredi seul", 1);
  await expect(page.locator("#bt-nb")).toHaveText("3 billets choisis");
  expect(await audit(page)).toEqual([]);
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(page.locator(".bt-billet > legend")).toHaveText([
    "Billet 1 · Vendredi + Samedi + Dimanche · Tarif normal", "Billet 2 · Vendredi + Samedi + Dimanche · Tarif normal", "Billet 3 · Vendredi seul · Tarif normal"]);
  // Retour : les quantités choisies sont gardées
  await page.locator("#bt-retour").click();
  await expect(page.getByLabel("Nombre de billets « Vendredi + Samedi + Dimanche »")).toHaveText("2");
});

test("dernières places déjà dans la commande : « Complet » @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=rassemblement-de-printemps");
  // Vendredi seul : 4 places, toutes mises dans la commande
  await formule(page, "Vendredi seul").check();
  await page.getByRole("button", { name: "Suivant" }).click();
  await quantite(page, "PMR", 4);
  await expect(page.getByRole("button", { name: "Un billet « PMR » de plus" })).toBeDisabled();
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Ajouter d'autres billets" }).click();
  await expect(formule(page, "Vendredi seul")).toBeDisabled();
  await expect(page.locator(".bt-formule").nth(2).locator(".bt-prix")).toHaveText("Complet");
  await expect(page.locator(".bt-formule").nth(2)).not.toContainText("places restantes");
  // Les autres formules restent proposées, et « Commander » reste là
  await expect(formule(page, "Samedi + Dimanche")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Commander" })).toBeVisible();
});

test("« Commander » dès la dernière étape : la sélection en cours part au formulaire @mobile", async ({ ouvrir, page }) => {
  // Carré Or proposé seulement avec le tarif normal
  const d = JSON.parse(JSON.stringify(require("./data")));
  d.options.find(o => o.id === "o3").tarif_ids = ["t11"];
  await ouvrir("?e=rassemblement-de-printemps", { data: d });
  await formule(page, "Samedi + Dimanche").check();
  await page.getByRole("button", { name: "Suivant" }).click();
  // Des options suivent : pas encore de « Commander »
  await quantite(page, "Tarif normal", 2);
  await expect(page.locator("#bt-suivant")).toHaveText("Suivant");
  await expect(page.locator("#bt-suivant")).toHaveClass(/btn-primary/);
  await expect(page.locator("#bt-panier").getByRole("button", { name: "Commander" })).toHaveCount(0);
  // Seulement des billets sans option : l'étape 2 est la dernière
  await quantite(page, "Tarif normal", 0);
  await quantite(page, "Tarif moins de 30 ans", 1);
  await expect(page.locator("#bt-suivant")).toHaveText("Ajouter d'autres billets");
  await expect(page.locator("#bt-suivant")).toHaveClass(/btn-ghost/);
  await page.locator("#bt-panier").getByRole("button", { name: "Commander" }).click();
  await expect(page.locator(".bt-billet > legend")).toHaveText(["Billet 1 · Samedi + Dimanche · Tarif moins de 30 ans"]);
});
