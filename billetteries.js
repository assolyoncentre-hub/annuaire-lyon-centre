// Onglet « Billetteries » de l'administration : tableau de bord des événements vendus sur HelloAsso.
// Les chiffres viennent de la fonction « billetteries » (api.billetteries), qui garde les clés API HelloAsso et ne fait
// que lire : rien n'est modifié chez HelloAsso, rien n'est conservé ici. Montants en centimes.

let bil;                   // liste : { organisation, billetteries, lu_le } (undefined : pas encore demandée, null : en cours)
let bilDetail = null;      // billetterie ouverte : { slug, data } (data null pendant le chargement)
let bilErreur = null;      // { message, nonConfigure }
let bilCherche = "";       // recherche dans les participants
const BIL_SECRETS = "https://supabase.com/dashboard/project/xhjmmzounimrfshlihhx/functions/secrets";
const BIL_CLES = "https://admin.helloasso.com/association-lyon-centre/integrations";

const bilEuros = c => ((c || 0) / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: (c || 0) % 100 ? 2 : 0 });
const bilJour = d => d ? new Date(d).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long", year: "numeric" }) : "";
// Du … au … (un seul jour : la date seule)
function bilDates(b) {
  if (!b.debut) return "Date non précisée";
  const d = bilJour(b.debut), f = bilJour(b.fin);
  return !b.fin || d === f ? d : "Du " + d + " au " + f;
}
const BIL_ETATS = { publiee: ["Publiée", "ok"], privee: ["Privée", "bleu"], brouillon: ["Brouillon", "gris"], desactivee: ["Désactivée", "gris"] };
const bilEtat = e => { const [l, c] = BIL_ETATS[e] || [e, "gris"]; return '<span class="en-why ' + c + '">' + esc(l) + "</span>"; };
const bilPluriel = (n, un, plus) => n + " " + (n > 1 ? plus : un);
const bilQui = l => [l.prenom, l.nom].filter(Boolean).join(" ") || [l.payeur?.prenom, l.payeur?.nom].filter(Boolean).join(" ") || "Sans nom";

function bilCharger(slug) {
  bilErreur = null;
  if (slug) {
    bilDetail = { slug, data: null }; bilCherche = "";
    api.billetteries(slug).then(d => { if (bilDetail?.slug === slug) bilDetail.data = d; }, bilEchec).finally(bilAfficher);
  } else {
    bil = null;
    api.billetteries().then(d => { bil = d; }, e => { bil = undefined; bilEchec(e); }).finally(bilAfficher);
  }
  bilAfficher();
}
function bilEchec(e) { bilErreur = { message: e.message || String(e), nonConfigure: !!e.nonConfigure }; if (bilDetail && !bilDetail.data) bilDetail = null; }
function bilAfficher() { if (adminTab === "billetteries" && !$("admin-body").hidden) renderBilletteries(); }

const bilCarte = (n, l, c = "") => '<li><div class="en-carte ' + c + '"><span class="n">' + n + '</span><span class="l">' + esc(l) + "</span></div></li>";

function renderBilletteries() {
  const el = $("admin-list");
  el.classList.add("no-drag");
  if (bilErreur?.nonConfigure) {
    el.innerHTML = '<div class="en"><div class="en-depot"><span class="en-ico">' + EN_BOUCLIER + "</span><h2>Connecter HelloAsso</h2>" +
      "<p>" + esc(bilErreur.message) + " Elles restent sur le serveur : elles ne passent jamais par cette page ni par le code du site.</p>" +
      '<ol class="bi-etapes"><li>Dans HelloAsso, <a href="' + BIL_CLES + '" target="_blank" rel="noopener">Mon compte → Intégrations et API</a> : copiez l\'identifiant (Client ID) et la clé secrète (Client Secret).</li>' +
      '<li>Dans Supabase, <a href="' + BIL_SECRETS + '" target="_blank" rel="noopener">Edge Functions → Secrets</a> : ajoutez <code>HELLOASSO_CLIENT_ID</code> et <code>HELLOASSO_CLIENT_SECRET</code> avec ces valeurs.</li>' +
      "<li>Revenez ici et cliquez sur « Réessayer ».</li></ol>" +
      '<button type="button" class="btn btn-primary btn-sm" data-bi="actualiser">Réessayer</button></div></div>';
    return;
  }
  const erreur = bilErreur ? '<p class="en-erreur" role="alert">' + esc(bilErreur.message) + ' <button type="button" class="link-btn" data-bi="actualiser">Réessayer</button></p>' : "";
  if (bilDetail) return bilRenderDetail(el, erreur);
  if (bil === undefined && !bilErreur) return bilCharger();
  if (!bil) { el.innerHTML = '<div class="en">' + (erreur || '<p class="bi-attente" role="status">Lecture des billetteries sur HelloAsso…</p>') + "</div>"; return; }

  bilRenderIndicateurs(el, erreur);
}

// ——— Indicateurs : sélection de 1 à n conférences, chiffres calculés sur la sélection ———
let bilSel = null;           // slugs cochés (null : toutes, au premier affichage)
let bilVue = "billets";     // indicateurs en nombre de billets ou en recettes (euros)
let bilMode = "participants";
let bilStats = new Map();    // chiffres des conférences affichées : slug → stats (tableau d'une carte) // fidélité comptée par participant (prénom et nom) ou par payeur (e-mail)
const bilDonnees = {};       // détail de chaque conférence, chargé à la demande : slug → données (null : en cours)
// Couleur de chaque conférence (ordre fixe, par date, jamais selon la sélection)
const BIL_COULEURS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];
const bilCourt = t => t.replace(/^conf[ée]rence lyon centre\s*/i, "").replace(/^[–-]\s*/, "") || t;
// Année de l'édition (titre de chaque chaîne), à défaut le nom court
const bilAnnee = t => (t.match(/\b(19|20)\d\d\b/) || [bilCourt(t)])[0];
const bilOrdre = () => [...bil.billetteries].sort((a, b) => (b.debut || "9").localeCompare(a.debut || "9")); // la plus récente en tête
const bilCouleur = slug => { const o = [...bil.billetteries].sort((a, b) => (a.debut || "9").localeCompare(b.debut || "9")).findIndex(b => b.slug === slug); return BIL_COULEURS[o % BIL_COULEURS.length]; };

function bilChargerDonnees(slugs) {
  for (const slug of slugs) if (!(slug in bilDonnees)) {
    bilDonnees[slug] = null;
    api.billetteries(slug).then(d => { bilDonnees[slug] = d; }, e => { delete bilDonnees[slug]; bilErreur = { message: e.message || String(e) }; }).finally(bilAfficher);
  }
}

