"use strict";

function forecastRows() {
  const t = totals();
  return [1,5,10].map(years => {
    const popFactor = Math.pow(1 + n(state.popGrowth) / 100, years);
    const useFactor = Math.pow(1 + n(state.useGrowth) / 100, years);
    const supplyFactor = Math.pow(1 + n(state.supplyChange) / 100, years);
    const population = t.population * popFactor;
    const demand = (t.residential + t.other) * popFactor * useFactor;
    const supply = t.supply * supplyFactor;
    const balance = supply - demand;
    const status = demand > supply ? "shortage" : supply <= demand * t.threshold ? "low" : "sufficient";
    return { years, population, demand, supply, balance, status };
  });
}

function renderForecast() {
  document.getElementById("popGrowth").value = n(state.popGrowth);
  document.getElementById("useGrowth").value = n(state.useGrowth);
  document.getElementById("supplyChange").value = n(state.supplyChange);
  const rows = forecastRows();
  document.getElementById("forecastTable").innerHTML = rows.map(row =>
    `<tr><td><strong>${row.years} year${row.years === 1 ? "" : "s"}</strong></td><td>${num(row.population)}</td><td>${num(row.demand)} L/day</td><td>${num(row.supply)} L/day</td><td style="color:${row.balance < 0 ? "var(--red)" : "inherit"}">${balanceText(row.balance)} L/day</td><td>${badge(row.status)}</td></tr>`).join("");
  const ten = rows[2];
  document.getElementById("forecastSummary").innerHTML = `Under the current assumptions, the 10-year estimate is <strong>${num(ten.demand)} L/day demand</strong> against <strong>${num(ten.supply)} L/day supply</strong>. ${ten.balance < 0 ? `This scenario shows a potential modeled gap of ${num(Math.abs(ten.balance))} L/day.` : "Modeled supply remains above projected demand."} This simplified projection is an estimate, not a measured statistic.`;
}
