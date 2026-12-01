"use strict";

function metric(title, value, unit, foot, iconName, tone) {
  return `<article class="card metric"><div class="metric-head"><span>${title}</span><span class="metric-icon ${tone || ""}">${icon(iconName)}</span></div><div class="metric-value">${value}</div><div class="metric-unit">${unit}</div><div class="metric-foot">${foot}</div></article>`;
}

function badge(status) {
  return `<span class="badge ${status}"><i></i>${labelStatus(status)}</span>`;
}

function statusExplanation(t) {
  if (t.status === "shortage") return `Modeled demand exceeds available supply by ${num(Math.abs(t.balance))} L/day. Verify inputs and consider conservation or additional verified supply.`;
  if (t.status === "low") return `Supply is within the configured ${num(state.threshold)}% buffer above demand; small changes could create a shortfall.`;
  return `Modeled supply is above demand outside the ${num(state.threshold)}% low-supply buffer. This is not a service guarantee.`;
}