function bilRenderIndicateurs(el, erreur) {
  const toutes = bilOrdre();
  if (!toutes.length) { el.innerHTML = '<div class="en">' + erreur + '<div class="empty">Aucune conférence sur HelloAsso.</div></div>'; return; }
  bilSel ||= new Set(toutes.map(b => b.slug));
  for (const k of [...bilSel]) if (!toutes.some(b => b.slug === k)) bilSel.delete(k);
  if (!bilSel.size) bilSel.add(toutes[0].slug);
  const choisies = toutes.filter(b => bilSel.has(b.slug));
  // Édition précédente de chaque conférence cochée (la conférence datée juste avant elle, cochée ou non), pour la fidélité
  const precedente = b => b.debut ? toutes.slice(toutes.indexOf(b) + 1).find(x => x.debut && x.debut < b.debut) : null;
  const utiles = [...new Set(choisies.flatMap(b => [b, precedente(b)]).filter(Boolean))];
  bilChargerDonnees(utiles.map(b => b.slug));
  const pret = utiles.every(b => bilDonnees[b.slug]);

  const puces = '<div class="bi-choix" role="group" aria-label="Conférences à comparer">' + toutes.map(b =>
    '<button type="button" class="chip" data-bi-sel="' + esc(b.slug) + '" aria-pressed="' + bilSel.has(b.slug) + '" style="--c:' + bilCouleur(b.slug) + '"><span class="dot"></span>' + esc(bilCourt(b.titre)) + "</button>").join("") + "</div>";
  if (!pret) { el.innerHTML = '<div class="en">' + erreur + puces + '<p class="bi-attente" role="status">Calcul des indicateurs…</p></div>'; return; }

  // Billets valides (payés ou inscrits à la main) de chaque conférence, en trois parts dont la somme fait le total :
  // invitation = billet à 0 € ; réduction = billet payant avec un code promo ou un prix (hors options) inférieur au plein tarif ;
  // payant = le reste. Plein tarif = le prix payé par le plus grand nombre de billets (la plupart des billets sont au plein
  // tarif) : un tarif plus cher et rare (soutien, pass complet) ne fait pas passer tous les autres pour des réductions
  const chiffres = b => {
    const d = bilDonnees[b.slug], billets = d.lignes.filter(l => l.type === "billet" && l.etat !== "annule");
    const dons = d.lignes.filter(l => l.type === "don" && l.etat !== "annule");
    const prix = l => l.montant - (l.options || []).reduce((s, o) => s + (o.montant || 0), 0);
    const nb = new Map();
    for (const l of billets) if (l.montant > 0) nb.set(prix(l), (nb.get(prix(l)) || 0) + 1);
    const plein = [...nb].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0; // à égalité, le plus cher
    const reduit = l => l.montant > 0 && (!!l.code || prix(l) < plein);
    const invitations = billets.filter(l => !(l.montant > 0)).length, reductions = billets.filter(reduit).length;
    // Recettes (centimes, options comprises) des mêmes parts, plus les dons : le total est le « collecté » de HelloAsso ;
    // une invitation ne rapporte rien
    const somme = ls => ls.reduce((t, l) => t + (l.montant > 0 ? l.montant : 0), 0);
    const euros = { reductions: somme(billets.filter(reduit)), dons: somme(dons) };
    euros.payants = somme(billets) - euros.reductions; euros.invitations = 0; euros.total = euros.payants + euros.reductions + euros.dons;
    // Part de chaque billet, pour le tableau qui explique une carte
    const part = l => !(l.montant > 0) ? "invitations" : reduit(l) ? "reductions" : "payants";
    return { b, billets, dons, payants: billets.length - invitations - reductions, reductions, invitations, euros, part, plein };
  };
  const stats = choisies.map(b => { const p = precedente(b); return { ...chiffres(b), prec: p ? chiffres(p) : null }; });
  bilStats = new Map(stats.map(s => [s.b.slug, s]));
  el.innerHTML = '<div class="en">' + erreur + puces + bilChaine(stats) + bilFidelite(stats) + bilOrigine(stats) + bilRythme(stats) + bilTarifs(stats) + "</div>";
}

const bilNb = n => n.toLocaleString("fr-FR");
const bilPart = (n, sur) => sur ? Math.round(n * 100 / sur) + " %" : "–";

// La chaîne : billets HelloAsso = payants + avec réduction + invitations, par conférence cochée ; en billets ou en recettes
function bilChaine(stats) {
  const recettes = bilVue === "recettes", val = n => recettes ? bilEuros(n) : bilNb(n);
  // Chaque carte ouvre le tableau des billets qu'elle compte
  const maillon = (slug, cle, n, l, part, c = "", couleur) => '<li><button type="button" class="en-carte ' + c + '" data-bi-carte="' + esc(slug) + '" data-bi-part="' + cle + '" aria-haspopup="dialog"' +
    (couleur ? ' style="--c:' + couleur + '"' : "") + '><span class="n">' + esc(val(n)) + '</span><span class="l">' + l + (part ? " · " + part : "") + "</span></button></li>";
  // Une chaîne par conférence cochée, la plus récente en tête ; son nom ouvre son détail (tarifs, participants, export)
  const chaine = s => {
    const v = recettes ? s.euros : s, total = recettes ? s.euros.total : s.billets.length;
    return '<div class="bi-conf"><button type="button" class="bi-conf-t" data-bi-ouvrir="' + esc(s.b.slug) + '"><span class="bi-pt-c" style="--c:' + bilCouleur(s.b.slug) + '"></span><b title="' + esc(bilCourt(s.b.titre)) + '">' + esc(bilAnnee(s.b.titre)) + "</b></button>" +
      '<ol class="bi-chaine" aria-label="' + esc(bilCourt(s.b.titre)) + ' : ' + (recettes ? "recettes" : "billets") + ' HelloAsso, dont payants, dont avec réduction, ' + (recettes ? "dont dons" : "dont invitations") + '">' +
      maillon(s.b.slug, "total", total, recettes ? "Recettes HelloAsso" : "Billets HelloAsso", "", "conf", bilCouleur(s.b.slug)) +
      maillon(s.b.slug, "payants", v.payants, "Payants", v.payants ? bilPart(v.payants, total) : "") +
      maillon(s.b.slug, "reductions", v.reductions, "Avec réduction", "") +
      // Les invitations ne rapportent rien : en revenu, la carte des dons les remplace
      (recettes ? maillon(s.b.slug, "dons", v.dons, "Dons", v.dons ? bilPart(v.dons, total) : "")
        : maillon(s.b.slug, "invitations", v.invitations, "Invitations", v.invitations ? bilPart(v.invitations, total) : "")) + "</ol></div>";
  };
  // Interrupteur : à gauche Billets, à droite Recettes (activé)
  const bascule = '<button type="button" class="bi-switch" role="switch" aria-checked="' + recettes + '" aria-label="Afficher le revenu plutôt que le nombre de billets" data-bi-vue>' +
    '<span class="g">Nombre</span><span class="piste" aria-hidden="true"><span class="pouce"></span></span><span class="d">Revenu</span></button>';
  return '<section class="en-sec" id="bi-chaine"><div class="en-sec-t"><div><h2>' + "Billetterie" + "</h2></div>" + bascule + "</div>" +
    stats.map(chaine).join("") +
    // Explications en pied de section, sous un séparateur
    '<p class="bi-pied">' + (recettes ? "Montants payés pour les billets (options comprises) et les dons, sans les annulés : le total est le montant collecté annoncé par HelloAsso. " : "Billets payés ou inscrits à la main, sans les annulés. ") +
    "Payant : au plein tarif ; avec réduction : code promo ou tarif moins cher" + (recettes ? "." : " ; invitation : billet à 0 €.") + "</p></section>";
}

