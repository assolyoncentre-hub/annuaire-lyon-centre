// [module billet] Parcours d'achat de la page publique (lot 4) : choix des billets, formulaire, commande.
const { test, expect, quantite, aDroite } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");

async function audit(page) {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
}
const appels = (page, name) => page.evaluate(n => window.__billetCalls.filter(c => c.name === n), name);

async function payeur(page) {
  await page.getByLabel("Prénom", { exact: true }).fill("Jeanne");
  await page.getByLabel("Nom", { exact: true }).fill("Martin");
  await page.getByLabel("E-mail").fill("Jeanne@Example.org");
}

test("commande payante : options, question, code promo, don ; puis page de paiement Stripe @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=concert-de-noel");
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Choisissez au moins un billet.");
  await quantite(page, "Adulte", 2);
  await quantite(page, "Soutien", 1);
  await expect(page.locator("#bt-nb")).toHaveText("3 billets choisis");
  await page.getByRole("button", { name: "Réserver" }).click();

  await payeur(page);
  // « Suivant » stays in view, in a band stuck to the bottom of the screen; no summary on this step
  await expect(page.locator("#bt-valider")).toBeInViewport();
  await expect(page.locator("#bt-valider")).toHaveText("Suivant");
  await expect(page.locator("#bt-recap-titre")).toBeHidden();
  await expect(page.getByRole("radio", { name: "5 €" })).toBeHidden();
  // Ticket 1 takes the payer's names (no checkbox); a field typed by hand stops following, the other one goes on
  await expect(page.getByLabel("Je participe")).toHaveCount(0);
  await expect(page.locator("#bt-p0-prenom")).toHaveValue("Jeanne");
  await expect(page.locator("#bt-p0-nom")).toHaveValue("Martin");
  await page.locator("#bt-p0-nom").fill("Autre");
  await page.locator("#bt-payeur-nom").fill("Martin-Durand");
  await expect(page.locator("#bt-p0-nom")).toHaveValue("Autre");
  await page.locator("#bt-payeur-prenom").fill("Jeanne-Marie");
  await expect(page.locator("#bt-p0-prenom")).toHaveValue("Jeanne-Marie");
  // Emptied by hand: follows the payer again
  await page.locator("#bt-p0-nom").fill("");
  await page.locator("#bt-payeur-nom").fill("Martin");
  await expect(page.locator("#bt-p0-nom")).toHaveValue("Martin");
  await page.locator("#bt-payeur-prenom").fill("Jeanne");
  // La question sur les allergies ne porte que sur l'option « Vin chaud »
  const billet1 = page.locator('.bt-billet[data-i="0"]');
  await expect(billet1.getByLabel("Allergies ou régime particulier")).toBeHidden();
  await billet1.getByLabel(/Vin chaud/).check();
  await expect(billet1.getByLabel("Allergies ou régime particulier")).toBeVisible();
  await billet1.getByLabel("Allergies ou régime particulier").fill("Noix");
  await page.locator("#bt-p1-prenom").fill("Paul");
  await page.locator("#bt-p1-nom").fill("Martin");
  await page.locator("#bt-p2-prenom").fill("Louise");
  await page.locator("#bt-p2-nom").fill("Durand");
  await page.locator("#bt-p2-montant").fill("20");
  await expect(page.locator("#bt-total")).toHaveText("47 €");

  // No promo code on the details step: it is on the last one
  await expect(page.locator("#bt-code")).toBeHidden();
  // Next step: summary, then the donation just below, before paying
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-recap-titre")).toBeFocused();
  // Donation cards first, then the summary, then the promo code (no white card)
  const [yDons, yCode, yRecap] = await Promise.all([".bt-dons", "#bt-code", ".bt-recap"].map(sel => page.locator(sel).evaluate(e => e.getBoundingClientRect().top)));
  expect(yDons).toBeLessThan(yRecap);
  expect(yRecap).toBeLessThan(yCode);
  expect(await page.locator(".bt-code-promo").evaluate(e => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  // No title of its own: the field label says it; its texts aligned with the summary's
  await expect(page.getByLabel("Code promo (facultatif)")).toBeVisible();
  const gauche = sel => page.locator(sel).evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().left; });
  expect(Math.abs(await gauche(".bt-code-promo label") - await gauche("#bt-recap-titre"))).toBeLessThan(1.5);
  // Right under the summary's title, in grey: tickets are not refundable but can be transferred
  const mention = page.locator("#bt-mention");
  await expect(mention).toHaveText("Les billets ne sont pas remboursables mais peuvent être cédés.");
  expect(await mention.evaluate(e => [e.previousElementSibling?.id, getComputedStyle(e).color === getComputedStyle(document.querySelector(".bt-tarif-desc, .aide")).color])).toEqual(["bt-recap-titre", true]);
  expect((await mention.boundingBox()).y).toBeLessThan((await page.locator("#bt-recap-lignes").boundingBox()).y);
  expect(Math.abs(await gauche("#bt-mention") - await gauche("#bt-recap-titre"))).toBeLessThan(1.5);
  expect(Math.abs((await page.locator("#bt-code").boundingBox()).x - await gauche("#bt-recap-titre"))).toBeLessThan(1.5);
  await page.locator("#bt-code").fill("faux");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.locator("#bt-code-etat")).toHaveText("Ce code n'est pas valable.");
  await page.locator("#bt-code").fill("chorale");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.locator("#bt-code-etat")).toHaveText("Code CHORALE appliqué : −50 % sur Adulte.");
  // 600 + 300 (vin chaud) + 600 + 2000
  await expect(page.locator("#bt-total")).toHaveText("35 €");

  await expect(page.locator("#bt-p0-prenom")).toBeHidden();
  // Tickets at their full price, then one line for the promo code: 15 + 12 + 20 − 12
  await expect(page.locator("#bt-recap-lignes li")).toHaveCount(4);
  await expect(page.locator("#bt-recap-lignes li").nth(0)).toContainText("15 €");
  await expect(page.locator("#bt-recap-lignes li").nth(1)).toContainText("12 €");
  await expect(page.locator("#bt-recap-lignes li").nth(3)).toHaveText(/^Code promo CHORALE.*−50\s%\ssur Adulte.*−12\s€$/);
  await expect(page.locator("#bt-recap-lignes")).not.toContainText("Code CHORALE :");
  // Each line: participant first (in bold), then the tarif
  await expect(page.locator("#bt-recap-lignes li").nth(1)).toContainText(/^Paul Martin : Adulte/);
  await expect(page.locator("#bt-recap-lignes li").nth(1).locator("strong")).toHaveText("Paul Martin");
  await expect(page.locator("#bt-valider")).toHaveText("Valider et payer");
  await aDroite(page.locator("#bt-valider"));
  // Précédent: back to the details, still filled in
  await page.getByRole("button", { name: "← Précédent" }).click();
  await expect(page.locator("#bt-p1-prenom")).toHaveValue("Paul");
  await expect(page.locator("#bt-valider")).toHaveText("Suivant");
  await page.getByRole("button", { name: "Suivant" }).click();
  // Donation: cards, none by default; free amount in its own field
  const dons = page.getByRole("radio");
  await expect(dons).toHaveCount(6);
  await expect(page.getByRole("radio", { name: "Je ne souhaite pas soutenir la paroisse" })).toBeChecked();
  await expect(page.getByLabel("Montant du don (€)")).toBeHidden();
  // The amount suggested in the back-office (5 €) carries a badge, without being preselected
  await expect(page.locator(".bt-don-suggere")).toHaveCount(1);
  await expect(page.locator(".bt-don-suggere")).toContainText("5 €");
  await expect(page.locator(".bt-don-suggere .bt-don-badge")).toHaveText("Populaire");
  // On a computer, all the cards on one line
  if ((page.viewportSize()?.width || 0) >= 900) {
    const hauts = await page.locator(".bt-don-choix").evaluateAll(l => [...new Set(l.map(e => Math.round(e.getBoundingClientRect().top)))]);
    expect(hauts).toHaveLength(1);
  }
  // All the cards the same width
  const largeurs = await page.locator(".bt-don-choix").evaluateAll(l => [...new Set(l.map(e => Math.round(e.getBoundingClientRect().width)))]);
  expect(largeurs).toHaveLength(1);
  await expect(page.getByRole("radio", { name: /^5 €/ })).not.toBeChecked();
  await page.getByRole("radio", { name: "20 €" }).check();
  await expect(page.locator("#bt-total")).toHaveText("55 €");
  await page.getByRole("radio", { name: "Montant libre" }).check();
  await expect(page.getByLabel("Montant du don (€)")).toBeFocused();
  await expect(page.locator("#bt-total")).toHaveText("35 €");
  await page.getByRole("button", { name: "Valider et payer" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Indiquez un montant de don entre 1 € et 10 000 €, ou choisissez une autre option.");
  await page.getByLabel("Montant du don (€)").fill("5");
  await expect(page.locator("#bt-total")).toHaveText("40 €");
  expect(await audit(page)).toEqual([]);

  // La commande part, puis direction la page de paiement Stripe (simulée)
  const envoyees = [];
  await page.exposeFunction("__noter", a => envoyees.push(JSON.parse(a)));
  await page.evaluate(() => { const f = window.__billetApi.commander; window.__billetApi.commander = async (...a) => { await window.__noter(JSON.stringify(a)); return f(...a); }; });
  await page.route("https://checkout.stripe.com/**", r => r.fulfill({ contentType: "text/html", body: "<title>Stripe</title><h1>Paiement</h1>" }));
  await aDroite(page.getByRole("button", { name: "Valider et payer" }));
  await page.getByRole("button", { name: "Valider et payer" }).click();
  await expect(page).toHaveURL("https://checkout.stripe.com/c/pay/cs_simule_1");
  const [[, , p]] = envoyees;
  expect(p).toMatchObject({ code: "CHORALE", don_centimes: 500, payeur: { prenom: "Jeanne", nom: "Martin", email: "Jeanne@Example.org" } });
  expect(p.participants[0]).toMatchObject({ tarif_id: "t1", prenom: "Jeanne", options: ["o1"], reponses: { q1: "Noix" } });
  expect(p.participants[2]).toMatchObject({ tarif_id: "t3", montant_centimes: 2000 });
});

