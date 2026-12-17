# CapyU

> **EN:** A free, 100% local Windows 11 tray + taskbar widget that shows how much of your AI / dev-service quota is used (Claude, ChatGPT/Codex, Gemini, OpenRouter, DeepSeek, Vercel, GitHub, Supabase, or any JSON API). No server, no account, no fees — it only makes read-only calls to each provider from your PC, with the credentials your own CLIs already saved. UI languages: **Thai / English / 中文** (auto-detects Windows language; change in ⚙).
> **Download:** grab `CapyU-Portable-<version>.exe` from [Releases](../../releases/latest) and double-click it (the exe is unsigned, so SmartScreen may warn: *More info → Run anyway*). Verify with the `.sha256` file if you like.


popup ธีม Windows 11 (Fluent Dark) บน system tray และแถบ Taskbar ของ Windows แสดงว่าใช้ AI และบริการ dev แต่ละตัวไปเท่าไรแล้ว

- **ฟรี 100%**: ไม่มี server ไม่ต้องสมัครอะไร แอปเรียก API ของแต่ละเจ้าตรงจากเครื่องคุณ
- **token ปลอดภัย**: เข้ารหัสด้วย Windows DPAPI (`%APPDATA%\CapyU\secrets.bin`) ถอดได้เฉพาะ user Windows ของคุณ
- **แถบบน Taskbar**: ดู % ของทุกบริการแบบย่อ ๆ บน Taskbar ตลอดเวลา (ลากโลโก้ CapyGrid เพื่อเลื่อนซ้าย-ขวา, คลิกซ้ายเปิด popup, คลิกขวาเปิดเมนู)
- **แจ้งเตือนอัตโนมัติหลายระดับ**: เตือนผ่าน Windows Notification เมื่อโควตาบริการใดเหลือ **30%, 20%, 10%, 5%, 3%, 1%** และ **เตือนก่อนวันชำระเงิน 5 วัน, 3 วัน, 1 วัน** (ปรับวัน/ระดับหรือปิดได้ที่ ⚙ · ตั้งวันชำระของแต่ละการ์ดที่ปุ่ม `✎` · Vercel ดึงรอบตัดบิลให้อัตโนมัติ)
- **โลโก้**: ดึงไอคอนจากเว็บของแต่ละเจ้าครั้งแรกแล้วเก็บไว้ในเครื่อง หรือกด `✎` บนการ์ด → "เลือกรูปโลโก้" เพื่อใช้รูปของคุณเอง
- **เพิ่ม/ซ่อน/เรียงลำดับ/ตั้งชื่อการ์ด** ได้เอง และเพิ่มบริการเดิมซ้ำได้ (เช่น GitHub 2 บัญชี)

## ฟีเจอร์เด่น
- **Capy pet 🐹🍊** — มาสคอต capybara ลอยอยู่บนหน้าจอเหมือน pet ของ ChatGPT/Codex: หน้าตาเปลี่ยนตามปริมาณที่ใช้ (สบาย / กังวล / ตกใจ), พูดเตือนในกล่องข้อความ, คลิก = เปิด CapyU, ดับเบิลคลิก = ลูบหัว, ลากย้ายได้, คลิกขวา = เมนู **เลือกแสดง/ซ่อนได้** ที่ ⚙ → "แสดงตัว Capy", เมนู tray หรือคลิกขวาที่ตัว Capy
- **ประเมินแพ็กเกจเดือนหน้า** — ⚙ → "📈 ประเมินแพ็กเกจเดือนหน้า": จากการใช้งานจริงที่บันทึกไว้ในเครื่อง (`usage-history.json` ตัวเลขล้วน ไม่มี token) แสดงว่าแต่ละบริการควรอยู่แพ็กเกจไหน (Claude Pro/Max 5x/20x, ChatGPT Plus/Pro, Google AI Pro/Ultra), ยอด API แบบจ่ายตามใช้ที่คาดว่าจะเสียสิ้นเดือน (OpenAI/Anthropic API), งบที่เหมาะสม และเงินเติมสำหรับบริการเติมล่วงหน้า — เป็น**การประมาณ** ยิ่งใช้นานยิ่งแม่น (ช่วงแรกจะบอกว่าความมั่นใจต่ำ และไม่แนะนำให้จ่ายเพิ่มจากข้อมูลสัปดาห์เดียว) ราคาในโปรแกรมเป็นราคาโดยประมาณ แก้ได้ใน `config.json` → `planPrices` เช่น `{"claude":{"max5":90}}`

