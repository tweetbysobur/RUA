/** The docs pages work without this. It loads their styles, adds the copy buttons and marks the part you are reading. */
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/components.css";
import "./docs.css";

document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) => {
  button.hidden = false;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(button.nextElementSibling!.textContent!);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Not copied";
    }
    setTimeout(() => (button.textContent = "Copy"), 2000);
  };
});

const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(".contents a"));
const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))!);
if (links.length) {
  const mark = () => {
    const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    const at = end ? heads.length - 1 : heads.filter((h) => h.getBoundingClientRect().top < 140).length - 1;
    links.forEach((a, i) => (i === at ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
  };
  addEventListener("scroll", mark, { passive: true });
  mark();
}

// A drawing or table wider than the page says so.
document.querySelectorAll<HTMLElement>(".drawing, .table").forEach((box) => {
  if (box.scrollWidth <= box.clientWidth + 2) return;
  const note = document.createElement("p");
  note.className = "wide-note";
  note.textContent = "Scroll sideways to see all of it.";
  box.after(note);
});
