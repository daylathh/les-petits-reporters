/**
 * Expressive illustrated SVG characters for "Les Petits Reporters".
 * Each SVG includes an explicit #avatar-mouth element whose vertical opening
 * is driven in real-time by the audio output amplitude (lip-sync).
 */

const CHARACTER_PRESETS = {
  baker: {
    bg: '#FDE8E4',
    skin: '#F8D2B8',
    hair: '#6B3E26',
    shirt: '#FFFFFF',
    accent: '#E65142',
    hat: `<path d="M58 66 C50 40, 74 28, 86 38 C94 24, 126 24, 134 38 C146 28, 170 40, 162 66 Z" fill="#FFFFFF" stroke="#E2D8CE" stroke-width="3"/>
          <rect x="64" y="58" width="92" height="16" rx="6" fill="#FFFFFF" stroke="#E2D8CE" stroke-width="2.5"/>`,
    hairBack: `<circle cx="70" cy="108" r="24" fill="#6B3E26"/><circle cx="150" cy="108" r="24" fill="#6B3E26"/>`,
    hairFront: `<path d="M68 88 C74 66, 146 66, 152 88 C138 76, 82 76, 68 88 Z" fill="#6B3E26"/>`,
    outfit: `<path d="M46 218 C52 164, 168 164, 174 218 Z" fill="#FFFFFF"/>
             <path d="M84 166 L110 194 L136 166" fill="none" stroke="#E65142" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
             <circle cx="110" cy="200" r="5" fill="#E65142"/>`
  },
  ranger: {
    bg: '#E2F5EE',
    skin: '#ECC1A1',
    hair: '#4A3728',
    shirt: '#2E7D5B',
    accent: '#D97706',
    hat: `<ellipse cx="110" cy="68" rx="62" ry="12" fill="#8D6E48"/>
          <path d="M72 68 C74 42, 146 42, 148 68 Z" fill="#7A5C38"/>
          <rect x="73" y="60" width="74" height="7" rx="3" fill="#1B9C73"/>`,
    hairBack: ``,
    hairFront: `<path d="M70 84 C74 72, 146 72, 150 84 C138 78, 82 78, 70 84 Z" fill="#4A3728"/>`,
    outfit: `<path d="M46 218 C52 164, 168 164, 174 218 Z" fill="#2E7D5B"/>
             <path d="M90 166 L110 190 L130 166" fill="#E9DFC8"/>
             <circle cx="140" cy="192" r="9" fill="#F4B400" stroke="#fff" stroke-width="2"/>`
  },
  librarian: {
    bg: '#E5F0FD',
    skin: '#F6CFB4',
    hair: '#2D2A3E',
    shirt: '#2B7DE9',
    accent: '#F4B400',
    hat: ``,
    hairBack: `<path d="M62 82 C54 128, 60 156, 76 164 L144 164 C160 156, 166 128, 158 82 Z" fill="#2D2A3E"/>`,
    hairFront: `<path d="M64 88 C66 48, 154 48, 156 88 C142 70, 96 68, 64 88 Z" fill="#2D2A3E"/>`,
    glasses: `<g stroke="#1E293B" stroke-width="3.2" fill="rgba(255,255,255,0.28)">
                <circle cx="91" cy="100" r="14"/>
                <circle cx="129" cy="100" r="14"/>
                <line x1="105" y1="100" x2="115" y2="100"/>
              </g>`,
    outfit: `<path d="M46 218 C52 164, 168 164, 174 218 Z" fill="#2B7DE9"/>
             <path d="M88 166 C94 186, 126 186, 132 166" fill="#F4B400"/>`
  },
  police: {
    bg: '#E6EEF9',
    skin: '#EFC6A8',
    hair: '#2B303A',
    shirt: '#1E3A8A',
    accent: '#3B82F6',
    hat: `<path d="M68 70 C70 42, 150 42, 152 70 Z" fill="#1E3A8A"/>
          <rect x="64" y="66" width="92" height="10" rx="5" fill="#0F172A"/>
          <circle cx="110" cy="54" r="7" fill="#F4B400"/>`,
    hairBack: ``,
    hairFront: `<path d="M72 82 C80 74, 140 74, 148 82 Z" fill="#2B303A"/>`,
    outfit: `<path d="M46 218 C52 164, 168 164, 174 218 Z" fill="#1E3A8A"/>
             <path d="M96 166 L110 202 L124 166" fill="#FFFFFF"/>
             <path d="M107 174 L110 198 L113 174 Z" fill="#0F172A"/>`
  },
  doctor: {
    bg: '#E8F8F5',
    skin: '#F5CCA8',
    hair: '#7C4A2D',
    shirt: '#FFFFFF',
    accent: '#0EA5E9',
    hat: ``,
    hairBack: `<circle cx="110" cy="76" r="46" fill="#7C4A2D"/>`,
    hairFront: `<path d="M68 88 C74 52, 146 52, 152 88 C134 72, 86 72, 68 88 Z" fill="#7C4A2D"/>`,
    outfit: `<path d="M46 218 C52 164, 168 164, 174 218 Z" fill="#FFFFFF"/>
             <path d="M88 166 L110 202 L132 166" fill="#0EA5E9"/>
             <path d="M82 172 C76 198, 96 210, 110 208 C124 210, 144 198, 138 172" fill="none" stroke="#334155" stroke-width="4" stroke-linecap="round"/>`
  },
  firefighter: {
    bg: '#FEF0E6',
    skin: '#EAB996',
    hair: '#3B281E',
    shirt: '#DC2626',
    accent: '#FACC15',
    hat: `<path d="M60 72 C64 36, 156 36, 160 72 Z" fill="#DC2626"/>
          <rect x="54" y="66" width="112" height="10" rx="5" fill="#B91C1C"/>
          <rect x="98" y="42" width="24" height="20" rx="4" fill="#FACC15"/>`,
    hairBack: ``,
    hairFront: ``,
    outfit: `<path d="M46 218 C52 164, 168 164, 174 218 Z" fill="#1E293B"/>
             <rect x="64" y="188" width="92" height="10" rx="4" fill="#FACC15"/>`
  }
};