## ใช้งาน
1. ดับเบิลคลิก ``CapyU-<version>.exe` (โหลดได้จากหน้า [Releases](../../releases/latest))` (ครั้งแรก Windows SmartScreen อาจเตือนเพราะไฟล์ไม่ได้เซ็น ให้กด *More info → Run anyway*)
2. ไอคอนกราฟแท่งจะโผล่ที่ tray มุมขวาล่าง (ถ้าไม่เห็นให้กด `^`) และแถบย่อจะโผล่บน Taskbar คลิกซ้ายเพื่อเปิด/ปิด popup คลิกขวาเพื่อดูเมนู
3. กด ⚙ เพื่อเพิ่มบริการ, ตั้งค่าแจ้งเตือน, เปิด "เปิดพร้อม Windows", หรือปักหมุด 📌 ให้ popup ค้างอยู่บนจอ (ลากที่หัว popup เพื่อย้าย)

สีของไอคอน tray และแถบสถานะ: เขียว `< 60%`, เหลือง `60–89%`, แดง `≥ 90%` (ดูจากตัวที่ใช้ไปมากที่สุด)

## ตั้งค่าแต่ละบริการ

| บริการ | ต้องทำอะไร | สิ่งที่แสดง |
|---|---|---|
| **Claude** | วิธี A: ติดตั้ง Claude Code แล้วพิมพ์ `claude` ล็อกอินหนึ่งครั้ง (แอปอ่าน `~/.claude/.credentials.json` เอง) · วิธี B: กด `✎` Claude → ใส่ `sessionKey` จาก cookie ของ claude.ai | รอบ 5 ชม., รายสัปดาห์, Opus/Sonnet, Extra usage |
| **ChatGPT / Codex** | ติดตั้ง Codex CLI แล้วรัน `codex login` (อ่าน `~/.codex/auth.json`) | ลิมิต Codex รอบ 5 ชม. + รายสัปดาห์ + Code Review (ถ้ามี) |
| **Gemini** | อ่านโควต้าจาก `/usage` ของ Antigravity CLI (`agy`) ทุกครั้งที่รีเฟรช เลือกโหมด `api` ใน `✎` เพื่อดู Gemini Code Assist หรือ Gemini API | ใช้ไปและเหลือเท่าไรสำหรับกลุ่มโมเดล Gemini ในรอบ 5 ชม. และรอบสัปดาห์ พร้อมเวลารีเซ็ต |
| **OpenRouter** | API Key จาก openrouter.ai/settings/keys | ลิมิตคีย์ / เครดิตบัญชี, ยอดใช้รายวัน/รายเดือน, ยอดคงเหลือ |
| **DeepSeek** | API Key จาก platform.deepseek.com/api_keys (+ ยอดตั้งต้นถ้าอยากดูเป็น %) | ยอดเครดิตคงเหลือ (เติมเอง / โบนัส) |
| **Vercel** | อ่านและต่ออายุ token จาก Vercel CLI (`auth.json` + `currentTeam`) อัตโนมัติ หรือใส่ Access Token จาก vercel.com/account/settings/tokens | ปริมาณการใช้/ค่าใช้จ่ายเดือนนี้ เทียบโควตาที่ตั้งไว้ (แก้ตัวเลขโควตาได้) |
| **GitHub** | อ่านจาก `gh` CLI อัตโนมัติ (ถ้ามี scope `user` จะดึง billing ตรง ถ้ายังไม่มีจะคำนวณ Actions minutes จาก workflow runs + API Rate Limit ให้ก่อน) หรือใส่ classic PAT | Actions minutes, Copilot premium requests / API Rate Limit |
| **Supabase** | อ่านจาก Supabase CLI (`Windows Credential Manager` / `~/.supabase/access-token`) อัตโนมัติ หรือใส่ token จาก supabase.com/dashboard/account/tokens | ขนาด DB แต่ละโปรเจกต์, พื้นที่ไฟล์, MAU 30 วัน เทียบโควตา Free (แก้ได้) |
| **OpenAI API** *(จ่ายตามใช้)* | Admin API Key จาก platform.openai.com/settings/organization/admin-keys (key ปกติใช้ไม่ได้) + งบรายเดือนถ้าอยากดูเป็น % | ยอดใช้จ่ายเดือนนี้ (`/v1/organization/costs`, อ่านอย่างเดียว) |
| **Anthropic API** *(จ่ายตามใช้)* | Admin API Key (`sk-ant-admin…`) จาก console.anthropic.com + งบรายเดือน (ไม่บังคับ) | ยอดใช้จ่ายเดือนนี้ (`/v1/organizations/cost_report`) — ไม่ใช่โควตา Pro/Max (ใช้การ์ด Claude) |
| **Kimi (Moonshot)** | API Key + เลือกภูมิภาค `intl`/`cn` + ยอดตั้งต้น (ไม่บังคับ) | เครดิตคงเหลือ |
| **SiliconFlow** | API Key + ภูมิภาค + ยอดตั้งต้น (ไม่บังคับ) | เครดิตคงเหลือ |
| **ElevenLabs** | API Key (สิทธิ์ `user_read`) | โควตาตัวอักษรตามแพ็กเกจ + วันรีเซ็ต |
| **กำหนดเอง** | URL ที่ตอบเป็น JSON + path ของตัวเลข (เช่น `data.usage`, `data.limit`) | ตัวเลขจาก API ใดก็ได้ |

