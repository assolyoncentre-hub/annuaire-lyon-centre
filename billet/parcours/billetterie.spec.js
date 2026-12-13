// [module billet] Parcours 10, 11 et 13 enchaînés : un gestionnaire crée et publie une billetterie depuis son bureau,
// un acheteur commande sur son téléphone (paiement simulé), puis le jour J l'organisateur ouvre le contrôle et un
// bénévole fait entrer les participants avec l'application Entrées.
// Chaque personne a son appareil (contexte de navigateur) ; comme sur /dev/, les données de la billetterie vivent dans
// le navigateur : on les fait passer d'un appareil à l'autre (passer()), comme le ferait la vraie base.
const { test, expect, visiter, connecter, onglet } = require("../../parcours/helpers");

const DONNEES = "billet-dev:donnees-v3";
const NOM = "Veillée de l'Avent";
const SLUG = "veillee-de-l-avent";
const THEME = "Veiller ensemble dans l'attente de Noël";

// Données de la billetterie d'un appareil à l'autre ; la page d'arrivée est rechargée
async function passer(de, vers) {
  const d = await de.evaluate(k => localStorage.getItem(k), DONNEES);
  await vers.evaluate(([k, v]) => localStorage.setItem(k, v), [DONNEES, d]);
  await vers.reload();
}
// Ferme le clavier du téléphone (le champ en cours perd le focus) avant de toucher un bouton : voir le bug connu plus bas
const fermerClavier = page => page.evaluate(() => document.activeElement?.blur());
const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

async function bureau(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR", reducedMotion: "reduce", baseURL: "http://127.0.0.1:8123/" });
  await ctx.route(u => /^https?:/.test(u.href) && !/^https?:\/\/127\.0\.0\.1[:/]/.test(u.href), r => r.abort());
  return ctx.newPage();
}

