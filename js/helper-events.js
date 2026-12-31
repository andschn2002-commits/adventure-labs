// Saves typed answers locally and lets Enter check the answer.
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
    Helper.saveStage(id, { answer: input.value.trim() });
    // Keep the list and the map sheet in sync.
    Helper.boxes(id).forEach(box => {
        if (box === input.closest(".answer")) return;
        const other = box.querySelector("input.alh-answer-input");
        if (other) other.value = input.value;
        if (input.value.trim()) box.querySelectorAll(".alh-choice.selected").forEach(b => b.classList.remove("selected"));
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