test("inscription gratuite (billetterie privée) : confirmée tout de suite", async ({ ouvrir, page }) => {
  await ouvrir("?e=retraite-des-servants&k=jeton-prive-retraite");
  await quantite(page, "Servant", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  await payeur(page);
  await page.locator("#bt-p0-prenom").fill("");
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Ce champ est obligatoire : « Prénom du participant ».");
  await expect(page.locator("#bt-p0-prenom")).toBeFocused();
  await page.locator("#bt-p0-prenom").fill("Jeanne");
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Valider l'inscription" }).click();
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");
  await expect(page.locator(".bt-suite-commande")).toContainText("jeanne@example.org");
  const etats = await page.evaluate(() => window.__billetS.participants.filter(p => p.commande_id.startsWith("cmd")).map(p => p.etat));
  expect(etats).toEqual(["valide"]);
  // Free order: the e-mail with the tickets is asked for once, with the order's secret link
  const jc = await page.evaluate(() => new URLSearchParams(location.search).get("c"));
  expect((await appels(page, "envoyerBillets")).map(a => a.arg)).toEqual([jc]);
  // Le lien secret (dans l'adresse) donne la commande
  const c = await page.evaluate(() => window.__billetApi.commande(new URLSearchParams(location.search).get("c")));
  expect(c).toMatchObject({ etat: "validee", total_centimes: 0, participants: [{ prenom: "Jeanne", nom: "Martin", tarif: "Servant" }] });
});

test("tarif « Ne pas demander nom et prénom » : ni nom ni question, options gardées, pas de QR code pour l'acheteur @mobile", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  const d = JSON.parse(JSON.stringify(data));
  // Free tickets: the order is confirmed at once; the question tied to the option must not be asked for this ticket
  Object.assign(d.tarifs.find(t => t.id === "t1"), { sans_nom: true, type: "gratuit", montant_centimes: 0 });
  Object.assign(d.tarifs.find(t => t.id === "t2"), { type: "gratuit", montant_centimes: 0 });
  Object.assign(d.options.find(o => o.id === "o1"), { type: "gratuit", prix_centimes: 0 });
  d.questions.find(q => q.id === "q1").obligatoire = true;
  d.billetteries.find(b => b.id === "b1").don_propose = false;
  await ouvrir("?e=concert-de-noel", { data: d });
  await quantite(page, "Adulte", 1);
  await quantite(page, "Enfant (moins de 12 ans)", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  // Ticket without a name last, though « Adulte » comes first in the list of tarifs
  const b1 = page.locator('.bt-billet[data-i="1"]');
  await expect(page.locator(".bt-billet > legend")).toHaveText(["Billet 1 · Enfant (moins de 12 ans)", "Billet 2 · Adulte"]);
  await expect(b1.locator(".bt-sans-nom")).toHaveText("Nous nous chargeons d'offrir cette place. Merci\u00a0!");
  await expect(b1.locator("input[type=text], input:not([type])")).toHaveCount(0);
  // The sentence is vertically centered in its card (no options here: alone in the card)
  const b2 = b1.locator(".bt-bloc");
  await b1.getByLabel(/Vin chaud/).evaluate(e => e.closest(".ba-cases").setAttribute("hidden", ""));
  const [bloc, texte] = await Promise.all([b2.boundingBox(), b1.locator(".bt-sans-nom").boundingBox()]);
  expect(Math.abs((texte.y - bloc.y) - (bloc.y + bloc.height - texte.y - texte.height))).toBeLessThanOrEqual(1);
  await b1.locator(".ba-cases").evaluate(e => e.removeAttribute("hidden"));
  await b1.getByLabel(/Vin chaud/).check();
  await expect(b1.locator("[data-question]")).toHaveCount(0);
  // The payer's names go to the first ticket that has names
  await payeur(page);
  await expect(page.locator("#bt-p0-prenom")).toHaveValue("Jeanne");
  expect(await audit(page)).toEqual([]);
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-recap-lignes li").nth(1)).toHaveText(/^Adulte\s*\+ Vin chaud/);
  await page.getByRole("button", { name: "Valider l'inscription" }).click();
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");
  // Sent without names or answers for the ticket without a name
  const [{ arg }] = await appels(page, "commander");
  expect(arg.p.participants[1]).toMatchObject({ tarif_id: "t1", prenom: "", nom: "", options: ["o1"], reponses: {} });
  // Stored under the tarif's name; no QR code for the buyer on that ticket
  const parts = await page.evaluate(() => window.__billetS.participants.filter(p => p.commande_id.startsWith("cmd")).map(p => [p.prenom, p.nom]));
  expect(parts).toEqual([["Jeanne", "Martin"], ["", "Adulte"]]);
  const c = await page.evaluate(() => window.__billetApi.commande(new URLSearchParams(location.search).get("c")));
  expect(c.participants.map(p => !!p.code_qr)).toEqual([false, true]);
});

test("tarif « Ne pas demander nom et prénom » avec son propre texte : affiché à la place des noms", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  const d = JSON.parse(JSON.stringify(data));
  Object.assign(d.tarifs.find(t => t.id === "t1"), { sans_nom: true, sans_nom_texte: "Offerte à une famille <b>" });
  await ouvrir("?e=concert-de-noel", { data: d });
  await quantite(page, "Adulte", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(page.locator(".bt-sans-nom")).toHaveText("Offerte à une famille <b>");
});

test("refus de la base affiché : plus assez de billets entre-temps @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=concert-de-noel");
  await quantite(page, "Enfant (moins de 12 ans)", 2);
  await page.getByRole("button", { name: "Réserver" }).click();
  await payeur(page);
  await page.locator("#bt-p1-prenom").fill("Paul");
  await page.locator("#bt-p1-nom").fill("Martin");
  await page.evaluate(() => { window.__billetS.tarifs.find(t => t.id === "t2").quantite_max = 2; });
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: /Valider et payer/ }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Il ne reste plus assez de billets « Enfant (moins de 12 ans) ».");
  // Summary step: only « ← Précédent » in the bottom bar
  await expect(page.locator(".bt-barre #bt-retour")).toBeHidden();
  // Retour au choix des billets, quantités gardées ; the button sits in the bottom bar, on the left, on one line
  await page.getByRole("button", { name: "← Précédent" }).click();
  const retour = page.locator(".bt-barre").getByRole("button", { name: "← Modifier le choix des billets" });
  await expect(retour).toBeVisible();
  const [r, v] = await Promise.all([retour.boundingBox(), page.locator("#bt-valider").boundingBox()]);
  expect(r.x).toBeLessThan(v.x);
  expect(Math.abs(r.y - v.y)).toBeLessThan(2);
  expect(await audit(page)).toEqual([]);
  await retour.click();
  await expect(page.getByLabel("Nombre de billets « Enfant (moins de 12 ans) »")).toHaveText("2");
});

