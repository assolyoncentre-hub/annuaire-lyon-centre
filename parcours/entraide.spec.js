// Parcours 2 et 3 : un paroissien crée son compte et demande de l'aide ; la demande est modérée, une autre personne
// propose son aide, la conversation se déroule en direct jusqu'à « C'est réglé ».
const { test, expect, visiter, creerCompte, connecter, deconnecter, onglet } = require("./helpers");

const BESOIN = "Monter une armoire au 3e étage";

// Depuis l'onglet Entraide affiché : « Faire une demande », deux écrans, remerciement, puis Mes demandes
async function demander(page, prenom) {
  await page.getByRole("button", { name: "Faire une demande" }).click();
  const fenetre = page.locator("#entr-modal");
  await fenetre.getByLabel("De quoi avez-vous besoin ?").fill(BESOIN);
  await fenetre.locator("#e-quand").fill("Samedi matin");
  await fenetre.getByRole("button", { name: "Suivant" }).click();
  await expect(fenetre.locator("#e-prenom")).toHaveValue(prenom); // repris de ma fiche
  await expect(fenetre.getByRole("button", { name: "Envoyer ma demande" })).toBeDisabled();
  await fenetre.getByLabel(/J'accepte que ma demande soit publiée/).check();
  await fenetre.getByRole("button", { name: "Envoyer ma demande" }).click();
  await expect(fenetre.locator("#e-done-title")).toHaveText(`Merci ${prenom} !`);
  await fenetre.locator("#e-close").click();
  await expect(page).toHaveURL(/#entraide\/mes-demandes$/);
}

const maDemande = page => page.locator("#entr-mes-list .entr-mienne", { hasText: BESOIN });
const dansLeFil = page => page.locator("#entr-list .entr-msg", { hasText: BESOIN });

test("paroissien : depuis l'onglet Entraide, création du compte puis première demande d'aide @mobile", async ({ page }) => {
  await visiter(page);
  await onglet(page, "Entraide");
  await expect(page.locator("#entr-accroche")).toContainText("Besoin d'aide");
  await creerCompte(page, { email: "claire.parcours@example.org", prenom: "Claire", nom: "Parcours", telephone: "06 39 98 12 34" });

  // Arrivée sur l'entraide, sans annuaire des leaders ni administration
  await expect(page.locator("#entr-view")).toBeVisible();
  await expect(page).toHaveURL(/#entraide/);
  await expect(page.locator("#sw-serv")).toBeHidden();
  await expect(page.locator("#sw-admin")).toBeHidden();
  await expect(page.locator("#entr-tab-mod")).toBeHidden();

  await demander(page, "Claire");
  await expect(maDemande(page)).toContainText("En attente de validation");
  // Pas encore dans le fil : un référent doit la relire
  await onglet(page, "Entraide");
  await page.getByRole("link", { name: "Demandes d'aide" }).click();
  await expect(dansLeFil(page)).toHaveCount(0);

  // Elle revient plus tard : toujours connectée, sa demande l'attend
  await page.reload();
  await page.getByRole("link", { name: /Mes demandes/ }).click();
  await expect(maDemande(page)).toContainText("En attente de validation");
});

test("entraide de bout en bout : demande, modération, deux propositions d'aide, conversation en direct, une déclinée, c'est réglé @mobile", async ({ context, page: claire }) => {
  // Claire (1er onglet) crée son compte et demande de l'aide
  await visiter(claire, "#entraide");
  await creerCompte(claire, { email: "claire.parcours@example.org", prenom: "Claire", nom: "Parcours" });
  await demander(claire, "Claire");

  // Dans un 2e onglet du même navigateur, un référent (administrateur) publie la demande
  const autre = await context.newPage();
  await visiter(autre);
  await deconnecter(autre); // la session de Claire est reprise : on change de compte
  await connecter(autre, "admin@example.org");
  await onglet(autre, "Entraide");
  await autre.getByRole("link", { name: /Modération/ }).click();
  const aValider = autre.locator(".entr-mod-row", { hasText: BESOIN });
  await expect(aValider).toContainText("Claire");
  await aValider.getByRole("button", { name: "Publier" }).click();
  await expect(autre.locator("#toast")).toContainText("Demande publiée.");

  // Claire le voit en direct, sans recharger
  await expect(maDemande(claire)).toContainText("Publiée");

  // Bruno crée son compte, voit la demande et propose son aide
  await deconnecter(autre);
  await onglet(autre, "Entraide");
  await creerCompte(autre, { email: "bruno.parcours@example.org", civilite: "Monsieur", prenom: "Bruno", nom: "Aidant" });
  const demande = dansLeFil(autre);
  await expect(demande).toContainText("Claire");
  await demande.getByRole("button", { name: "Je peux aider !" }).click();
  await autre.locator("#entr-rep-txt").fill("Bonjour Claire, je peux venir samedi à 10 h avec un ami.");
  await autre.keyboard.press("Enter");
  await expect(autre.locator('#entr-list .entr-reps[data-prenom="Claire"] .entr-moi')).toContainText("samedi à 10 h");

  // Claire reçoit la proposition en direct, avec la pastille rouge, et répond
  await expect(claire.locator("#entr-tab-mes .entr-pastille")).toBeVisible();
  const avecBruno = claire.locator('#entr-mes .entr-reps[data-prenom="Bruno"]');
  await expect(avecBruno.locator(".entr-recue")).toContainText("samedi à 10 h");
  await avecBruno.getByRole("button", { name: "Répondre à Bruno" }).click();
  await claire.locator("#entr-rep-txt").fill("Merci beaucoup Bruno, à samedi !");
  await claire.keyboard.press("Enter");
  await expect(avecBruno.locator(".entr-moi")).toContainText("à samedi");
  await expect(claire.locator("#entr-tab-mes .entr-pastille")).toHaveCount(0);

  // Bruno voit la réponse en direct
  await expect(autre.locator('#entr-list .entr-reps[data-prenom="Claire"] .entr-recue')).toContainText("Merci beaucoup Bruno");

  // Diane propose aussi son aide ; Claire, déjà aidée, décline avec le remerciement proposé
  await deconnecter(autre);
  await onglet(autre, "Entraide");
  await creerCompte(autre, { email: "diane.parcours@example.org", prenom: "Diane", nom: "Voisine" });
  await expect(dansLeFil(autre).locator(".entr-props")).toHaveText("1 personne a proposé son aide"); // sans dire qui
  await dansLeFil(autre).getByRole("button", { name: "Je peux aider !" }).click();
  await autre.locator("#entr-rep-txt").fill("Je peux aussi venir, j'ai une camionnette.");
  await autre.keyboard.press("Enter");
  await expect(dansLeFil(autre).locator(".entr-props")).toHaveText("Vous et 1 autre personne proposez votre aide");
  const avecDiane = claire.locator('#entr-mes .entr-reps[data-prenom="Diane"]');
  await expect(avecDiane.locator(".entr-recue")).toContainText("camionnette");
  await avecDiane.getByRole("button", { name: "Décliner" }).click();
  await expect(claire.locator("#entr-rep-txt")).toHaveValue("Merci beaucoup pour votre proposition Diane mais j'ai trouvé de l'aide !");
  await claire.keyboard.press("Enter");
  await expect(claire.locator("#entr-mes .entr-repli summary", { hasText: "Proposition de Diane" })).toContainText("déclinée");
  await expect(avecBruno).toBeVisible(); // la conversation avec Bruno continue
  // Diane le voit en direct : la conversation est terminée, elle ne peut plus écrire
  const repli = autre.locator("#entr-list .entr-repli-aide");
  await expect(repli.locator("summary")).toHaveText("Claire a mis fin à la conversation.");
  await expect(autre.locator('#entr-list .entr-reps[data-prenom="Claire"] .entr-plus')).toHaveCount(0);

  // Après le déménagement, Claire indique que c'est réglé : la demande rejoint « déjà été aidés »
  await maDemande(claire).getByRole("button", { name: /C'est réglé/ }).click();
  await expect(claire.locator("#toast")).toContainText("votre demande est réglée");
  await expect(maDemande(claire)).toContainText("C'est réglé ✓");

  // Une 3e personne voit la demande parmi les aidées, mais rien de la conversation privée
  await deconnecter(autre);
  await onglet(autre, "Entraide");
  await creerCompte(autre, { email: "chloe.parcours@example.org", prenom: "Chloé", nom: "Curieuse" });
  await expect(autre.locator("#entr-aides")).toContainText(BESOIN);
  await expect(autre.locator("#entr-view")).not.toContainText("samedi à 10 h");
  await expect(autre.locator("#entr-view")).not.toContainText("Merci beaucoup Bruno");
});