export function renderAvatarSVG(avatarType = 'baker', uniquePrefix = 'main') {
  const c = CHARACTER_PRESETS[avatarType] || CHARACTER_PRESETS.baker;
  return `
    <svg viewBox="0 0 220 220" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Personnage témoin">
      <rect width="220" height="220" fill="${c.bg}"/>
      <!-- Shoulders / Outfit -->
      ${c.outfit}
      <!-- Neck -->
      <rect x="96" y="142" width="28" height="32" rx="12" fill="${c.skin}"/>
      <path d="M96 154 Q110 164 124 154 L124 146 L96 146 Z" fill="rgba(0,0,0,0.08)"/>

      <!-- Animated Head Group -->
      <g class="avatar-head-group">
        ${c.hairBack || ''}
        <!-- Ears -->
        <circle cx="66" cy="106" r="10" fill="${c.skin}"/>
        <circle cx="154" cy="106" r="10" fill="${c.skin}"/>
        <!-- Face -->
        <rect x="68" y="62" width="84" height="92" rx="40" fill="${c.skin}"/>
        <!-- Rosy cheeks -->
        <ellipse cx="83" cy="116" rx="8" ry="5" fill="#F48A82" opacity="0.35"/>
        <ellipse cx="137" cy="116" rx="8" ry="5" fill="#F48A82" opacity="0.35"/>

        <!-- Eyebrows -->
        <path d="M82 86 Q91 81 100 86" fill="none" stroke="${c.hair}" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M120 86 Q129 81 138 86" fill="none" stroke="${c.hair}" stroke-width="3.4" stroke-linecap="round"/>

        <!-- Eyes (blink animation) -->
        <g class="avatar-eyes">
          <circle cx="91" cy="100" r="5.5" fill="#1E293B"/>
          <circle cx="93" cy="98" r="2" fill="#FFFFFF"/>
          <circle cx="129" cy="100" r="5.5" fill="#1E293B"/>
          <circle cx="131" cy="98" r="2" fill="#FFFFFF"/>
        </g>

        <!-- Nose -->
        <path d="M110 104 Q114 112 108 114" fill="none" stroke="rgba(120,72,48,0.45)" stroke-width="2.6" stroke-linecap="round"/>

        <!-- Glasses if any -->
        ${c.glasses || ''}

        <!-- Dynamic Mouth (lip-synced via JS) -->
        <g id="${uniquePrefix}-mouth-group" transform="translate(110, 129)">
          <path id="${uniquePrefix}-mouth-smile" d="M-13 -2 Q0 9 13 -2" fill="none" stroke="#8C3B34" stroke-width="3.6" stroke-linecap="round"/>
          <ellipse id="${uniquePrefix}-mouth-open" cx="0" cy="2" rx="11" ry="0" fill="#7F1D1D" opacity="0"/>
          <ellipse id="${uniquePrefix}-mouth-tongue" cx="0" cy="6" rx="6" ry="0" fill="#F87171" opacity="0"/>
        </g>

        ${c.hairFront || ''}
        ${c.hat || ''}
      </g>
    </svg>
  `;
}

/**
 * Updates the character's mouth opening smoothly from 0 (closed smile) to 1 (wide open).
 */
export function setAvatarMouthOpenness(openness, uniquePrefix = 'studio') {
  const smile = document.getElementById(`${uniquePrefix}-mouth-smile`);
  const openEl = document.getElementById(`${uniquePrefix}-mouth-open`);
  const tongueEl = document.getElementById(`${uniquePrefix}-mouth-tongue`);
  if (!smile || !openEl || !tongueEl) return;

  const clamped = Math.max(0, Math.min(1, openness));
  if (clamped < 0.08) {
    smile.style.opacity = '1';
    openEl.setAttribute('ry', '0');
    openEl.style.opacity = '0';
    tongueEl.setAttribute('ry', '0');
    tongueEl.style.opacity = '0';
  } else {
    smile.style.opacity = '0';
    const ry = (3 + clamped * 9.5).toFixed(1);
    const rx = (9 + clamped * 4).toFixed(1);
    openEl.setAttribute('rx', rx);
    openEl.setAttribute('ry', ry);
    openEl.style.opacity = '1';

    const tRy = Math.max(0, clamped * 4.5).toFixed(1);
    tongueEl.setAttribute('ry', tRy);
    tongueEl.style.opacity = clamped > 0.35 ? '0.9' : '0';
  }
}