test("vente fermée ou complète : pas de choix de billets", async ({ ouvrir, page }) => {
  await ouvrir("?e=veillee-complete");
  await expect(page.locator(".bt-qte")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Réserver" })).toHaveCount(0);
});

test("lien de commande inconnu", async ({ ouvrir, page }) => {
  await ouvrir("?c=0123456789abcdef0123456789abcdef0123456789abcdef");
  await expect(page.locator("h2")).toHaveText("Commande introuvable");
});

// Commande en attente de paiement, avec une session Stripe ouverte
const JETON = "ab".repeat(24);
function avecCommande(data, { payee = false, expire = 20 } = {}) {
  const d = JSON.parse(JSON.stringify(data));
  d.commandes.push({ id: "cx", numero: 1042, billetterie_id: "b1", etat: "en_attente", jeton: JETON, payeur_prenom: "Jeanne", payeur_nom: "Martin",
    payeur_email: "jeanne@example.org", total_centimes: 2400, reduction_centimes: 0, don_centimes: 0, expire_le: new Date(Date.now() + expire * 6e4).toISOString() });
  d.participants.push({ id: "px1", commande_id: "cx", tarif_id: "t1", prenom: "Jeanne", nom: "Martin", montant_centimes: 1200, etat: "en_attente" },
    { id: "px2", commande_id: "cx", tarif_id: "t1", prenom: "Paul", nom: "Martin", montant_centimes: 1200, etat: "en_attente" });
  d.paiements = [{ id: "pa1", commande_id: "cx", montant_centimes: 2400, etat: "en_attente", stripe_session: "cs_ok" }];
  d.stripe_payees = payee ? ["cs_ok"] : [];
  return d;
}

test("retour de Stripe : paiement confirmé, billets validés @mobile", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  await ouvrir("?c=" + JETON + "&paiement=ok", { data: avecCommande(data, { payee: true }) });
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");
  await expect(page.locator("#bt-confirmation")).toContainText("n° 1042");
  await expect(page).toHaveURL(new RegExp("\\?c=" + JETON + "$"));
  const etats = await page.evaluate(() => window.__billetS.participants.filter(p => p.commande_id === "cx").map(p => p.etat));
  expect(etats).toEqual(["valide", "valide"]);
  // Paid order: the e-mail is sent by the server when the payment is confirmed, not asked for by the page
  expect(await appels(page, "envoyerBillets")).toHaveLength(0);
  // No tickets nor summary on this page any more: the event's Infos pratiques, with its dates
  await expect(page.locator(".bt-ticket, .bt-recap, #bt-imprimer")).toHaveCount(0);
  const infos = page.locator(".bt-commande-infos");
  await expect(infos.locator("h2")).toHaveText("Infos pratiques");
  await expect(infos.locator("dt")).toHaveText(["Date", "Lieu", "Contact"]);
  await expect(infos.locator("dd").first()).toHaveText(/^[A-Z]\S+ \d+(er)? \S+ \d{4}, de 20 h à 22 h$/);
  await expect(infos.locator("dd").nth(1)).toContainText("1 place de l'Exemple");
  await expect(infos.getByRole("link", { name: "billetterie@example.org" })).toBeVisible();
  await expect(infos.locator("dd").nth(2)).toContainText("06 39 98 00 01");
  // Banner of the event on top, animated check, days left (event in 12 days)
  await expect(page.locator(".bt-banniere, .bt-tete").first()).toContainText("Chants de Noël");
  await expect(page.locator("#bt-confirmation .bt-coche")).toBeVisible();
  await expect(page.locator("#bt-rebours")).toHaveText(/^Plus que 1[12] jours\s!$/);
  // « Et maintenant ? »: e-mail, tickets, the day itself
  const suite = page.locator(".bt-suite-commande");
  await expect(suite.locator("h2")).toHaveText("Et maintenant ?");
  await expect(suite.locator("h3")).toHaveText(["Vos billets", "À l'entrée", "Le jour J"]);
  await expect(suite.locator("li").nth(0)).toContainText("Ils arrivent d'ici quelques minutes par e-mail à jeanne@example.org.");
  await expect(suite.locator("li").nth(2)).toContainText(/On vous attend le \S+ \d+(er)? \S+ \d{4} à 20 h, Église Saint-Exemple\./);
  // Route to the place, and a calendar file for the event
  await expect(page.getByRole("link", { name: "Itinéraire" })).toHaveAttribute("href", /google\.com\/maps\/search\/\?api=1&query=.*1%20place%20de%20l'Exemple.*69002%20Lyon/);
  const [fichier] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Ajouter à mon agenda" }).click()]);
  expect(fichier.suggestedFilename()).toBe("concert-de-noel.ics");
  const ics = require("fs").readFileSync(await fichier.path(), "utf8");
  expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
  expect(ics).toContain("SUMMARY:Concert de Noël\r\n");
  expect(ics).toMatch(/DTSTART:\d{8}T190000Z\r\nDTEND:\d{8}T210000Z/);
  expect(ics).toContain("LOCATION:Église Saint-Exemple\\, 1 place de l'Exemple\\, 69002 Lyon");
  expect(ics.split("\r\n").every(l => Buffer.byteLength(l) <= 75)).toBe(true);
  expect(await audit(page)).toEqual([]);
});

test("commande avec formules confirmée : infos pratiques avec les dates de l'événement @mobile", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  const d = JSON.parse(JSON.stringify(data));
  d.commandes.push({ id: "cy", numero: 1043, billetterie_id: "b5", etat: "validee", jeton: JETON, payeur_prenom: "Jeanne", payeur_nom: "Martin",
    payeur_email: "jeanne@example.org", total_centimes: 12000, reduction_centimes: 0, don_centimes: 0, expire_le: null });
  d.participants.push({ id: "py1", commande_id: "cy", tarif_id: "t11", prenom: "Jeanne", nom: "Martin", montant_centimes: 6000, etat: "valide" },
    { id: "py2", commande_id: "cy", tarif_id: "t17", prenom: "Paul", nom: "Martin", montant_centimes: 2500, etat: "valide" },
    { id: "py3", commande_id: "cy", tarif_id: "t12", prenom: "Luc", nom: "Martin", montant_centimes: 4000, etat: "valide" });
  d.options_choisies = [...(d.options_choisies || []), { participant_id: "py1", option_id: "o3", montant_centimes: 2000 }];
  await ouvrir("?c=" + JETON, { data: d });
  // Infos pratiques: the days of the formulas ordered, each once (Vendredi seul, Samedi + Dimanche twice), not the whole event
  const f = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
  const jour = n => { const x = new Date(); x.setDate(x.getDate() + n); return f.format(x).replace(/ 1 /, " 1er "); };
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  await expect(page.locator(".bt-commande-infos dt").first()).toHaveText("Dates");
  const lignes = (await page.locator(".bt-commande-infos dd").first().innerText()).split("\n");
  expect(lignes).toHaveLength(2);
  expect(lignes[0]).toMatch(new RegExp("^" + cap(jour(40)) + " \\d{4}, de 19 h à 23 h$"));
  expect(lignes[1]).toMatch(new RegExp("^Du " + jour(41) + " à 9 h au " + jour(42) + " \\d{4} à 17 h$"));
  await expect(page.locator(".bt-suite-commande li").last()).toContainText("On vous attend le " + jour(40));
  // Only Samedi + Dimanche: Friday is not mentioned
  await expect(page.locator(".bt-recap, .bt-ticket")).toHaveCount(0);
});

