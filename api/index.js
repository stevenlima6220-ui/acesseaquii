const crypto = require("node:crypto");
const { get, put, del } = require("@vercel/blob");
const { padrao, limpar, imagens, Invalido, IMG } = require("../lib/dados.js");
const PAGINA = require("../lib/pagina.js"), PAINEL = require("../lib/painel.js");

const ARQ = "dados.json", ACESSO = { access: "private" };
const js = v => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const html = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const trocar = (s, m) => s.replace(/%%([A-Z]+)%%/g, (_, k) => m[k] ?? "");
const temBlob = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

let memoria = null;
async function ler(fresco) {
  if (!temBlob()) return padrao();
  if (!fresco && memoria && Date.now() - memoria.t < 15000) return memoria.d;
  try {
    const r = await get(ARQ, { ...ACESSO, useCache: false });
    const d = r ? { ...padrao(), ...JSON.parse(await new Response(r.stream).text()) } : padrao();
    memoria = { d, t: Date.now() };
    return d;
  } catch (e) {
    if (!fresco && memoria) return memoria.d; // se o armazenamento falhar, mantém a última versão
    throw e;
  }
}

const senha = () => process.env.SENHA_PAINEL || "";
const h = s => crypto.createHash("sha256").update(s).digest();
const assinar = exp => crypto.createHmac("sha256", h("sessao:" + senha())).update(String(exp)).digest("hex");
function logado(req) {
  const m = /(?:^|;\s*)painel=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie || "");
  return !!m && Number(m[1]) > Date.now() && crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(assinar(m[1])));
}
function cookie(req, valor, idade) {
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(req.headers.host || "");
  return `painel=${valor}; Path=/painel; HttpOnly; SameSite=Strict; Max-Age=${idade}${local ? "" : "; Secure"}`;
}
const falhas = new Map();
const ir = res => { res.statusCode = 303; res.setHeader("Location", "/painel"); res.end(); };

async function painel(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  const tela = (t, m = {}, c = 200) => { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.status(c).send(trocar(PAINEL[t], m)); };
  if (senha().length < 10) return tela("falta");
  const ok = logado(req);
  if (req.method !== "POST") return ok ? tela("editor", { DADOS: js(await ler(true)) }) : tela("login");

  // só aceita envio vindo do próprio site
  let origem = ""; try { origem = new URL(req.headers.origin).host; } catch { /* sem origem */ }
  if (origem !== (req.headers["x-forwarded-host"] || req.headers.host)) return res.status(403).json({ erro: "Envio recusado. Recarregue a página." });
  const b = req.body || {};

  if (b.acao) {
    if (!ok) return res.status(403).json({ erro: "Sua sessão expirou. Recarregue a página e entre de novo." });
    if (!temBlob()) return res.status(503).json({ erro: "Falta criar o armazenamento: na Vercel, aba Storage, crie um Blob com acesso Private e faça Redeploy." });
    try {
      if (b.acao === "imagem") {
        const bin = Buffer.from(String(b.img || ""), "base64");
        if (bin.length < 100 || bin.length > 3e6 || bin.readUIntBE(0, 3) !== 0xffd8ff) throw new Invalido("Não consegui ler essa imagem. Tente outra.");
        const nome = "img/" + crypto.randomBytes(12).toString("hex") + ".jpg";
        await put(nome, bin, { ...ACESSO, contentType: "image/jpeg", addRandomSuffix: false });
        return res.status(200).json({ ok: true, img: "/" + nome });
      }
      if (b.acao === "salvar") {
        const novo = limpar(b.dados), antigo = await ler(true);
        await put(ARQ, JSON.stringify(novo), { ...ACESSO, contentType: "application/json", addRandomSuffix: false, allowOverwrite: true });
        memoria = { d: novo, t: Date.now() };
        const usadas = new Set(imagens(novo)), sobra = [...new Set(imagens(antigo))].filter(i => !usadas.has(i)).map(i => i.slice(1));
        if (sobra.length) await del(sobra).catch(e => console.error("limpeza", e));
        return res.status(200).json({ ok: true, dados: novo });
      }
      return res.status(400).json({ erro: "Pedido inválido." });
    } catch (e) {
      if (e instanceof Invalido) return res.status(422).json({ erro: e.message });
      console.error(e);
      return res.status(500).json({ erro: "Não consegui salvar. Confira na Vercel se o Blob é Private e está conectado a este projeto." });
    }
  }
  if (b.sair) { res.setHeader("Set-Cookie", cookie(req, "", 0)); return ir(res); }

  const ip = req.headers["x-real-ip"] || "?", f = falhas.get(ip);
  const n = f && f.ate > Date.now() ? f.n : 0;
  if (n >= 8) return tela("login", { ERRO: '<p class="erro" role="alert">Muitas tentativas. Espere 15 minutos.</p>' }, 429);
  if (crypto.timingSafeEqual(h(String(b.senha || "")), h(senha()))) {
    falhas.delete(ip);
    const exp = Date.now() + 7 * 864e5;
    res.setHeader("Set-Cookie", cookie(req, exp + "." + assinar(exp), 7 * 86400));
    return ir(res);
  }
  if (falhas.size > 5000) falhas.clear();
  falhas.set(ip, { n: n + 1, ate: Date.now() + 9e5 });
  await new Promise(r => setTimeout(r, 800));
  return tela("login", { ERRO: '<p class="erro" role="alert">Senha incorreta.</p>' }, 401);
}

async function imagem(req, res) {
  const nome = "/img/" + String(req.query.nome || "");
  if (!IMG.test(nome) || !temBlob()) return res.status(404).send("Não encontrada");
  const r = await get(nome.slice(1), ACESSO);
  if (!r) return res.status(404).send("Não encontrada");
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
  res.status(200).send(Buffer.from(await new Response(r.stream).arrayBuffer()));
}

async function pagina(req, res) {
  const d = await ler(false);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.status(200).send(trocar(PAGINA, { TITULO: html(d.nome), PREVIA: String("previa" in req.query), DADOS: js(d) }));
}

module.exports = async (req, res) => {
  try {
    const rota = req.query.rota;
    await (rota === "painel" ? painel : rota === "img" ? imagem : pagina)(req, res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(500).send("Página indisponível no momento. Tente de novo em instantes.");
  }
};
