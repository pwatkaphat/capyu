# CapyU desktop pet

![Classic, wave with scarf, worried, panic with crown](capy-pet.png)

CapyU draws a 48 × 52 pixel capybara in the renderer. Its yuzu, teal scarf and crown follow the existing outfit settings. A 60% peak triggers worry and 90% triggers panic. A click opens the quota panel, a double click pats Capy and a right click opens the menu. Drag to reposition. The menu offers 80, 112 and 144 px widths.

## Reference and scope

REA inspected OpenAI.Codex 26.1215.2850.0 on Windows. The ASAR SHA-256 was `636b51878dab139640cfa0ec43fec228f7db9db53ced572a3db8e188374afee0`.

- Inventory `ev_072b8faef3edfd647e4ccf5a63cfde7b8b5df8ae15ec05d19c2a78ad32dd9e93`. REA recorded an integrity mismatch in a signed unpacked native companion. The reference app was not executed or modified.
- Selected JavaScript analysis `ev_f1a7fda77fb0b6abd20b05c8344ec4811b0d8143198886f9d5e128d26f729aca`. Static inspection of the avatar overlay in early-bootstrap-134 showed a 112 × 121 default, width/height ratio 192/208, drag handlers, per-display placement and visibility controls. Coverage is partial. The code also references quick chat and realtime presentation. Their runtime behavior was not verified.

The CapyU visual design, motion, size presets and quota actions are local implementation choices. Position uses one saved coordinate pair. ChatGPT conversations, voice and account-level pet management are outside this implementation.

Run `npm run test:ui` for the offline smoke test. Set CAPYU_PREVIEW to an output PNG path to export the four poses above.
