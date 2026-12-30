// Regras e valores padrão dos dados da página.
const padrao = () => ({
  nome: "NOME DA MODELO",
  frase: "🎀 A loirinha que despertou a sua curiosidade, descubra mais aqui:",
  foto: "", posicao: 25, telegram: "", laranjinha: "",
  textoTelegram: "MEU TELEGRAM VIP", textoLaranjinha: "MEU LARANJINHA 🍊 ₊˚✧",
  selo: true, sair: "https://www.google.com",
});
class Invalido extends Error {}
const txt = (v, n) => [...(typeof v === "string" ? v : "").trim()].slice(0, n).join("");
const IMG = /^\/img\/[a-f0-9]{24}\.jpg$/;
const img = v => (typeof v === "string" && IMG.test(v) ? v : "");
function link(v, onde) {
  let s = txt(v, 800);
  if (!s) return "";
  const m = s.match(/^@(\w{4,})$/);
  if (m) s = "https://t.me/" + m[1];
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  let u; try { u = new URL(s); } catch { /* cai no erro abaixo */ }
  if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || /\s/.test(s)) throw new Invalido(`O link de "${onde}" não parece válido. Confira e salve de novo.`);
  return u.href;
}
function limpar(n) {
  if (!n || typeof n !== "object") throw new Invalido("Os dados não chegaram inteiros. Tente de novo.");
  const p = padrao(), nome = txt(n.nome, 40);
  if (!nome) throw new Invalido("Preencha o nome da modelo.");
  return {
    nome, frase: txt(n.frase, 200), foto: img(n.foto),
    posicao: Math.max(0, Math.min(100, Math.round(Number(n.posicao)) || 0)),
    telegram: link(n.telegram, "Telegram"), laranjinha: link(n.laranjinha, "laranjinha"),
    textoTelegram: txt(n.textoTelegram, 40) || p.textoTelegram, textoLaranjinha: txt(n.textoLaranjinha, 40) || p.textoLaranjinha,
    selo: n.selo === true, sair: link(n.sair, "Sair") || p.sair,
  };
}
const imagens = d => [d.foto].filter(Boolean);
module.exports = { padrao, limpar, imagens, Invalido, IMG };