test("commande d'une seule formule : seulement ses jours dans les infos pratiques", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  const d = JSON.parse(JSON.stringify(data));
  d.commandes.push({ id: "cz", numero: 1044, billetterie_id: "b5", etat: "validee", jeton: JETON, payeur_prenom: "Jeanne", payeur_nom: "Martin",
    payeur_email: "jeanne@example.org", total_centimes: 6000, reduction_centimes: 0, don_centimes: 0, expire_le: null });
  d.participants.push({ id: "pz1", commande_id: "cz", tarif_id: "t11", prenom: "Jeanne", nom: "Martin", montant_centimes: 6000, etat: "valide" });
  await ouvrir("?c=" + JETON, { data: d });
  const f = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
  const jour = n => { const x = new Date(); x.setDate(x.getDate() + n); return f.format(x).replace(/ 1 /, " 1er "); };
  await expect(page.locator(".bt-commande-infos dt").first()).toHaveText("Date");
  await expect(page.locator(".bt-commande-infos dd").first()).toHaveText(new RegExp("^Du " + jour(41) + " à 9 h au " + jour(42) + " \\d{4} à 17 h$"));
  await expect(page.locator(".bt-commande-infos dd").first()).not.toContainText(jour(40));
});

test("paiement abandonné : la commande attend, le bouton relance le paiement", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  await ouvrir("?c=" + JETON, { data: avecCommande(data) });
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Commande en attente de paiement");
  await expect(page.locator(".bt-ticket")).toHaveCount(0); // no QR before payment
  await expect(page.locator(".bt-coche, .bt-suite-commande, #bt-rebours")).toHaveCount(0);
  await page.route("https://checkout.stripe.com/**", r => r.fulfill({ contentType: "text/html", body: "<title>Stripe</title>" }));
  await aDroite(page.getByRole("button", { name: "Payer 24 € par carte" }));
  await page.getByRole("button", { name: "Payer 24 € par carte" }).click();
  await expect(page).toHaveURL(/checkout\.stripe\.com\/c\/pay\/cs_simule_2$/);
});

