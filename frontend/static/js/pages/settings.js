"use strict";

function renderSettings() {
  document.getElementById("threshold").value = n(state.threshold);
  document.getElementById("perPerson").value = n(state.perPerson);
  document.getElementById("thresholdHint").textContent = `A ${num(state.threshold)}% buffer classifies supply up to ${num(100 + n(state.threshold))}% of demand as low.`;
}