// Fidélité : d'une édition à la précédente (la conférence datée juste avant), combien reviennent. Une même personne est
// reconnue comme dans l'import Enoria (enNorm : sans majuscules, accents, tirets, apostrophes ni espaces en trop), et en plus :
// - participants : prénom et nom dans n'importe quel ordre (« GARNIER Antoine » = « Antoine Garnier »), ou, avec le même
//   e-mail de payeur, un nom à deux lettres près (faute de frappe : « Matthieu » / « Mathieu », « Delaforêt » / « de Laforêt ») ;
// - payeurs : même e-mail (majuscules ignorées) ou même nom, et un payeur compte une fois, quel que soit son nombre de billets.
const bilMots = (...v) => enNorm(v.join(" ")).split(" ").filter(Boolean);
function bilEcart(a, b) { // distance d'édition (Levenshtein), arrêtée au-delà de 2
  if (Math.abs(a.length - b.length) > 2) return 3;
  let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const q = [i];
    for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = q;
  }
  return p[b.length];
}
// Une personne : ses clés (nom aux mots triés, e-mail), et pour les fautes de frappe son nom collé et l'e-mail du payeur
function bilPersonne(l) {
  const mail = String(l.payeur?.email || "").trim().toLowerCase();
  const mots = bilMode === "payeurs" ? bilMots(l.payeur?.prenom, l.payeur?.nom) : bilMots(l.prenom, l.nom);
  const cles = new Set(mots.length ? ["n:" + [...mots].sort().join(" ")] : []);
  if (bilMode === "payeurs" && mail) cles.add("m:" + mail);
  return cles.size ? { cles, mails: new Set(mail ? [mail] : []), noms: new Set(mots.length ? [mots.join("")] : []) } : null;
}
const bilMeme = (a, b) => [...a.cles].some(k => b.cles.has(k)) || (bilMode !== "payeurs" && [...a.mails].some(m => b.mails.has(m)) &&
  [...a.noms].some(x => [...b.noms].some(y => Math.min(x.length, y.length) >= 6 && bilEcart(x, y) <= 2)));
// Personnes distinctes d'une édition : les billets d'une même personne regroupés
function bilPersonnes(billets) {
  const gr = [];
  for (const l of billets) {
    const p = bilPersonne(l);
    if (!p) continue;
    const g = gr.find(x => bilMeme(x, p));
    if (g) for (const k of ["cles", "mails", "noms"]) p[k].forEach(v => g[k].add(v)); else gr.push(p);
  }
  return gr;
}
function bilFidelite(stats) {
  if (stats.length < 2) return ""; // une comparaison : au moins deux conférences cochées
  const mot = bilMode === "payeurs" ? "payeurs" : "participants";
  // Interrupteur : à gauche Participants, à droite Payeurs (activé)
  const bascule = '<button type="button" class="bi-switch" role="switch" aria-checked="' + (bilMode === "payeurs") + '" aria-label="Compter par payeur plutôt que par participant" data-bi-mode>' +
    '<span class="g">Participants</span><span class="piste" aria-hidden="true"><span class="pouce"></span></span><span class="d">Payeurs</span></button>';
  const titre = '<section class="en-sec" id="bi-fidelite"><div class="en-sec-t"><div><h2>Fidélité</h2><p>' +
    (bilMode === "payeurs" ? "Payeurs (par e-mail ou nom) déjà venus à l'édition précédente, et nouveaux." : "Participants (par prénom et nom, fautes de frappe comprises) déjà venus à l'édition précédente, et nouveaux.") + "</p></div>" + bascule + "</div>";
  // Éditions de la sélection, de la plus ancienne à la plus récente
  const ed = [...stats].reverse().map(s => {
    const ici = bilPersonnes(s.billets), avant = s.prec ? bilPersonnes(s.prec.billets) : null;
    const revenus = avant ? ici.filter(p => avant.some(q => bilMeme(p, q))).length : 0;
    return { s, total: ici.length, revenus, nouveaux: ici.length - revenus, avant: avant?.length, taux: avant ? bilPart(revenus, avant.length) : null };
  });
  const maxN = Math.max(1, ...ed.map(e => e.total));
  const W = matchMedia("(max-width: 520px)").matches ? 380 : 720, H = 260, g = 10, h = 26, b = 44;
  const slot = (W - 2 * g) / ed.length, larg = Math.min(80, slot * .5), Y = n => (H - b - h) * n / maxN;
  const entre = (e, i) => e.taux && i > 0 && e.s.prec?.b?.slug === ed[i - 1].s.b.slug;
  const barres = ed.map((e, i) => {
    const x = g + slot * i + (slot - larg) / 2, c = bilCouleur(e.s.b.slug), cx = x + larg / 2, bas = H - b;
    const hr = Y(e.revenus), hn = Y(e.nouveaux), nb = (n, y, hh, cl) => hh >= 16 && e.revenus && e.nouveaux ? '<text x="' + cx + '" y="' + (y + hh / 2 + 4) + '" text-anchor="middle" class="' + cl + '">' + bilNb(n) + "</text>" : "";
    return '<rect x="' + x + '" y="' + (bas - hr) + '" width="' + larg + '" height="' + hr + '" style="fill:' + c + '"/>' + nb(e.revenus, bas - hr, hr, "bi-dans") +
      '<rect x="' + x + '" y="' + (bas - hr - hn) + '" width="' + larg + '" height="' + hn + '" style="fill:' + c + '" fill-opacity=".3"/>' + nb(e.nouveaux, bas - hr - hn, hn, "bi-haut") +
      '<text x="' + cx + '" y="' + (bas - hr - hn - 8) + '" text-anchor="middle" class="bi-haut">' + bilNb(e.total) + "</text>" +
      '<text x="' + cx + '" y="' + (bas + 16) + '" text-anchor="middle" class="bi-haut">' + esc(bilAnnee(e.s.b.titre)) + "</text>" +
      (entre(e, i) ? "" : '<text x="' + cx + '" y="' + (bas + 32) + '" text-anchor="middle">' + (e.taux ? esc(e.taux + " reviennent") : "1re édition") + "</text>");
  }).join("");
  // Taux de retour entre deux barres quand l'édition précédente est la barre de gauche ; sinon (édition précédente
  // non cochée), sous la barre
  const taux = ed.map((e, i) => {
    if (!entre(e, i)) return "";
    const x = g + slot * i, y = (H - b) / 2;
    return '<text x="' + x + '" y="' + y + '" text-anchor="middle" class="bi-taux"><tspan x="' + x + '" class="bi-haut">' + esc(e.taux) + '</tspan><tspan x="' + x + '" dy="1.25em">reviennent</tspan></text>';
  }).join("");
  const resume = ed.map(e => bilCourt(e.s.b.titre) + " : " + e.total + " " + mot + (e.taux ? ", dont " + e.revenus + " revenus (" + e.taux + " des " + e.avant + " de l'édition précédente) et " + e.nouveaux + " nouveaux" : "")).join(" ; ");
  const legende = '<ul class="bi-legende"><li><span class="bi-pt-c" style="--c:var(--muted)"></span>Revenus de l\'édition précédente</li>' +
    '<li><span class="bi-pt-c" style="--c:var(--muted);opacity:.3"></span>Nouveaux</li></ul>';
  return titre + '<div class="bi-graphe">' + legende + '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc("Fidélité des " + mot + ". " + resume) + '">' +
    '<line x1="' + g + '" x2="' + (W - g) + '" y1="' + (H - b) + '" y2="' + (H - b) + '" class="bi-grille"/>' + barres + taux + "</svg></div>" +
    '<p class="bi-pied">Pourcentage : part des ' + mot + " de l'édition précédente revenus.</p></section>";
}

