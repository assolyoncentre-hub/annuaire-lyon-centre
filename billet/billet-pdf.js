// [module billet] Billet PDF A4 d'un participant, dans le navigateur (bouton « PDF » du back-office).
// Le dessin est dans billet-pdf-dessin.js (commun avec l'e-mail de confirmation) ; ici, jsPDF (MIT, billet/jspdf.umd.min.js,
// recopiée telle quelle), qrcode-generator.js et les polices du site (billet/polices/*.js, en base64), chargés à la première
// demande, et les icônes des options dessinées en PNG par un canvas.
// window.billetPdf.telecharger(donnees) : donnees comme renvoyées par billet_admin_billet.
(() => {
  const base = (document.currentScript?.src || location.href).replace(/[^/]*$/, "");
  const charger = src => new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = base + src; s.onload = ok; s.onerror = () => ko(new Error("Impossible de charger " + src + "."));
    document.head.appendChild(s);
  });
  let pret = null;
  const preparer = () => pret ||= (async () => {
    if (!window.jspdf) await charger("jspdf.umd.min.js");
    if (!window.qrcode) await charger("qrcode-generator.js");
    if (!window.billetPdfDessin) await charger("billet-pdf-dessin.js");
    // Polices en base64 dans des scripts (billet/polices/*.js) : se chargent aussi depuis un fichier local (tests)
    const { POLICES } = window.billetPdfDessin;
    for (const [f] of POLICES) if (!window.billetPolices?.[f]) await charger("polices/" + f + ".js");
    return { jsPDF: window.jspdf.jsPDF, qrcode: window.qrcode, polices: POLICES.map(([f]) => window.billetPolices[f]), icone, svgIcone };
  })().catch(e => { pret = null; throw e; });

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
  const svgIcone = nom => { const m = nom && window.billetIcones?.svg(nom)?.match(/<svg[^>]*>([\s\S]*)<\/svg>/); return m ? m[1] : null; };

  const creer = async d => { const env = await preparer(); return window.billetPdfDessin.creer(env, d); };
  const nomFichier = d => window.billetPdfDessin.nomFichier(d);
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