> การ์ดแบบ "จ่ายตามใช้" (OpenAI/Anthropic API) ใช้ endpoint อ่านค่าใช้จ่ายที่ไม่เสียค่าเรียกและไม่ใช้ token — ถ้ายังไม่เคยทดสอบกับ key จริงของคุณ ให้ดูตัวเลขเทียบกับหน้า dashboard ของเจ้าของบริการหนึ่งครั้ง
> ลิมิตแชทบนเว็บ ChatGPT และแอป Gemini ไม่มี API ให้ดึง จึงแสดงได้เฉพาะลิมิตฝั่ง Codex / Gemini CLI
> Supabase ไม่มี API เรื่อง usage/billing แอปเลยวัดเองด้วย SQL แบบอ่านอย่างเดียว ส่วน egress ยังต้องดูในหน้า dashboard
> ปลายทางของ Claude, ChatGPT และ Gemini เป็น API ภายในที่แอปฝั่ง CLI ใช้ ถ้าเจ้าของบริการเปลี่ยน การ์ดนั้นจะขึ้น error แต่การ์ดอื่นยังทำงานปกติ

## พัฒนาต่อ
```bash
npm install
npm start              # รันแบบ dev
npm test               # ทดสอบตัวดึงข้อมูลด้วยข้อมูลจำลอง
npx electron-builder --win portable --x64   # build บน Windows (หรือ nsis เพื่อได้ installer)
```
- เพิ่มบริการใหม่: สร้างไฟล์ใน `src/providers/` ที่ export `{ type, name, color, glyph, iconUrls, fields, fetch(settings, secrets) }` แล้วเพิ่มใน `src/providers/index.js`
- `fetch` คืนค่า `{ plan, meters: [{ label, pct (0-100|null), detail, resetsAt }], note }`
- หน้าตาอยู่ที่ `src/renderer/` (HTML/CSS/JS ล้วน)
