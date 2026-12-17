---
name: Calm Care Circle
colors:
  surface: '#faf9ff'
  surface-dim: '#d0daf7'
  surface-bright: '#faf9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f1f3ff'
  surface-container: '#e9edff'
  surface-container-high: '#e1e8ff'
  surface-container-highest: '#d9e2ff'
  on-surface: '#111b31'
  on-surface-variant: '#464555'
  inverse-surface: '#263047'
  inverse-on-surface: '#edf0ff'
  outline: '#767586'
  outline-variant: '#c7c4d7'
  surface-tint: '#4949d9'
  primary: '#4140d1'
  on-primary: '#ffffff'
  primary-container: '#5b5ceb'
  on-primary-container: '#f5f2ff'
  inverse-primary: '#c1c1ff'
  secondary: '#006b56'
  on-secondary: '#ffffff'
  secondary-container: '#93f5d7'
  on-secondary-container: '#00725c'
  tertiary: '#7b4c00'
  on-tertiary: '#ffffff'
  tertiary-container: '#9c6201'
  on-tertiary-container: '#fff1e4'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e1dfff'
  primary-fixed-dim: '#c1c1ff'
  on-primary-fixed: '#08006c'
  on-primary-fixed-variant: '#2f2bc1'
  secondary-fixed: '#93f5d7'
  secondary-fixed-dim: '#77d8bb'
  on-secondary-fixed: '#002018'
  on-secondary-fixed-variant: '#005140'
  tertiary-fixed: '#ffddb8'
  tertiary-fixed-dim: '#ffb95f'
  on-tertiary-fixed: '#2a1700'
  on-tertiary-fixed-variant: '#653e00'
  background: '#faf9ff'
  on-background: '#111b31'
  surface-variant: '#d9e2ff'
typography:
  display-lg:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 26px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 19px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.005em
  title-md:
    fontFamily: Inter
    fontSize: 17px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: 0em
  title-sm:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: 0em
  body-lg:
    fontFamily: Inter
    fontSize: 17px
    fontWeight: '400'
    lineHeight: 26px
    letterSpacing: 0em
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: 0em
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: 0.01em
  label-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: 0.005em
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
    letterSpacing: 0.01em
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.03em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  margin: 1.25rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1rem
  space-xl: 1.25rem
---

## Brand & Style

The design system establishes a welcoming, dependable, and dignified visual foundation for collaborative family caregiving. Rejecting clinical clichés, cold medical iconography, and dense enterprise dashboards, it embraces the refined restraint of premium modern productivity software combined with the warmth of human-centered consumer services.

### Core Character
- **Calm & Measured:** Visual tension is minimized through spacious layouts, soft backgrounds, and balanced contrast, fostering clarity during emotionally taxing moments.
- **Trustworthy & Dignified:** High-legibility typography and sturdy structural boundaries signal professional-grade reliability and respect for all family members.
- **Effortless Clarity:** Generous tap targets (48–56px), explicit visual affordances, and plain-language states ensure immediate usability across age groups, especially older adults or non-technical caregivers.

### Aesthetic Direction
A tailored blend of **Contemporary Minimalism** and **Tactile Utility**. Surfaces rest on a bright, tinted canvas with clean white cards bounded by micro-fine borders. Depth is communicated strictly via soft tonal contrast rather than muddy drop shadows, ensuring clarity on mobile viewports under variable lighting.

## Colors

The palette is locked exclusively to a light color mode to guarantee visual consistency, crisp typographic legibility, and high luminance contrast outdoors and in bright environments.

### Role Tokens & Color Structure
- **Primary Indigo (`#5B5CEB`):** Guides user momentum. Reserved for primary actions, current navigation indicators, high-priority interactive controls, and active progress paths.
- **Soft Indigo Canvas (`#F0F0FF`):** Paired with Primary Indigo for selected pill states, active input halos, tag highlights, and tinted notification banners.
- **Surface & App Canvas:**
  - **App Canvas (`#F7F8FC`):** The foundational ambient backdrop, delivering a subtle cool warmth that prevents eye strain compared to stark white.
  - **Surface Default (`#FFFFFF`):** High-priority operational cards, modals, sheets, and active input backgrounds.
