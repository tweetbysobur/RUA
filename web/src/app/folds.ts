/** Folding: panels, the sidebar groups, and one button for every panel on a page. The browser remembers each. */
import { isOpen, rememberFold } from "../ui/components";

const panels = () => Array.from(document.querySelectorAll<HTMLDetailsElement>("#view details[data-fold]"));

/** Names the button by what it will do. Call after each draw. */
export function labelFoldAll() {
  const button = document.getElementById("fold-all");
  if (button) button.textContent = panels().some((p) => p.open) ? "Fold all" : "Unfold all";
}

function setGroup(button: HTMLElement, open: boolean) {
  button.setAttribute("aria-expanded", String(open));
  document.getElementById(button.getAttribute("aria-controls")!)!.classList.toggle("folded", !open);
}

export function wireFolds() {
  document.querySelectorAll<HTMLElement>("#sidebar [data-group]").forEach((button) => {
    setGroup(button, isOpen(button.dataset.group!));
    button.addEventListener("click", () => {
      const open = button.getAttribute("aria-expanded") !== "true";
      setGroup(button, open);
      rememberFold(button.dataset.group!, open);
    });
  });
  document.getElementById("view")!.addEventListener("click", (e) => {
    const target = e.target as Element;
    if (target.closest("#fold-all")) {
      const open = !panels().some((p) => p.open);
      for (const p of panels()) {
        p.open = open;
        rememberFold(p.dataset.fold!, open);
      }
      return labelFoldAll();
    }
    const panel = target.closest("summary")?.parentElement as HTMLDetailsElement | undefined;
    if (!panel?.dataset.fold) return;
    // The browser flips `open` right after this click. Enter and Space arrive here as clicks too.
    rememberFold(panel.dataset.fold, !panel.open);
    setTimeout(labelFoldAll);
  });
}
