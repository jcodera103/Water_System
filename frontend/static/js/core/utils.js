"use strict";

const copy = value => JSON.parse(JSON.stringify(value));

const n = value => Number.isFinite(Number(value)) ? Number(value) : 0;

const html = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const num = value => Math.round(n(value)).toLocaleString("en-PH");

const short = value => {
  const x = n(value);
  if (Math.abs(x) >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  if (Math.abs(x) >= 1e4) return `${(x / 1e3).toFixed(0)}k`;
  if (Math.abs(x) >= 1e3) return `${(x / 1e3).toFixed(1)}k`;
  return num(x);
};

const balanceText = value => `${n(value) < 0 ? "−" : ""}${num(Math.abs(n(value)))}`;

const sum = (arr, key) => arr.reduce((acc, item) => acc + n(item[key]), 0);

function normalizeMapName(value) {
  return String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase();
}

function samePoint(a, b) {
  return a[0] === b[0] && a[1] === b[1];
}
