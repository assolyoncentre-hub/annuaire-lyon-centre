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
const bilHeure = d => new Date(d).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ");
// Du … au … (un seul jour : la date seule)
function bilDates(b) {
  if (!b.debut) return "Date non précisée";
  const d = bilJour(b.debut), f = bilJour(b.fin);
  return !b.fin || d === f ? d : "Du " + d + " au " + f;
}
const BIL_ETATS = { publiee: ["Publiée", "ok"], privee: ["Privée", "bleu"], brouillon: ["Brouillon", "gris"], desactivee: ["Désactivée", "gris"] };
const bilEtat = e => { const [l, c] = BIL_ETATS[e] || [e, "gris"]; return '<span class="en-why ' + c + '">' + esc(l) + "</span>"; };
// Passée : terminée avant aujourd'hui ; sans date, une billetterie désactivée est rangée avec les passées
const bilPasse = b => b.fin || b.debut ? new Date(b.fin || b.debut) < new Date(new Date().toDateString()) : b.etat === "desactivee";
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
const bilLu = d => '<p class="bi-lu"><span>Lu sur HelloAsso à ' + esc(bilHeure(d.lu_le)) + '</span><button type="button" class="link-btn" data-bi="actualiser">Actualiser</button></p>';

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

  const tout = bil.billetteries, avenir = tout.filter(b => !bilPasse(b)), passees = tout.filter(bilPasse);
  avenir.sort((a, b) => (a.debut || "9").localeCompare(b.debut || "9"));
  passees.sort((a, b) => (b.debut || "").localeCompare(a.debut || ""));
  const somme = (l, k) => l.reduce((s, b) => s + (b[k] || 0), 0);
  const ligne = b => '<button type="button" class="bi-l" data-bi-ouvrir="' + esc(b.slug) + '"><span class="bi-t"><b>' + esc(b.titre) + "</b> " + bilEtat(b.etat) +
    '<span class="bi-m">' + esc(bilDates(b)) + "</span></span>" +
    (b.erreur ? '<span class="bi-n gris">Chiffres indisponibles</span>' :
      '<span class="bi-n"><b>' + (b.billets ? bilPluriel(b.billets, "billet", "billets") : "Aucun billet") + "</b><span>" + esc(bilEuros(b.montant + b.dons)) + "</span></span>") + "</button>";
  const sec = (k, t, l, p) => l.length ? '<section class="en-sec" id="bi-sec-' + k + '"><div class="en-sec-t"><div><h2>' + t + ' <span class="c">· ' + l.length + "</span></h2>" + (p ? "<p>" + p + "</p>" : "") + "</div></div>" + l.map(ligne).join("") + "</section>" : "";
  el.innerHTML = '<div class="en">' + erreur + bilLu(bil) +
    '<ul class="en-cartes" aria-label="Résumé des billetteries à venir">' +
      bilCarte(avenir.length, avenir.length > 1 ? "Événements à venir" : "Événement à venir", "bleu") +
      bilCarte(somme(avenir, "billets"), "Billets vendus (à venir)", "vert") +
      bilCarte(esc(bilEuros(somme(avenir, "montant") + somme(avenir, "dons"))), "Encaissé (à venir)") +
      bilCarte(esc(bilEuros(somme(tout, "montant") + somme(tout, "dons"))), "Encaissé (toutes)", "gris") + "</ul>" +
    (tout.length ? sec("avenir", "À venir et en cours", avenir, "Billets payés ou inscrits à la main ; le montant comprend les options et les dons.") + sec("passees", "Passées", passees, "")
      : '<div class="empty">Aucune billetterie sur HelloAsso.</div>') + "</div>";
}

function bilRenderDetail(el, erreur) {
  const retour = '<button type="button" class="link-btn bi-retour" data-bi="retour">← Toutes les billetteries</button>';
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
      (b.url ? '<p class="bi-m"><a href="' + esc(b.url) + '" target="_blank" rel="noopener">Voir la page sur HelloAsso</a></p>' : "") + bilLu(d) + "</div>" +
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
  const a = e.target.closest("[data-bi]")?.dataset.bi;
  if (a === "retour") { const s = bilDetail?.slug; bilDetail = null; bilErreur = null; renderBilletteries(); $("admin-list").querySelector('[data-bi-ouvrir="' + CSS.escape(s || "") + '"]')?.focus(); }
  else if (a === "actualiser") bilCharger(bilDetail?.slug);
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
