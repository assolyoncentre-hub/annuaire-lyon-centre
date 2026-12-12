// [module billet] Fonction Edge « billet-paiement » : paiement par carte des commandes de la billetterie avec Stripe
// Checkout (page de paiement hébergée par Stripe). Déployée sans vérification de session (verify_jwt désactivé) :
// l'acheteur n'a pas de compte, il est reconnu par le lien secret de sa commande.
//   POST { action: "ouvrir", jeton, retour }   → { url } de la page Stripe (le montant vient de la base, jamais de la page)
//   POST { action: "verifier", jeton }         → { etat } après vérification auprès de Stripe (retour de la page Stripe)
//   POST { action: "annuler", jeton }          → { resultat: { etat } } : « Vider la commande » (non payée) ; les pages
//                                                Stripe encore ouvertes sont fermées d'abord, une session déjà payée
//                                                confirme la commande au lieu de l'annuler
//   POST de Stripe (en-tête Stripe-Signature)  → webhook : checkout.session.completed / async_payment_succeeded / expired
// Secrets (Supabase, Edge Functions, Secrets ; jamais dans le code) : BILLET_STRIPE_SECRET_KEY (sk_test_… puis sk_live_…),
// BILLET_STRIPE_WEBHOOK_SECRET (whsec_…, facultatif : sans lui, la commande est confirmée au retour de la page Stripe).
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis par Supabase. Copie de référence : billet/edge/billet-paiement/index.ts.
// Une commande confirmée déclenche l'e-mail avec les billets (fonction billet-email).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
// Pages autorisées pour le retour après paiement (pas de redirection vers un autre site)
const RETOURS = ["https://assolyoncentre-hub.github.io/annuaire-lyon-centre/", "http://localhost:8000/"];

const db = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await db().rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { metier: true });
  return data;
}

// Appel à l'API Stripe (paramètres encodés comme un formulaire, « a[b][c] »)
function formulaire(o: Record<string, unknown>, prefixe = "", f = new URLSearchParams()) {
  for (const [k, v] of Object.entries(o)) {
    if (v == null) continue;
    const cle = prefixe ? prefixe + "[" + k + "]" : k;
    if (typeof v === "object") formulaire(v as Record<string, unknown>, cle, f); else f.append(cle, String(v));
  }
  return f;
}
async function stripe(methode: "GET" | "POST", chemin: string, params?: Record<string, unknown>) {
  const cle = Deno.env.get("BILLET_STRIPE_SECRET_KEY");
  if (!cle) throw Object.assign(new Error("Le paiement en ligne n'est pas encore configuré."), { metier: true, cles: true });
  const r = await fetch("https://api.stripe.com/v1" + chemin, {
    method: methode,
    headers: { Authorization: "Bearer " + cle, "Content-Type": "application/x-www-form-urlencoded" },
    body: params ? formulaire(params) : undefined,
  });
  const d = await r.json();
  if (!r.ok) {
    console.error("Stripe", r.status, d?.error?.type, d?.error?.message);
    throw new Error("Stripe refuse la demande (" + r.status + ").");
  }
  return d;
}

async function ouvrir(jeton: string, retour: string) {
  if (!RETOURS.some(r => retour.startsWith(r))) throw Object.assign(new Error("Adresse de retour non autorisée."), { metier: true });
  const c = await rpc("billet_paiement_ouvrir", { p_jeton: jeton });
  const page = retour.split(/[?#]/)[0];
  const s = await stripe("POST", "/checkout/sessions", {
    mode: "payment",
    customer_email: c.payeur_email,
    client_reference_id: c.id,
    locale: "fr",
    line_items: { 0: { quantity: 1, price_data: { currency: "eur", unit_amount: c.total_centimes,
      product_data: { name: c.billetterie_nom, description: "Commande n° " + c.numero + " · " + c.billets + (c.billets > 1 ? " billets" : " billet") } } } },
    payment_method_types: { 0: "card" },
    metadata: { module: "billet", commande: c.id, numero: c.numero },
    payment_intent_data: { description: "Billetterie · " + c.billetterie_nom + " · commande n° " + c.numero, metadata: { module: "billet", commande: c.id } },
    success_url: page + "?c=" + encodeURIComponent(jeton) + "&paiement=ok",
    cancel_url: page + "?c=" + encodeURIComponent(jeton),
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
  });
  await rpc("billet_paiement_session", { p_jeton: jeton, p_session: s.id, p_montant: c.total_centimes });
  return { url: s.url };
}

// E-mail de confirmation avec les billets (fonction billet-email, une seule fois par commande) : le lien de la commande et
// la page d'achat sont repris de l'adresse de retour de la session. Lancé en tâche de fond, il ne retarde ni ne fait
// échouer la confirmation du paiement.
function envoyerBillets(s: any) {
  try {
    const u = new URL(s.success_url), jeton = u.searchParams.get("c");
    if (!jeton) return;
    const envoi = fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/billet-email", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jeton, page: u.origin + u.pathname }),
    }).then(async r => { if (!r.ok) console.error("billet-paiement : e-mail non envoyé,", r.status, await r.text()); })
      .catch(e => console.error("billet-paiement : e-mail non envoyé,", e.message));
    (globalThis as any).EdgeRuntime?.waitUntil?.(envoi);
  } catch (e) { console.error("billet-paiement : e-mail non envoyé,", (e as Error).message); }
}

