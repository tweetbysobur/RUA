/** A short notice. Callers use it only after the fact, such as after a ledger confirmation. */
export function toast(html: string, ms = 8000) {
  const host = document.getElementById("toasts");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = html;
  host.append(el);
  setTimeout(() => el.remove(), ms);
}