test("« Vider la commande » : la commande en attente est annulée, places libérées, retour à la première page vide @mobile", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  await ouvrir("?c=" + JETON, { data: avecCommande(data) });
  // A choice kept in the browser for this event (another visit): cleared too
  await page.evaluate(() => sessionStorage.setItem("billet:concert-de-noel:", JSON.stringify({ quantites: { t1: 3 } })));
  // The fake server's state is reset on each page load: what it ends with is kept aside
  await page.evaluate(() => {
    const api = window.__billetApi, f = api.viderCommande;
    api.viderCommande = async j => {
      const r = await f.call(api, j), S = window.__billetS, c = S.commandes.find(x => x.jeton === j);
      sessionStorage.setItem("test:fin", JSON.stringify({ commande: c.etat, participants: S.participants.filter(x => x.commande_id === c.id).map(x => x.etat),
        paiements: S.paiements.filter(x => x.commande_id === c.id).map(x => x.etat) }));
      return r;
    };
  });
  // Secondary button, on the left; « Payer » stays the main one, on the right
  const vider = page.getByRole("button", { name: "Vider la commande" });
  await expect(vider).toHaveClass(/btn-ghost/);
  expect((await vider.boundingBox()).x).toBeLessThan((await page.locator("#bt-payer").boundingBox()).x);
  expect(await audit(page)).toEqual([]);
  await vider.click();
  await expect(page).toHaveURL(/\?e=concert-de-noel$/);
  await expect(page.locator("#bt-tarifs")).toBeVisible();
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem("test:fin")))).toEqual({ commande: "annulee", participants: ["annule", "annule"], paiements: ["refuse"] });
  // The event page starts again from an empty choice (the 3 tickets kept before are gone)
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem("billet:concert-de-noel:")) || "{}").quantites || {}).toEqual({});
  await expect(page.getByLabel("Nombre de billets « Adulte »")).toHaveText("0");
});