// Une session payée confirme la commande (puis envoie les billets) ; une session expirée note le paiement abandonné
async function traiter(s: any) {
  if (s.metadata?.module !== "billet") return null;
  if (s.status === "complete" && s.payment_status === "paid") {
    const r = await rpc("billet_paiement_confirmer", { p_session: s.id, p_stripe_paiement: s.payment_intent || null, p_montant: s.amount_total ?? null });
    if (r?.etat === "validee") envoyerBillets(s);
    return r;
  }
  if (s.status === "expired") await rpc("billet_paiement_abandonne", { p_session: s.id });
  return null;
}

async function verifier(jeton: string) {
  const sessions: string[] = await rpc("billet_paiement_sessions", { p_jeton: jeton }) || [];
  for (const id of sessions.slice(0, 5)) {
    const r = await traiter(await stripe("GET", "/checkout/sessions/" + encodeURIComponent(id)));
    if (r) return r;
  }
  return null;
}

// « Vider la commande » : chaque session Stripe en attente est relue ; payée, elle confirme la commande (qui n'est alors
// pas annulée) ; encore ouverte, elle est fermée (expire) puis notée abandonnée. La commande est ensuite annulée.
async function annuler(jeton: string) {
  const sessions: string[] = await rpc("billet_paiement_sessions", { p_jeton: jeton }) || [];
  for (const id of sessions) {
    let s = await stripe("GET", "/checkout/sessions/" + encodeURIComponent(id));
    if (s.status === "open") s = await stripe("POST", "/checkout/sessions/" + encodeURIComponent(id) + "/expire");
    const r = await traiter(s);
    if (r) return r;
    if (s.status !== "expired") throw Object.assign(new Error("Un paiement est en cours pour cette commande."), { metier: true });
  }
  return rpc("billet_commande_annuler", { p_jeton: jeton });
}

// Signature Stripe : en-tête « t=…,v1=… », HMAC SHA-256 de « t.corps » avec le secret du webhook, 5 minutes au plus
async function signatureValable(corps: string, entete: string, secret: string) {
  const parts = Object.fromEntries(entete.split(",").map(p => p.split("=", 2))) as Record<string, string>;
  const signes = entete.split(",").filter(p => p.startsWith("v1=")).map(p => p.slice(3));
  if (!parts.t || !signes.length || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(parts.t + "." + corps)));
  const attendu = Array.from(mac, b => b.toString(16).padStart(2, "0")).join("");
  return signes.some(s => s.length === attendu.length && [...s].reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ attendu.charCodeAt(i)), 0) === 0);
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const signature = req.headers.get("stripe-signature");
  try {
    if (signature) {
      const corps = await req.text();
      const secret = Deno.env.get("BILLET_STRIPE_WEBHOOK_SECRET");
      if (!secret || !(await signatureValable(corps, signature, secret))) return json({ error: "Signature non valable." }, 400);
      const ev = JSON.parse(corps);
      if (["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired"].includes(ev.type)) await traiter(ev.data.object);
      return json({ recu: true });
    }
    const { action, jeton, retour } = await req.json();
    if (typeof jeton !== "string" || jeton.length < 32) return json({ error: "Commande introuvable." }, 404);
    if (action === "ouvrir") return json(await ouvrir(jeton, String(retour || "")));
    if (action === "verifier") return json({ resultat: await verifier(jeton) });
    if (action === "annuler") return json({ resultat: await annuler(jeton) });
    return json({ error: "Action inconnue." }, 400);
  } catch (e) {
    const err = e as { message: string; metier?: boolean; cles?: boolean };
    if (!err.metier) console.error("billet-paiement :", err.message);
    return json({ error: err.metier ? err.message : "Le paiement est momentanément indisponible.", cles: !!err.cles }, err.metier ? 400 : 502);
  }
});
