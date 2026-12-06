import { earRoom } from "./earroom.mjs";
import { focusRoom } from "./focusroom.mjs";
import { listeningRoom } from "./listeningroom.mjs";
import { melodyRoom } from "./melodyroom.mjs";
import { planRoom } from "./planroom.mjs";
import { pulseRoom } from "./pulseroom.mjs";
import { scaleRoom } from "./scaleroom.mjs";

const rooms = { ear: earRoom, melody: melodyRoom, listening: listeningRoom, plan: planRoom, pulse: pulseRoom,
  focus: focusRoom, scale: scaleRoom };

export function openStudio(read) {
  const dialog = document.getElementById("studio");
  let closing;
  for (const control of document.querySelectorAll("[data-room]")) {
    control.addEventListener("click", () => {
      const session = read();
      session.stop();
      rooms[control.dataset.room](dialog, session);
      closing = session.stop;
      dialog.showModal();
    });
  }
  dialog.addEventListener("close", () => {
    if (!dialog.open) closing?.();
  });
}