test("billetterie de bout en bout : création, publication, achat sur téléphone, entrée le jour J @mobile", async ({ browser, page: telephone }) => {
  // --- 10. Le gestionnaire, à son bureau : onglet Billetterie de l'annuaire
  const gestion = await bureau(browser);
  await visiter(gestion);
  await connecter(gestion, "admin@example.org");
  await onglet(gestion, "Billetterie");
  const bo = gestion.frameLocator("#billet-cadre");
  await bo.getByRole("link", { name: "Nouvelle billetterie" }).click();
  await bo.getByLabel("Nom de l'événement").fill(NOM);
  await expect(bo.getByLabel("Adresse web")).toHaveValue(SLUG);
  const maintenant = new Date();
  await bo.getByLabel("Début", { exact: true }).fill(local(maintenant));
  await bo.getByLabel("Fin", { exact: true }).fill(local(new Date(maintenant.getTime() + 3 * 36e5)));
  await bo.getByLabel(/^Thème/).fill(THEME); // seul titre de la page d'achat (le nom de l'événement n'y figure pas)
  await bo.getByLabel("Code postal").fill("69002");
  await bo.getByLabel("Ville").fill("Lyon");
  await bo.getByRole("button", { name: "Créer la billetterie" }).click();
  await expect(bo.locator("#ba-toast")).toHaveText("Billetterie créée : ajoutez maintenant ses tarifs");

  // Catalogue : deux tarifs et un code promo
  for (const [nom, prix] of [["Adulte", "12"], ["Jeune", "6"]]) {
    await bo.getByRole("button", { name: "Ajouter un tarif" }).click();
    await bo.getByLabel("Nom du tarif").fill(nom);
    await bo.getByLabel("Prix (€)").fill(prix);
    await bo.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
    await expect(bo.getByRole("dialog")).toBeHidden();
  }
  await bo.getByRole("button", { name: "Ajouter un code" }).click();
  await bo.getByLabel("Code", { exact: true }).fill("FAMILLE");
  await bo.getByRole("spinbutton", { name: "Pourcentage" }).fill("50");
  await bo.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(bo.locator("#ba-codes")).toContainText("FAMILLE");

  // Publication, puis le lien à diffuser
  await bo.getByRole("link", { name: "1. La billetterie" }).click();
  await bo.getByLabel("État").selectOption("public");
  await bo.getByRole("button", { name: "Enregistrer" }).click();
  await expect(bo.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  await bo.getByRole("link", { name: "Diffuser" }).click();
  const lien = await bo.locator("#ba-lien").inputValue();
  expect(lien).toMatch(new RegExp("billet/\\?e=" + SLUG + "$"));

  // --- 11. L'acheteur, sur son téléphone, ouvre le lien reçu
  await telephone.goto("./billet/");
  await passer(gestion, telephone);
  await telephone.goto(lien.replace(/^.*\/billet\//, "./billet/"));
  await expect(telephone.getByRole("heading", { name: THEME })).toBeVisible();
  await expect(telephone).toHaveTitle(new RegExp(NOM));
  const plus = nom => telephone.getByRole("button", { name: "Un billet « " + nom + " » de plus" });
  await plus("Adulte").click();
  await plus("Jeune").click();
  await expect(telephone.locator("#bt-nb")).toHaveText("2 billets choisis");
  await telephone.getByRole("button", { name: "Réserver" }).click();
  await telephone.getByLabel("Prénom", { exact: true }).fill("Jeanne");
  await telephone.getByLabel("Nom", { exact: true }).fill("Acheteuse");
  await telephone.getByLabel("E-mail").fill("jeanne.acheteuse@example.org");
  await expect(telephone.locator("#bt-p0-prenom")).toHaveValue("Jeanne"); // 1er billet à son nom
  await telephone.locator("#bt-p1-prenom").fill("Lucas");
  await telephone.locator("#bt-p1-nom").fill("Acheteuse");
  await fermerClavier(telephone);
  await telephone.getByRole("button", { name: "Suivant" }).click();
  await expect(telephone.locator("#bt-total")).toHaveText("18 €");
  await telephone.getByLabel("Code promo (facultatif)").fill("famille");
  await fermerClavier(telephone);
  await telephone.getByRole("button", { name: "Appliquer" }).click();
  await expect(telephone.locator("#bt-code-etat")).toContainText("Code FAMILLE appliqué");
  await expect(telephone.locator("#bt-total")).toHaveText("9 €");
  await telephone.getByRole("button", { name: "Valider et payer" }).click();
  // Paiement simulé (pas de Stripe sur la version de test) : retour sur la commande confirmée
  await expect(telephone.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");
  await expect(telephone.locator(".bt-suite-commande")).toContainText("jeanne.acheteuse@example.org");
  // Elle recharge la page ou revient plus tard par son lien : toujours confirmée
  await telephone.reload();
  await expect(telephone.locator("#bt-confirmation h2")).toHaveText("Commande confirmée");

  // --- Le gestionnaire retrouve les deux participants dans le back-office
  await passer(telephone, gestion);
  await onglet(gestion, "Billetterie");
  await bo.getByRole("link", { name: NOM }).click();
  await bo.getByRole("link", { name: "Participants" }).click();
  const participants = bo.locator("#ba-p-corps tr");
  await expect(participants).toHaveCount(2);
  await expect(participants.filter({ hasText: "Lucas Acheteuse" })).toContainText("Jeune");

  // --- 13. Le jour J : l'organisateur ouvre le contrôle des entrées (application Entrées, compte Google simulé)
  // Déjà connecté à l'annuaire sur ce navigateur : il arrive directement sur ses événements
  await gestion.goto("./entrees/");
  await expect(gestion.getByText("Connecté avec admin@example.org")).toBeVisible();
  const evt = gestion.locator("#en-evenements li", { hasText: NOM });
  await expect(evt).toContainText("En cours");
  await evt.getByRole("link").click();
  await gestion.getByRole("button", { name: "Ouvrir le contrôle des entrées" }).click();
  const code = (await gestion.locator("#en-code-equipe").innerText()).replace(/\s/g, "");
  expect(code).toMatch(/^\d{6}$/);

  // Un bénévole rejoint l'équipe sur son téléphone avec le code donné par l'organisateur
  await telephone.goto("./entrees/");
  await passer(gestion, telephone);
  await telephone.goto("./entrees/?code=" + code + "#rejoindre");
  await expect(telephone.getByLabel("Code d'équipe")).toHaveValue(code);
  await telephone.getByLabel("Votre prénom").fill("Marie");
  await telephone.getByRole("button", { name: "Commencer" }).click();
  await expect(telephone.getByRole("heading", { name: "Prêt à scanner" })).toBeVisible();
  await expect(telephone.locator("main")).toContainText(NOM);
  await telephone.getByRole("link", { name: "Ouvrir le scanner" }).click();

  // Jeanne présente son billet (QR code de son billet PDF) : la caméra est simulée, comme dans les tests du scanner
  const qr = await telephone.evaluate(k => JSON.parse(localStorage.getItem(k)).participants.find(p => p.prenom === "Jeanne" && p.nom === "Acheteuse").code_qr, DONNEES);
  await telephone.evaluate(t => window.__entreesLu(t), qr);
  const res = telephone.locator("#en-res");
  await expect(res).toHaveClass(/ok/);
  await expect(res.locator("#en-res-titre")).toHaveText("Valide");
  await expect(res).toContainText("Jeanne Acheteuse");
  await telephone.getByRole("button", { name: "Scanner le suivant" }).click();
  // Le même billet présenté une 2e fois : orange
  await telephone.evaluate(t => window.__entreesLu(t), qr);
  await expect(res).toHaveClass(/warn/);
  await expect(res.locator("#en-res-titre")).toHaveText("Déjà entré");
  await telephone.getByRole("button", { name: "Refuser et scanner le suivant" }).click();
  // Lucas a oublié son billet : recherche par nom, entrée à la main
  await telephone.getByRole("link", { name: "Rechercher un nom" }).click();
  await telephone.getByLabel("Nom, n° de commande ou code du billet").fill("lucas");
  await telephone.locator("#en-resultats li", { hasText: "Lucas Acheteuse" }).getByRole("button").click();
  await telephone.getByRole("button", { name: "Faire entrer Lucas Acheteuse" }).click();
  await expect(res).toHaveClass(/ok/);
  await telephone.getByRole("button", { name: "Scanner le suivant" }).click();
  await expect(telephone.locator("#en-compteur")).toHaveText("Vous : 2 entrées");

  // L'organisateur voit tout le monde entré, puis ferme le contrôle
  await passer(telephone, gestion);
  await gestion.getByRole("link", { name: "En direct" }).click();
  await expect(gestion.locator(".en-total")).toContainText("2 / 2");
  await gestion.getByRole("link", { name: "Équipe" }).click();
  gestion.once("dialog", d => d.accept());
  await gestion.getByRole("button", { name: "Fermer le contrôle" }).click();
  await expect(gestion.locator("main")).toContainText("Le contrôle des entrées est fermé.");
  await gestion.context().close();
});

// Bug connu sur iPhone, trouvé par ce parcours (à confirmer sur un vrai iPhone) : un champ encore en cours de saisie,
// le premier toucher sur « Suivant » est perdu (il faut toucher deux fois). En quittant le champ, l'événement
// « change » redessine le récapitulatif et le total pendant le toucher, et iOS annule alors le clic.
// Ce test passera au rouge une fois corrigé : retirer alors test.fail et fermerClavier() ci-dessus.
test("bug connu : sur iPhone, le premier toucher sur « Suivant » est perdu pendant la saisie @mobile", async ({ page }) => {
  test.skip(test.info().project.name !== "iphone", "propre à Safari sur iPhone");
  test.fail();
  await page.goto("./billet/?e=concert-de-noel");
  await page.getByRole("button", { name: "Un billet « Adulte » de plus" }).click();
  await page.getByRole("button", { name: "Réserver" }).click();
  await page.getByLabel("Prénom", { exact: true }).fill("Jeanne");
  await page.getByLabel("Nom", { exact: true }).fill("Martin");
  await page.getByLabel("E-mail").fill("jeanne@example.org");
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-etape-recap")).toBeVisible({ timeout: 2000 });
});
