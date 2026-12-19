// [module billet] Page publique : ?e=<slug> (et &k=<jeton> pour un lien privé) affiche l'événement, ses tarifs et le
// parcours d'achat (choix des billets, ou formule, tarifs, options et panier quand la billetterie a des formules, participants, options, questions, payeur, puis don, récapitulatif et code promo) ;
// ?c=<jeton de commande> affiche une commande (lien secret de l'acheteur).
// Each step has its own address (#billets, #options, #coordonnees, #recapitulatif); the basket is kept in sessionStorage.
// Les montants affichés ici ne sont qu'une estimation : la base recalcule tout (billet_commander).
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bapi = window.__billetApi || window.makeBilletApi();
  const TZ = "Europe/Paris";
  const jourFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
  const heureFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const euros = c => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: c % 100 ? 2 : 0 });
  const versCentimes = v => (String(v ?? "").trim() === "" ? null : Math.round(Number(String(v).replace(",", ".")) * 100));
  const MAX_COMMANDE = 50;
  const q = new URLSearchParams(location.search);
  const slug = q.get("e"), jeton = q.get("k");
  let ev = null, quantites = {}, code = null, panier = [], etapeRecap = false, etape = { page: 1, formule: null, quantites: {}, options: {} };
  // Values typed in the order form (kept when going back and forth between steps, and across a reload)
  let saisie = {};

  function prix(t) {
    if (t.type === "gratuit") return "Gratuit";
    if (t.type === "libre") return t.minimum_centimes ? "Prix libre, dès " + euros(t.minimum_centimes) : "Prix libre";
    return euros(t.montant_centimes);
  }
  const VENTE = {
    pas_ouverte: e => "La vente ouvre le " + jourFmt.format(new Date(e.vente_debut)) + " à " + heureFmt.format(new Date(e.vente_debut)) + ".",
    terminee: () => "La vente est terminée.",
    complet: () => "Complet : il n'y a plus de place.",
  };
  const erreurTexte = e => String(e?.message || e || "") || "La commande n'a pas pu être enregistrée.";

  function enTete(e, etapeNom = "") {
    document.title = (etapeNom ? etapeNom + " – " : "") + e.nom + " – Billetterie Église Lyon Centre";
    if (/^#[0-9a-f]{6}$/i.test(e.couleur || "")) document.documentElement.style.setProperty("--page", e.couleur);
  }

  // Places restantes de l'événement (jauge totale) : seulement sans dates ; avec des dates, ce sont elles qui limitent
  // Small flame before a number of remaining places, to suggest urgency
  const urgence = () => (window.billetIcones ? billetIcones.svg("flame", "ic-urgence") : "");
  const placesEvt = () => (ev.formules.some(f => f.dates?.length) ? null : ev.places_restantes);
  // Combien de billets de ce tarif peut-on encore prendre (0 si complet), panier déduit ; f : sa formule
  function maxTarif(t, f = null) {
    if (t.complet || f?.complet) return 0;
    const pris = panier.length ? dansPanier(t) : 0;
    let m = Math.min(t.max_par_commande || MAX_COMMANDE, MAX_COMMANDE) - pris;
    // Le reste d'un tarif est commun à tous les tarifs du même nom (quota commun aux formules)
    if (t.restants != null) m = Math.min(m, t.restants - panier.filter(l => ev.tarifs.find(x => x.id === l.tarif_id)?.nom === t.nom).reduce((a, l) => a + l.n, 0));
    if (f?.restants != null) m = Math.min(m, f.restants - panier.filter(l => (ev.tarifs.find(x => x.id === l.tarif_id)?.formule_id || "") === f.id).reduce((a, l) => a + l.n, 0));
    if (placesEvt() != null) m = Math.min(m, placesEvt() - nbPanier());
    return Math.max(m, 0);
  }
  const ouverte = () => ev.vente === "ouverte" && ev.tarifs.some(t => maxTarif(t) > 0);

  // Étape 1 : l'événement et le choix des billets (liste simple, ou parcours en étapes quand la billetterie a des formules)
  const parFormules = () => ev.formules.length > 0;
  // Un seul tarif dans chaque formule : la quantité se choisit directement sur la formule (pas d'étape 2 ni de panier)
  const formulesSimples = () => parFormules() && formules().every(f => tarifsDe(f).length === 1);
  // Formules proposées ; les tarifs sans formule forment alors une dernière « formule » sans nom propre
  const formules = () => [...ev.formules, ...(ev.tarifs.some(t => !t.formule_id) ? [{ id: "", nom: "Autres billets", description: null, complet: false, restants: null }] : [])];
  const tarifsDe = f => ev.tarifs.filter(t => (t.formule_id || "") === f.id);
  const formuleDe = t => ev.formules.find(f => f.id === t.formule_id) || null;
  // « Samedi + Dimanche · Tarif normal »
  const nomComplet = t => (formuleDe(t) ? formuleDe(t).nom + " · " : "") + t.nom;
  const dansPanier = t => panier.filter(l => l.tarif_id === t.id).reduce((a, l) => a + l.n, 0);
  const nbPanier = () => panier.reduce((a, l) => a + l.n, 0);

  function afficher() {
    const e = ev;
    // Formules simples : la commande part de quantites, le panier n'est rempli qu'au moment de réserver
    if (formulesSimples()) panier = [];
    enTete(e, TITRES[etapeUrl()] || "");
    const bandeau = VENTE[e.vente] ? '<p class="bt-bandeau ferme" id="bt-vente">' + esc(VENTE[e.vente](e)) + "</p>"
      : placesEvt() != null ? '<p class="bt-bandeau" id="bt-places">' + urgence() + (placesEvt() > 1 ? placesEvt() + " places restantes" : placesEvt() + " place restante") + "</p>" : "";
    const choix = ouverte();
    // Assistant : la commande en cours dans une colonne à droite (en dessous sur téléphone)
    const assistant = e.tarifs.length && parFormules() && !formulesSimples();
    const infos = infosPratiques(e);
    const gauche =
      // Description, titre « Billets » et infos pratiques : sur la 1re étape seulement (assistant : description en tête
      // de la colonne de droite)
      (e.description && !assistant ? '<section class="bt-carte bt-page1"><p class="bt-description">' + esc(e.description) + "</p></section>" : "") +
      // (assistant : pas de titre « Billets », chaque étape a le sien, « Billetterie : choisissez votre formule »)
      '<div class="bt-page1">' + (assistant ? "" : '<h2 id="bt-billets-titre">Billets</h2>') + bandeau + "</div>" +
      (!e.tarifs.length ? '<p class="bt-etat">Aucun billet n\'est proposé pour le moment.</p>'
        : parFormules() && !formulesSimples() ? etapes()
        : (parFormules() ? listeFormules(choix) : listeTarifs(e.tarifs, choix, quantites)) +
          (choix ? '<div class="bt-suite"><span id="bt-nb" class="bt-nb"></span><button type="button" class="btn btn-primary" id="bt-reserver">Réserver</button></div>' : "")) +
      // Infos pratiques après les billets (assistant : dans la colonne de droite)
      (infos && !assistant ? '<div class="bt-page1"><h2>Infos pratiques</h2><dl class="bt-carte bt-infos">' + infos + "</dl></div>" : "");
    // Assistant : à droite, la description (sans titre) et les infos pratiques (1re étape) au format de « Votre commande »,
    // puis la commande ; sur téléphone, la description reste au-dessus des formules
    $("bt-main").innerHTML = tete(e) + (assistant ? '<div class="bt-colonnes"><div class="bt-gauche">' + gauche + '</div><div class="bt-cote">' +
      (e.description ? '<section class="bt-carte bt-commande-cote bt-desc-cote"><p class="bt-description">' + esc(e.description) + "</p></section>" : "") +
      (infos ? '<section class="bt-carte bt-commande-cote bt-infos-cote" aria-labelledby="bt-infos-titre"><h2 id="bt-infos-titre">Infos pratiques</h2><dl class="bt-infos">' + infos + "</dl></section>" : "") +
      '<aside class="bt-carte bt-commande-cote" id="bt-panier" aria-labelledby="bt-panier-titre" hidden></aside></div></div>' : gauche);
    // Commande en cours affichée tant que la vente est ouverte, même si le panier a pris les dernières places
    if (assistant) return e.vente === "ouverte" ? brancherEtapes() : dessinerEtape();
    if (!choix) return;
    const majNb = () => {
      const n = Object.values(quantites).reduce((a, b) => a + b, 0);
      $("bt-nb").textContent = n ? (n > 1 ? n + " billets choisis" : "1 billet choisi") : "";
    };
    brancherCompteurs($("bt-main"), (id, n) => { quantites[id] = n; majNb(); });
    majNb();
    $("bt-reserver").addEventListener("click", () => {
      const n = Object.values(quantites).reduce((a, b) => a + b, 0);
      if (!n) { erreurChoix("Choisissez au moins un billet."); document.querySelector(".bt-plus:not(:disabled)")?.focus(); return; }
      if (n > MAX_COMMANDE) return erreurChoix("Pas plus de " + MAX_COMMANDE + " billets par commande.");
      if (placesEvt() != null && n > placesEvt()) return erreurChoix("Il ne reste que " + placesEvt() + " place(s).");
      if (formulesSimples()) panier = Object.entries(quantites).filter(([, n]) => n > 0).map(([tarif_id, n]) => ({ tarif_id, options: [], n }));
      formulaire();
      naviguer("coordonnees");
    });
  }
  // Banner video: looped, muted, decorative; it does not start by itself when the device asks for reduced motion
  const videoArretee = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || false;
  // En tête de chaque étape : la bannière (photo, ou vidéo à sa place), puis le thème en titre (sans thème, le nom de
  // l'événement, qui sinon ne figurerait nulle part)
  function tete(e) {
    const d = dates(e), titre = e.presentation || e.nom;
    const texte = (titre ? '<h1 class="bt-theme">' + esc(titre) + "</h1>" : "") +
      (e.sous_theme ? '<p class="bt-sous-theme">' + esc(e.sous_theme) + "</p>" : "") + (d ? '<p class="bt-dates" id="bt-dates">' + esc(d) + "</p>" : "");
    // Video: exactly the banner's size (3:1, cropped to fill it), the event name top left, the theme written over it as over the photo
    if (e.banniere_video_url && /^(https:\/\/|blob:)/.test(e.banniere_video_url))
      return '<div class="bt-banniere avec-video' + (texte ? " avec-theme" : "") + '"><video class="bt-banniere-video" src="' + esc(e.banniere_video_url) + '" muted loop playsinline preload="auto"' + (videoArretee ? "" : " autoplay") + ' aria-hidden="true"></video>' +
        // Event name written over the video, top left
        (e.presentation ? '<p class="bt-banniere-nom">' + esc(e.nom) + "</p>" : "") +
        (texte ? '<div class="bt-banniere-texte">' + texte + "</div>" : "") + "</div>";
    if (!(e.banniere_url && /^(https:\/\/|data:image\/)/.test(e.banniere_url))) return texte ? '<div class="bt-tete">' + texte + "</div>" : "";
    // Avec une photo, le thème et les dates s'écrivent dessus, en blanc sur un dégradé sombre (lisible quelle que soit la photo)
    return '<div class="bt-banniere' + (texte ? " avec-theme" : "") + '"><img alt="" src="' + esc(e.banniere_url) + '">' + (texte ? '<div class="bt-banniere-texte">' + texte + "</div>" : "") + "</div>";
  }
  // Order page, after a confirmed order: « Et maintenant ? » in three steps (e-mail, ticket, the day itself)
  // Lucide « mail » (ISC, see icones.js), drawn here: not one of the option icons
  const MAIL = '<svg class="ic" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"/><rect x="2" y="4" width="20" height="16" rx="2"/></svg>';
  const COCHE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const icone = nom => (window.billetIcones ? billetIcones.svg(nom) : "");
  function etapesSuite(c, plages) {
    const b = c.billetterie, nommes = c.participants.filter(p => !p.sans_nom).length;
    const etape = (ic, titre, texte) => '<li><span class="bt-suite-ic">' + ic + '</span><div><h3>' + esc(titre) + "</h3><p>" + texte + "</p></div></li>";
    const quand = plages[0] ? "le " + jourHeure(plages[0].debut) : "";
    return '<section class="bt-suite-commande" aria-labelledby="bt-suite-titre"><h2 id="bt-suite-titre">Et maintenant ?</h2><ol class="bt-carte">' +
      // The tickets come by e-mail (only the confirmation when every ticket is without a name)
      (nommes ? etape(MAIL, nommes > 1 ? "Vos billets" : "Votre billet", (nommes > 1 ? "Ils arrivent" : "Il arrive") + " d'ici quelques minutes par e-mail à <strong>" +
        esc(c.payeur.email) + "</strong>.<br>Pensez à regarder dans les courriers indésirables.")
        : etape(MAIL, "Votre confirmation", "Elle arrive d'ici quelques minutes par e-mail à <strong>" + esc(c.payeur.email) + "</strong>.<br>Pensez à regarder dans les courriers indésirables.")) +
      (nommes ? etape(icone("ticket"), "À l'entrée", esc(nommes > 1 ? "Présentez le QR code de chaque billet, sur votre téléphone ou imprimé."
        : "Présentez le QR code de votre billet, sur votre téléphone ou imprimé.")) : "") +
      etape(icone("calendar"), "Le jour J", esc(quand ? "On vous attend " + quand + (b.lieu_nom ? ", " + b.lieu_nom : "") + "." : "On a hâte de vous retrouver\u00a0!")) +
      "</ol></section>";
  }
  // Time slots of an order: the days of the formulas ordered (each day once), otherwise the event's dates.
  // A ticket without dates (no formula, or a formula without days) covers the whole event.
  function plagesCommande(c) {
    const b = c.billetterie, vus = new Map();
    const parts = c.participants.filter(p => !["annule", "rembourse"].includes(p.etat));
    if (parts.length && parts.every(p => p.dates?.length)) {
      parts.forEach(p => p.dates.forEach(d => d.debut && vus.set(d.debut, d)));
      return [...vus.values()].sort((x, y) => new Date(x.debut) - new Date(y.debut));
    }
    return b.duree !== "sans" && b.debut ? [{ debut: b.debut, fin: b.fin }] : [];
  }
  // « 9 h », « 9 h 30 »; nothing at midnight (no time given)
  function heure(x) {
    const [h, m] = heureFmt.format(new Date(x)).split(":").map(Number);
    return h || m ? h + " h" + (m ? " " + String(m).padStart(2, "0") : "") : "";
  }
  const jourLong = x => jourFmt.format(new Date(x)).replace(/ 1 /, " 1er ");
  // « samedi 22 mai 2027 à 9 h 30 »
  const jourHeure = x => jourLong(x) + (heure(x) ? " à " + heure(x) : "");
  const jourParis = x => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(x));
  // One slot: « Samedi 22 mai 2027, de 9 h à 18 h » on one day,
  // otherwise « Du samedi 22 mai à 9 h au dimanche 23 mai 2027 à 17 h » (year once when it is the same)
  function plageTexte(p) {
    if (p.fin && jourParis(p.fin) !== jourParis(p.debut)) {
      const memeAnnee = jourParis(p.debut).slice(0, 4) === jourParis(p.fin).slice(0, 4);
      return "Du " + (memeAnnee ? jourHeure(p.debut).replace(/ \d{4}/, "") : jourHeure(p.debut)) + " au " + jourHeure(p.fin);
    }
    const a = heure(p.debut), z = p.fin ? heure(p.fin) : "", j = jourLong(p.debut);
    return j.charAt(0).toUpperCase() + j.slice(1) + (a && z && z !== a ? ", de " + a + " à " + z : a ? ", à " + a : "");
  }
  // Days left before the first slot, in Paris days: « Plus que 161 jours ! », tomorrow, today; nothing once it has started
  function compteARebours(plages) {
    if (!plages[0]) return "";
    const jourN = x => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TZ }).formatToParts(x).map(q => [q.type, q.value]));
      return Date.UTC(+p.year, +p.month - 1, +p.day) / 864e5; };
    const n = jourN(new Date(plages[0].debut)) - jourN(new Date());
    return n > 1 ? "Plus que " + n + " jours\u00a0!" : n === 1 ? "C'est demain\u00a0!" : n === 0 ? "C'est aujourd'hui\u00a0!" : "";
  }
  // Calendar file (iCalendar, RFC 5545): one event per slot, two hours when the slot has no end
  function ics(c, plages) {
    const b = c.billetterie;
    const z = x => new Date(x).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const t = x => String(x || "").replace(/[\\;,]/g, m => "\\" + m).replace(/\r?\n/g, "\\n");
    const lieu = [b.lieu_nom, b.lieu_adresse, [b.lieu_code_postal, b.lieu_ville].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const url = new URL("./?e=" + encodeURIComponent(b.slug), location.href).href;
    const lignes = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Eglise Lyon Centre//Billetterie//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
    plages.forEach((p, i) => lignes.push("BEGIN:VEVENT", "UID:" + b.slug + "-" + c.numero + "-" + i + "@billetterie.egliselyoncentre", "DTSTAMP:" + z(Date.now()),
      "DTSTART:" + z(p.debut), "DTEND:" + z(p.fin && new Date(p.fin) > new Date(p.debut) ? p.fin : new Date(p.debut).getTime() + 2 * 36e5), "SUMMARY:" + t(b.nom),
      ...(lieu ? ["LOCATION:" + t(lieu)] : []), "URL:" + url, "END:VEVENT"));
    lignes.push("END:VCALENDAR");
    // Lines folded at 75 bytes
    const plier = l => { const enc = new TextEncoder(); let out = "", n = 0;
      for (const ch of l) { const k = enc.encode(ch).length; if (n + k > 74) { out += "\r\n "; n = 1; } out += ch; n += k; } return out; };
    return lignes.map(plier).join("\r\n") + "\r\n";
  }
  function telecharger(blob, nom) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nom;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Infos pratiques (contents of a <dl>): place and contact; with slots: their dates first (order page: the days ordered)
  function infosPratiques(e, plages = []) {
    const lieu = e.lieu ? [e.lieu.nom, e.lieu.adresse, [e.lieu.code_postal, e.lieu.ville].filter(Boolean).join(" ")].filter(Boolean) : [];
    const contact = [e.contact_email && '<a href="mailto:' + esc(e.contact_email) + '">' + esc(e.contact_email) + "</a>", e.contact_telephone && esc(e.contact_telephone)].filter(Boolean);
    const quand = plages.map(plageTexte);
    return (quand.length ? "<dt>" + (quand.length > 1 ? "Dates" : "Date") + "</dt><dd>" + quand.map(esc).join("<br>") + "</dd>" : "") + (lieu.length ? "<dt>Lieu</dt><dd>" + lieu.map(esc).join("<br>") + "</dd>" : "") +
      (contact.length ? "<dt>Contact</dt><dd>" + contact.join("<br>") + "</dd>" : "");
  }
  // Dates compactes : « 28 mai 2027 », « 28 mai → 30 mai 2027 », « 30 décembre 2026 → 2 janvier 2027 » (« 1er » le premier du mois)
  function dates(e) {
    if (e.duree === "sans" || !e.debut) return "";
    const parts = x => Object.fromEntries(new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: TZ }).formatToParts(x).map(p => [p.type, p.value]));
    const jour = p => (p.day === "1" ? "1er" : p.day) + " " + p.month;
    const a = parts(new Date(e.debut)), b = e.fin ? parts(new Date(e.fin)) : a;
    if (a.day === b.day && a.month === b.month && a.year === b.year) return jour(a) + " " + a.year;
    return jour(a) + (a.year !== b.year ? " " + a.year : "") + " → " + jour(b) + " " + b.year;
  }
  function erreurChoix(msg) { erreur(msg); }

  // Error toast (top of the screen): closes with its × button or by itself after 6 s, paused while hovered or focused
  const DUREE_TOAST = 6000;
  function erreur(msg) {
    let t = $("bt-toast");
    if (!t) {
      document.body.insertAdjacentHTML("beforeend", '<div class="bt-toast" id="bt-toast" role="alert" hidden><p id="bt-erreur"></p>' +
        '<button type="button" class="bt-toast-fermer" aria-label="Fermer">×</button></div>');
      t = $("bt-toast");
      const partir = () => { clearTimeout(erreur.t); erreur.t = setTimeout(() => { t.hidden = true; }, DUREE_TOAST); };
      const pause = () => clearTimeout(erreur.t);
      t.querySelector("button").addEventListener("click", () => { pause(); t.hidden = true; });
      t.addEventListener("mouseenter", pause); t.addEventListener("focusin", pause);
      t.addEventListener("mouseleave", () => { if (!t.hidden && !t.contains(document.activeElement)) partir(); });
      t.addEventListener("focusout", ev2 => { if (!t.hidden && !t.contains(ev2.relatedTarget)) partir(); });
      erreur.partir = partir;
    }
    clearTimeout(erreur.t);
    if (!msg) { t.hidden = true; return; }
    $("bt-erreur").textContent = msg;
    t.hidden = false;
    erreur.partir();
  }
  // A field marked invalid loses its red outline as soon as it is changed
  // (and the error toast about it closes)
  const corrige = e => { if (e.target.getAttribute?.("aria-invalid") === "true") { e.target.removeAttribute("aria-invalid"); erreur(""); } };
  document.addEventListener("input", corrige);
  document.addEventListener("change", corrige);

  // Liste de tarifs avec, si la vente est ouverte, le nombre de billets à choisir (valeurs : quantites[id])
  function listeTarifs(tarifs, choix, valeurs, f = null) {
    return '<ul class="bt-tarifs" id="bt-tarifs" aria-labelledby="' + (f ? "bt-etape-tarif-titre" : "bt-billets-titre") + '">' + tarifs.map(t => {
      // Plus rien à prendre (quota atteint, ou dernières places déjà dans la commande) : « Complet »
      const max = choix ? maxTarif(t, f) : 0, plein = t.complet || (choix && !max);
      return "<li><span><span class=\"bt-tarif-nom\" id=\"bt-t-" + esc(t.id) + '">' + esc(t.nom) + "</span>" +
        (t.description ? '<span class="bt-tarif-desc">' + esc(t.description) + "</span>" : "") +
        (t.restants != null && !plein ? '<span class="bt-reste">' + urgence() + t.restants + (t.restants > 1 ? " restants" : " restant") + "</span>" : "") +
        '</span><span class="bt-droite"><span class="bt-prix' + (plein ? " bt-complet" : "") + '">' + (plein ? "Complet" : esc(prix(t))) + "</span>" +
        (max ? compteur(t, t.nom, max, valeurs[t.id]) : "") +
        "</span></li>";
    }).join("") + "</ul>";
  }

  // Nombre de billets d'un tarif : « − » / nombre / « + » (seuls les boutons le changent ; le nombre est annoncé)
  function compteur(t, nom, max, val) {
    const v = Math.min(val || 0, max);
    return '<span class="bt-compteur"><button type="button" class="bt-moins" aria-label="Un billet « ' + esc(nom) + ' » de moins"' + (v ? "" : " disabled") + ">−</button>" +
      '<span class="bt-qte" role="status" aria-live="polite" data-max="' + max + '" data-tarif="' + esc(t.id) + '" aria-label="Nombre de billets « ' + esc(nom) + ' »">' + v + "</span>" +
      '<button type="button" class="bt-plus" aria-label="Un billet « ' + esc(nom) + ' » de plus"' + (v < max ? "" : " disabled") + ">+</button></span>";
  }
  // Branche les compteurs de racine : surQuantite(id du tarif, nombre) à chaque changement
  function brancherCompteurs(racine, surQuantite) {
    racine.querySelectorAll(".bt-compteur").forEach(c => {
      const champ = c.querySelector(".bt-qte"), max = +champ.dataset.max, moins = c.querySelector(".bt-moins"), plus = c.querySelector(".bt-plus");
      const poser = n => {
        n = Math.max(0, Math.min(max, n));
        champ.textContent = n;
        moins.disabled = !n; plus.disabled = n >= max;
        surQuantite(champ.dataset.tarif, n);
      };
      moins.addEventListener("click", () => { poser(+champ.textContent - 1); if (moins.disabled) plus.focus(); });
      plus.addEventListener("click", () => { poser(+champ.textContent + 1); if (plus.disabled) moins.focus(); });
    });
  }

  // Formules à un seul tarif : une carte par formule, avec le nombre de billets à choisir (valeurs : quantites[id du tarif])
  function listeFormules(choix) {
    return '<ul class="bt-formules" id="bt-tarifs" aria-labelledby="bt-billets-titre">' + formules().map(f => {
      const t = tarifsDe(f)[0], max = choix ? maxTarif(t, f) : 0, complet = f.complet || t.complet || (choix && !max);
      return '<li class="bt-formule bt-formule-simple"><span class="bt-formule-corps"><span class="bt-formule-tete"><span class="bt-formule-nom">' + esc(f.nom) + "</span>" +
        '<span class="bt-prix' + (complet ? " bt-complet" : "") + '">' + esc(complet ? "Complet" : prix(t)) + "</span></span>" +
        (f.description ? '<span class="bt-formule-desc">' + esc(f.description) + "</span>" : "") +
        (f.restants != null && !complet ? '<span class="bt-reste">' + urgence() + f.restants + (f.restants > 1 ? " places restantes" : " place restante") + "</span>" : "") +
        "</span>" +
        (max ? compteur(t, f.nom, max, quantites[t.id]) : "") +
        "</li>";
    }).join("") + "</ul>";
  }

  // Parcours en assistant, une page par étape : 1. formule, 2. tarifs de la formule, 3. options (s'il y en a),
  // puis « Ajouter d'autres billets » ramène à la page 1 ; « Votre commande », à droite, fait l'addition et mène au formulaire
  // (« Commander », dès la dernière étape du choix)
  function etapes() {
    return '<div id="bt-assistant"></div><p class="sr" id="bt-annonce" role="status"></p>';
  }

  function brancherEtapes() { dessinerEtape(); dessinerPanier(); }

  // « Commander » : la sélection en cours rejoint le panier, puis le formulaire
  function continuer() {
    if (selection().length && !ajouterAuPanier()) return;
    const n = nbPanier();
    if (!n) return erreurChoix("Choisissez une formule et au moins un billet.");
    if (n > MAX_COMMANDE) return erreurChoix("Pas plus de " + MAX_COMMANDE + " billets par commande.");
    if (placesEvt() != null && n > placesEvt()) return erreurChoix("Il ne reste que " + placesEvt() + " place(s).");
    formulaire();
    naviguer("coordonnees");
  }

  const formuleChoisie = () => formules().find(x => x.id === etape.formule) || null;
  const tarifsChoisis = f => tarifsDe(f).filter(t => (etape.quantites[t.id] || 0) > 0);
  const optionsLibres = t => optionsDe(t).filter(o => !o.obligatoire && !o.complet);
  // La page 3 n'existe que si un tarif choisi propose une option facultative
  const avecOptions = f => tarifsChoisis(f).some(t => optionsLibres(t).length);
  // Dernière étape du choix : les options, ou les tarifs quand il n'y aura pas d'options (rien de choisi : selon la formule).
  // « Votre commande » y propose « Commander », et le bouton sous la liste devient « Ajouter d'autres billets »
  const derniereEtape = () => {
    const f = formuleChoisie();
    if (!f || etape.page === 1) return false;
    return etape.page === 3 || !(tarifsChoisis(f).length ? avecOptions(f) : tarifsDe(f).some(t => optionsLibres(t).length));
  };
  const AUTRES = "Ajouter d'autres billets";

  function allerA(page) {
    etape.page = page;
    naviguer(PAGES[page]);
    erreurChoix("");
    dessinerEtape(); dessinerPanier();
    const zone = $("bt-assistant");
    (zone.querySelector("input[name=bt-formule]:checked") || zone.querySelector(".bt-plus:not(:disabled), input:not(:disabled), select"))?.focus();
    annoncer(zone.querySelector("legend").textContent);
  }

  // La page en cours de l'assistant
  function dessinerEtape() {
    const zone = $("bt-assistant");
    const f = formuleChoisie();
    if (!f) etape.page = 1;
    document.querySelectorAll(".bt-page1").forEach(x => { x.hidden = etape.page !== 1; });
    majInfos();
    const nav = (precedent, suivant, principal = true) => '<div class="bt-suite bt-nav">' +
      (precedent ? '<button type="button" class="btn btn-ghost" id="bt-precedent">← Précédent</button>' : "") +
      '<button type="button" class="btn ' + (principal ? "btn-primary" : "btn-ghost") + '" id="bt-suivant">' + esc(suivant) + "</button></div>";
    if (etape.page === 1) {
      // Vente ouverte : on choisit parmi les formules qui ont encore de la place (les autres : « Complet »)
      const choix = ev.vente === "ouverte";
      const prixMin = f => { const p = tarifsDe(f).map(t => (t.type === "fixe" ? t.montant_centimes : t.type === "libre" ? t.minimum_centimes || 0 : 0)); return p.length ? Math.min(...p) : null; };
      const prixFormule = f => { const ts = tarifsDe(f), m = prixMin(f); if (m == null) return ""; if (ts.length === 1) return prix(ts[0]); return m ? "À partir de " + euros(m) : "À partir de 0 €"; };
      zone.innerHTML = '<fieldset class="bt-etape" id="bt-etape-formule"><legend>Billetterie : choisissez votre formule</legend><div class="bt-formules">' + formules().map(f => {
        const plein = f.complet || (choix && !tarifsDe(f).some(t => maxTarif(t, f) > 0)), ferme = !choix || plein;
        return '<label class="bt-formule' + (ferme ? " ferme" : "") + '"><input type="radio" name="bt-formule" value="' + esc(f.id) + '"' + (ferme ? " disabled" : "") + (etape.formule === f.id && !ferme ? " checked" : "") + ">" +
          '<span class="bt-formule-corps"><span class="bt-formule-tete"><span class="bt-formule-nom">' + esc(f.nom) + "</span>" +
          '<span class="bt-prix' + (plein ? " bt-complet" : "") + '">' + esc(plein ? "Complet" : prixFormule(f)) + "</span></span>" +
          (f.description ? '<span class="bt-formule-desc">' + esc(f.description) + "</span>" : "") +
          (f.restants != null && !plein ? '<span class="bt-reste">' + urgence() + f.restants + (f.restants > 1 ? " places restantes" : " place restante") + "</span>" : "") +
          "</span></label>";
      }).join("") + "</div></fieldset>" +
        // « Suivant » is always the main button here; « Commander » (Votre commande) is secondary on this page
        (choix ? nav(false, "Suivant") : "");
      zone.querySelectorAll("input[name=bt-formule]").forEach(r => r.addEventListener("change", () => {
        if (etape.formule !== r.value) etape = { page: 1, formule: r.value, quantites: {}, options: {} };
        erreurChoix("");
      }));
      $("bt-suivant")?.addEventListener("click", () => {
        if (!formuleChoisie()) { erreurChoix("Choisissez une formule."); zone.querySelector("input[name=bt-formule]:not(:disabled)")?.focus(); return; }
        allerA(2);
      });
      return;
    }
    const ts = tarifsDe(f);
    if (etape.page === 2) {
      // Rien de choisi : « Suivant » si la formule propose des options
      const libelle = () => (derniereEtape() ? AUTRES : "Suivant");
      zone.innerHTML = '<fieldset class="bt-etape" id="bt-etape-tarif"><legend id="bt-etape-tarif-titre">Billetterie : choisissez vos billets · ' + esc(f.nom) + "</legend>" + listeTarifs(ts, true, etape.quantites, f) + "</fieldset>" +
        nav(true, libelle(), !derniereEtape());
      // « Ajouter d'autres billets » en bouton secondaire : « Commander » (Votre commande) est le bouton principal
      const majSuivant = () => { const b = $("bt-suivant"); b.textContent = libelle(); b.classList.toggle("btn-primary", !derniereEtape()); b.classList.toggle("btn-ghost", derniereEtape()); };
      brancherCompteurs(zone, (id, n) => { etape.quantites[id] = n; erreurChoix(""); majSuivant(); dessinerPanier(); });
      $("bt-precedent").addEventListener("click", () => allerA(1));
      $("bt-suivant").addEventListener("click", () => {
        if (!tarifsChoisis(f).length) { erreurChoix("Choisissez au moins un billet."); zone.querySelector(".bt-plus:not(:disabled)")?.focus(); return; }
        if (avecOptions(f)) allerA(3); else ajouterAuPanier();
      });
      return;
    }
    const lignesOptions = tarifsChoisis(f).flatMap(t => optionsLibres(t).map(o => {
      const n = etape.quantites[t.id], v = Math.min(etape.options[t.id + ":" + o.id] || 0, n);
      return '<li><span><span class="bt-tarif-nom">' + nomOption(o) + " · " + (o.type === "gratuit" ? "gratuite" : "+" + esc(euros(o.prix_centimes))) + "</span>" +
        (o.description ? '<span class="bt-tarif-desc">' + esc(o.description) + "</span>" : "") +
        '<span class="bt-tarif-desc">Pour vos billets « ' + esc(t.nom) + " »</span></span>" +
        '<span class="bt-droite"><select class="bt-qte bt-qte-option" data-cle="' + esc(t.id + ":" + o.id) + '" aria-label="Billets « ' + esc(t.nom) + " » avec « " + esc(o.nom) + ' »">' +
        Array.from({ length: n + 1 }, (_, i) => '<option value="' + i + '"' + (v === i ? " selected" : "") + ">" + i + (i ? " sur " + n : "") + "</option>").join("") + "</select></span></li>";
    }));
    zone.innerHTML = '<fieldset class="bt-etape" id="bt-etape-options"><legend id="bt-etape-options-titre">Billetterie : choisissez vos options · ' + esc(f.nom) + '</legend><ul class="bt-tarifs" aria-labelledby="bt-etape-options-titre">' + lignesOptions.join("") + "</ul></fieldset>" +
      nav(true, AUTRES, false);
    zone.querySelectorAll(".bt-qte-option").forEach(s => s.addEventListener("change", () => { etape.options[s.dataset.cle] = +s.value; dessinerPanier(); }));
    $("bt-precedent").addEventListener("click", () => allerA(2));
    $("bt-suivant").addEventListener("click", ajouterAuPanier);
  }
  function annoncer(msg) { const a = $("bt-annonce"); if (a) { a.textContent = ""; setTimeout(() => { a.textContent = msg; }, 50); } }

  // La sélection de l'assistant passe au panier : une ligne par tarif et par combinaison d'options ; retour à la page 1
  function selection() {
    const f = formuleChoisie();
    if (!f) return [];
    const ajout = [];
    for (const t of tarifsDe(f)) {
      const n = etape.quantites[t.id] || 0;
      for (let i = 0; i < n; i++) {
        const options = optionsLibres(t).filter(o => i < (etape.options[t.id + ":" + o.id] || 0)).map(o => o.id);
        const l = ajout.find(x => x.tarif_id === t.id && x.options.join() === options.join());
        if (l) l.n++; else ajout.push({ tarif_id: t.id, options, n: 1 });
      }
    }
    return ajout;
  }
  function ajouterAuPanier() {
    if (!formuleChoisie()) return false;
    const ajout = selection();
    const n = ajout.reduce((a, l) => a + l.n, 0);
    if (!n) { erreurChoix("Choisissez au moins un billet."); return false; }
    if (nbPanier() + n > MAX_COMMANDE) { erreurChoix("Pas plus de " + MAX_COMMANDE + " billets par commande."); return false; }
    for (const a of ajout) {
      const l = panier.find(x => x.tarif_id === a.tarif_id && x.options.join() === a.options.join());
      if (l) l.n += a.n; else panier.push(a);
    }
    etape = { page: 1, formule: null, quantites: {}, options: {} };
    erreurChoix("");
    naviguer("", true);
    dessinerEtape(); dessinerPanier();
    $("bt-panier-titre")?.focus();
    annoncer(n > 1 ? n + " billets ajoutés à la commande." : "1 billet ajouté à la commande.");
    return true;
  }

  // « Votre commande » : le panier (lignes qu'on peut retirer) plus la sélection en cours, le total et « Commander ».
  // Affichée dès qu'il y a un billet ; sur ordinateur, aussi vide à partir de l'étape 2 (la colonne ne saute pas)
  // Sur ordinateur, « Votre commande » s'aligne sur la première carte de la colonne de gauche (pas sur le titre de l'étape)
  function alignerCommande() {
    const s = document.querySelector(".bt-cote"), g = document.querySelector(".bt-gauche");
    if (!s || !g) return;
    const carte = [...g.querySelectorAll(".bt-carte, .bt-tarifs, .bt-formule")].find(x => x.offsetParent);
    s.style.marginTop = carte && matchMedia("(min-width: 900px)").matches ? Math.round(carte.getBoundingClientRect().top - g.getBoundingClientRect().top) + "px" : "";
  }
  addEventListener("resize", alignerCommande);

  // Description et infos pratiques (colonne de droite) : à la 1re étape, tant que la commande est vide
  function majInfos() {
    for (const i of document.querySelectorAll(".bt-desc-cote, .bt-infos-cote")) i.hidden = etape.page !== 1 || nbPanier() > 0;
  }

  function dessinerPanier() {
    const s = $("bt-panier");
    if (!s) return;
    majInfos();
    const lignes = [...panier.map((l, i) => ({ ...l, i })), ...selection()];
    s.hidden = !lignes.length && etape.page === 1;
    s.classList.toggle("vide", !lignes.length);
    let total = 0;
    // Regroupées par formule (dans l'ordre des formules), puis une ligne par tarif : « Tarif normal × 2 »
    const ligne = l => {
      const t = ev.tarifs.find(x => x.id === l.tarif_id), os = ev.options.filter(o => l.options.includes(o.id) || (o.obligatoire && o.tarif_ids.includes(t.id)));
      const unitaire = (t.type === "fixe" ? t.montant_centimes : t.type === "libre" ? t.minimum_centimes || 0 : 0) + os.reduce((a, o) => a + o.prix_centimes, 0);
      total += unitaire * l.n;
      const n = "\u00a0×\u00a0" + l.n;
      return '<li><span class="bt-cmd-nom">' + esc(t.nom + n) + (os.length ? '<span class="bt-tarif-desc">+ ' + os.map(o => esc(o.nom)).join(", ") + "</span>" : "") +
        (l.i != null ? '<button type="button" class="bt-retirer" data-i="' + l.i + '" aria-label="Retirer ' + esc(nomComplet(t) + n + (os.length ? " + " + os.map(o => o.nom).join(", ") : "")) + '">Retirer</button>' : "") + "</span>" +
        '<span class="bt-cmd-prix">' + esc(t.type === "libre" ? "dès " + euros(unitaire * l.n) : euros(unitaire * l.n)) + "</span></li>";
    };
    const groupes = formules().map(f => ({ f, ls: lignes.filter(l => (ev.tarifs.find(x => x.id === l.tarif_id)?.formule_id || "") === f.id) })).filter(g => g.ls.length);
    s.innerHTML = '<h2 id="bt-panier-titre" tabindex="-1">Votre commande</h2>' + (lignes.length ? '<div class="bt-cmd-lignes">' + groupes.map(g =>
      '<h3 class="bt-cmd-formule">' + esc(g.f.nom) + "</h3><ul>" + g.ls.map(ligne).join("") + "</ul>").join("") + "</div>" : '<p class="bt-cmd-vide">Choisissez vos billets : ils s\'ajouteront ici.</p>') +
      '<p class="bt-total"><span>Total</span><strong id="bt-panier-total">' + esc(euros(total)) + "</strong></p>" +
      // « Commander » et « Paiement sécurisé » seulement une fois le choix terminé : dernière étape (options, ou tarifs sans
      // options), ou page 1 avec un panier
      (etape.page === 1 || derniereEtape() ? '<button type="button" class="btn ' + (etape.page === 1 ? "btn-ghost" : "btn-primary") + ' bt-continuer" id="bt-continuer">Commander</button>' +
        '<p class="bt-securise"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>Paiement sécurisé</p>' : "");
    $("bt-continuer")?.addEventListener("click", continuer);
    alignerCommande();
    s.querySelectorAll(".bt-retirer").forEach(b => b.addEventListener("click", () => {
      panier.splice(+b.dataset.i, 1);
      dessinerPanier(); dessinerEtape(); alignerCommande();
      annoncer("Retiré de la commande.");
      ($("bt-panier") && !$("bt-panier").hidden ? $("bt-panier-titre") : document.querySelector("input[name=bt-formule]:not(:disabled)"))?.focus();
    }));
  }

  // Les billets choisis : { t (tarif), options cochées d'avance }
  // Tickets without a name (places suspendues) come last, after the participants' tickets (stable order otherwise)
  const billets = () => (parFormules() ? panier.flatMap(l => Array.from({ length: l.n }, () => ({ t: ev.tarifs.find(x => x.id === l.tarif_id), options: l.options })))
    : ev.tarifs.flatMap(t => Array.from({ length: quantites[t.id] || 0 }, () => ({ t, options: [] })))).sort((a, b) => !!a.t.sans_nom - !!b.t.sans_nom);
  const optionsDe = t => ev.options.filter(o => o.tarif_ids.includes(t.id));
  // Icône de l'option (Lucide, en or), devant son nom
  const ic = o => (o.icone && window.billetIcones ? billetIcones.svg(o.icone, "ic-or") : "");
  const nomOption = o => ic(o) + esc(o.nom);
  // Questions des participants (selon tarif et options) ; celles du payeur, une fois, dans ses coordonnées
  const questionsDe = t => ev.questions.filter(x => x.cible !== "payeur" && (x.tarif_ids.includes(t.id) || x.option_ids.some(o => optionsDe(t).some(op => op.id === o))));
  const questionsPayeur = () => ev.questions.filter(x => (x.cible || "participants") !== "participants");

  function champQuestion(i, x) {
    const id = "bt-q-" + i + "-" + x.id, nom = "q-" + i + "-" + x.id, req = x.obligatoire ? " required" : "";
    const label = '<label for="' + id + '">' + esc(x.intitule) + (x.obligatoire ? "" : ' <span class="opt">(facultatif)</span>') + "</label>";
    let input;
    if (x.type === "texte_long") input = '<textarea id="' + id + '" name="' + nom + '" maxlength="2000" rows="3"' + req + "></textarea>";
    else if (x.type === "liste") input = '<select id="' + id + '" name="' + nom + '"' + req + '><option value="">Choisir…</option>' + (x.valeurs || []).map(v => '<option value="' + esc(v) + '">' + esc(v) + "</option>").join("") + "</select>";
    else if (x.type === "oui_non") input = '<select id="' + id + '" name="' + nom + '"' + req + '><option value="">Choisir…</option><option value="oui">Oui</option><option value="non">Non</option></select>';
    else {
      const attrs = { nombre: 'type="number" step="any" inputmode="decimal"', date: 'type="date"', telephone: 'type="tel" maxlength="20" autocomplete="off"',
        code_postal: 'inputmode="numeric" maxlength="10" autocomplete="off"', texte_court: 'maxlength="250" autocomplete="off"' }[x.type] || 'maxlength="250"';
      input = '<input id="' + id + '" name="' + nom + '" ' + attrs + req + ">";
    }
    // Largeur à la mesure de la réponse attendue (texte long : pleine largeur ; liste : largeur de ses choix)
    const l = { texte_court: "l-texte", nombre: "l-nombre", date: "l-date", telephone: "l-tel", code_postal: "l-cp", liste: "l-liste", oui_non: "l-liste" }[x.type] || "";
    // Une question liée seulement à des options n'apparaît que si l'une d'elles est cochée
    return '<div class="field' + (l ? " " + l : "") + '" data-question="' + esc(x.id) + '" data-options="' + esc(x.option_ids.join(" ")) + '" data-tarif="' + (x.tarif_ids.length ? "1" : "") + '">' + label + input + "</div>";
  }

  // Étape 2 : participants, payeur, puis don, récapitulatif et code promo
  // Basket with an options step: each ticket's options are already chosen
  const optionsFigees = () => parFormules() && !formulesSimples();

  function formulaire() {
    const liste = billets(), figees = optionsFigees();
    const champ = (id, label, extra = "", val = "", l = "") => '<div class="field' + (l ? " " + l : "") + '"><label for="' + id + '">' + label + '</label><input id="' + id + '" name="' + id + '" value="' + esc(val) + '" ' + extra + "></div>";
    etapeRecap = false;
    // Two steps in one form: details (payer, participants), then donation, promo code and summary before paying
    $("bt-main").innerHTML = tete(ev) + '<form class="ba-form bt-commande" id="bt-form" novalidate><div class="bt-pas" id="bt-coordonnees">' +
      '<fieldset class="bt-payeur"><legend>Vos coordonnées</legend><div class="bt-bloc"><div class="ba-duo">' +
        champ("bt-payeur-prenom", "Prénom", 'autocomplete="given-name" maxlength="80" required') + champ("bt-payeur-nom", "Nom", 'autocomplete="family-name" maxlength="80" required') + "</div>" +
        champ("bt-payeur-email", "E-mail", 'type="email" autocomplete="email" required aria-describedby="bt-email-aide"', "", "l-email") +
        '<span class="aide bt-aide" id="bt-email-aide">Les billets et la confirmation seront envoyés à cette adresse.</span>' +
        questionsPayeur().map(x => champQuestion("payeur", x)).join("") +
      "</div></fieldset>" +
      liste.map(({ t, options: pre }, i) => {
        // « Ne pas demander nom et prénom » (places suspendues): neither names nor questions, options stay
        const opts = optionsDe(t), qs = t.sans_nom ? [] : questionsDe(t), fixes = opts.filter(o => o.obligatoire || pre.includes(o.id));
        return '<fieldset class="bt-billet" data-i="' + i + '" data-options="' + esc(fixes.map(o => o.id).join(" ")) + '"><legend>Billet ' + (i + 1) + " · " + esc(nomComplet(t)) + '</legend><div class="bt-bloc">' +
          (t.sans_nom ? '<p class="bt-sans-nom">' + esc(t.sans_nom_texte || "Nous nous chargeons d'offrir cette place. Merci\u00a0!") + "</p>" :
            '<div class="ba-duo">' + champ("bt-p" + i + "-prenom", "Prénom du participant", 'autocomplete="off" maxlength="80" required') +
            champ("bt-p" + i + "-nom", "Nom du participant", 'autocomplete="off" maxlength="80" required') + "</div>") +
          (t.type === "libre" ? champ("bt-p" + i + "-montant", "Montant de votre choix (€)" + (t.minimum_centimes ? ' <span class="opt">(au moins ' + esc(euros(t.minimum_centimes)) + ")</span>" : ""),
            'type="number" min="' + (t.minimum_centimes || 0) / 100 + '" step="0.01" inputmode="decimal" required', t.minimum_centimes ? String(t.minimum_centimes / 100) : "", "l-nombre") : "") +
          // Options chosen in the basket: listed, not editable here (« Modifier le choix des billets » to change them)
          (figees && fixes.length ? '<div class="bt-options-fixes"><h3>Options</h3><ul>' + fixes.map(o =>
            "<li>" + nomOption(o) + " · " + (o.type === "gratuit" ? "gratuite" : esc(euros(o.prix_centimes))) + (o.obligatoire ? " (incluse)" : "") + "</li>").join("") + "</ul></div>" : "") +
          (!figees && opts.length ? '<fieldset class="ba-cases"><legend>Options</legend>' + opts.map(o =>
            '<label class="check"><input type="checkbox" name="opt-' + i + '" value="' + esc(o.id) + '"' + (o.obligatoire ? " checked disabled" : o.complet ? " disabled" : pre.includes(o.id) ? " checked" : "") + "> " +
            nomOption(o) + " · " + (o.type === "gratuit" ? "gratuite" : esc(euros(o.prix_centimes))) + (o.obligatoire ? " (incluse)" : o.complet ? " (épuisée)" : "") +
            (o.description ? '<span class="bt-tarif-desc">' + esc(o.description) + "</span>" : "") + "</label>").join("") + "</fieldset>" : "") +
          qs.map(x => champQuestion(i, x)).join("") + "</div></fieldset>";
      }).join("") +
      '</div><div class="bt-pas" id="bt-etape-recap" hidden>' +
      // Donation first (one choice among cards, none by default, free amount in its own field), then the summary and the promo code below it (no card)
      (ev.don_propose ? '<fieldset class="bt-dons"><legend>Soutenir la paroisse</legend><div class="bt-bloc"><div class="bt-dons-choix">' +
        donsProposes().map(([v, l], k) =>
          '<label class="bt-don-choix' + (k ? "" : " bt-don-aucun") + (Number(v) === ev.don_suggere_centimes ? " bt-don-suggere" : "") + '"><input type="radio" name="bt-don-choix" value="' + v + '"' + (k ? "" : " checked") + ">" +
          "<span>" + l + "</span>" + (Number(v) === ev.don_suggere_centimes ? '<span class="bt-don-badge">Populaire</span>' : "") + "</label>").join("") + "</div>" +
        champ("bt-don", "Montant du don (€)", 'type="number" min="1" max="10000" step="1" inputmode="decimal"', "", "l-nombre") + "</div></fieldset>" : "") +
      '<section class="bt-carte bt-recap" aria-labelledby="bt-recap-titre"><h2 id="bt-recap-titre" tabindex="-1">Récapitulatif</h2><p class="bt-mention" id="bt-mention">Les billets ne sont pas remboursables mais peuvent être cédés.</p><ul id="bt-recap-lignes"></ul><p class="bt-total"><span>Total</span><strong id="bt-total"></strong></p></section>' +
      (ev.codes_promo ? '<div class="bt-code-promo"><div class="field l-code"><label for="bt-code">Code promo <span class="opt">(facultatif)</span></label>' +
        '<div class="ba-diffusion"><input id="bt-code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="10" value="' + esc(code?.code || "") + '"><button type="button" class="btn btn-ghost" id="bt-code-appliquer">Appliquer</button></div>' +
        '<span class="aide" id="bt-code-etat" role="status"></span></div></div>' : "") +
      "</div>" +
      // Bottom bar: back to the choice of tickets (details step) or to the details (summary step)
      '<div class="ba-actions bt-barre"><button type="button" class="btn btn-ghost" id="bt-retour">← Modifier le choix des billets</button>' +
      '<button type="button" class="btn btn-ghost" id="bt-precedent" hidden>← Précédent</button><span class="esp"></span>' +
      '<button type="submit" class="btn btn-primary" id="bt-valider">Suivant</button></div>' +
      "</form>";
    const f = $("bt-form");
    $("bt-retour").addEventListener("click", () => { etape.page = 1; naviguer(""); afficher(); ($("bt-reserver") || $("bt-continuer"))?.focus(); });
    $("bt-precedent").addEventListener("click", () => { naviguer("coordonnees"); etapeCommande(false); });
    // Questions liées à des options : visibles selon les options cochées
    const majQuestions = () => f.querySelectorAll(".bt-billet").forEach(fs => {
      const coches = optionsFigees() ? fs.dataset.options.split(" ") : [...fs.querySelectorAll("input[name^=opt-]:checked")].map(c => c.value);
      fs.querySelectorAll("[data-question]").forEach(d => { const h = !d.dataset.tarif && !d.dataset.options.split(" ").some(o => coches.includes(o)); if (d.hidden !== h) d.hidden = h; });
    });
    // The first ticket with names takes the payer's first and last names as they are typed; each field stops following
    // once typed by hand (and follows again when emptied)
    const n0 = liste.findIndex(x => !x.t.sans_nom);
    const SUIVIS = n0 < 0 ? {} : { ["bt-p" + n0 + "-prenom"]: "bt-payeur-prenom", ["bt-p" + n0 + "-nom"]: "bt-payeur-nom" }, suit = {};
    const recopier = () => { for (const [p, s] of Object.entries(SUIVIS)) if (suit[p]) $(p).value = $(s).value; };
    Object.values(SUIVIS).forEach(id => $(id).addEventListener("input", recopier));
    Object.keys(SUIVIS).forEach(id => $(id).addEventListener("input", () => { suit[id] = !$(id).value; }));
    if ($("bt-don")) {
      const d = () => { const libre = donChoisi() === "libre"; $("bt-don").closest(".field").hidden = !libre; return libre; };
      f.querySelectorAll("input[name=bt-don-choix]").forEach(x => x.addEventListener("change", () => { if (d()) $("bt-don").focus(); }));
      d();
    }
    $("bt-code-appliquer")?.addEventListener("click", appliquerCode);
    $("bt-code")?.addEventListener("keydown", ev2 => { if (ev2.key === "Enter") { ev2.preventDefault(); appliquerCode(); } });
    // What was typed before (other step, or before a reload) is put back
    remettreSaisie(f);
    for (const [p, s] of Object.entries(SUIVIS)) suit[p] = !$(p).value || $(p).value === $(s).value;
    if ($("bt-don")) $("bt-don").closest(".field").hidden = donChoisi() !== "libre";
    f.addEventListener("input", () => { majQuestions(); recap(); garderSaisie(); });
    f.addEventListener("change", () => { majQuestions(); recap(); garderSaisie(); });
    f.addEventListener("submit", valider);
    majQuestions(); recap();
    if (code) $("bt-code-etat").textContent = "Code " + code.code + " appliqué : " + reductionTexte(code) + ".";
    window.scrollTo(0, 0);
    $("bt-payeur-prenom").focus();
  }

  const reductionTexte = k => (k.reduction_type === "pourcent" ? "−" + k.valeur + " %" : "−" + euros(k.valeur) + " par billet") + (k.tarif_ids.length ? " sur " + ev.tarifs.filter(t => k.tarif_ids.includes(t.id)).map(nomComplet).join(", ") : "");
  async function appliquerCode() {
    const v = $("bt-code").value.trim();
    const etat = $("bt-code-etat");
    if (!v) { code = null; etat.textContent = ""; recap(); return; }
    try {
      code = await bapi.codeVerifier(slug, jeton, v);
      etat.textContent = "Code " + code.code + " appliqué : " + reductionTexte(code) + ".";
    } catch (e) { code = null; etat.textContent = erreurTexte(e); }
    recap();
  }

  // Lit le formulaire : la commande telle qu'envoyée à la base, et son récapitulatif estimé
  function lire() {
    const f = $("bt-form");
    const parts = billets().map(({ t, options: pre }, i) => {
      const fs = f.querySelector('.bt-billet[data-i="' + i + '"]');
      const options = optionsFigees() ? pre.filter(id => !ev.options.find(o => o.id === id)?.obligatoire)
        : [...fs.querySelectorAll("input[name^=opt-]:checked:not(:disabled)")].map(c => c.value);
      const reponses = {};
      fs.querySelectorAll("[data-question]:not([hidden])").forEach(d => { const el = d.querySelector("input, select, textarea"); if (el.value.trim()) reponses[d.dataset.question] = el.value.trim(); });
      return { tarif_id: t.id, prenom: $("bt-p" + i + "-prenom")?.value.trim() || "", nom: $("bt-p" + i + "-nom")?.value.trim() || "",
        ...(t.type === "libre" ? { montant_centimes: versCentimes($("bt-p" + i + "-montant").value) } : {}), options, reponses };
    });
    const choix = donChoisi(), don = choix === "libre" ? versCentimes($("bt-don").value) : Number(choix) || null;
    const reponsesPayeur = {};
    f.querySelectorAll(".bt-payeur [data-question]").forEach(d => { const el = d.querySelector("input, select, textarea"); if (el.value.trim()) reponsesPayeur[d.dataset.question] = el.value.trim(); });
    return { payeur: { prenom: $("bt-payeur-prenom").value.trim(), nom: $("bt-payeur-nom").value.trim(), email: $("bt-payeur-email").value.trim(), reponses: reponsesPayeur },
      participants: parts, code: code?.code || null, don_centimes: don };
  }
  function recap() {
    const c = lire();
    const lignes = []; let total = 0, reduction = 0;
    billets().forEach(({ t }, i) => {
      const p = c.participants[i];
      const base = t.type === "fixe" ? t.montant_centimes : t.type === "gratuit" ? 0 : Math.max(p.montant_centimes || 0, 0);
      const r = code && (!code.tarif_ids.length || code.tarif_ids.includes(t.id)) ? Math.min(base, code.reduction_type === "pourcent" ? Math.round(base * code.valeur / 100) : code.valeur) : 0;
      const opts = optionsDe(t).filter(o => o.obligatoire || p.options.includes(o.id));
      // Each ticket at its full price; the promo code has its own line below
      const montant = base + opts.reduce((a, o) => a + o.prix_centimes, 0);
      total += montant - r; reduction += r;
      // Participant first (first name, last name, in bold), then formule and tarif
      const qui = [p.prenom, p.nom].filter(Boolean).join(" ");
      lignes.push('<li><span>' + (qui ? '<strong class="bt-recap-qui">' + esc(qui) + "</strong> : " : "") + esc(nomComplet(t)) +
        (opts.length ? '<span class="bt-tarif-desc">+ ' + opts.map(nomOption).join(", ") + "</span>" : "") +
        "</span><span>" + esc(euros(montant)) + "</span></li>");
    });
    if (code) lignes.push('<li class="bt-recap-code"><span>Code promo ' + esc(code.code) + '<span class="bt-tarif-desc">' + esc(reductionTexte(code)) + "</span></span><span>" +
      (reduction ? "−" + esc(euros(reduction)) : "0 €") + "</span></li>");
    if (c.don_centimes > 0) { total += c.don_centimes; lignes.push("<li><span>Don à la paroisse</span><span>" + esc(euros(c.don_centimes)) + "</span></li>"); }
    // Only what changed is rewritten: leaving a field fires « change » while « Suivant » is being touched, and iOS drops
    // the tap if the page changes under the finger
    const ecrire = (el, prop, v) => { if (el[prop] !== v) el[prop] = v; };
    const html = lignes.join("");
    const ul = $("bt-recap-lignes"); // recreated with the form: what it shows is kept on the element itself
    if (ul.lignes !== html) { ul.innerHTML = html; ul.lignes = html; }
    ecrire($("bt-total"), "textContent", euros(total));
    ecrire($("bt-valider"), "textContent", !etapeRecap ? "Suivant" : total ? "Valider et payer" : "Valider l'inscription");
  }

  // Donation cards: none, 5, 20, 50, 100 €, the suggested amount if it is not one of them (highlighted, not preselected), free amount
  function donsProposes() {
    const montants = [500, 2000, 5000, 10000], sugg = ev.don_suggere_centimes;
    if (sugg > 0 && !montants.includes(sugg)) montants.push(sugg);
    return [["0", "Je ne souhaite pas soutenir la paroisse"], ...montants.sort((x, y) => x - y).map(c => [String(c), euros(c)]), ["libre", "Montant libre"]];
  }
  const donChoisi = () => document.querySelector("input[name=bt-don-choix]:checked")?.value || "0";

  // Shows the details step or the summary step
  function etapeCommande(recapitulatif) {
    etapeRecap = recapitulatif;
    $("bt-coordonnees").hidden = recapitulatif;
    $("bt-etape-recap").hidden = !recapitulatif;
    $("bt-precedent").hidden = !recapitulatif;
    $("bt-retour").hidden = recapitulatif;
    erreur("");
    recap();
    window.scrollTo(0, 0);
    // Donation cards first, summary below: the focus goes to the summary title without scrolling past the cards
    (recapitulatif ? $("bt-recap-titre") : $("bt-payeur-prenom")).focus({ preventScroll: true });
  }

  // First missing or invalid detail, in page order: [message, field], or null when the details are complete
  function probleme() {
    for (const el of $("bt-form").querySelectorAll("input[required], select[required], textarea[required]")) {
      if (el.closest("[hidden]") || el.disabled) continue;
      if (!el.value.trim()) return ["Ce champ est obligatoire : « " + el.labels[0].textContent.replace(/\s*\(.*\)\s*$/, "") + " ».", el];
    }
    const c = lire();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.payeur.email)) return ["L'adresse e-mail n'est pas valide.", $("bt-payeur-email")];
    for (const [i, { t }] of billets().entries()) {
      if (t.type === "libre" && !(c.participants[i].montant_centimes >= (t.minimum_centimes || 0))) return ["Le montant doit être d'au moins " + euros(t.minimum_centimes || 0) + ".", $("bt-p" + i + "-montant")];
    }
    return null;
  }

  async function valider(e) {
    e.preventDefault();
    erreur("");
    // The faulty field keeps the focus and a red outline until it is changed
    const montrer = (msg, el) => { erreur(msg); if (el) { el.setAttribute("aria-invalid", "true"); el.focus(); } };
    const pb = probleme();
    if (pb) return montrer(...pb);
    const c = lire();
    // Details step: once everything is filled in, on to the summary
    if (!etapeRecap) { naviguer("recapitulatif"); return etapeCommande(true); }
    if (donChoisi() === "libre" && !(c.don_centimes > 0 && c.don_centimes <= 1000000)) return montrer("Indiquez un montant de don entre 1 € et 10 000 €, ou choisissez une autre option.", $("bt-don"));
    $("bt-valider").disabled = true;
    try {
      const r = await bapi.commander(slug, jeton, c);
      quantites = {}; code = null; panier = []; saisie = {};
      try { sessionStorage.removeItem(CLE); } catch { /* private mode */ }
      history.replaceState(null, "", "?c=" + encodeURIComponent(r.jeton));
      // Commande payante : direction la page de paiement Stripe
      if (r.etat === "en_attente") return await payer(r.jeton);
      // Free order, confirmed at once: the tickets go by e-mail (in the background, the page does not wait for it)
      bapi.envoyerBillets(r.jeton).catch(() => {});
      await afficherCommande(r.jeton, true);
    } catch (ex) { montrer(erreurTexte(ex)); }
    finally { if ($("bt-valider")) $("bt-valider").disabled = false; }
  }

  // Ouvre la page de paiement Stripe ; en cas d'échec, la commande s'affiche avec le message
  async function payer(jc) {
    try {
      const { url } = await bapi.payer(jc);
      location.assign(url);
    } catch (e) {
      await afficherCommande(jc, false, erreurTexte(e));
    }
  }

  // Commande (lien secret) : confirmation après l'achat, ou retour plus tard
  async function afficherCommande(jc, apresAchat = false, alerte = "") {
    const c = await bapi.commande(jc);
    if (!c) return introuvable("Commande introuvable", "Ce lien ne mène à aucune commande. Vérifiez l'adresse reçue par e-mail.");
    enTete(c.billetterie);
    const titre = { validee: apresAchat ? "Merci, c'est confirmé !" : "Commande confirmée", en_attente: "Commande en attente de paiement", expiree: "Commande expirée",
      annulee: "Commande annulée", remboursee: "Commande remboursée" }[c.etat] || "Commande";
    const texte = {
      validee: "Votre commande n° " + c.numero + " est enregistrée.",
      en_attente: "Votre commande n° " + c.numero + " est enregistrée et vos places sont réservées jusqu'à " + heureFmt.format(new Date(c.expire_le)) +
        ". Réglez-la par carte pour la confirmer.",
      expiree: "Le paiement n'a pas été fait à temps : les places ont été libérées. Vous pouvez refaire une commande.",
    }[c.etat] || "";
    const b = c.billetterie, plages = plagesCommande(c), infos = infosPratiques({ ...b, lieu: b.lieu_nom || b.lieu_adresse || b.lieu_ville ? { nom: b.lieu_nom, adresse: b.lieu_adresse,
      code_postal: b.lieu_code_postal, ville: b.lieu_ville } : null }, plages);
    const ok = c.etat === "validee", rebours = ok ? compteARebours(plages) : "";
    const adresse = [b.lieu_nom, b.lieu_adresse, [b.lieu_code_postal, b.lieu_ville].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    // Infos pratiques actions: add to my calendar (.ics), route to the place
    const actions = (plages.length ? '<button type="button" class="btn btn-ghost" id="bt-agenda">' + icone("calendar") + "Ajouter à mon agenda</button>" : "") +
      (adresse ? '<a class="btn btn-ghost" id="bt-itineraire" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent(adresse) + '">' + icone("map-pin") + "Itinéraire</a>" : "");
    // Banner of the event (photo or video, theme and dates) on top, as on the purchase page
    $("bt-main").innerHTML = tete(b) +
      '<section class="bt-carte bt-confirmation' + (ok ? " ok" : "") + '" id="bt-confirmation">' + (ok ? '<div class="bt-coche">' + COCHE + "</div>" : "") +
      "<h2>" + esc(titre) + "</h2><p>" + esc(texte) + "</p>" +
      (rebours ? '<p class="bt-rebours" id="bt-rebours">' + esc(rebours) + "</p>" : "") +
      (c.etat === "validee" && c.billetterie.message_remerciement ? '<p class="bt-description">' + esc(c.billetterie.message_remerciement) + "</p>" : "") +
      (alerte ? '<p class="ba-erreur" id="bt-alerte" role="alert">' + esc(alerte) + "</p>" : "") +
      // Pending: pay, or « Vider la commande » (cancelled, seats freed, back to the event's first page)
      (c.etat === "en_attente" ? '<p class="ba-actions"><button type="button" class="btn btn-ghost" id="bt-vider">Vider la commande</button><span class="esp"></span>' +
        '<button type="button" class="btn btn-primary" id="bt-payer">Payer ' + esc(euros(c.total_centimes)) + " par carte</button></p>" : "") + "</section>" +
      (ok ? etapesSuite(c, plages) : "") +
      // Infos pratiques of the event, with its dates
      (infos ? '<div class="bt-commande-infos"><h2>Infos pratiques</h2><div class="bt-carte"><dl class="bt-infos">' + infos + "</dl>" +
        (actions ? '<p class="bt-infos-actions">' + actions + "</p>" : "") + "</div></div>" : "") +
      '<p><a href="./?e=' + encodeURIComponent(c.billetterie.slug) + '">Retour à l\'événement</a></p>';
    $("bt-payer")?.addEventListener("click", async ev2 => { ev2.target.disabled = true; await payer(jc); });
    $("bt-agenda")?.addEventListener("click", () => telecharger(new Blob([ics(c, plages)], { type: "text/calendar;charset=utf-8" }), b.slug + ".ics"));
    $("bt-vider")?.addEventListener("click", async ev2 => {
      ev2.target.disabled = true;
      try {
        const r = (await bapi.viderCommande(jc))?.resultat;
        // Paid in the meantime: the order is confirmed, not emptied
        if (r?.etat === "validee") return await afficherCommande(jc, true);
        quantites = {}; code = null; panier = []; saisie = {};
        // Everything kept for this event in the browser (choice, basket, what was typed) is cleared
        try { Object.keys(sessionStorage).filter(k => k.startsWith("billet:" + c.billetterie.slug + ":")).forEach(k => sessionStorage.removeItem(k)); } catch { /* private mode */ }
        location.assign(location.pathname + "?e=" + encodeURIComponent(c.billetterie.slug));
      } catch (e) { await afficherCommande(jc, false, erreurTexte(e)); }
    });
    window.scrollTo(0, 0);
  }

  // Tickets of the order (paid or added by hand): QR to scan at the entrance, short code to type if it can't be read

  // Retour de la page Stripe : on demande la confirmation (Stripe peut mettre quelques secondes à la donner)
  async function retourPaiement(jc) {
    $("bt-main").innerHTML = '<p class="bt-etat" id="bt-verification">Confirmation du paiement…</p>';
    for (let i = 0; i < 4; i++) {
      const c = await bapi.commande(jc);
      if (!c || c.etat !== "en_attente") break;
      let r = null;
      try { r = (await bapi.verifierPaiement(jc))?.resultat; } catch { /* on réessaie */ }
      if (r?.etat === "validee") break;
      await new Promise(f => setTimeout(f, 1500));
    }
    history.replaceState(null, "", "?c=" + encodeURIComponent(jc));
    await afficherCommande(jc, true);
  }

  // Each step has its own address: ?e=<slug> (choice of tickets, or formula), #billets and #options (formula steps),
  // #coordonnees, #recapitulatif. Back / forward move between steps; the basket and what was typed survive a reload.
  const PAGES = { 1: "", 2: "billets", 3: "options" };
  const TITRES = { billets: "Choix des billets", options: "Options", coordonnees: "Vos coordonnées", recapitulatif: "Récapitulatif" };
  const CLE = "billet:" + slug + ":" + (jeton || "");
  const etapeUrl = () => decodeURIComponent(location.hash.slice(1));
  function sauver() {
    try { sessionStorage.setItem(CLE, JSON.stringify({ quantites, panier, etape, code, saisie })); } catch { /* private mode */ }
  }
  function reprendre() {
    try {
      const d = JSON.parse(sessionStorage.getItem(CLE) || "null");
      if (d) ({ quantites = {}, panier = [], etape = etape, code = null, saisie = {} } = d);
    } catch { /* nothing saved */ }
  }
  // New address for the step just shown (replace: no new history entry)
  function naviguer(nom, remplacer = false) {
    const url = location.pathname + location.search + (nom ? "#" + nom : "");
    if (etapeUrl() !== nom) history[remplacer ? "replaceState" : "pushState"](null, "", url);
    if (ev) enTete(ev, TITRES[nom] || "");
    sauver();
  }
  // Form values by field (radios and checkboxes: checked or not)
  function garderSaisie() {
    const f = $("bt-form");
    if (!f) return;
    saisie = {};
    for (const el of f.querySelectorAll("input, select, textarea")) {
      if (el.disabled) continue;
      if (el.type === "radio" || el.type === "checkbox") saisie[(el.id || el.name) + "=" + el.value] = el.checked;
      else if (el.id) saisie[el.id] = el.value;
    }
    sauver();
  }
  function remettreSaisie(f) {
    for (const el of f.querySelectorAll("input, select, textarea")) {
      if (el.disabled) continue;
      const k = el.type === "radio" || el.type === "checkbox" ? (el.id || el.name) + "=" + el.value : el.id;
      if (!(k in saisie)) continue;
      if (el.type === "radio" || el.type === "checkbox") el.checked = saisie[k]; else el.value = saisie[k];
    }
  }
  // Shows the step named in the address; a step whose prerequisites are missing falls back to the first valid one
  function montrerEtape() {
    const demandee = etapeUrl();
    const assistant = ev.tarifs.length && parFormules() && !formulesSimples();
    let nom = demandee in TITRES ? demandee : "";
    if (nom === "options" && !(assistant && formuleChoisie() && avecOptions(formuleChoisie()))) nom = "billets";
    if (nom === "billets" && !(assistant && formuleChoisie())) nom = "";
    if ((nom === "coordonnees" || nom === "recapitulatif") && !(ev.vente === "ouverte" && billets().length)) nom = "";
    if (nom !== demandee) naviguer(nom, true); else { enTete(ev, TITRES[nom] || ""); sauver(); }
    if (nom === "coordonnees" || nom === "recapitulatif") {
      if (!$("bt-form")) formulaire();
      if (nom === "recapitulatif" && probleme()) { nom = "coordonnees"; naviguer(nom, true); }
      return etapeCommande(nom === "recapitulatif");
    }
    etape.page = nom === "options" ? 3 : nom === "billets" ? 2 : 1;
    if (assistant && $("bt-assistant")) { erreurChoix(""); dessinerEtape(); dessinerPanier(); }
    else afficher();
    window.scrollTo(0, 0);
  }
  addEventListener("popstate", () => { if (ev && slug && !q.get("c")) montrerEtape(); });
  addEventListener("pagehide", () => { if (ev) sauver(); });

  function introuvable(titre = "Événement introuvable", texte = "Ce lien ne mène à aucun événement ouvert. Vérifiez l'adresse, ou demandez le bon lien à l'organisateur.") {
    $("bt-main").innerHTML = '<section class="bt-introuvable"><h2>' + esc(titre) + "</h2><p>" + esc(texte) + "</p></section>";
  }

  async function charger() {
    try {
      if (q.get("c") && q.get("paiement") === "ok") return await retourPaiement(q.get("c"));
      if (q.get("c")) return await afficherCommande(q.get("c"));
      if (!slug) return introuvable();
      ev = await bapi.evenement(slug, jeton);
      if (ev) ev.formules ||= []; // base sans la migration 07
      if (!ev) return introuvable();
      reprendre();
      montrerEtape();
    } catch {
      $("bt-main").innerHTML = '<p class="bt-etat">La billetterie ne répond pas. Réessayez dans un instant.</p>';
    }
  }
  charger();
})();
