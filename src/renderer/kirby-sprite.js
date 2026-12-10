// High-detail Nintendo DS (Mario & Luigi / Kirby Canvas Curse) style layered SVG Kirby
// Includes stubby arms, shaded crimson shoes, multi-tone cel+pixel shading, and glossy DS eyes.

window.renderDsKirbySvg = function (mood = 'idle') {
  const uid = `k_${mood}_${Math.random().toString(36).slice(2, 6)}`;

  let arms = `
    <!-- Left & Right cute stubby arms -->
    <ellipse cx="14" cy="44" rx="9" ry="7.5" transform="rotate(-24 14 44)" fill="url(#${uid}_body)" stroke="#4a1936" stroke-width="2.2"/>
    <ellipse cx="66" cy="44" rx="9" ry="7.5" transform="rotate(24 66 44)" fill="url(#${uid}_body)" stroke="#4a1936" stroke-width="2.2"/>
  `;
  if (mood === 'study') {
    arms = `
      <ellipse cx="15" cy="46" rx="8.5" ry="7" transform="rotate(-15 15 46)" fill="url(#${uid}_body)" stroke="#4a1936" stroke-width="2.2"/>
      <ellipse cx="63" cy="50" rx="8.5" ry="7" transform="rotate(18 63 50)" fill="url(#${uid}_body)" stroke="#4a1936" stroke-width="2.2"/>
    `;
  } else if (mood === 'angry') {
    arms = `
      <ellipse cx="13" cy="39" rx="8.5" ry="7" transform="rotate(-42 13 39)" fill="url(#${uid}_body)" stroke="#4a1936" stroke-width="2.2"/>
      <ellipse cx="67" cy="39" rx="8.5" ry="7" transform="rotate(42 67 39)" fill="url(#${uid}_body)" stroke="#4a1936" stroke-width="2.2"/>
    `;
  }

  let face = `
    <!-- Glossy DS Eyes -->
    <ellipse cx="32" cy="36" rx="4" ry="7.5" fill="#171738"/>
    <ellipse cx="48" cy="36" rx="4" ry="7.5" fill="#171738"/>
    <ellipse cx="32" cy="40" rx="2.6" ry="3.2" fill="#3b82f6"/>
    <ellipse cx="48" cy="40" rx="2.6" ry="3.2" fill="#3b82f6"/>
    <ellipse cx="31.5" cy="32.5" rx="1.8" ry="2.6" fill="#ffffff"/>
    <ellipse cx="47.5" cy="32.5" rx="1.8" ry="2.6" fill="#ffffff"/>
    <!-- Smile -->
    <path d="M35.5 47 Q40 52 44.5 47" fill="none" stroke="#6b1535" stroke-width="2.2" stroke-linecap="round"/>
  `;

  let prop = '';

  if (mood === 'study') {
    face = `
      <ellipse cx="32" cy="37" rx="3.8" ry="6.8" fill="#171738"/>
      <ellipse cx="48" cy="37" rx="3.8" ry="6.8" fill="#171738"/>
      <ellipse cx="32" cy="40.5" rx="2.4" ry="2.8" fill="#3b82f6"/>
      <ellipse cx="48" cy="40.5" rx="2.4" ry="2.8" fill="#3b82f6"/>
      <ellipse cx="31.5" cy="34" rx="1.6" ry="2.2" fill="#ffffff"/>
      <ellipse cx="47.5" cy="34" rx="1.6" ry="2.2" fill="#ffffff"/>
      <!-- Round DS glasses -->
      <circle cx="32" cy="37" r="6.8" fill="rgba(186,230,253,0.18)" stroke="#1e293b" stroke-width="2"/>
      <circle cx="48" cy="37" r="6.8" fill="rgba(186,230,253,0.18)" stroke="#1e293b" stroke-width="2"/>
      <line x1="38.8" y1="37" x2="41.2" y2="37" stroke="#1e293b" stroke-width="2"/>
      <path d="M37 48.5 Q40 50.5 43 48.5" fill="none" stroke="#6b1535" stroke-width="2" stroke-linecap="round"/>
    `;
    prop = `
      <!-- Tiny open book -->
      <g transform="translate(49,47) rotate(-8)">
        <path d="M0 3 L10 0 L20 3 L20 15 L10 12 L0 15 Z" fill="#f8fafc" stroke="#334155" stroke-width="1.8" stroke-linejoin="round"/>
        <line x1="10" y1="0" x2="10" y2="12" stroke="#64748b" stroke-width="1.4"/>
      </g>
    `;
  } else if (mood === 'sleep') {
    face = `
      <path d="M27 38 Q32 42 36 38" fill="none" stroke="#3b1630" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M44 38 Q48 42 53 38" fill="none" stroke="#3b1630" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="40" cy="48" r="3" fill="#b91c4b" stroke="#6b1535" stroke-width="1.4"/>
    `;
    prop = `
      <!-- Cozy blue nightcap -->
      <path d="M21 25 Q40 6 59 24 Q68 18 71 27 Q57 31 53 25 Q39 20 21 25 Z" fill="url(#${uid}_cap)" stroke="#1e3a8a" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="71" cy="27" r="4" fill="#fde047" stroke="#ca8a04" stroke-width="1.5"/>
      <text x="61" y="14" font-size="11" font-weight="800" fill="#bfdbfe" stroke="#1e3a8a" stroke-width="0.6">Z</text>
    `;
  } else if (mood === 'angry') {
    face = `
      <ellipse cx="32" cy="38" rx="3.8" ry="6.2" fill="#171738"/>
      <ellipse cx="48" cy="38" rx="3.8" ry="6.2" fill="#171738"/>
      <ellipse cx="31.5" cy="35.5" rx="1.5" ry="2" fill="#ffffff"/>
      <ellipse cx="47.5" cy="35.5" rx="1.5" ry="2" fill="#ffffff"/>
      <line x1="25" y1="30" x2="36" y2="34" stroke="#3b1630" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="55" y1="30" x2="44" y2="34" stroke="#3b1630" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M36 50 Q40 46 44 50" fill="none" stroke="#6b1535" stroke-width="2.3" stroke-linecap="round"/>
    `;
  } else if (mood === 'battery') {
    face = `
      <path d="M28 34 L35 37 L28 40" fill="none" stroke="#3b1630" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M52 34 L45 37 L52 40" fill="none" stroke="#3b1630" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
      <ellipse cx="40" cy="49" rx="3.5" ry="2.6" fill="#b91c4b" stroke="#6b1535" stroke-width="1.4"/>
    `;
    prop = `
      <polygon points="62,8 54,21 60,21 57,31 67,18 61,18" fill="#fde047" stroke="#a16207" stroke-width="1.5" stroke-linejoin="round"/>
    `;
  } else if (mood === 'gaming') {
    prop = `
      <!-- Cute headband / visor -->
      <path d="M20 26 Q40 19 60 26" fill="none" stroke="#f43f5e" stroke-width="4.5" stroke-linecap="round"/>
    `;
  }

  return `
    <svg viewBox="0 0 80 80" width="100%" height="100%">
      <defs>
        <radialGradient id="${uid}_body" cx="36%" cy="30%" r="68%">
          <stop offset="0%" stop-color="#ffd6e7"/>
          <stop offset="55%" stop-color="#ff9ec4"/>
          <stop offset="100%" stop-color="#e86497"/>
        </radialGradient>
        <linearGradient id="${uid}_shoe" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#fb4d6d"/>
          <stop offset="100%" stop-color="#9f1239"/>
        </linearGradient>
        <linearGradient id="${uid}_cap" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#60a5fa"/>
          <stop offset="100%" stop-color="#1d4ed8"/>
        </linearGradient>
      </defs>

      <!-- Red Shoes / Feet (behind body) -->
      <ellipse cx="27" cy="65" rx="11.5" ry="6.5" transform="rotate(-12 27 65)" fill="url(#${uid}_shoe)" stroke="#4a1936" stroke-width="2.2"/>
      <ellipse cx="53" cy="65" rx="11.5" ry="6.5" transform="rotate(12 53 65)" fill="url(#${uid}_shoe)" stroke="#4a1936" stroke-width="2.2"/>

      ${arms}

      <!-- Main Round Body -->
      <circle cx="40" cy="41" r="24" fill="url(#${uid}_body)" stroke="#4a1936" stroke-width="2.3"/>
      <!-- Soft top shine -->
      <ellipse cx="32" cy="24" rx="8" ry="4" transform="rotate(-22 32 24)" fill="rgba(255,255,255,0.45)"/>

      <!-- Rosy Cheeks -->
      <ellipse cx="24.5" cy="43.5" rx="4.5" ry="2.4" fill="#fb5c8d" opacity="0.72"/>
      <ellipse cx="55.5" cy="43.5" rx="4.5" ry="2.4" fill="#fb5c8d" opacity="0.72"/>

      ${face}
      ${prop}
    </svg>
  `;
};