- **Neutrals & Text Hierarchy:**
  - **Primary Text (`#182238`):** Deep charcoal navy delivering AA/AAA contrast on white and soft indigo fills for critical instructions, metrics, and headlines.
  - **Secondary Text (`#737D91`):** Sub-labels, metadata, timestamps, and placeholder states.
  - **Structural Border (`#E5E8F0`):** Precise 1px boundary line used to define card modules, horizontal rules, and segmented control containers.
- **Semantic Accents:**
  - **Success Teal (`#16866D`):** Medication confirmation, routine completion, verified status badges.
  - **Attention Amber (`#B7791F`):** Upcoming appointments, medication reminders needing review, schedule shifts.
  - **Error Red (`#C83F50`):** Missed tasks, critical alerts, irreversible destructive options.

## Typography

The type hierarchy relies entirely on **Inter** to ensure maximum digital clarity, wide aperture shapes, and balanced horizontal proportions across varying display densities.

### Rules of Application
- **Accessible Base Scale:** The foundational body text never drops below `15px` (`body-md`) for reading passages, ensuring immediate legibility for senior users without requiring OS text enlargement.
- **Headlines & Scanability:** Titles and section headers leverage weights 600 and 700 with subtle negative letter-spacing to form cohesive, distinct visual landmarks.
- **Contextual Numeric Data:** Time stamps, dosage indications, and phone numbers are typeset in `title-md` or `label-lg` to prevent misinterpretation.
- **Metadata Disciplines:** Micro labels (`label-sm`, 11px) are restricted solely to secondary tags, status badges, and supplementary timestamps, styled in bold casing or high-contrast tones against light backdrops.

## Layout & Spacing

The layout is built primarily around a **390px mobile viewport** baseline, deploying a fluid vertical column with strict horizontal margins and responsive padding boundaries.

### Layout Mechanics
- **Canvas Margins:** Mobile viewports use an outer margin of `1.25rem` (20px) on standard displays, collapsing to `1rem` (16px) only on ultra-compact devices (&lt;360px).
- **Component Padding Rhythm:** Cards, list groups, and action panels enforce internal horizontal padding between `1rem` (16px) and `1.25rem` (20px), ensuring touch elements remain separated from edge boundaries.
- **Vertical Hierarchy:**
  - `space-xs` (4px) and `space-sm` (8px) connect title-to-subtitle metadata and icon-to-label bindings.
  - `space-md` (12px) separates inputs and sequential list items within a card container.
  - `space-lg` (16px) and `space-xl` (20px) space modular cards from one another and buffer primary CTA docking zones.
- **Touch Reachability:** Bottom-docked sticky interaction bars use a total height of 72–88px (including home bar clearance) to guarantee effortless thumb access.

## Elevation & Depth

To preserve an airy, calm, and uncluttered environment, the design system avoids heavy shadows and skeuomorphic bevels, maintaining depth through **flat tonal layering** and **low-contrast boundaries**.

### Surface Hierarchy
1. **Level 0 (Canvas Base):** Ground layer tinted in `#F7F8FC`.
2. **Level 1 (Card & Content Modules):** Pure white `#FFFFFF` bounded by a 1px solid stroke in `#E5E8F0`. No drop shadow by default; elevation is perceived purely through boundary definition against the `#F7F8FC` backdrop.
3. **Level 2 (Active Sheets & Elevated Modals):** Pure white surface, 1px `#E5E8F0` border, supplemented with an ambient, diffused shadow: `box-shadow: 0 10px 25px -5px rgba(24, 34, 56, 0.06), 0 8px 10px -6px rgba(24, 34, 56, 0.04)`.
4. **Level 3 (Toasts & Overlays):** `#FFFFFF` surface with an assertive border and a directional floor shadow: `box-shadow: 0 20px 30px -10px rgba(24, 34, 56, 0.10)`.

