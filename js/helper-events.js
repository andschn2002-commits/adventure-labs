// Saves typed answers locally and lets Enter check the answer or save a note.
import Helper from "./helper.js";

document.addEventListener("input", (e) => {
    const input = e.target;
    if (!input.classList || !input.classList.contains("alh-answer-input")) return;
    const box = input.closest(".answer");
    const id = box && box.dataset.stage;
    if (!id) return;
    if (input.value.trim()) {
        box.querySelectorAll(".alh-choice.selected").forEach(b => b.classList.remove("selected"));
    }
    Helper.saveLocalAnswer(id, input.value.trim());
    Helper.boxes(id).forEach(other => {
        Helper.clearStaleResult(id, other);
        if (other !== input.closest(".answer")) {
            // Keep spaces while the user is typing, without disturbing the active field.
        }
    });
    // Keep the list and the map sheet in sync.
    Helper.boxes(id).forEach(other => {
        if (other === box) return;
        const field = other.querySelector("input.alh-answer-input");
        if (field) field.value = input.value;
        if (input.value.trim()) other.querySelectorAll(".alh-choice.selected").forEach(b => b.classList.remove("selected"));
        const select = other.querySelector("select");
        if (select && !input.value.trim()) select.value = "";
    });
});

document.addEventListener("keydown", (e) => {
    const input = e.target;
    if (e.key === "Enter" && input.classList && input.classList.contains("alh-answer-input")) {
        e.preventDefault();
        const box = input.closest(".answer");
        const button = box && box.querySelector(".log-button");
        if (button) button.click();
    }
});