// D'où viennent-ils ? Département de chaque participant, lu dans sa réponse à la question « code postal » de la billetterie
// (libellé libre : « Mon code postal », « Votre code postal »…). À la française : les 2 premiers chiffres ; 4 chiffres = zéro de
// tête perdu (1000 → 01) ; Corse 2A (200xx, 201xx) / 2B ; outre-mer sur 3 chiffres (971…) ; le reste : non renseigné ou étranger
const BIL_OUTREMER = { 971: "Guadeloupe", 972: "Martinique", 973: "Guyane", 974: "La Réunion", 975: "Saint-Pierre-et-Miquelon", 976: "Mayotte",
  977: "Saint-Barthélemy", 978: "Saint-Martin", 986: "Wallis-et-Futuna", 987: "Polynésie française", 988: "Nouvelle-Calédonie" };
function bilDepartement(l) {
  const r = (l.champs || []).find(c => /code\s*postal/i.test(c.nom))?.reponse;
  const m = String(r ?? "").trim().match(/(?:^|\D)(\d{4,5})(?!\d)/);
  if (!m) return null;
  const cp = m[1].padStart(5, "0"), d = cp.slice(0, 2);
  if (d === "20") return +cp.slice(2, 3) <= 1 ? "2A" : "2B";
  if (d === "97" || d === "98") return BIL_OUTREMER[cp.slice(0, 3)] ? cp.slice(0, 3) : null;
  return DEPARTEMENTS[d] ? d : null;
}
const bilNomDep = d => DEPARTEMENTS[d]?.[0] || BIL_OUTREMER[d] || d;
function bilOrigine(stats) {
  const titre = '<section class="en-sec" id="bi-origine"><div class="en-sec-t"><div><h2>D\'où viennent-ils ?</h2><p>Département de chaque participant, d\'après le code postal donné à l\'inscription' +
    (stats.length > 1 ? ", sur les " + stats.length + " conférences cochées" : "") + ".</p></div></div>";
  const billets = stats.flatMap(s => s.billets);
  const avecQuestion = billets.filter(l => (l.champs || []).some(c => /code\s*postal/i.test(c.nom)));
  if (!avecQuestion.length) return titre + '<div class="empty">Pas de question « code postal » dans cette billetterie.</div></section>';
  const nb = new Map(); let inconnus = 0;
  for (const l of billets) { const d = bilDepartement(l); if (d) nb.set(d, (nb.get(d) || 0) + 1); else inconnus++; }
  const total = billets.length, connus = total - inconnus;
  const tri = [...nb].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const max = Math.max(1, ...nb.values());
  // Teinte selon une échelle logarithmique : le département du lieu écrase les autres, qu'on veut voir quand même
  const teinte = n => (0.12 + 0.88 * Math.log(1 + n) / Math.log(1 + max)).toFixed(2);
  const carte = Object.entries(DEPARTEMENTS).map(([d, [nom, tr]]) => {
    const n = nb.get(d) || 0;
    return '<path d="' + tr + '" class="' + (n ? "on" : "") + '"' + (n ? ' fill-opacity="' + teinte(n) + '"' : "") + ' data-dep="' + d + '"><title>' +
      esc(nom + " (" + d + ") : " + (n ? bilPluriel(n, "participant", "participants") + " · " + bilPart(n, total) : "aucun participant")) + "</title></path>";
  }).join("");
  const outremer = tri.filter(([d]) => BIL_OUTREMER[d]).reduce((t, [, n]) => t + n, 0);
  // Réponse en une phrase : le premier département, ou les premiers jusqu'à la moitié des participants
  const tete = []; let cumul = 0;
  for (const [d, n] of tri) { if (cumul >= total / 2 || tete.length === 3) break; tete.push([d, n]); cumul += n; }
  // (sans article : « du Rhône », « de l'Ain », « des Yvelines »… ne se déduisent pas du nom)
  const phrase = tri.length ? tete.map(([d]) => esc(bilNomDep(d)) + " (" + d + ")").join(", ").replace(/, ([^,]*)$/, " et $1") + " : " + bilPart(cumul, total) + " des participants." : "";
  const ligne = (code, nom, n, cls = "") => '<li class="' + cls + '"><span class="c">' + esc(code) + '</span><span class="nm">' + esc(nom) + '</span><span class="v"><b>' + bilNb(n) + "</b> · " + bilPart(n, total) + "</span>" +
    '<span class="barre" aria-hidden="true"><span style="width:' + (n / max * 100).toFixed(1) + '%"></span></span></li>';
  const top = tri.slice(0, 8), autres = tri.slice(8).reduce((t, [, n]) => t + n, 0);
  const liste = '<ol class="bi-dep">' + top.map(([d, n]) => ligne(d, bilNomDep(d), n)).join("") +
    (autres ? ligne("", (tri.length - 8) + " autres départements", autres, "gris") : "") + (inconnus ? ligne("", "Non renseigné ou étranger", inconnus, "gris") : "") + "</ol>";
  const resume = tri.slice(0, 10).map(([d, n]) => bilNomDep(d) + " (" + d + ") " + n).join(", ");
  return titre + '<div class="bi-origine"><figure class="bi-carte"><svg viewBox="0 0 560 539" role="img" aria-label="' + esc("Carte des départements d'origine. " + resume) + '">' + carte + "</svg>" +
      (outremer ? '<figcaption>Outre-mer : ' + bilNb(outremer) + "</figcaption>" : "") + "</figure>" +
    '<div class="bi-dep-d"><p class="bi-phrase">' + phrase + '</p>' + liste + '<p class="bi-m">' + bilNb(connus) + " codes postaux reconnus sur " + bilNb(total) + " participants.</p></div></div></section>";
}

