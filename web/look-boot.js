import { applyLook, readLook } from "./look.js";

// Render-blocking in the head of index.html, so a page never flashes in the other colours. Another tab's change arrives too.
const apply = () => applyLook(document.documentElement, readLook(localStorage));
apply();
window.addEventListener("storage", apply);