test("« Vider la commande » d'une commande payée entre-temps : elle est confirmée, pas vidée", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  await ouvrir("?c=" + JETON, { data: avecCommande(data, { payee: true }) });
  await page.getByRole("button", { name: "Vider la commande" }).click();
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Merci, c'est confirmé !");
  await expect(page).toHaveURL(/\?c=/);
});

test("réservation expirée : plus de paiement possible", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  await ouvrir("?c=" + JETON, { data: avecCommande(data, { expire: -5 }) });
  await expect(page.locator("#bt-confirmation h2")).toHaveText("Commande expirée");
  await expect(page.locator("#bt-payer")).toHaveCount(0);
});

test("option avec une icône : en or devant son nom dans le formulaire @mobile", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  const d = JSON.parse(JSON.stringify(data));
  d.options.find(o => o.id === "o1").icone = "coffee";
  await ouvrir("?e=concert-de-noel", { data: d });
  await quantite(page, "Adulte", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  const option = page.locator(".bt-billet").first().locator("label", { hasText: "Vin chaud" });
  await expect(option.locator("svg.ic-or")).toHaveCount(1);
  await expect(option.getByRole("checkbox", { name: /Vin chaud/ })).toBeVisible();
});

test("questions posées au payeur, aux participants, ou aux deux : chacune dans son bloc @mobile", async ({ ouvrir, page }) => {
  const { data } = require("./helpers");
  const d = JSON.parse(JSON.stringify(data));
  d.questions.push(
    { id: "qp", billetterie_id: "b1", intitule: "Comment nous avez-vous connus ?", type: "liste", valeurs: ["Paroisse", "Amis"], obligatoire: true, cible: "payeur", ordre: 2, tarif_ids: [], option_ids: [] },
    { id: "qt", billetterie_id: "b1", intitule: "Ville", type: "texte_court", cible: "tous", ordre: 3, tarif_ids: ["t1"], option_ids: [] });
  await ouvrir("?e=concert-de-noel", { data: d });
  await quantite(page, "Adulte", 2);
  await page.getByRole("button", { name: "Réserver" }).click();
  await payeur(page);
  const coord = page.locator(".bt-payeur");
  // Payer: their own question and the shared one, once
  await expect(coord.getByLabel("Comment nous avez-vous connus ?")).toBeVisible();
  await expect(coord.getByLabel(/^Ville/)).toBeVisible();
  // Each participant: only the shared one
  for (const i of [0, 1]) {
    const b = page.locator('.bt-billet[data-i="' + i + '"]');
    await expect(b.getByLabel(/^Ville/)).toBeVisible();
    await expect(b.getByLabel("Comment nous avez-vous connus ?")).toHaveCount(0);
  }
  await page.locator("#bt-p1-prenom").fill("Paul");
  await page.locator("#bt-p1-nom").fill("Martin");
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.locator("#bt-erreur")).toHaveText("Ce champ est obligatoire : « Comment nous avez-vous connus ? ».");
  await coord.getByLabel("Comment nous avez-vous connus ?").selectOption("Amis");
  await coord.getByLabel(/^Ville/).fill("Lyon");
  await page.locator('.bt-billet[data-i="1"]').getByLabel(/^Ville/).fill("Bron");
  expect(await audit(page)).toEqual([]);
  const envoyees = [];
  await page.exposeFunction("__noter", a => envoyees.push(JSON.parse(a)));
  await page.evaluate(() => { const f = window.__billetApi.commander; window.__billetApi.commander = async (...a) => { await window.__noter(JSON.stringify(a)); return f(...a); }; });
  await page.route("https://checkout.stripe.com/**", r => r.fulfill({ contentType: "text/html", body: "<title>Stripe</title>" }));
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Valider et payer" }).click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  const [[, , p]] = envoyees;
  expect(p.payeur.reponses).toEqual({ qp: "Amis", qt: "Lyon" });
  expect(p.participants[0].reponses).toEqual({});
  expect(p.participants[1].reponses).toEqual({ qt: "Bron" });
});