// Récapitulatif par tarif (tarifs de même nom regroupés sur la sélection) : nombre de billets et valeur
function bilTarifs(stats) {
  const tarifs = new Map();
  for (const s of stats) for (const l of s.billets) { const t = tarifs.get(l.tarif) || { nom: l.tarif, n: 0, montant: 0 }; t.n++; t.montant += l.montant; tarifs.set(l.tarif, t); }
  const liste = [...tarifs.values()].sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom, "fr"));
  const n = liste.reduce((x, t) => x + t.n, 0), montant = liste.reduce((x, t) => x + t.montant, 0);
  const ligne = (t, cls = "") => '<div class="bi-tarif' + cls + '"><span>' + esc(t.nom || "Sans nom") + '</span><span>' + bilPart(t.n, n) + "</span><span><b>" + bilNb(t.n) + "</b></span><span>" + esc(bilEuros(t.montant)) + "</span></div>";
  return '<section class="en-sec" id="bi-tarifs"><div class="en-sec-t"><div><h2>Par tarif</h2></div></div>' +
    '<div class="bi-tarif bi-th" aria-hidden="true"><span>Tarif</span><span>Part</span><span>Billets</span><span>Valeur</span></div>' +
    (liste.length ? liste.map(t => ligne(t)).join("") + ligne({ nom: "Total", n, montant }, " bi-total") : '<div class="empty">Aucun billet vendu.</div>') + "</section>";
}

