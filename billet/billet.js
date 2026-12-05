// [module billet] Page publique d'un événement : lit ?e=<slug> (et &k=<jeton> pour un lien privé), affiche
// l'événement et ses tarifs. La réservation (lot 4) viendra s'ajouter sous les tarifs.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bapi = window.__billetApi || window.makeBilletApi();
  const TZ = "Europe/Paris";
  const jourFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
  const heureFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const memeJour = (a, b) => jourFmt.format(a) === jourFmt.format(b);
  const euros = c => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: c % 100 ? 2 : 0 });

  // « samedi 19 décembre 2026 à 20:00 », « du … au … », ou rien pour un événement sans date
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

  function afficher(e) {
    document.title = e.nom + " – Billetterie Église Lyon Centre";
    if (/^#[0-9a-f]{6}$/i.test(e.couleur || "")) document.documentElement.style.setProperty("--page", e.couleur);
    $("bt-nom").textContent = e.nom;
    $("bt-quand").textContent = quand(e);
    if (e.banniere_url && /^https:\/\//.test(e.banniere_url)) {
      const img = document.createElement("img");
      img.className = "banniere"; img.alt = ""; img.src = e.banniere_url;
      $("bt-hero").prepend(img);
    }
    const lieu = e.lieu ? [e.lieu.nom, e.lieu.adresse, [e.lieu.code_postal, e.lieu.ville].filter(Boolean).join(" ")].filter(Boolean) : [];
    const contact = [e.contact_email && '<a href="mailto:' + esc(e.contact_email) + '">' + esc(e.contact_email) + "</a>", e.contact_telephone && esc(e.contact_telephone)].filter(Boolean);
    const bandeau = VENTE[e.vente] ? '<p class="bt-bandeau ferme" id="bt-vente">' + esc(VENTE[e.vente](e)) + "</p>"
      : e.places_restantes != null ? '<p class="bt-bandeau" id="bt-places">' + (e.places_restantes > 1 ? e.places_restantes + " places restantes" : e.places_restantes + " place restante") + "</p>" : "";
    $("bt-main").innerHTML =
      (e.presentation || e.description ? '<section class="bt-carte">' +
        (e.presentation ? '<p class="bt-presentation">' + esc(e.presentation) + "</p>" : "") +
        (e.description ? '<p class="bt-description">' + esc(e.description) + "</p>" : "") + "</section>" : "") +
      (lieu.length || contact.length ? '<h2>Infos pratiques</h2><dl class="bt-carte bt-infos">' +
        (lieu.length ? "<dt>Lieu</dt><dd>" + lieu.map(esc).join("<br>") + "</dd>" : "") +
        (contact.length ? "<dt>Contact</dt><dd>" + contact.join("<br>") + "</dd>" : "") + "</dl>" : "") +
      "<h2>Billets</h2>" + bandeau +
      (e.tarifs.length ? '<ul class="bt-tarifs" id="bt-tarifs">' + e.tarifs.map(t =>
        "<li><span><span class=\"bt-tarif-nom\">" + esc(t.nom) + "</span>" +
        (t.description ? '<span class="bt-tarif-desc">' + esc(t.description) + "</span>" : "") +
        (t.restants != null && !t.complet ? '<span class="bt-reste">' + t.restants + (t.restants > 1 ? " restants" : " restant") + "</span>" : "") +
        '</span><span class="bt-prix' + (t.complet ? " bt-complet" : "") + '">' + (t.complet ? "Complet" : esc(prix(t))) + "</span></li>").join("") + "</ul>"
        : '<p class="bt-etat">Aucun billet n\'est proposé pour le moment.</p>');
  }

  function introuvable() {
    $("bt-quand").textContent = "";
    $("bt-main").innerHTML = '<section class="bt-introuvable"><h2>Événement introuvable</h2><p>Ce lien ne mène à aucun événement ouvert. Vérifiez l\'adresse, ou demandez le bon lien à l\'organisateur.</p></section>';
  }

  async function charger() {
    const q = new URLSearchParams(location.search);
    const slug = q.get("e");
    if (!slug) return introuvable();
    try {
      const e = await bapi.evenement(slug, q.get("k"));
      e ? afficher(e) : introuvable();
    } catch {
      $("bt-main").innerHTML = '<p class="bt-etat">La billetterie ne répond pas. Réessayez dans un instant.</p>';
    }
  }
  charger();
})();
