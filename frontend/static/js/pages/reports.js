"use strict";

function renderReports() {
  const t = totals(), rows = forecastRows(), ten = rows[2];
  const sim = lastSimulation || {
    label: "Current baseline",
    supply: t.supply,
    households: t.households,
    population: t.population,
    residential: t.residential,
    other: t.other,
    demand: t.demand,
    balance: t.balance,
    status: t.status,
    coverage: t.demand > 0 ? t.supply / t.demand * 100 : 100
  };
  const advice = t.status === "shortage"
    ? "Verify production and consumption inputs, review distribution losses, prioritize essential services, and evaluate conservation measures or additional verified supply."
    : t.status === "low"
      ? "Monitor seasonal source performance, validate consumption assumptions, and prepare conservation measures for reduced-supply periods."
      : "Continue validating source reliability and demand records; test reduced-supply and higher-growth scenarios for contingency planning.";
  const date = new Date().toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
  document.getElementById("reportBody").innerHTML = `<div class="report-summary"><div class="report-box"><span>Available daily supply</span><strong>${num(t.supply)} L/day</strong></div><div class="report-box"><span>Estimated daily demand</span><strong>${num(t.demand)} L/day</strong></div><div class="report-box"><span>Current modeled status</span><strong style="color:${t.status === "shortage" ? "var(--red)" : t.status === "low" ? "var(--orange)" : "var(--green)"}">${labelStatus(t.status)}</strong></div></div><section class="panel"><div class="panel-head"><div><h2 class="panel-title">Water supply and demand report</h2><p class="panel-sub">Generated ${date}</p></div></div><div class="report-copy"><p><strong>Data classification:</strong> ${state.sample ? "Illustrative sample data; not verified municipal statistics." : "User-entered data; not independently verified."} This summary describes the current model assumptions.</p><h3>Daily water supply and demand</h3><p>Available supply is ${num(t.supply)} L/day across ${state.sources.length} source records. Total estimated demand is ${num(t.demand)} L/day: ${num(t.residential)} residential, ${num(state.commercial)} commercial, and ${num(state.public)} public-facility demand. Daily balance is <strong>${balanceText(t.balance)} L/day</strong>.</p><h3>Monthly and annual consumption estimates</h3><p>At a constant daily-demand assumption, 30-day demand is <strong>${num(t.demand * 30)} liters</strong>; 365-day demand is <strong>${num(t.demand * 365)} liters</strong>. These are extrapolated estimates, not observed monthly or annual consumption records.</p><h3>Simulation results · ${html(sim.label)}</h3><p>Scenario inputs: ${num(sim.households)} households, ${num(sim.population)} residents, and ${num(sim.supply)} L/day available supply. Estimated demand is ${num(sim.demand)} L/day (${num(sim.residential)} residential + ${num(sim.other)} other); balance is <strong>${balanceText(sim.balance)} L/day</strong> with <strong>${labelStatus(sim.status)}</strong> status and ${sim.coverage.toFixed(1)}% supply coverage.</p><h3>Shortage analysis and forecast</h3><p>Current modeled status is <strong>${labelStatus(t.status)}</strong> using a ${num(state.threshold)}% low-supply buffer. The 10-year scenario estimates ${num(ten.demand)} L/day demand and ${num(ten.supply)} L/day supply; balance ${balanceText(ten.balance)} L/day.</p><h3>Planning recommendations</h3><p>${advice}</p><p>Replace sample assumptions with verified production, household/population, metering, and facility data before decisions. The model does not account for treatment losses, network leakage, storage dynamics, or daily seasonality.</p></div></section>`;
}

function exportReportCsv() {
  const t = totals();
  const sim = lastSimulation || {
    label: "Current baseline",
    supply: t.supply,
    households: t.households,
    population: t.population,
    demand: t.demand,
    balance: t.balance,
    status: t.status
  };
  const rows = [
    ["Ginatilan water supply and demand report"], ["Data classification", state.sample ? "Illustrative sample; not verified" : "User-entered; not independently verified"],
    ["Generated", new Date().toISOString()], ["Supply L/day", t.supply], ["Residential demand L/day", t.residential],
    ["Commercial demand estimate L/day", state.commercial], ["Public facility demand estimate L/day", state.public],
    ["Total demand L/day", t.demand], ["Balance L/day", t.balance], ["Supply status", labelStatus(t.status)],
    ["Households", t.households], ["Population", t.population], ["Average use L/person/day", state.perPerson],
    ["Monthly demand estimate, 30 days (liters)", t.demand * 30], ["Annual demand estimate, 365 days (liters)", t.demand * 365],
    ["Low-supply buffer (%)", state.threshold], [],
    ["Simulation scenario", sim.label], ["Simulation households", sim.households],
    ["Simulation population", sim.population], ["Simulation supply L/day", Math.round(sim.supply)],
    ["Simulation demand L/day", Math.round(sim.demand)], ["Simulation balance L/day", Math.round(sim.balance)],
    ["Simulation status", labelStatus(sim.status)], [],
    ["Horizon years", "Estimated population", "Estimated demand L/day", "Estimated supply L/day", "Balance L/day", "Status"],
    ...forecastRows().map(r => [r.years, Math.round(r.population), Math.round(r.demand), Math.round(r.supply), Math.round(r.balance), labelStatus(r.status)])
  ];
  download("ginatilan-water-report.csv", rows.map(r => r.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}