// Chemin SVG lissé (interpolation cubique monotone de Fritsch et Carlson) : passe par chaque point sans créer de bosse
function bilLisse(p) {
  const n = p.length, f = v => v.toFixed(1);
  if (n < 3) return "M" + p.map(q => f(q[0]) + "," + f(q[1])).join("L");
  const dx = [], pente = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; pente[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = pente[0]; t[n - 1] = pente[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = pente[i - 1] * pente[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / pente[i - 1] + (dx[i] + 2 * dx[i - 1]) / pente[i]);
  let d = "M" + f(p[0][0]) + "," + f(p[0][1]);
  for (let i = 0; i < n - 1; i++) d += "C" + f(p[i][0] + dx[i] / 3) + "," + f(p[i][1] + t[i] * dx[i] / 3) + " " + f(p[i + 1][0] - dx[i] / 3) + "," + f(p[i + 1][1] - t[i + 1] * dx[i] / 3) + " " + f(p[i + 1][0]) + "," + f(p[i + 1][1]);
  return d;
}

// Billets achetés cumulés selon la date d'achat, en jours avant le début de chaque conférence, de 6 mois avant jusqu'au jour J
// (une courbe par conférence ; les achats plus anciens sont comptés dès le bord gauche)
// Fenêtre du graphique des billets cumulés : du premier billet vendu (toutes conférences cochées), arrondi au mois, au jour J
const bilFenetre = series => 30 * Math.max(1, Math.ceil(Math.max(0, ...series.flatMap(x => x.jours)) / 30));
const bilJoursAvant = (l, b) => Math.max(0, Math.floor((new Date(b.debut).getTime() - new Date(l.le || b.debut).getTime()) / 86400000));
const bilCumul = (s, j) => s.billets.filter(l => bilJoursAvant(l, s.b) >= j).length;
function bilRythme(stats) {
  const series = stats.filter(s => s.b.debut).map(s => ({ s, couleur: bilCouleur(s.b.slug), nom: bilCourt(s.b.titre),
    jours: s.billets.map(l => bilJoursAvant(l, s.b)), auj: Math.ceil((new Date(s.b.debut) - Date.now()) / 86400000) }));
  const titre = '<section class="en-sec" id="bi-rythme"><div class="en-sec-t"><div><h2>Billets achetés cumulés</h2><p>Par date d\'achat, du premier billet vendu jusqu\'au jour J.</p></div></div>';
  if (!series.length) return titre + '<div class="empty">Aucune conférence datée dans la sélection.</div></section>';
  const maxN = Math.max(1, ...series.map(x => x.jours.length)), F = bilFenetre(series), mois = F / 30;
  const W = matchMedia("(max-width: 520px)").matches ? 380 : 720, H = 260, g = 40, d = 14, h = 12, b = 30; // plus étroit sur téléphone : textes lisibles
  const X = j => g + (F - j) / F * (W - g - d), Y = n => H - b - n / maxN * (H - b - h);
  const pas = [1, 2, 5, 10, 20, 50, 100, 200, 250, 500, 1000, 2000].find(p => maxN / p <= 5) || 5000;
  const grille = Array.from({ length: Math.floor(maxN / pas) + 1 }, (_, i) => i * pas).map(n =>
    '<line x1="' + g + '" x2="' + (W - d) + '" y1="' + Y(n) + '" y2="' + Y(n) + '" class="bi-grille"/><text x="' + (g - 8) + '" y="' + (Y(n) + 4) + '" text-anchor="end">' + bilNb(n) + "</text>").join("");
  // Graduations en mois : au plus 7 (4 sur téléphone), la première au début de la fenêtre
  const pasM = [1, 2, 3, 4, 6, 12, 24].find(p => mois / p <= (W < 500 ? 3 : 6)) || 48;
  const marques = [...new Set([mois, ...Array.from({ length: Math.floor(mois / pasM) + 1 }, (_, i) => i * pasM)])].sort((a, b) => b - a)
    .filter((m, i, t) => m === mois || mois - m >= pasM / 2 || i === t.length - 1); // pas deux libellés collés au début
  const axe = marques.map(m => '<text x="' + X(m * 30) + '" y="' + (H - 8) + '" text-anchor="' + (m === mois ? "start" : m ? "middle" : "end") + '">' + (m ? "−" + m + " mois" : "Jour J") + "</text>").join("");
  // Courbe lissée : cumul relevé chaque semaine (et au dernier jour), reliée par une courbe monotone qui ne dépasse jamais
  // les valeurs réelles ; une conférence à venir s'arrête à aujourd'hui
  const courbe = x => {
    const fin = Math.max(0, x.auj);
    if (fin > F) return "";
    const jours = [];
    for (let j = F; j > fin; j -= 7) jours.push(j);
    jours.push(fin);
    const pts = jours.map(j => [X(j), Y(x.jours.filter(k => k >= j).length)]);
    return '<path d="' + bilLisse(pts) + '" style="stroke:' + x.couleur + '"/>';
  };
  const legende = '<ul class="bi-legende">' + series.map(x => '<li><span class="bi-pt-c" style="--c:' + x.couleur + '"></span>' + esc(x.nom) + "</li>").join("") + "</ul>";
  const resume = series.map(x => x.nom + " : " + bilCumul(x.s, 90) + " billets 3 mois avant, " + bilCumul(x.s, 30) + " 1 mois avant, " + x.jours.length + " au total").join(" ; ");
  return titre + '<div class="bi-graphe">' + legende +
    '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc("Billets achetés cumulés. " + resume) + '" data-g="' + g + '" data-d="' + d + '" data-f="' + F + '">' +
      grille + axe + series.map(courbe).join("") + '<line class="bi-curseur" x1="0" x2="0" y1="' + h + '" y2="' + (H - b) + '" visibility="hidden"/></svg>' +
    '<div class="bi-bulle" hidden></div></div></section>';
}
// Survol du graphique : ligne verticale et bulle avec le cumul de chaque conférence à ce jour
function bilSurvol(e) {
  const zone = $("admin-list").querySelector("#bi-rythme .bi-graphe");
  if (!zone) return;
  const svg = e.target.closest?.("#bi-rythme svg"), bulle = zone.querySelector(".bi-bulle"), ligne = zone.querySelector(".bi-curseur");
  const W = svg?.viewBox.baseVal.width, g = +svg?.dataset.g, d = +svg?.dataset.d, F = +svg?.dataset.f;
  const r = svg?.getBoundingClientRect(), x = svg ? (e.clientX - r.left) / r.width * W : -1;
  if (!svg || x < g || x > W - d) { bulle.hidden = true; ligne?.setAttribute("visibility", "hidden"); return; }
  const j = Math.round((W - d - x) / (W - g - d) * F);
  ligne.setAttribute("visibility", "visible"); ligne.setAttribute("x1", x); ligne.setAttribute("x2", x);
  const choisies = bilOrdre().filter(b => bilSel.has(b.slug) && bilDonnees[b.slug] && b.debut);
  bulle.innerHTML = "<b>" + (j ? "J−" + j : "Jour J") + "</b>" + choisies.map(b => {
    const s = { b, billets: bilDonnees[b.slug].lignes.filter(l => l.type === "billet" && l.etat !== "annule") };
    const futur = Math.ceil((new Date(b.debut) - Date.now()) / 86400000) > j;
    return '<span><span class="bi-pt-c" style="--c:' + bilCouleur(b.slug) + '"></span><span>' + esc(bilCourt(b.titre)) + " : <b>" + (futur ? "–" : bilNb(bilCumul(s, j))) + "</b></span></span>";
  }).join("");
  bulle.hidden = false;
  const zr = zone.getBoundingClientRect(), gauche = e.clientX - zr.left + 12;
  bulle.style.left = (gauche + bulle.offsetWidth > zr.width ? e.clientX - zr.left - bulle.offsetWidth - 12 : gauche) + "px";
}
$("admin-list").addEventListener("pointermove", e => { if (adminTab === "billetteries") bilSurvol(e); });
$("admin-list").addEventListener("pointerleave", () => { if (adminTab === "billetteries") bilSurvol({ target: document.body }); });

function bilRenderDetail(el, erreur) {
  const retour = '<button type="button" class="link-btn bi-retour" data-bi="retour">← Indicateurs</button>';
  const d = bilDetail.data;
  if (!d) { el.innerHTML = '<div class="en">' + retour + '<p class="bi-attente" role="status">Lecture de la billetterie sur HelloAsso…</p></div>'; return; }
  const b = d.billetterie, valides = d.lignes.filter(l => l.etat !== "annule");
  // Tarifs : ceux du formulaire, puis ceux trouvés dans les billets (tarif supprimé depuis)
  const tarifs = b.tarifs.map(t => ({ ...t }));
  for (const l of d.lignes) if (!tarifs.some(t => t.nom === l.tarif)) tarifs.push({ nom: l.tarif, prix: null, type: l.type });
  for (const t of tarifs) { const v = valides.filter(l => l.tarif === t.nom); t.vendus = v.length; t.montant = v.reduce((s, l) => s + l.montant, 0); }
  const tarifL = t => '<div class="bi-tarif"><span>' + esc(t.nom || "Sans nom") + (t.type === "don" ? ' <span class="en-why gris">Don</span>' : "") + "</span><span>" +
    (t.libre ? "Prix libre" : t.prix == null ? "" : t.prix ? esc(bilEuros(t.prix)) : "Gratuit") + "</span><span><b>" + t.vendus + "</b></span><span>" + esc(bilEuros(t.montant)) + "</span></div>";

  const termes = norm(bilCherche).split(/\s+/).filter(Boolean);
  const texte = l => norm([l.prenom, l.nom, l.tarif, l.payeur?.prenom, l.payeur?.nom, l.payeur?.email, ...l.champs.map(c => c.reponse), ...l.options.map(o => o.nom)].join(" "));
  const billets = d.lignes.filter(l => l.type === "billet").sort((x, y) => (x.etat === "annule") - (y.etat === "annule") || bilQui(x).localeCompare(bilQui(y), "fr"));
  const liste = billets.filter(l => termes.every(t => texte(l).includes(t)));
  const dons = d.lignes.filter(l => l.type === "don" && l.etat !== "annule");
  const participant = l => {
    const payeur = [l.payeur?.prenom, l.payeur?.nom].filter(Boolean).join(" ");
    const det = [payeur && payeur !== bilQui(l) ? "Payé par " + payeur : "", l.payeur?.email, l.le ? "le " + new Date(l.le).toLocaleDateString("fr-FR") : ""].filter(Boolean);
    const plus = [...l.options.map(o => o.nom + (o.montant ? " (" + bilEuros(o.montant) + ")" : "")), ...l.champs.map(c => c.nom + " : " + c.reponse), l.code ? "Code promo " + l.code : ""].filter(Boolean);
    return '<div class="bi-p' + (l.etat === "annule" ? " is-off" : "") + '"><div><b>' + esc(bilQui(l)) + "</b>" + (l.etat === "annule" ? ' <span class="en-why gris">Annulé</span>' : l.etat === "inscrit" ? ' <span class="en-why bleu">Inscrit à la main</span>' : "") +
      '<span class="bi-m">' + esc(det.join(" · ")) + "</span>" + (plus.length ? '<span class="bi-m">' + esc(plus.join(" · ")) + "</span>" : "") + "</div>" +
      '<span class="bi-pt">' + esc(l.tarif) + "</span><span class=\"bi-pm\">" + esc(bilEuros(l.montant)) + "</span></div>";
  };
  el.innerHTML = '<div class="en">' + retour + erreur +
    '<div class="bi-tete"><h2>' + esc(b.titre) + " " + bilEtat(b.etat) + "</h2>" +
      '<p class="bi-m">' + esc(bilDates(b)) + (b.lieu ? " · " + esc(b.lieu) : "") + "</p>" +
      (b.vente_fin ? '<p class="bi-m">Ventes ' + (new Date(b.vente_fin) < new Date() ? "closes depuis le " : "ouvertes jusqu'au ") + esc(bilJour(b.vente_fin)) + "</p>" : "") +
      (b.url ? '<p class="bi-m"><a href="' + esc(b.url) + '" target="_blank" rel="noopener">Voir la page sur HelloAsso</a></p>' : "") + "</div>" +
    '<ul class="en-cartes" aria-label="Chiffres de la billetterie">' + bilCarte(b.billets, b.billets > 1 ? "Billets vendus" : "Billet vendu", "vert") +
      bilCarte(esc(bilEuros(b.montant)), "Billets et options") + bilCarte(esc(bilEuros(b.dons)), "Dons", "bleu") + bilCarte(b.commandes, b.commandes > 1 ? "Commandes" : "Commande", "gris") + "</ul>" +
    '<section class="en-sec"><div class="en-sec-t"><div><h2>Par tarif</h2></div></div>' +
      '<div class="bi-tarif bi-th" aria-hidden="true"><span>Tarif</span><span>Prix</span><span>Vendus</span><span>Montant</span></div>' +
      (tarifs.length ? tarifs.map(tarifL).join("") : '<div class="empty">Aucun tarif.</div>') + "</section>" +
    '<section class="en-sec" id="bi-participants"><div class="en-sec-t"><div><h2>Participants <span class="c">· ' + billets.filter(l => l.etat !== "annule").length + "</span></h2>" +
      (b.annules ? "<p>" + bilPluriel(b.annules, "billet annulé, affiché", "billets annulés, affichés") + " en fin de liste.</p>" : "") + "</div>" +
      '<button type="button" class="btn btn-ghost btn-sm" data-bi="csv"' + (billets.length ? "" : " disabled") + ">Exporter (CSV)</button></div>" +
      (billets.length > 5 ? '<div class="bi-cherche"><input type="search" id="bi-q" class="search" placeholder="Chercher un participant" aria-label="Chercher un participant" autocomplete="off" value="' + esc(bilCherche) + '"></div>' : "") +
      '<div id="bi-liste">' + (liste.length ? liste.map(participant).join("") : '<div class="empty">' + (billets.length ? "Aucun participant ne correspond." : "Aucun billet vendu pour l'instant.") + "</div>") + "</div></section>" +
    (dons.length ? '<section class="en-sec"><div class="en-sec-t"><div><h2>Dons <span class="c">· ' + dons.length + "</span></h2></div></div>" + dons.map(participant).join("") + "</section>" : "") + "</div>";
}

// Tableau qui explique une carte : les billets qu'elle compte (participant, payeur, tarif, prix payé, commande)
const BIL_PARTS = { total: "Tous les billets", payants: "Payants", reductions: "Avec réduction", invitations: "Invitations", dons: "Dons" };
let bilModalRetour = null;
let bilModalCsv = null; // tableau affiché dans la pop-in, pour son export CSV : { nom, colonnes, lignes }
function bilOuvrirCarte(slug, cle) {
  const s = bilStats.get(slug); if (!s) return;
  // En revenu, le total compte aussi les dons (comme le « collecté » de HelloAsso)
  const avecDons = bilVue === "recettes" && cle === "total";
  const ls = (cle === "dons" ? s.dons : s.billets.filter(l => cle === "total" || s.part(l) === cle).concat(avecDons ? s.dons : []))
    .sort((a, b) => (a.nom || "").localeCompare(b.nom || "", "fr", { sensitivity: "base" }) || (a.prenom || "").localeCompare(b.prenom || "", "fr", { sensitivity: "base" }));
  // Billets de chaque commande (une commande peut inscrire plusieurs participants)
  const parCommande = new Map();
  for (const l of s.billets) if (l.commande) parCommande.set(l.commande, (parCommande.get(l.commande) || 0) + 1);
  // Don fait dans la même commande que le billet (rappelé sur chaque billet de la commande, compté une fois au total)
  const donCommande = new Map();
  for (const l of s.dons) if (l.commande) donCommande.set(l.commande, (donCommande.get(l.commande) || 0) + (l.montant > 0 ? l.montant : 0));
  const donDe = l => l.type === "billet" && l.commande ? donCommande.get(l.commande) || 0 : 0;
  const totalDons = [...new Set(ls.filter(l => l.type === "billet" && l.commande).map(l => l.commande))].reduce((t, c) => t + (donCommande.get(c) || 0), 0);
  const somme = ls.reduce((t, l) => t + (l.montant > 0 ? l.montant : 0), 0);
  const raison = l => l.type === "don" ? "" : !(l.montant > 0) ? "Billet à 0 €" : l.code ? "Code " + l.code : s.part(l) === "reductions" ? "Moins cher que le plein tarif" : "";
  const nbBillets = ls.filter(l => l.type === "billet").length, nbDons = ls.length - nbBillets, sansCommande = cle === "dons";
  const titre = avecDons ? "Billets et dons" : BIL_PARTS[cle];
  $("bi-m-kicker").textContent = bilCourt(s.b.titre);
  $("bi-m-title").textContent = titre;
  $("bi-m-resume").textContent = [nbBillets || !nbDons ? bilPluriel(nbBillets, "billet", "billets") : "", nbDons ? bilPluriel(nbDons, "don", "dons") : ""].filter(Boolean).join(" et ") +
    " · " + bilEuros(somme) + " payés";
  // Colonnes : les informations de base, puis les questions de la billetterie (champs remplis par au moins une ligne)
  const questions = [...new Set(ls.flatMap(l => (l.champs || []).map(c => c.nom)))];
  const options = ls.some(l => l.options?.length);
  const cols = [
    { t: "Nom", v: l => l.nom },
    { t: "Prénom", v: l => l.prenom },
    { t: "E-mail du payeur", v: l => l.payeur?.email || "", mail: true },
    { t: "Payeur", v: l => l.payeur && (l.payeur.nom !== l.nom || l.payeur.prenom !== l.prenom) ? [l.payeur.prenom, l.payeur.nom].filter(Boolean).join(" ") : "", csv: true },
    { t: sansCommande ? "Don" : "Tarif", v: l => l.tarif },
    ...(cle === "reductions" ? [{ t: "Réduction", v: raison }] : []),
    ...(options ? [{ t: "Options", v: l => (l.options || []).map(o => o.nom + (o.montant ? " (" + bilEuros(o.montant) + ")" : "")).join(", ") }] : []),
    { t: sansCommande ? "Montant" : "Prix payé", v: l => bilEuros(l.montant > 0 ? l.montant : 0), num: true, euros: l => l.montant > 0 ? l.montant : 0, pied: bilEuros(somme) },
    ...(sansCommande ? [] : [
      { t: "Don de la commande", v: l => l.type === "don" ? "–" : donDe(l) ? bilEuros(donDe(l)) : "", num: true, euros: l => donDe(l), pied: bilEuros(totalDons) },
      { t: "Billets de la commande", v: l => l.type === "don" ? "–" : String(l.commande ? parCommande.get(l.commande) : 1), num: true, pied: bilNb(nbBillets) }]),
    { t: "Date d'achat", v: l => l.le ? new Date(l.le).toLocaleDateString("fr-FR") : "" },
    ...questions.map(q => ({ t: q, v: l => (l.champs || []).find(c => c.nom === q)?.reponse || "", question: true })),
  ];
  const vues = cols.filter(c => !c.csv); // le payeur s'affiche sous son e-mail, en colonne dans le CSV
  const iPrix = vues.findIndex(c => c.pied);
  const cellule = (c, l) => {
    if (c.mail) {
      const e = c.v(l), p = cols.find(x => x.csv).v(l);
      return "<td>" + (e ? '<a href="mailto:' + esc(e) + '">' + esc(e) + "</a>" : "") + (p ? '<span class="bi-m">' + esc(p) + "</span>" : "") + "</td>";
    }
    return "<td" + (c.num ? ' class="num"' : c.question ? ' class="q"' : "") + ">" + esc(c.v(l)) + "</td>";
  };
  $("bi-m-corps").innerHTML = ls.length ? '<div class="bi-m-table"><table><thead><tr>' +
      vues.map(c => '<th scope="col"' + (c.num ? ' class="num"' : "") + ">" + esc(c.t) + "</th>").join("") + "</tr></thead><tbody>" +
      ls.map(l => "<tr>" + vues.map(c => cellule(c, l)).join("") + "</tr>").join("") +
      '</tbody><tfoot><tr><th scope="row" colspan="' + iPrix + '">Total</th>' + vues.slice(iPrix).map(c => c.pied ? '<td class="num">' + esc(c.pied) + "</td>" : "<td></td>").join("") + "</tr></tfoot></table></div>"
    : '<div class="empty">' + (sansCommande ? "Aucun don." : "Aucun billet.") + "</div>";
  bilModalCsv = { nom: s.b.slug + "-" + cle, colonnes: cols.map(c => c.t), lignes: ls.map(l => cols.map(c => c.euros ? (c.euros(l) / 100).toFixed(2).replace(".", ",") : c.v(l))) };
  $("bi-m-csv").disabled = !ls.length;
  bilModalRetour = document.activeElement;
  $("bi-modal").hidden = false;
  document.body.classList.add("locked");
  setPageInert(true);
  $("bi-m-title").focus();
}
// Export CSV du tableau de la pop-in (« ; », marque UTF-8 : s'ouvre directement dans Excel)
function bilTelecharger(nom, lignes) {
  const cell = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const blob = new Blob(["\ufeff" + lignes.map(l => l.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: nom + ".csv" });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("bi-m-csv").addEventListener("click", () => { if (bilModalCsv) bilTelecharger("billetterie-" + bilModalCsv.nom, [bilModalCsv.colonnes, ...bilModalCsv.lignes]); });
function bilFermerCarte() {
  if ($("bi-modal").hidden) return;
  setPageInert(false);
  $("bi-modal").hidden = true;
  document.body.classList.remove("locked");
  bilModalRetour?.focus?.();
}
$("bi-m-fermer").addEventListener("click", bilFermerCarte);
$("bi-modal").addEventListener("click", e => { if (e.target === e.currentTarget) bilFermerCarte(); });
$("bi-modal").addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); bilFermerCarte(); } });

