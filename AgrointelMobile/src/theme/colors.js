// Design system color tokens — Modern Clean AgTech SaaS (Light Theme)
export const colors = {
  // Backgrounds
  bg: {
    primary: '#F8FAFC',     // Clean light off-white (main background)
    card: '#FFFFFF',        // Pure white card surfaces
    input: '#FFFFFF',       // Clean white input fields
    elevated: '#F1F5F9',    // Slightly elevated surfaces / pills
  },

  // Borders
  border: {
    default: '#E2E8F0',     // Crisp modern border
    subtle: '#F1F5F9',      // Subtle dividers
    focus: '#10B981',       // Brand focus ring
  },

  // Brand / Accent
  accent: {
    primary: '#10B981',     // Emerald green (main brand)
    secondary: '#059669',   // Deeper emerald
    bright: '#15803D',      // Dark emerald for sharp readability on white
    teal: '#0D9488',        // Teal accent
    gradient: ['#10B981', '#059669'], // Gradient pair
  },

  // Severity badges
  severity: {
    healthy: '#15803D',
    healthyBg: '#DCFCE7',
    moderate: '#B45309',
    moderateBg: '#FEF3C7',
    severe: '#B91C1C',
    severeBg: '#FEE2E2',
  },

  // Text
  text: {
    primary: '#0F172A',     // Deep slate (main text, high contrast)
    secondary: '#475569',   // Medium slate (descriptions)
    muted: '#64748B',       // Muted slate (placeholders / meta)
    accent: '#059669',      // Emerald text
    danger: '#DC2626',      // Red text
  },

  // Status
  status: {
    success: '#15803D',
    warning: '#D97706',
    error: '#DC2626',
    info: '#2563EB',
  },

  // Tab bar
  tab: {
    active: '#10B981',
    inactive: '#64748B',
    background: '#FFFFFF',
    border: '#E2E8F0',
  },
};

export default colors;
