// [module billet] Parcours 10, 11, 12 et 13 enchaînés : un gestionnaire crée et publie une billetterie depuis son
// bureau, un acheteur commande sur son téléphone (paiement simulé), le gestionnaire retrouve la commande et le billet
// PDF, puis le jour J l'organisateur ouvre le contrôle et un bénévole fait entrer les participants avec l'application
// Entrées. Chaque personne a son appareil (contexte de navigateur) : voir outils.js.
const { test, expect, onglet } = require("../../parcours/helpers");
const { DONNEES, passer, bureau, creerBilletterie, ouvrirLien } = require("./outils");

const NOM = "Veillée de l'Avent";
const SLUG = "veillee-de-l-avent";
const THEME = "Veiller ensemble dans l'attente de Noël";

test("billetterie de bout en bout : création, publication, achat sur téléphone, entrée le jour J @mobile", async ({ browser, page: telephone }) => {
  // --- 10. Le gestionnaire, à son bureau : onglet Billetterie de l'annuaire
  const gestion = await bureau(browser);
  const { bo, lien } = await creerBilletterie(gestion, { nom: NOM, slug: SLUG, theme: THEME,
    tarifs: [["Adulte", "12"], ["Jeune", "6"]], code: ["FAMILLE", "50"] });

  // --- 11. L'acheteur, sur son téléphone, ouvre le lien reçu
  await ouvrirLien(gestion, telephone, lien);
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
  await telephone.getByRole("button", { name: "Suivant" }).click();
  await expect(telephone.locator("#bt-total")).toHaveText("18 €");
  await telephone.getByLabel("Code promo (facultatif)").fill("famille");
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
  // --- 12. Il télécharge le billet PDF de Jeanne (celui qu'elle a reçu par e-mail, envoyé seulement en production)
  const telechargement = gestion.waitForEvent("download");
  await bo.getByRole("button", { name: "Billet PDF de Jeanne Acheteuse" }).click();
  const pdf = await telechargement;
  expect(pdf.suggestedFilename()).toMatch(/^billet-\d+-1-jeanne-acheteuse\.pdf$/);
  expect(require("fs").readFileSync(await pdf.path()).subarray(0, 5).toString()).toBe("%PDF-");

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
  await expect(telephone.locator("#en-liste-etat")).toContainText("Liste des billets téléchargée"); // prêt à travailler sans réseau
  await telephone.getByRole("link", { name: "Ouvrir le scanner" }).click();

  // Le réseau de l'église tombe : le téléphone décide seul, avec sa liste des billets
  const reseau = coupe => telephone.evaluate(c => { window.__billetS.horsReseau = c; if (!c) window.dispatchEvent(new Event("online")); }, coupe);
  await reseau(true);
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
  // Deux passages gardés dans le téléphone : l'entrée de Jeanne et le refus du 2e passage
  await expect(telephone.locator("#en-bandeau")).toHaveText("Déconnecté · 2 entrées à envoyer");
  await expect(telephone.locator("#en-compteur")).toHaveText("Vous : 1 entrée");
  // Le réseau revient : l'entrée de Jeanne part toute seule
  await reseau(false);
  await expect(telephone.locator("#en-bandeau")).toBeHidden();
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
  // Dans le back-office, les deux participants sont notés entrés, aucun absent
  await gestion.goto("./#billet");
  await bo.getByRole("link", { name: NOM }).click();
  await bo.getByRole("link", { name: "Participants" }).click();
  await expect(participants).toHaveCount(2);
  await expect(bo.locator("#ba-p-corps")).not.toContainText("Absent");
  await gestion.context().close();
});

// Bug corrigé, trouvé par ce parcours : un champ encore en cours de saisie, le premier toucher sur « Suivant » était
// perdu, car l'événement « change » du champ quitté redessinait le récapitulatif pendant le toucher et iOS annulait
// le clic. Le récapitulatif n'est plus réécrit que s'il change.
test("sur iPhone, le premier toucher sur « Suivant » passe même pendant la saisie @mobile", async ({ page }) => {
  test.skip(test.info().project.name !== "iphone", "propre à Safari sur iPhone");
  await page.goto("./billet/?e=concert-de-noel");
  await page.getByRole("button", { name: "Un billet « Adulte » de plus" }).click();
  await page.getByRole("button", { name: "Réserver" }).click();
  await page.getByLabel("Prénom", { exact: true }).fill("Jeanne");
  await page.getByLabel("Nom", { exact: true }).fill("Martin");
  await page.getByLabel("E-mail").fill("jeanne@example.org");
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-etape-recap")).toBeVisible({ timeout: 2000 });
});
