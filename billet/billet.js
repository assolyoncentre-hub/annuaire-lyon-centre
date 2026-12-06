// [module billet] Page publique : ?e=<slug> (et &k=<jeton> pour un lien privé) affiche l'événement, ses tarifs et le
// parcours d'achat (choix des billets, participants, options, questions, payeur, code promo, don, récapitulatif) ;
// ?c=<jeton de commande> affiche une commande (lien secret de l'acheteur).
// Les montants affichés ici ne sont qu'une estimation : la base recalcule tout (billet_commander).
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bapi = window.__billetApi || window.makeBilletApi();
  const TZ = "Europe/Paris";
  const jourFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
  const heureFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const memeJour = (a, b) => jourFmt.format(a) === jourFmt.format(b);
  const euros = c => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: c % 100 ? 2 : 0 });
  const versCentimes = v => (String(v ?? "").trim() === "" ? null : Math.round(Number(String(v).replace(",", ".")) * 100));
  const MAX_COMMANDE = 20;
  const q = new URLSearchParams(location.search);
  const slug = q.get("e"), jeton = q.get("k");
  let ev = null, quantites = {}, code = null;

  // « samedi 19 décembre 2026 · 20:00 – 22:00 », « Du … au … », ou rien pour un événement sans date
  function quand(e) {
    if (e.duree === "sans" || !e.debut) return "";
    const d = new Date(e.debut), f = e.fin ? new Date(e.fin) : null;
    if (!f || memeJour(d, f)) return jourFmt.format(d) + " · " + heureFmt.format(d) + (f && +f !== +d ? " – " + heureFmt.format(f) : "");
    return "Du " + jourFmt.format(d) + " au " + jourFmt.format(f);
  }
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

  function enTete(e) {
    document.title = e.nom + " – Billetterie Église Lyon Centre";
    if (/^#[0-9a-f]{6}$/i.test(e.couleur || "")) document.documentElement.style.setProperty("--page", e.couleur);
    $("bt-nom").textContent = e.nom;
    $("bt-quand").textContent = quand(e);
  }

  // Combien de billets de ce tarif peut-on prendre (0 si complet)
  function maxTarif(t) {
    if (t.complet) return 0;
    let m = Math.min(t.max_par_commande || 10, MAX_COMMANDE);
    if (t.restants != null) m = Math.min(m, t.restants);
    if (ev.places_restantes != null) m = Math.min(m, ev.places_restantes);
    return m;
  }
  const ouverte = () => ev.vente === "ouverte" && ev.tarifs.some(t => maxTarif(t) > 0);

  // Étape 1 : l'événement et le choix des billets
  function afficher() {
    const e = ev;
    enTete(e);
    if (e.banniere_url && /^https:\/\//.test(e.banniere_url) && !document.querySelector("#bt-hero img.banniere")) {
      const img = document.createElement("img");
      img.className = "banniere"; img.alt = ""; img.src = e.banniere_url;
      $("bt-hero").prepend(img);
    }
    const lieu = e.lieu ? [e.lieu.nom, e.lieu.adresse, [e.lieu.code_postal, e.lieu.ville].filter(Boolean).join(" ")].filter(Boolean) : [];
    const contact = [e.contact_email && '<a href="mailto:' + esc(e.contact_email) + '">' + esc(e.contact_email) + "</a>", e.contact_telephone && esc(e.contact_telephone)].filter(Boolean);
    const bandeau = VENTE[e.vente] ? '<p class="bt-bandeau ferme" id="bt-vente">' + esc(VENTE[e.vente](e)) + "</p>"
      : e.places_restantes != null ? '<p class="bt-bandeau" id="bt-places">' + (e.places_restantes > 1 ? e.places_restantes + " places restantes" : e.places_restantes + " place restante") + "</p>" : "";
    const choix = ouverte();
    $("bt-main").innerHTML =
      (e.presentation || e.description ? '<section class="bt-carte">' +
        (e.presentation ? '<p class="bt-presentation">' + esc(e.presentation) + "</p>" : "") +
        (e.description ? '<p class="bt-description">' + esc(e.description) + "</p>" : "") + "</section>" : "") +
      (lieu.length || contact.length ? '<h2>Infos pratiques</h2><dl class="bt-carte bt-infos">' +
        (lieu.length ? "<dt>Lieu</dt><dd>" + lieu.map(esc).join("<br>") + "</dd>" : "") +
        (contact.length ? "<dt>Contact</dt><dd>" + contact.join("<br>") + "</dd>" : "") + "</dl>" : "") +
      '<h2 id="bt-billets-titre">Billets</h2>' + bandeau +
      (e.tarifs.length ? '<ul class="bt-tarifs" id="bt-tarifs" aria-labelledby="bt-billets-titre">' + e.tarifs.map(t => {
        const max = choix ? maxTarif(t) : 0;
        return "<li><span><span class=\"bt-tarif-nom\" id=\"bt-t-" + esc(t.id) + '">' + esc(t.nom) + "</span>" +
          (t.description ? '<span class="bt-tarif-desc">' + esc(t.description) + "</span>" : "") +
          (t.restants != null && !t.complet ? '<span class="bt-reste">' + t.restants + (t.restants > 1 ? " restants" : " restant") + "</span>" : "") +
          '</span><span class="bt-droite"><span class="bt-prix' + (t.complet ? " bt-complet" : "") + '">' + (t.complet ? "Complet" : esc(prix(t))) + "</span>" +
          (max ? '<select class="bt-qte" data-tarif="' + esc(t.id) + '" aria-label="Nombre de billets « ' + esc(t.nom) + ' »">' +
            Array.from({ length: max + 1 }, (_, i) => '<option value="' + i + '"' + ((quantites[t.id] || 0) === i ? " selected" : "") + ">" + i + "</option>").join("") + "</select>" : "") +
          "</span></li>";
      }).join("") + "</ul>" +
        (choix ? '<p class="ba-erreur" id="bt-erreur" role="alert" hidden></p><div class="bt-suite"><span id="bt-nb" class="bt-nb"></span><button type="button" class="btn btn-primary" id="bt-reserver">Réserver</button></div>' : "")
        : '<p class="bt-etat">Aucun billet n\'est proposé pour le moment.</p>');
    if (!choix) return;
    const majNb = () => {
      const n = Object.values(quantites).reduce((a, b) => a + b, 0);
      $("bt-nb").textContent = n ? (n > 1 ? n + " billets choisis" : "1 billet choisi") : "";
    };
    document.querySelectorAll(".bt-qte").forEach(s => s.addEventListener("change", () => { quantites[s.dataset.tarif] = +s.value; majNb(); }));
    majNb();
    $("bt-reserver").addEventListener("click", () => {
      const n = Object.values(quantites).reduce((a, b) => a + b, 0);
      const p = $("bt-erreur");
      if (!n) { p.textContent = "Choisissez au moins un billet."; p.hidden = false; document.querySelector(".bt-qte")?.focus(); return; }
      if (n > MAX_COMMANDE) { p.textContent = "Pas plus de " + MAX_COMMANDE + " billets par commande."; p.hidden = false; return; }
      if (ev.places_restantes != null && n > ev.places_restantes) { p.textContent = "Il ne reste que " + ev.places_restantes + " place(s)."; p.hidden = false; return; }
      formulaire();
    });
  }

  // Les billets choisis, dans l'ordre des tarifs
  const billets = () => ev.tarifs.flatMap(t => Array.from({ length: quantites[t.id] || 0 }, () => t));
  const optionsDe = t => ev.options.filter(o => o.tarif_ids.includes(t.id));
  const questionsDe = t => ev.questions.filter(x => x.tarif_ids.includes(t.id) || x.option_ids.some(o => optionsDe(t).some(op => op.id === o)));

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
    // Une question liée seulement à des options n'apparaît que si l'une d'elles est cochée
    return '<div class="field" data-question="' + esc(x.id) + '" data-options="' + esc(x.option_ids.join(" ")) + '" data-tarif="' + (x.tarif_ids.length ? "1" : "") + '">' + label + input + "</div>";
  }

  // Étape 2 : participants, payeur, code promo, don, récapitulatif
  function formulaire() {
    const liste = billets();
    const champ = (id, label, extra = "", val = "") => '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" name="' + id + '" value="' + esc(val) + '" ' + extra + "></div>";
    $("bt-main").innerHTML = '<form class="ba-form bt-commande" id="bt-form" novalidate>' +
      '<div><button type="button" class="btn btn-ghost" id="bt-retour">← Modifier le choix des billets</button></div>' +
      '<fieldset><legend>Vos coordonnées</legend><div class="ba-duo">' +
        champ("bt-payeur-prenom", "Prénom", 'autocomplete="given-name" maxlength="80" required') + champ("bt-payeur-nom", "Nom", 'autocomplete="family-name" maxlength="80" required') + "</div>" +
        champ("bt-payeur-email", "E-mail", 'type="email" autocomplete="email" required aria-describedby="bt-email-aide"') +
        '<span class="aide bt-aide" id="bt-email-aide">Les billets et la confirmation seront envoyés à cette adresse.</span>' +
      "</fieldset>" +
      liste.map((t, i) => {
        const opts = optionsDe(t), qs = questionsDe(t);
        return '<fieldset class="bt-billet" data-i="' + i + '"><legend>Billet ' + (i + 1) + " · " + esc(t.nom) + "</legend>" +
          '<div class="ba-duo">' + champ("bt-p" + i + "-prenom", "Prénom du participant", 'autocomplete="off" maxlength="80" required') +
          champ("bt-p" + i + "-nom", "Nom du participant", 'autocomplete="off" maxlength="80" required') + "</div>" +
          (i === 0 ? '<div class="field"><label class="check"><input type="checkbox" id="bt-moi"> Je participe (reprendre mes prénom et nom)</label></div>' : "") +
          (t.type === "libre" ? champ("bt-p" + i + "-montant", "Montant de votre choix (€)" + (t.minimum_centimes ? ' <span class="opt">(au moins ' + esc(euros(t.minimum_centimes)) + ")</span>" : ""),
            'type="number" min="' + (t.minimum_centimes || 0) / 100 + '" step="0.01" inputmode="decimal" required', t.minimum_centimes ? String(t.minimum_centimes / 100) : "") : "") +
          (opts.length ? '<fieldset class="ba-cases"><legend>Options</legend>' + opts.map(o =>
            '<label class="check"><input type="checkbox" name="opt-' + i + '" value="' + esc(o.id) + '"' + (o.obligatoire ? " checked disabled" : o.complet ? " disabled" : "") + "> " +
            esc(o.nom) + " · " + (o.type === "gratuit" ? "gratuite" : esc(euros(o.prix_centimes))) + (o.obligatoire ? " (incluse)" : o.complet ? " (épuisée)" : "") +
            (o.description ? '<span class="bt-tarif-desc">' + esc(o.description) + "</span>" : "") + "</label>").join("") + "</fieldset>" : "") +
          qs.map(x => champQuestion(i, x)).join("") + "</fieldset>";
      }).join("") +
      (ev.codes_promo ? '<fieldset><legend>Code promo</legend><div class="field"><label for="bt-code">Code <span class="opt">(facultatif)</span></label>' +
        '<div class="ba-diffusion"><input id="bt-code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="10" value="' + esc(code?.code || "") + '"><button type="button" class="btn btn-ghost" id="bt-code-appliquer">Appliquer</button></div>' +
        '<span class="aide" id="bt-code-etat" role="status"></span></div></fieldset>' : "") +
      (ev.don_propose ? '<fieldset><legend>Soutenir la paroisse</legend><div class="field"><label class="check"><input type="checkbox" id="bt-don-oui"> Ajouter un don à ma commande</label></div>' +
        champ("bt-don", "Montant du don (€)", 'type="number" min="1" step="1" inputmode="decimal"', ev.don_suggere_centimes ? String(ev.don_suggere_centimes / 100) : "") + "</fieldset>" : "") +
      '<section class="bt-carte bt-recap" aria-labelledby="bt-recap-titre"><h2 id="bt-recap-titre">Récapitulatif</h2><ul id="bt-recap-lignes"></ul><p class="bt-total"><span>Total</span><strong id="bt-total"></strong></p></section>' +
      '<p class="ba-erreur" id="bt-erreur" role="alert" hidden></p>' +
      '<div class="ba-actions"><button type="submit" class="btn btn-primary" id="bt-valider">Valider la commande</button></div>' +
      "</form>";
    const f = $("bt-form");
    $("bt-retour").addEventListener("click", () => { afficher(); $("bt-reserver")?.focus(); });
    // Questions liées à des options : visibles selon les options cochées
    const majQuestions = () => f.querySelectorAll(".bt-billet").forEach(fs => {
      const coches = [...fs.querySelectorAll("input[name^=opt-]:checked")].map(c => c.value);
      fs.querySelectorAll("[data-question]").forEach(d => { d.hidden = !d.dataset.tarif && !d.dataset.options.split(" ").some(o => coches.includes(o)); });
    });
    const recopier = () => { if ($("bt-moi")?.checked) { $("bt-p0-prenom").value = $("bt-payeur-prenom").value; $("bt-p0-nom").value = $("bt-payeur-nom").value; } };
    $("bt-moi").addEventListener("change", recopier);
    ["bt-payeur-prenom", "bt-payeur-nom"].forEach(id => $(id).addEventListener("input", recopier));
    if ($("bt-don-oui")) { const d = () => { $("bt-don").closest(".field").hidden = !$("bt-don-oui").checked; }; $("bt-don-oui").addEventListener("change", d); d(); }
    $("bt-code-appliquer")?.addEventListener("click", appliquerCode);
    $("bt-code")?.addEventListener("keydown", ev2 => { if (ev2.key === "Enter") { ev2.preventDefault(); appliquerCode(); } });
    f.addEventListener("input", () => { majQuestions(); recap(); });
    f.addEventListener("change", () => { majQuestions(); recap(); });
    f.addEventListener("submit", valider);
    majQuestions(); recap();
    if (code) $("bt-code-etat").textContent = "Code " + code.code + " appliqué : " + reductionTexte(code) + ".";
    window.scrollTo(0, 0);
    $("bt-payeur-prenom").focus();
  }

  const reductionTexte = k => (k.reduction_type === "pourcent" ? "−" + k.valeur + " %" : "−" + euros(k.valeur) + " par billet") + (k.tarif_ids.length ? " sur " + ev.tarifs.filter(t => k.tarif_ids.includes(t.id)).map(t => t.nom).join(", ") : "");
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
    const parts = billets().map((t, i) => {
      const fs = f.querySelector('.bt-billet[data-i="' + i + '"]');
      const options = [...fs.querySelectorAll("input[name^=opt-]:checked:not(:disabled)")].map(c => c.value);
      const reponses = {};
      fs.querySelectorAll("[data-question]:not([hidden])").forEach(d => { const el = d.querySelector("input, select, textarea"); if (el.value.trim()) reponses[d.dataset.question] = el.value.trim(); });
      return { tarif_id: t.id, prenom: $("bt-p" + i + "-prenom").value.trim(), nom: $("bt-p" + i + "-nom").value.trim(),
        ...(t.type === "libre" ? { montant_centimes: versCentimes($("bt-p" + i + "-montant").value) } : {}), options, reponses };
    });
    const don = $("bt-don-oui")?.checked ? versCentimes($("bt-don").value) : null;
    return { payeur: { prenom: $("bt-payeur-prenom").value.trim(), nom: $("bt-payeur-nom").value.trim(), email: $("bt-payeur-email").value.trim() },
      participants: parts, code: code?.code || null, don_centimes: don };
  }
  function recap() {
    const c = lire();
    const lignes = []; let total = 0;
    billets().forEach((t, i) => {
      const p = c.participants[i];
      const base = t.type === "fixe" ? t.montant_centimes : t.type === "gratuit" ? 0 : Math.max(p.montant_centimes || 0, 0);
      const r = code && (!code.tarif_ids.length || code.tarif_ids.includes(t.id)) ? Math.min(base, code.reduction_type === "pourcent" ? Math.round(base * code.valeur / 100) : code.valeur) : 0;
      const opts = optionsDe(t).filter(o => o.obligatoire || p.options.includes(o.id));
      const montant = base - r + opts.reduce((a, o) => a + o.prix_centimes, 0);
      total += montant;
      lignes.push('<li><span>' + esc(t.nom) + (p.prenom || p.nom ? " · " + esc([p.prenom, p.nom].filter(Boolean).join(" ")) : "") +
        (opts.length ? '<span class="bt-tarif-desc">+ ' + opts.map(o => esc(o.nom)).join(", ") + "</span>" : "") +
        (r ? '<span class="bt-tarif-desc">Code ' + esc(code.code) + " : −" + esc(euros(r)) + "</span>" : "") + "</span><span>" + esc(euros(montant)) + "</span></li>");
    });
    if (c.don_centimes > 0) { total += c.don_centimes; lignes.push("<li><span>Don à la paroisse</span><span>" + esc(euros(c.don_centimes)) + "</span></li>"); }
    $("bt-recap-lignes").innerHTML = lignes.join("");
    $("bt-total").textContent = euros(total);
    $("bt-valider").textContent = total ? "Valider et payer " + euros(total) : "Valider l'inscription";
  }

  async function valider(e) {
    e.preventDefault();
    const err = $("bt-erreur"); err.hidden = true;
    const montrer = (msg, el) => { err.textContent = msg; err.hidden = false; if (el) el.focus(); else err.scrollIntoView({ block: "center" }); };
    // Premier champ obligatoire vide ou non valable, dans l'ordre de la page
    for (const el of $("bt-form").querySelectorAll("input[required], select[required], textarea[required]")) {
      if (el.closest("[hidden]") || el.disabled) continue;
      if (!el.value.trim()) return montrer("Ce champ est obligatoire : « " + el.labels[0].textContent.replace(/\s*\(.*\)\s*$/, "") + " ».", el);
    }
    const c = lire();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.payeur.email)) return montrer("L'adresse e-mail n'est pas valide.", $("bt-payeur-email"));
    for (const [i, t] of billets().entries()) {
      if (t.type === "libre" && !(c.participants[i].montant_centimes >= (t.minimum_centimes || 0))) return montrer("Le montant doit être d'au moins " + euros(t.minimum_centimes || 0) + ".", $("bt-p" + i + "-montant"));
    }
    if ($("bt-don-oui")?.checked && !(c.don_centimes > 0)) return montrer("Indiquez le montant du don, ou décochez-le.", $("bt-don"));
    $("bt-valider").disabled = true;
    try {
      const r = await bapi.commander(slug, jeton, c);
      quantites = {}; code = null;
      history.replaceState(null, "", "?c=" + encodeURIComponent(r.jeton));
      // Commande payante : direction la page de paiement Stripe
      if (r.etat === "en_attente") return await payer(r.jeton);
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
      validee: "Votre commande n° " + c.numero + " est enregistrée. Une confirmation sera envoyée à " + c.payeur.email + ".",
      en_attente: "Votre commande n° " + c.numero + " est enregistrée et vos places sont réservées jusqu'à " + heureFmt.format(new Date(c.expire_le)) +
        ". Réglez-la par carte pour la confirmer.",
      expiree: "Le paiement n'a pas été fait à temps : les places ont été libérées. Vous pouvez refaire une commande.",
    }[c.etat] || "";
    $("bt-main").innerHTML = '<section class="bt-carte bt-confirmation" id="bt-confirmation"><h2>' + esc(titre) + "</h2><p>" + esc(texte) + "</p>" +
      (c.etat === "validee" && c.billetterie.message_remerciement ? '<p class="bt-description">' + esc(c.billetterie.message_remerciement) + "</p>" : "") +
      (alerte ? '<p class="ba-erreur" id="bt-erreur" role="alert">' + esc(alerte) + "</p>" : "") +
      (c.etat === "en_attente" ? '<p><button type="button" class="btn btn-primary" id="bt-payer">Payer ' + esc(euros(c.total_centimes)) + " par carte</button></p>" : "") + "</section>" +
      '<section class="bt-carte bt-recap" aria-labelledby="bt-recap-titre"><h2 id="bt-recap-titre">Récapitulatif</h2><ul>' +
      c.participants.map(p => "<li><span>" + esc(p.tarif) + " · " + esc(p.prenom + " " + p.nom) + (p.options.length ? '<span class="bt-tarif-desc">+ ' + p.options.map(esc).join(", ") + "</span>" : "") +
        "</span><span>" + esc(euros(p.montant_centimes)) + "</span></li>").join("") +
      (c.don_centimes ? "<li><span>Don à la paroisse</span><span>" + esc(euros(c.don_centimes)) + "</span></li>" : "") +
      '</ul><p class="bt-total"><span>Total</span><strong>' + esc(euros(c.total_centimes)) + "</strong></p>" +
      (c.reduction_centimes ? '<p class="bt-tarif-desc">Dont réduction : ' + esc(euros(c.reduction_centimes)) + "</p>" : "") + "</section>" +
      '<p><a href="./?e=' + encodeURIComponent(c.billetterie.slug) + '">Retour à l\'événement</a></p>';
    $("bt-payer")?.addEventListener("click", async ev2 => { ev2.target.disabled = true; await payer(jc); });
    window.scrollTo(0, 0);
  }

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

  function introuvable(titre = "Événement introuvable", texte = "Ce lien ne mène à aucun événement ouvert. Vérifiez l'adresse, ou demandez le bon lien à l'organisateur.") {
    $("bt-quand").textContent = "";
    $("bt-main").innerHTML = '<section class="bt-introuvable"><h2>' + esc(titre) + "</h2><p>" + esc(texte) + "</p></section>";
  }

  async function charger() {
    try {
      if (q.get("c") && q.get("paiement") === "ok") return await retourPaiement(q.get("c"));
      if (q.get("c")) return await afficherCommande(q.get("c"));
      if (!slug) return introuvable();
      ev = await bapi.evenement(slug, jeton);
      ev ? afficher() : introuvable();
    } catch {
      $("bt-main").innerHTML = '<p class="bt-etat">La billetterie ne répond pas. Réessayez dans un instant.</p>';
    }
  }
  charger();
})();
