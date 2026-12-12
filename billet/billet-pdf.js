// [module billet] Billet PDF A4 d'un participant (maquette validée : artefact « Billet PDF A4 »).
// Dessiné dans le navigateur avec jsPDF (MIT, billet/jspdf.umd.min.js, recopiée telle quelle) et les polices du site
// (billet/polices/*.js, en base64, Licence SIL OFL), chargés à la première demande. Le QR vient de qrcode-generator.js.
// window.billetPdf.telecharger(donnees) : donnees comme renvoyées par billet_admin_billet.
// Bandeau bleu, ou or dès que le billet a une option payante (Carré Or).
(() => {
  const base = (document.currentScript?.src || location.href).replace(/[^/]*$/, "");
  const charger = src => new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = base + src; s.onload = ok; s.onerror = () => ko(new Error("Impossible de charger " + src + "."));
    document.head.appendChild(s);
  });
  const POLICES = [["dmsans-400", "DMSans", "normal"], ["dmsans-500", "DMSans", "medium"], ["dmsans-700", "DMSans", "bold"],
    ["montserrat-600", "Montserrat", "semibold"], ["montserrat-700", "Montserrat", "bold"], ["phudu-700", "Phudu", "bold"]];
  let pret = null;
  const preparer = () => pret ||= (async () => {
    if (!window.jspdf) await charger("jspdf.umd.min.js");
    if (!window.qrcode) await charger("qrcode-generator.js");
    // Polices en base64 dans des scripts (billet/polices/*.js) : se chargent aussi depuis un fichier local (tests)
    for (const [f] of POLICES) if (!window.billetPolices?.[f]) await charger("polices/" + f + ".js");
    const polices = POLICES.map(([f]) => window.billetPolices[f]);
    return polices;
  })().catch(e => { pret = null; throw e; });

  // Couleurs (comme la maquette)
  const C = { bleu: "#0060aa", or: "#a07614", orFonce: "#8a6410", encre: "#0b1b2b", gris: "#5b6b7c", texte: "#263646", ligne: "#dde5ee", teinte: "#eef4fa", blanc: "#ffffff" };
  // Une couleur posée sur une autre avec une opacité (texte blanc à 90 % sur le bandeau)
  const melange = (haut, fond, a) => {
    const h = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16));
    const [p, q] = [h(haut), h(fond)];
    return "#" + p.map((v, i) => Math.round(v * a + q[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
  };
  const TZ = "Europe/Paris";
  const heure = d => {
    const [h, m] = new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone: TZ }).format(d).split(":");
    return Number(h) + " h" + (m !== "00" ? " " + m : "");
  };
  const jour = (d, annee) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", ...(annee ? { year: "numeric" } : {}), timeZone: TZ }).format(d);
  const memeJour = (a, b) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: TZ }).format(a) === new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: TZ }).format(b);
  const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);
  // Jours où le billet est valable : les dates de sa formule, sinon celles de l'événement
  function quand(b, p) {
    const ds = p.dates || [];
    const debut = ds.length ? ds[0].debut : b.debut, fin = ds.length ? ds[ds.length - 1].fin || ds[ds.length - 1].debut : b.fin;
    if (!debut) return "";
    const d = new Date(debut), f = fin ? new Date(fin) : null;
    if (!f || +f === +d) return majuscule(jour(d, true)) + ", " + heure(d);
    if (memeJour(d, f)) return majuscule(jour(d, true)) + ", " + heure(d) + " – " + heure(f);
    return majuscule(jour(d)) + " " + heure(d) + " → " + jour(f, true) + " " + heure(f);
  }
  const lieu = b => [b.lieu_nom, b.lieu_adresse, [b.lieu_code_postal, b.lieu_ville].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  // Informations pratiques : blocs séparés par une ligne vide, la première ligne d'un bloc (s'il en a plusieurs) est son titre
  const blocs = t => String(t || "").split(/\n\s*\n/).map(x => x.trim()).filter(Boolean)
    .map(x => { const l = x.split("\n").map(y => y.trim()); return l.length > 1 ? { titre: l[0], texte: l.slice(1).join("\n") } : { titre: "", texte: l[0] }; });
  const nomFichier = d => ("billet-" + d.commande.numero + "-" + d.rang + "-" + d.participant.prenom + "-" + d.participant.nom)
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".pdf";

  // Icône Lucide (SVG) en image, pour le PDF
  function icone(svgInterne, couleur) {
    return new Promise(ok => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96" fill="none" stroke="' + couleur + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + svgInterne + "</svg>";
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = c.height = 96;
        c.getContext("2d").drawImage(img, 0, 0, 96, 96);
        ok(c.toDataURL("image/png"));
      };
      img.onerror = () => ok(null);
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }
  const SCAN = '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>';
  const svgIcone = nom => { const m = nom && window.billetIcones?.svg(nom)?.match(/<svg[^>]*>([\s\S]*)<\/svg>/); return m ? m[1] : null; };

  async function creer(d) {
    const polices = await preparer();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    POLICES.forEach(([f, famille, style], i) => { doc.addFileToVFS(f + ".ttf", polices[i]); doc.addFont(f + ".ttf", famille, style); });
    const b = d.billetterie, p = d.participant;
    const options = p.options || [], enOr = options.some(o => o.montant_centimes > 0);
    const fond = enOr ? C.or : C.bleu, trait = enOr ? C.orFonce : C.bleu;
    doc.setProperties({ title: "Billet – " + p.prenom + " " + p.nom + " – " + b.nom, subject: b.nom, creator: "Billetterie de l'Église Lyon Centre" });

    // Échelle de la maquette : 1 unité = 1 % de la largeur de la feuille (2,1 mm) ; tailles de police en points
    const u = 2.1, pt = x => x * u * 72 / 25.4;
    const police = (famille, style, taille, couleur) => { doc.setFont(famille, style); doc.setFontSize(pt(taille)); doc.setTextColor(couleur); };
    const hLigne = (taille, interligne) => taille * u * interligne;
    const X = 7 * u, Y = 6.5 * u, L = 86 * u, Ltalon = 31 * u, Lband = L - Ltalon;
    const padX = 4.2 * u, largeurTexte = Lband - 2 * padX;
    const blanc = a => melange(C.blanc, fond, a);

    // Bandeau : on prépare les lignes pour connaître la hauteur du billet
    const lignes = [];
    const ajoute = (famille, style, taille, interligne, couleur, texte, avant = 0, extra = {}) => {
      police(famille, style, taille, couleur);
      const t = doc.splitTextToSize(texte, largeurTexte);
      lignes.push({ famille, style, taille, interligne, couleur, t, avant, ...extra });
    };
    ajoute("Montserrat", "bold", 1.6, 1.2, blanc(.9), b.nom);
    if (b.presentation) ajoute("Phudu", "bold", 5.2, 1.02, C.blanc, b.presentation.toUpperCase(), 1);
    if (b.sous_theme) ajoute("DMSans", "normal", 2, 1.2, blanc(.9), b.sous_theme, b.presentation ? .1 : .6);
    ajoute("Phudu", "bold", 4.6, 1.05, C.blanc, (p.prenom + " " + p.nom).toUpperCase(), 3.2);
    const champ = (libelle, valeur) => {
      if (!valeur) return;
      ajoute("Montserrat", "semibold", 1.35, 1, blanc(.78), libelle, 2.4);
      ajoute("DMSans", "medium", 2.15, 1.45, C.blanc, valeur, .6);
    };
    champ("Formule", [p.formule, p.tarif].filter(Boolean).join(" · "));
    champ("Dates", quand(b, p));
    champ("Lieu", lieu(b));
    let h = 4 * u;
    lignes.forEach(l => { h += l.avant * u + l.t.length * hLigne(l.taille, l.interligne); });
    const pastille = 1.7 * 1 * u + 2 * u, ecartPastilles = 1.4 * u;
    h += options.length ? options.length * (pastille + ecartPastilles) : 0;
    h += 3.6 * u;
    const H = Math.max(h, 42 * u);

    // Fond du bandeau (coins arrondis à gauche), talon blanc, encoches, contour
    const R = 2 * u, r = 1.7 * u, xJ = X + Lband;
    doc.setFillColor(fond);
    doc.roundedRect(X, Y, Lband + R, H, R, R, "F");
    doc.setFillColor(C.blanc);
    doc.rect(xJ, Y - .5, Ltalon + .5, H + 1, "F");
    doc.circle(xJ, Y, r, "F");
    doc.circle(xJ, Y + H, r, "F");
    doc.setDrawColor(trait);
    doc.setLineWidth(.25 * u);
    // Contour : rectangle arrondi avec deux encoches en demi-cercle à la jonction (arcs en courbes de Bézier)
    const k = .5523, x1 = X, y1 = Y, x2 = X + L, y2 = Y + H;
    const c = [
      ["m", x1 + R, y1], ["l", xJ - r, y1],
      ["c", xJ - r, y1 + k * r, xJ - k * r, y1 + r, xJ, y1 + r], ["c", xJ + k * r, y1 + r, xJ + r, y1 + k * r, xJ + r, y1],
      ["l", x2 - R, y1], ["c", x2 - R + k * R, y1, x2, y1 + R - k * R, x2, y1 + R],
      ["l", x2, y2 - R], ["c", x2, y2 - R + k * R, x2 - R + k * R, y2, x2 - R, y2],
      ["l", xJ + r, y2], ["c", xJ + r, y2 - k * r, xJ + k * r, y2 - r, xJ, y2 - r], ["c", xJ - k * r, y2 - r, xJ - r, y2 - k * r, xJ - r, y2],
      ["l", x1 + R, y2], ["c", x1 + R - k * R, y2, x1, y2 - R + k * R, x1, y2 - R],
      ["l", x1, y1 + R], ["c", x1, y1 + R - k * R, x1 + R - k * R, y1, x1 + R, y1], ["h"],
    ];
    doc.path(c.map(([op, ...v]) => ({ op, c: v })));
    doc.stroke();

    // Textes du bandeau
    let y = Y + 4 * u;
    lignes.forEach(l => {
      y += l.avant * u;
      police(l.famille, l.style, l.taille, l.couleur);
      l.t.forEach(t => { doc.text(t, X + padX, y, { baseline: "top" }); y += hLigne(l.taille, l.interligne); });
    });
    // Options : pastille blanche, icône et nom dans la couleur foncée
    for (const o of options) {
      y += ecartPastilles;
      police("Montserrat", "bold", 1.7, C.orFonce);
      const svg = svgIcone(o.icone), img = svg ? await icone(svg, enOr ? C.orFonce : C.bleu) : null;
      const ti = 2.2 * u, lTexte = doc.getTextWidth(o.nom), lPast = 1.6 * u * 2 + (img ? ti + .8 * u : 0) + lTexte;
      doc.setFillColor(C.blanc);
      doc.roundedRect(X + padX, y, lPast, pastille, pastille / 2, pastille / 2, "F");
      let xi = X + padX + 1.6 * u;
      if (img) { doc.addImage(img, "PNG", xi, y + (pastille - ti) / 2, ti, ti); xi += ti + .8 * u; }
      doc.setTextColor(enOr ? C.orFonce : C.bleu);
      doc.text(o.nom, xi, y + pastille / 2, { baseline: "middle" });
      y += pastille;
    }

    // Talon : QR (avec sa marge blanche), code court, commande et rang
    const qr = window.qrcode(0, "M");
    qr.addData(p.code_qr);
    qr.make();
    const n = qr.getModuleCount(), cote = 24 * u, m = cote / (n + 8), xq = xJ + (Ltalon - cote) / 2, yq = Y + 3.4 * u;
    doc.setFillColor("#000000");
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (qr.isDark(i, j)) doc.rect(xq + (j + 4) * m, yq + (i + 4) * m, m + .01, m + .01, "F");
    police("Montserrat", "bold", 2.9, C.encre);
    const code = p.code_court.slice(0, 4) + " " + p.code_court.slice(4);
    doc.setCharSpace(.12 * pt(2.9) * 25.4 / 72);
    const lCode = doc.getTextWidth(code) + code.length * .12 * pt(2.9) * 25.4 / 72;
    doc.text(code, xJ + (Ltalon - lCode) / 2 + .12 * pt(2.9) * 25.4 / 144, yq + cote + 1.6 * u, { baseline: "top" });
    doc.setCharSpace(0);
    police("Montserrat", "semibold", 1.45, C.gris);
    const num = ["Commande n° " + d.commande.numero, d.total > 1 ? "Billet " + d.rang + " / " + d.total : ""].filter(Boolean);
    num.forEach((t, i) => doc.text(t, xJ + Ltalon / 2, Y + H - 3 * u - (num.length - 1 - i) * hLigne(1.45, 1.3), { align: "center", baseline: "bottom" }));

    // À l'entrée
    let yb = Y + H + 3.4 * u;
    const padB = 2.2 * u, padBX = 2.8 * u, ic = 4.4 * u, xt = X + padBX + ic + 2 * u, lt = L - (xt - X) - padBX;
    police("DMSans", "normal", 1.95, C.encre);
    // Two paragraphs, « À l'entrée » in bold
    const debut = "À l'entrée", suite = " présentez ce billet sur votre téléphone : évitez de l'imprimer !",
      suite2 = "Il est valable pour une seule personne et ne peut être scanné qu'une fois par jour.";
    const tEntree = [...doc.splitTextToSize(debut + suite, lt), ...doc.splitTextToSize(suite2, lt)], hE = tEntree.length * hLigne(1.95, 1.45), hBoite = Math.max(hE, ic) + 2 * padB;
    doc.setFillColor(C.teinte);
    doc.roundedRect(X, yb, L, hBoite, 1.4 * u, 1.4 * u, "F");
    const scan = await icone(SCAN, C.bleu);
    if (scan) doc.addImage(scan, "PNG", X + padBX, yb + (hBoite - ic) / 2, ic, ic);
    let ye = yb + (hBoite - hE) / 2;
    tEntree.forEach((t, i) => {
      if (i === 0 && t.startsWith(debut)) {
        police("DMSans", "bold", 1.95, C.encre); doc.text(debut, xt, ye, { baseline: "top" });
        const lg = doc.getTextWidth(debut);
        police("DMSans", "normal", 1.95, C.encre); doc.text(t.slice(debut.length), xt + lg, ye, { baseline: "top" });
      } else doc.text(t, xt, ye, { baseline: "top" });
      ye += hLigne(1.95, 1.45);
    });

    // Pied de page (en bas de la feuille), et au-dessus les informations pratiques
    const yPied = 297 - 5.5 * u;
    police("DMSans", "normal", 1.5, C.gris);
    const contact = b.contact_email || b.contact_telephone;
    const emis = "Billet émis le " + new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: TZ }).format(new Date(d.commande.cree_le));
    if (contact) {
      doc.text("Une question ? ", X, yPied, { baseline: "bottom" });
      const lq = doc.getTextWidth("Une question ? ");
      police("DMSans", "medium", 1.5, C.encre); doc.text(contact, X + lq, yPied, { baseline: "bottom" });
      police("DMSans", "normal", 1.5, C.gris);
    }
    doc.text(emis, X + L, yPied, { baseline: "bottom", align: "right" });
    const yTrait = yPied - hLigne(1.5, 1.45) - 2.4 * u;
    doc.setDrawColor(C.ligne); doc.setLineWidth(.15 * u);
    doc.line(X, yTrait, X + L, yTrait);

    const infos = blocs(b.infos_pratiques);
    if (infos.length) {
      const gap = 3 * u, lc = (L - gap) / 2;
      const prep = infos.map(x => {
        police("DMSans", "normal", 1.9, C.texte);
        const t = doc.splitTextToSize(x.texte, lc);
        return { ...x, t, h: (x.titre ? hLigne(1.55, 1.2) + .8 * u : 0) + t.length * hLigne(1.9, 1.45) };
      });
      const rangs = [];
      for (let i = 0; i < prep.length; i += 2) rangs.push(prep.slice(i, i + 2));
      const hRangs = rangs.reduce((s, rg) => s + Math.max(...rg.map(x => x.h)), 0) + (rangs.length - 1) * gap;
      let yi = yTrait - 3.4 * u - hRangs;
      police("Phudu", "bold", 2.9, C.bleu);
      doc.text("INFORMATIONS PRATIQUES", X, yi - 1.6 * u, { baseline: "bottom" });
      rangs.forEach(rg => {
        rg.forEach((x, j) => {
          let yy = yi;
          const xx = X + j * (lc + gap);
          if (x.titre) { police("Montserrat", "bold", 1.55, C.encre); doc.text(x.titre, xx, yy, { baseline: "top" }); yy += hLigne(1.55, 1.2) + .8 * u; }
          police("DMSans", "normal", 1.9, C.texte);
          x.t.forEach(t => { doc.text(t, xx, yy, { baseline: "top" }); yy += hLigne(1.9, 1.45); });
        });
        yi += Math.max(...rg.map(x => x.h)) + gap;
      });
    }
    return doc;
  }

  window.billetPdf = {
    creer,
    nomFichier,
    async telecharger(d) {
      const doc = await creer(d);
      const url = URL.createObjectURL(doc.output("blob"));
      const a = document.createElement("a");
      a.href = url; a.download = nomFichier(d);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return a.download;
    },
  };
})();
