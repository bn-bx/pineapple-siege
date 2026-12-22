/** One small drawing per relic, on a 48-unit grid. Static markup only. */
const ART: Record<string, string> = {
  "eye-shard": `<path d="M8 30 20 6l12 9 8 20-17 8z" fill="#f04b37"/><path d="M20 6l3 20 17 9M23 26 8 30" stroke="#ffb09a" stroke-width="2" fill="none"/><circle cx="24" cy="25" r="5" fill="#2a0a08"/>`,
  "god-crown": `<path d="M6 36 4 14l11 9 9-15 9 15 11-9-2 22z" fill="#f2b705"/><path d="M6 36h36v5H6z" fill="#c48a00"/><circle cx="24" cy="30" r="3.5" fill="#d42a3c"/><circle cx="13" cy="31" r="2.5" fill="#2f8fe0"/><circle cx="35" cy="31" r="2.5" fill="#2f8fe0"/>`,
  "castle-banner": `<path d="M10 4h3v40h-3z" fill="#c9a24a"/><path d="M13 7h27l-7 9 7 9H13z" fill="#b3202e"/><path d="M13 14h22v4H13z" fill="#f2c14e"/>`,
  "town-bell": `<path d="M24 6c9 0 10 8 11 18 .5 5 3 7 5 11H8c2-4 4.5-6 5-11C14 14 15 6 24 6z" fill="#d39a3f"/><path d="M8 35h32v3H8z" fill="#9c6a1e"/><circle cx="24" cy="41" r="3.5" fill="#9c6a1e"/>`,
  "monster-tooth": `<path d="M13 8c7-4 15-4 22 0 1 14-3 26-11 34C16 34 12 22 13 8z" fill="#f3ead0"/><path d="M13 8c7-4 15-4 22 0l-.5 6c-7-3-14-3-21 0z" fill="#b8626b"/>`,
  "hell-ticket": `<path d="M5 14h38v7a4 4 0 0 0 0 7v7H5v-7a4 4 0 0 0 0-7z" fill="#d4472a"/><path d="M31 15v19" stroke="#ffd9a0" stroke-width="2" stroke-dasharray="3 3"/><path d="M18 30c-5-2-5-8 0-12 0 4 5 4 4 8 0 2-2 4-4 4z" fill="#ffd36b"/>`,
  "golden-plunger": `<path d="M22 4h4v24h-4z" fill="#ffd75a"/><path d="M11 40c0-8 5-13 13-13s13 5 13 13z" fill="#f2b705"/><path d="M8 40h32v4H8z" fill="#c48a00"/>`,
  "santa-hat": `<path d="M8 34C10 16 20 6 36 12c-3 2-4 6-2 12l4 10z" fill="#c8102e"/><rect x="5" y="32" width="38" height="8" rx="4" fill="#f6f8fb"/><circle cx="38" cy="13" r="5" fill="#f6f8fb"/>`,
  "decree-seal": `<path d="M16 28 11 45l8-4 5 5 5-5 8 4-5-17z" fill="#8e1d2c"/><circle cx="24" cy="20" r="15" fill="#c8303f"/><circle cx="24" cy="20" r="10.5" fill="none" stroke="#ffd9a0" stroke-width="1.5"/><path d="m24 13 2.3 4.7 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2-3.8-3.6 5.2-.700z" fill="#ffd9a0"/>`,
  "monster-jaw": `<path d="M4 10h40v7H4zM4 32h40v7H4z" fill="#8e2a37"/><path d="m6 17 4 9 4-9 4 9 4-9 4 9 4-9 4 9 4-9zM10 32l4-7 4 7 4-7 4 7 4-7 4 7 4-7 2 7z" fill="#f3ead0"/>`,
  "cathedral-bell": `<path d="M8 4h32v4H8z" fill="#6b5232"/><path d="M24 8c8 0 9 7 10 16 .5 5 4 7 6 12H8c2-5 5.5-7 6-12 1-9 2-16 10-16z" fill="#f0b64a"/><path d="M14 24h20v3H14zM8 36h32v3H8z" fill="#a8701a"/><circle cx="24" cy="42" r="3.5" fill="#a8701a"/>`,
  "royal-standard": `<path d="M8 3h3v42H8z" fill="#ffd75a"/><path d="M11 6h32l-8 11 8 11H11z" fill="#5b349c"/><path d="m18 21-1-9 5 4 4-6 4 6 5-4-1 9z" fill="#ffd75a"/>`,
};
export function relicIcon(type: string): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ART[type] ?? "";
  return svg;
}
export const hasIcon = (type: string) => type in ART;
