# CapyU desktop pet

![Classic, wave with scarf, worried, panic with crown](capy-pet.png)

CapyU draws a capybara in profile with a long rounded body, short legs, high ears and a blunt muzzle. Its yuzu, teal scarf and crown follow the existing outfit settings. A 60% peak triggers worry and 90% triggers panic. A click opens the quota panel, a double click pats Capy and a right click opens the menu. Drag to reposition. The menu offers 80, 112 and 144 px widths.

![Capy at 80, 112 and 144 pixels](capy-sizes.png)

## Drawing and interaction

The renderer uses original Canvas paths at three times the 160 × 144 drawing size. The head tilts around the neck, the ears twitch, and the feet move in diagonal pairs when dragged. Reduced motion keeps the character still while allowing expressions to change.

Run `npm run test:ui` for the offline smoke test. Set CAPYU_PREVIEW to an output PNG path to export the four poses above.
