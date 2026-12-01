"use strict";

function renderSimulation() {
  const t = totals();
  simulationLabel = "Current baseline";
  document.getElementById("simSupply").value = t.supply;
  document.getElementById("simHouseholds").value = t.households;
  document.getElementById("simPopulation").value = t.population;
  document.getElementById("simPerPerson").value = state.perPerson;
  document.getElementById("simOther").value = t.other;
  document.querySelectorAll(".scenario").forEach(button => button.classList.toggle("active", button.dataset.scenario === "normal"));
  updateSimulation();
}

function updateSimulation() {
  const ids = ["simSupply", "simHouseholds", "simPopulation", "simPerPerson", "simOther"];
  const vals = ids.map(id => {
    const input = document.getElementById(id);
    const value = Number(input.value);
    if (input.value.trim() === "" || !Number.isFinite(value) || value < Number(input.min) || value > Number(input.max) || (["simPopulation", "simHouseholds"].includes(id) && !Number.isInteger(value))) return null;
    return value;
  });
  if (vals.some(value => value === null)) {
    lastSimulation = null;
    document.getElementById("simResult").innerHTML = '<div class="result-note" role="alert">Enter valid non-negative values within each field’s stated limits. Household and population values must be whole numbers.</div>';
    document.getElementById("simFormula").textContent = "Correct the simulation inputs to display the demand calculation.";
    return;
  }
  const [supply, households, population, perPerson, other] = vals;
  const residential = population * perPerson, demand = residential + other, balance = supply - demand;
  const status = demand > supply ? "shortage" : supply <= demand * totals().threshold ? "low" : "sufficient";
  const coverage = demand > 0 ? supply / demand * 100 : supply > 0 ? 100 : 0;
  lastSimulation = { label: simulationLabel, supply, households, population, perPerson, other, residential, demand, balance, status, coverage };
  const color = status === "shortage" ? "var(--red)" : status === "low" ? "var(--orange)" : "var(--green)";
  document.getElementById("simResult").innerHTML = `${badge(status)}<div class="result-number" style="color:${color}">${balanceText(balance)}</div><div class="result-text">L/day ${balance < 0 ? "estimated shortfall" : "estimated remaining supply"}</div><div class="progress"><span style="width:${Math.min(100, Math.max(0, coverage))}%;background:${color}"></span></div><div class="progress-meta"><span>Supply coverage</span><strong>${coverage.toFixed(1)}%</strong></div><div class="result-note"><strong>Scenario population:</strong> ${num(households)} households · ${num(population)} residents.<br><strong>Demand:</strong> ${num(demand)} L/day (${num(residential)} residential + ${num(other)} other). ${status === "shortage" ? `This scenario requires ${num(Math.abs(balance))} additional L/day to meet modeled demand.` : status === "low" ? "Supply is within the configured low-supply buffer." : "Modeled supply exceeds demand outside the low-supply buffer."}</div>`;
  document.getElementById("simFormula").innerHTML = `<p>Residential demand = ${num(population)} residents × ${num(perPerson)} L/person/day = <strong>${num(residential)} L/day</strong>.</p><p>Total demand = ${num(residential)} residential + ${num(other)} other = <strong>${num(demand)} L/day</strong>. Balance = ${num(supply)} supply − ${num(demand)} demand = <strong>${balanceText(balance)} L/day</strong>.</p>`;
}