// Export CSV des billets (« ; », marque UTF-8 : s'ouvre directement dans Excel)
function bilCsv() {
  const d = bilDetail?.data; if (!d) return;
  const cell = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const lignes = [["Nom", "Prénom", "Tarif", "Montant (€)", "État", "Date", "Payeur nom", "Payeur prénom", "Payeur e-mail", "Options", "Champs", "Commande"]]
    .concat(d.lignes.map(l => [l.nom, l.prenom, l.tarif, (l.montant / 100).toFixed(2).replace(".", ","), { paye: "Payé", inscrit: "Inscrit à la main", annule: "Annulé" }[l.etat] || l.etat,
      l.le ? new Date(l.le).toLocaleDateString("fr-FR") : "", l.payeur?.nom, l.payeur?.prenom, l.payeur?.email,
      l.options.map(o => o.nom).join(", "), l.champs.map(c => c.nom + " : " + c.reponse).join(" | "), l.commande]));
  const blob = new Blob(["﻿" + lignes.map(l => l.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "billetterie-" + bilDetail.slug + ".csv" });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$("admin-list").addEventListener("click", e => {
  if (adminTab !== "billetteries") return;
  const o = e.target.closest("[data-bi-ouvrir]");
  if (o) { bilCharger(o.dataset.biOuvrir); window.scrollTo({ top: 0 }); $("admin-list").querySelector(".bi-retour")?.focus(); return; }
  const k = e.target.closest("[data-bi-carte]");
  if (k) { bilOuvrirCarte(k.dataset.biCarte, k.dataset.biPart); return; }
  const c = e.target.closest("[data-bi-sel]");
  if (c) {
    const k = c.dataset.biSel;
    if (bilSel.has(k)) { if (bilSel.size > 1) bilSel.delete(k); } else bilSel.add(k); // au moins une conférence
    renderBilletteries(); $("admin-list").querySelector('[data-bi-sel="' + CSS.escape(k) + '"]')?.focus(); return;
  }
  if (e.target.closest("[data-bi-vue]")) { bilVue = bilVue === "recettes" ? "billets" : "recettes"; renderBilletteries(); $("admin-list").querySelector("[data-bi-vue]")?.focus(); return; }
  const m = e.target.closest("[data-bi-mode]");
  if (m) { bilMode = bilMode === "payeurs" ? "participants" : "payeurs"; renderBilletteries(); $("admin-list").querySelector("[data-bi-mode]")?.focus(); return; }
  const a = e.target.closest("[data-bi]")?.dataset.bi;
  if (a === "retour") { const s = bilDetail?.slug; bilDetail = null; bilErreur = null; renderBilletteries(); $("admin-list").querySelector('[data-bi-ouvrir="' + CSS.escape(s || "") + '"]')?.focus(); }
  else if (a === "actualiser") { for (const k in bilDonnees) delete bilDonnees[k]; bilCharger(bilDetail?.slug); }
  else if (a === "csv") bilCsv();
});
$("admin-list").addEventListener("input", e => {
  if (adminTab !== "billetteries" || e.target.id !== "bi-q") return;
  bilCherche = e.target.value;
  const pos = e.target.selectionStart;
  renderBilletteries();
  const q = $("bi-q"); q.focus(); q.setSelectionRange(pos, pos);
});
// Onglet ouvert par son adresse (#admin/billetteries) avant le chargement de ce fichier
if (adminTab === "billetteries") renderAdmin();