test("bande des boutons : à la suite du contenu s'il tient dans l'écran, collée en bas sinon, à la largeur du contenu @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=concert-de-noel");
  await quantite(page, "Adulte", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  await payeur(page);
  const mesure = () => page.evaluate(() => {
    const b = document.querySelector(".bt-barre").getBoundingClientRect(), f = document.querySelector("#bt-form").getBoundingClientRect();
    const pas = [...document.querySelectorAll("#bt-form .bt-pas")].find(x => !x.hidden).getBoundingClientRect();
    return { haut: b.top, bas: b.bottom, gauche: b.left, droite: b.right, fg: f.left, fd: f.right, finContenu: pas.bottom, ecran: innerHeight };
  });
  // Tall screen: the form fits, the band follows the content (not at the bottom of the screen)
  await page.setViewportSize({ width: page.viewportSize().width, height: 2400 });
  let m = await mesure();
  expect(m.haut - m.finContenu).toBeGreaterThan(0);
  expect(m.haut - m.finContenu).toBeLessThan(40);
  expect(m.bas).toBeLessThan(m.ecran - 40);
  expect([Math.round(m.gauche), Math.round(m.droite)]).toEqual([Math.round(m.fg), Math.round(m.fd)]);
  // Short screen: the form is longer, the band stays at the bottom of the screen
  await page.setViewportSize({ width: page.viewportSize().width, height: 500 });
  await page.evaluate(() => window.scrollTo(0, 0));
  m = await mesure();
  expect(Math.round(m.bas)).toBe(m.ecran);
  // Scrolled to the end: back after the content, the last field not hidden behind it
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  m = await mesure();
  expect(m.finContenu).toBeLessThanOrEqual(m.haut);
});

