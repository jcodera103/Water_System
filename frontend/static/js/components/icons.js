"use strict";

function icon(name) {
  const paths = {
    droplet: '<path d="M12 3S5.8 9.8 5.8 14.3a6.2 6.2 0 0 0 12.4 0C18.2 9.8 12 3 12 3Z"/><path d="M9 14.8a3 3 0 0 0 3 2.4"/>',
    demand: '<path d="M12 3v18M17 7c0-1.7-2.2-3-5-3S7 5.3 7 7s2.2 3 5 3 5 1.3 5 3-2.2 3-5 3-5-1.3-5-3"/>',
    balance: '<path d="M4 7h16M4 17h16M7 4 4 7l3 3M17 14l3 3-3 3"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3.5 20v-1a5.5 5.5 0 0 1 11 0v1M16 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 3.5 4.8v1"/>',
    homes: '<path d="m3 10 9-7 9 7v10H3zM9 20v-8h6v8"/>'
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${paths[name]}</svg>`;
}