### Border Guidelines
Borders are strictly structural (`1px` width, never thicker). They establish an unmistakable barrier around actionable card components without adding visual weight.

## Shapes

The design system implements a refined **rounded geometry** (Level 2) customized to hit the 14px–18px sweet spot for cards and interactive components, projecting friendliness without sliding into informal or childish forms.

### Corner Radius System
- **Base Components (`rounded`, 8px):** Checkboxes, status badges, secondary mini-chips.
- **Form Controls & Inputs (`rounded-md`, 12px):** Single-line text fields, select triggers, quantity step pickers.
- **Buttons (`rounded-lg`, 14px–16px):** Primary, secondary, and ghost button containers (heights 48–56px).
- **Cards & Surface Modules (`rounded-xl`, 16px–18px):** Information modules, schedule groupings, task panels, bottom sheets.
- **Full Pill (`rounded-full`, 9999px):** Avatar fallbacks, segmented filter tabs, circular icon action buttons.

## Components

Components are engineered for tap precision, calm legibility, and high contrast.

### Buttons & Interactive Triggers
- **Primary Buttons:** Fixed height of `h-14` (56px) for core mobile actions, or `h-12` (48px) for inline actions. Filled with `#5B5CEB`, white text (`label-lg`), corner radius of `16px`. Active state scales down gently (`0.98`) with a darkened background (`#4849D6`).
- **Secondary Buttons:** Height `h-12` or `h-14`. White surface `#FFFFFF`, 1px border `#E5E8F0`, primary text `#182238`.
- **Soft Accent Buttons:** `#F0F0FF` background, `#5B5CEB` text, 0px border. Ideal for secondary confirmations like "Mark Completed".

### Cards & Groupings
- **Structure:** Clean white `#FFFFFF` surface, `16px` border radius, encased with a `1px solid #E5E8F0` border.
- **Internal Padding:** `16px` vertical, `18px` horizontal.
- **Care Schedule Item:** Displays time block on the left (e.g., `08:30 AM` in `title-sm`), followed by a vertical border separator, event title, assignee avatar cluster, and an outline action trigger.

### Form Inputs & Selectors
- **Fields:** Single-line inputs set to `h-14` (56px) with an inner horizontal padding of `16px`. White surface, `1px solid #E5E8F0` border, `12px` corner radius.
- **Focus State:** Border transitions to `#5B5CEB` with an outer ring: `0 0 0 3px rgba(91, 92, 235, 0.15)`.
- **Labels:** Positioned strictly above fields in `label-md` (`#182238`) rather than floating inside, maximizing clarity for older adults.

### Status Badges & Chips
- **Design Pattern:** Always pair a 1.5px outline Lucide icon or small dot indicator with text for clear multi-channel legibility.
- **Success Badge:** Background `#16866D` at 10% opacity, text and icon in `#16866D`.
- **Amber Badge:** Background `#B7791F` at 10% opacity, text and icon in `#B7791F`.
- **Neutral Tag:** Background `#F7F8FC`, border `#E5E8F0`, text `#737D91`.

### Checkboxes & Selection Controls
- **Size:** Touch boundary minimum 48×48px with a visible box size of 24×24px.
- **Corner Radius:** `6px`.
- **States:** Unchecked features a `1.5px solid #E5E8F0` border on white. Checked transitions to `#5B5CEB` solid fill with a crisp white checkmark icon.

### Iconography Rules
- **Style:** Lucide-style outline icons with a consistent `1.75px` to `2px` stroke weight.
- **Prohibitions:** Absolutely no generic medical crosses, caduceus symbols, or hospital badges. Icons focus on everyday living: calendar, pill capsule, clock, heart-handshake, user-plus, and phone.