test("une adresse par étape : retour du navigateur, rechargement, lien direct sans commande @mobile", async ({ ouvrir, page }) => {
  await ouvrir("?e=concert-de-noel");
  await expect(page).not.toHaveURL(/#/);
  await quantite(page, "Adulte", 2);
  await page.getByRole("button", { name: "Réserver" }).click();
  await expect(page).toHaveURL(/\?e=concert-de-noel#coordonnees$/);
  await expect(page).toHaveTitle(/^Vos coordonnées – Concert de Noël/);
  await payeur(page);
  await page.locator("#bt-p1-prenom").fill("Paul");
  await page.locator("#bt-p1-nom").fill("Martin");
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page).toHaveURL(/#recapitulatif$/);
  await expect(page).toHaveTitle(/^Récapitulatif – /);
  await page.getByRole("radio", { name: "20 €" }).check();

  // Back: the details, as typed; back again: the tickets, as chosen
  await page.goBack();
  await expect(page).toHaveURL(/#coordonnees$/);
  await expect(page.locator("#bt-recap-titre")).toBeHidden();
  await expect(page.locator("#bt-p1-prenom")).toHaveValue("Paul");
  await page.goBack();
  await expect(page).not.toHaveURL(/#/);
  await expect(page.getByLabel("Nombre de billets « Adulte »")).toHaveText("2");
  await page.goForward();
  await expect(page.locator("#bt-payeur-email")).toHaveValue("Jeanne@Example.org");
  await page.goForward();
  await expect(page.locator("#bt-recap-titre")).toBeVisible();
  await expect(page.locator("#bt-total")).toHaveText("44 €");

  // Reload on a step: same step, same basket, same entries
  await page.reload();
  await expect(page).toHaveURL(/#recapitulatif$/);
  await expect(page.locator("#bt-recap-titre")).toBeVisible();
  await expect(page.getByRole("radio", { name: "20 €" })).toBeChecked();
  await expect(page.locator("#bt-total")).toHaveText("44 €");
  await expect(page.getByRole("button", { name: "Valider et payer" })).toBeVisible();
});

test("lien direct vers une étape dont il manque les prérequis : première étape valable", async ({ ouvrir, page }) => {
  // Empty basket: back to the choice of tickets
  await ouvrir("?e=concert-de-noel#recapitulatif");
  await expect(page).not.toHaveURL(/#/);
  await expect(page.getByRole("button", { name: "Réserver" })).toBeVisible();
  // Details missing: the summary falls back to the details step
  await quantite(page, "Adulte", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  await page.evaluate(() => { location.hash = "recapitulatif"; });
  await expect(page).toHaveURL(/#coordonnees$/);
  await expect(page.locator("#bt-payeur-prenom")).toBeVisible();
  // Formula steps: no formula chosen, back to the first step
  await page.goto(page.url().replace(/\?.*$/, "?e=rassemblement-de-printemps#options"));
  await expect(page).not.toHaveURL(/#/);
  await expect(page.locator("#bt-etape-formule")).toBeVisible();
  await page.locator(".bt-formule").first().locator("input").check();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page).toHaveURL(/#billets$/);
  await expect(page).toHaveTitle(/^Choix des billets – /);
  await page.goBack();
  await expect(page.locator("#bt-etape-formule")).toBeVisible();
  await expect(page.locator(".bt-formule").first().locator("input")).toBeChecked();
  await page.goForward();
  await expect(page.locator("#bt-etape-tarif")).toBeVisible();
});

test("erreurs de saisie en toast : bouton Fermer, disparition après 6 s, champ fautif marqué @mobile", async ({ ouvrir, page }) => {
  await page.clock.install();
  await ouvrir("?e=concert-de-noel");
  await page.getByRole("button", { name: "Réserver" }).click();
  const toast = page.getByRole("alert");
  await expect(toast).toContainText("Choisissez au moins un billet.");
  await expect(toast).toBeInViewport();
  await toast.getByRole("button", { name: "Fermer" }).click();
  await expect(toast).toBeHidden();

  await quantite(page, "Adulte", 1);
  await page.getByRole("button", { name: "Réserver" }).click();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(toast).toContainText("Ce champ est obligatoire : « Prénom ».");
  // No error band left in the page; the field keeps the focus and a red outline until it is changed
  await expect(page.locator("#bt-form .ba-erreur")).toHaveCount(0);
  await expect(page.locator("#bt-payeur-prenom")).toBeFocused();
  await expect(page.locator("#bt-payeur-prenom")).toHaveAttribute("aria-invalid", "true");
  await page.clock.fastForward(5000);
  await expect(toast).toBeVisible();
  await page.clock.fastForward(1500);
  await expect(toast).toBeHidden();
  await page.locator("#bt-payeur-prenom").fill("Jeanne");
  await expect(page.locator("#bt-payeur-prenom")).not.toHaveAttribute("aria-invalid", "true");
  // Correcting the field also closes its message, without waiting 6 s
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(toast).toContainText("Ce champ est obligatoire : « Nom ».");
  await page.locator("#bt-payeur-nom").fill("Martin");
  await expect(toast).toBeHidden();
});
