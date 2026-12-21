// Thai / English / Chinese. Source strings in the code base stay Thai; this module translates them at the edge:
//  - renderer: a DOM translator (text nodes + title/placeholder) re-applied on every re-render
//  - core: notifications        - host (C#): its own small menu table
// translate(str, lang) -> exact match, then regex patterns, then " · "-split, then glossary words. 'th' returns the input.
(function (root) {
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const EN_M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // [thai, english, chinese]
  const EXACT = [
    // ---- UI chrome ----
    ['ขนาดตัว Capy', 'Capy size', 'Capy 大小'],
    ['แสดง Capy', 'Show Capy', '显示 Capy'], ['ซ่อน Capy', 'Hide Capy', '隐藏 Capy'],
    ['กำลังโหลด…', 'Loading…', '加载中…'], ['กำลังโหลด', 'Loading', '加载中'],
    ['รีเฟรช', 'Refresh', '刷新'], ['ตั้งค่า', 'Settings', '设置'], ['ปักหมุดไว้บนจอ', 'Pin on screen', '固定在屏幕上'], ['ซ่อน', 'Hide', '隐藏'],
    ['คลิกขวาที่ไอคอนเพื่อออก', 'Right-click the tray icon to quit', '右键托盘图标可退出'],
    ['ลากเพื่อย้าย', 'Drag to move', '拖动以移动'],
    ['ตั้งค่าการ์ดนี้', 'Card settings', '此卡片设置'], ['รีเฟรชอันนี้', 'Refresh this one', '刷新此项'],
    ['ยังไม่ได้เลือกบริการ', 'No services selected', '尚未选择服务'], ['กด ⚙ แล้ว “+ เพิ่ม” ได้เลย', 'Press ⚙ then “+ Add”', '点击 ⚙ 然后选择“+ 添加”'],
    ['ยังไม่มีอะไรให้ดูเลย กด ⚙ เพิ่มได้นะ', 'Nothing to show yet — press ⚙ to add something', '还没有可显示的内容，点 ⚙ 添加吧'],
    ['ยังดึงข้อมูลไม่ได้ ดูวิธีแก้ในการ์ดด้านล่าง', "Can't fetch data yet — see the fix in the cards below", '暂时无法获取数据，请查看下方卡片中的解决办法'],
    ['อัปเดตยอดเรียบร้อย ดูรายละเอียดด้านล่าง', 'Updated — details below', '已更新，详情见下方'],
    ['กำลังไปดูตัวเลขให้…', 'Checking the numbers…', '正在查看数据…'],
    ['รีเซ็ตเร็ว ๆ นี้', 'Resets soon', '即将重置'], ['อัปเดตเมื่อกี้', 'Updated just now', '刚刚更新'],
    ['ครบกำหนดวันนี้!', 'Due today!', '今天到期！'], ['พรุ่งนี้!', 'Tomorrow!', '明天！'],
    ['วันชำระเงิน (1–31 ของทุกเดือน หรือ YYYY-MM-DD)', 'Payment date (1–31 of every month, or YYYY-MM-DD)', '付款日（每月 1–31 日，或 YYYY-MM-DD）'],
    ['เช่น 15 หรือ 2026-12-17 (เว้นว่าง = อัตโนมัติถ้ามี)', 'e.g. 15 or 2026-12-17 (blank = automatic if available)', '例如 15 或 2026-12-17（留空 = 有则自动）'],
    ['ยอดชำระ (ไม่บังคับ)', 'Amount due (optional)', '应付金额（可选）'], ['เช่น $20 หรือ ฿700', 'e.g. $20 or ฿700', '例如 $20 或 ฿700'],
    ['ชื่อการ์ด (ไม่บังคับ — ใช้แยกหลายบัญชี)', 'Card name (optional — to tell accounts apart)', '卡片名称（可选 — 用于区分多个账号）'],
    ['เลือกบริการที่จะเพิ่ม', 'Choose a service to add', '选择要添加的服务'], ['← กลับ', '← Back', '← 返回'],
    ['•••••• ตั้งค่าแล้ว (เว้นว่าง = ใช้ค่าเดิม)', '•••••• already set (blank = keep current)', '•••••• 已设置（留空 = 保持不变）'],
    ['วางที่นี่', 'Paste here', '在此粘贴'], ['ใช้ไอคอนเริ่มต้นของบริการ', "Use the service's default icon", '使用服务的默认图标'],
    ['เลือกรูปโลโก้', 'Choose logo image', '选择徽标图片'], ['รีเซ็ต', 'Reset', '重置'],
    ['ยกเลิก', 'Cancel', '取消'], ['+ เพิ่ม', '+ Add', '+ 添加'], ['บันทึก', 'Save', '保存'],
    ['กดอีกครั้งเพื่อยืนยันลบ', 'Press again to confirm delete', '再次点击确认删除'], ['ลบออก', 'Remove', '删除'],
    ['บริการที่แสดง', 'Shown services', '显示的服务'], ['แสดง/ซ่อน', 'Show/hide', '显示/隐藏'], ['ขึ้น', 'Up', '上移'], ['ลง', 'Down', '下移'], ['แก้ไข', 'Edit', '编辑'],
    ['ยังว่างอยู่', 'Empty', '暂无'], ['+ เพิ่มบริการ', '+ Add service', '+ 添加服务'], ['ทั่วไป', 'General', '常规'],
    ['รีเฟรช AI (Claude/ChatGPT/Gemini) ทุก (นาที)', 'Refresh AI (Claude/ChatGPT/Gemini) every (min)', 'AI（Claude/ChatGPT/Gemini）刷新间隔（分钟）'],
    ['รีเฟรช Dev/Billing (Vercel/GitHub/Supabase) ทุก (นาที)', 'Refresh Dev/Billing (Vercel/GitHub/Supabase) every (min)', '开发/账单（Vercel/GitHub/Supabase）刷新间隔（分钟）'],
    ['เตือนเมื่อคาดว่าจะหมดก่อนรีเซ็ต', 'Alert when it is projected to run out before reset', '预计在重置前用完时提醒'], ['คาดว่าจะหมดก่อนรีเซ็ต', 'projected to run out before reset', '预计在重置前用完'],
    ['พับการ์ด', 'Collapse card', '折叠卡片'], ['ขยายการ์ด', 'Expand card', '展开卡片'],
    ['กรอกวันที่ที่มีจริงในรูป YYYY-MM-DD หรือเลข 1–31', 'Enter a valid YYYY-MM-DD date or day 1–31', '请输入有效的 YYYY-MM-DD 日期或 1–31'],
    ['ใช้จำนวนเต็ม 0–60 คั่นด้วยจุลภาค', 'Separate whole numbers from 0 to 60 with commas', '请输入 0–60 的整数，用逗号分隔'],
    ['เตือนเมื่อเหลือ (%)', 'Alert when remaining (%)', '剩余量提醒（%）'], ['เตือนก่อนวันชำระ (วัน)', 'Remind before due date (days)', '付款日前提醒（天）'],
    ['เว้นว่าง = ปิด', 'blank = off', '留空 = 关闭'],
    ['เปิดพร้อม Windows', 'Start with Windows', '开机自启'],
    ['ปักหมุด (ไม่ซ่อนเมื่อคลิกที่อื่น · ลากหัวเพื่อย้าย)', 'Pin (stays open when clicking elsewhere · drag the header to move)', '固定（点击别处不隐藏 · 拖动标题栏可移动）'],
    ['แสดงแถบบน Taskbar (ลาก ⋮ เลื่อน · คลิกขวาเปิดเมนู)', 'Show strip on the taskbar (drag ⋮ to move · right-click for menu)', '在任务栏显示状态条（拖动 ⋮ 移动 · 右键打开菜单）'],
    ['แสดงตัว Capy (pet) บนหน้าจอ (คลิก = เปิด · ลากย้าย · คลิกขวา = เมนู)', 'Show the Capy pet on screen (click = open · drag = move · right-click = menu)', '在屏幕上显示 Capy 宠物（点击 = 打开 · 拖动 = 移动 · 右键 = 菜单）'],
    ['เปิดอ่านโควตา Gemini อัตโนมัติผ่าน agy', 'Enable automatic Gemini quota checks via agy', '通过 agy 自动查询 Gemini 额度'],
    ['ยกเว้นให้ Gemini อ่านโควตาผ่าน agy', 'Allow Gemini quota checks via agy only', '仅允许通过 agy 查询 Gemini 额度'],
    ['ปิดการอ่านโควตา Gemini ผ่าน agy อยู่ · ค่า API แยกจากโควตา 5 ชม. และรายสัปดาห์', 'agy disabled · API usage is separate from 5h and weekly quotas', '已关闭 agy 查询 · API 用量与 5 小时和每周额度分开计算'],
    ['อนุญาตให้เรียก CLI เบื้องหลัง', 'Allow background CLI commands', '允许后台调用 CLI'],
    ['ถ้า Terminal เด้ง ให้ปิดตัวเลือกนี้ บางบริการอาจต้องใช้โทเคนหรือแสดงได้เฉพาะข้อมูลในเครื่อง', 'Turn off if a terminal pops up. Some services may need a token or show local data only.', '若弹出终端，请关闭此项。部分服务可能需要令牌或只能显示本地数据。'],
    ['ทดสอบแจ้งเตือน', 'Test notification', '测试通知'], ['ตรวจหา CLI ในเครื่อง', 'Detect local CLIs', '检测本机 CLI'],
    ['รีเซ็ตตำแหน่งแถบ', 'Reset strip position', '重置状态条位置'], ['เปิดไฟล์ log', 'Open log file', '打开日志文件'],
    ['ทุกอย่างทำงานในเครื่องคุณ ไม่มี server ไม่มีค่าบริการ', 'Everything runs on your PC — no server, no fees.', '一切都在您的电脑本地运行，无服务器，无费用。'],
    ['token เข้ารหัสด้วยระบบของ Windows (DPAPI) และส่งไปที่ API ของเจ้าของบริการนั้นโดยตรงเท่านั้น', 'Tokens are encrypted with Windows (DPAPI) and only ever sent directly to that service’s own API.', '令牌由 Windows (DPAPI) 加密，且仅直接发送给对应服务自己的 API。'],
    ['← กลับ', '← Back', '← 返回'], ['ปิดแอป', 'Quit app', '退出应用'],
    ['ยังไม่ได้กรอก: ', 'Missing: ', '尚未填写：'], ['พบและเพิ่มแล้ว: ', 'Found and added: ', '已发现并添加：'],
    ['ไม่พบบริการ CLI ใหม่เพิ่มเติม (หรือมีอยู่แล้วครบ)', 'No new CLI services found (or all already added)', '未发现新的 CLI 服务（或已全部添加）'],
    // ---- tray / host ----
    ['เปิด CapyU', 'Open CapyU', '打开 CapyU'], ['รีเฟรชตอนนี้', 'Refresh now', '立即刷新'],
    ['แสดงแถบบน Taskbar', 'Show strip on taskbar', '在任务栏显示状态条'], ['ซ่อนแถบบน Taskbar', 'Hide strip on taskbar', '隐藏任务栏状态条'], ['แสดงตัว Capy บนหน้าจอ', 'Show Capy pet', '显示 Capy 宠物'], ['ออก', 'Quit', '退出'],
    // ---- notifications ----
    ['เลือกรูปที่เล็กกว่า 1 MB', 'Choose an image smaller than 1 MB', '请选择小于 1 MB 的图片'], ['ไฟล์ใหญ่เกินไป', 'File too large', '文件过大'],
    ['CapyU · ทดสอบการแจ้งเตือน', 'CapyU · Notification test', 'CapyU · 通知测试'], ['ตอนนี้ปิดการแจ้งเตือนไว้ทั้งหมด', 'All notifications are currently off', '目前已关闭所有通知'],
    ['รูปภาพ', 'Images', '图片'],
    // ---- providers: errors / hints ----
    ['หมดเวลาเชื่อมต่อ', 'Connection timed out', '连接超时'], ['อ่านข้อมูลตอบกลับไม่ได้', 'Could not read the response', '无法解析返回数据'],
    ['ลิมิต Codex ในแพ็กเกจ ChatGPT Plus/Pro — ใช้ token ของ Codex CLI ในเครื่อง', 'Codex limits in your ChatGPT Plus/Pro plan — uses the local Codex CLI token', 'ChatGPT Plus/Pro 套餐中的 Codex 额度 — 使用本机 Codex CLI 的令牌'],
    ['ไฟล์ auth.json (เว้นว่าง = ค่าเริ่มต้น)', 'auth.json file (blank = default)', 'auth.json 文件（留空 = 默认）'],
    ['ไม่พบ token ของ Codex', 'Codex token not found', '未找到 Codex 令牌'],
    ['ติดตั้ง Codex CLI แล้วรัน "codex login" ด้วยบัญชี ChatGPT', 'Install Codex CLI and run "codex login" with your ChatGPT account', '安装 Codex CLI，并用 ChatGPT 账号运行 "codex login"'],
    ['token หมดอายุ', 'Token expired', '令牌已过期'],
    ['รัน "codex" หนึ่งครั้งให้มันต่ออายุ token เอง', 'Run "codex" once so it renews its token', '运行一次 "codex"，让它自动续期令牌'],
    ['เรียกถี่เกินไป (Rate Limit)', 'Too many requests (rate limit)', '请求过于频繁（速率限制）'],
    ['รอสักครู่แล้วกดรีเฟรช หรือเพิ่มระยะเวลารีเฟรชใน ⚙', 'Wait a moment and refresh, or lengthen the refresh interval in ⚙', '请稍候再刷新，或在 ⚙ 中延长刷新间隔'],
    ['บัญชีนี้ไม่มีข้อมูลลิมิต', 'No limit data for this account', '此账号没有额度数据'],
    ['ลิมิตแพ็กเกจ Pro/Max (รอบ 5 ชม. + รายสัปดาห์) — ใช้และต่ออายุ token ผ่าน Claude Code ในเครื่องอัตโนมัติ หรือใส่ sessionKey ของ claude.ai', 'Pro/Max plan limits (5-hour window + weekly) — uses and renews the token through local Claude Code automatically, or enter a claude.ai sessionKey', 'Pro/Max 套餐额度（5 小时周期 + 每周）— 自动通过本机 Claude Code 使用并续期令牌，或填写 claude.ai 的 sessionKey'],
    ['หรือ sessionKey จาก claude.ai (ถ้าไม่ได้ใช้ Claude Code)', 'Or a sessionKey from claude.ai (if you don’t use Claude Code)', '或 claude.ai 的 sessionKey（未使用 Claude Code 时）'],
    ['เปิด claude.ai → F12 → Application → Cookies → คัดลอกค่า sessionKey (ขึ้นต้น sk-ant-sid…)', 'Open claude.ai → F12 → Application → Cookies → copy the sessionKey value (starts with sk-ant-sid…)', '打开 claude.ai → F12 → Application → Cookies → 复制 sessionKey 的值（以 sk-ant-sid… 开头）'],
    ['ไฟล์ credentials (เว้นว่าง = ค่าเริ่มต้น)', 'Credentials file (blank = default)', '凭据文件（留空 = 默认）'],
    ['ไม่พบ token ของ Claude', 'Claude token not found', '未找到 Claude 令牌'],
    ['ติดตั้ง Claude Code แล้วรัน "claude" ล็อกอินหนึ่งครั้ง หรือกด ⚙ ใส่ sessionKey จาก claude.ai', 'Install Claude Code and run "claude" to log in once, or press ⚙ and enter a sessionKey from claude.ai', '安装 Claude Code 并运行 "claude" 登录一次，或点 ⚙ 填入 claude.ai 的 sessionKey'],
    ['เปิด Claude Code หนึ่งครั้ง (พิมพ์ claude ใน terminal) ให้มันต่ออายุ token เอง', 'Open Claude Code once (type claude in a terminal) so it renews the token', '打开一次 Claude Code（在终端输入 claude）让它自动续期令牌'],
    ['token ใช้ไม่ได้แล้ว', 'Token no longer valid', '令牌已失效'],
    ['เปิด Claude Code หนึ่งครั้งเพื่อรีเฟรช token', 'Open Claude Code once to refresh the token', '打开一次 Claude Code 以刷新令牌'],
    ['sessionKey ใช้ไม่ได้/หมดอายุ', 'sessionKey invalid/expired', 'sessionKey 无效/已过期'],
    ['ล็อกอิน claude.ai ใหม่แล้วคัดลอก sessionKey อีกครั้ง', 'Log in to claude.ai again and copy the sessionKey again', '重新登录 claude.ai 并再次复制 sessionKey'],
    ['ไม่พบบัญชีใน claude.ai', 'No account found on claude.ai', '在 claude.ai 上未找到账号'], ['ไม่มีข้อมูลลิมิตในบัญชีนี้', 'No limit data in this account', '此账号没有额度数据'],
    ['กำหนดเอง', 'Custom', '自定义'],
    ['ดึงตัวเลขจาก API อะไรก็ได้ที่ตอบเป็น JSON (เช่น API ของคุณเอง หรือบริการ AI อื่น ๆ)', 'Pull numbers from any API that returns JSON (e.g. your own API or other AI services)', '从任意返回 JSON 的 API 获取数字（例如您自己的 API 或其他 AI 服务）'],
    ['ชื่อที่จะแสดง', 'Display name', '显示名称'], ['เช่น My API', 'e.g. My API', '例如 My API'], ['ชื่อ header สำหรับ token', 'Header name for the token', '令牌所用的 Header 名称'],
    ['คำนำหน้า token', 'Token prefix', '令牌前缀'], ['path ของค่าที่ใช้ไป', 'Path of the used value', '已用量的路径'],
    ['path ของโควตา (หรือใส่ตัวเลขในช่องถัดไป)', 'Path of the quota (or enter a number in the next field)', '额度的路径（或在下一栏填写数字）'],
    ['โควตาแบบตัวเลขคงที่', 'Fixed numeric quota', '固定数值额度'], ['หรือ path ของ % ที่ใช้ไปโดยตรง', 'Or the path of the used % directly', '或直接填写已用百分比的路径'],
    ['path ของเวลารีเซ็ต (ถ้ามี)', 'Path of the reset time (if any)', '重置时间的路径（如有）'], ['หน่วย', 'Unit', '单位'], ['เช่น $ หรือ req', 'e.g. $ or req', '例如 $ 或 req'],
    ['ยังไม่ได้ใส่ URL', 'No URL entered yet', '尚未填写 URL'], ['กด ⚙ เพื่อตั้งค่า', 'Press ⚙ to configure', '点 ⚙ 进行设置'],
    ['หา path ไม่เจอในข้อมูลตอบกลับ', 'Path not found in the response', '在返回数据中找不到该路径'], ['ตรวจ usedPath / pctPath อีกครั้ง', 'Check usedPath / pctPath again', '请再次检查 usedPath / pctPath'], ['การใช้งาน', 'Usage', '用量'],
    ['ยอดเครดิตคงเหลือของ DeepSeek API (ใส่ยอดตั้งต้นเพื่อแสดงแถบ % ที่ใช้ไปได้)', 'Remaining DeepSeek API credit (enter a starting amount to show a used-% bar)', 'DeepSeek API 剩余额度（填写初始金额可显示已用百分比条）'],
    ['สร้างที่ platform.deepseek.com/api_keys', 'Create one at platform.deepseek.com/api_keys', '在 platform.deepseek.com/api_keys 创建'],
    ['ยอดเติมตั้งต้นสำหรับคำนวณ % (ไม่บังคับ)', 'Starting top-up used to compute % (optional)', '用于计算百分比的初始充值额（可选）'],
    ['เช่น 10 (เว้นว่าง = แสดงเฉพาะยอดคงเหลือ)', 'e.g. 10 (blank = show remaining balance only)', '例如 10（留空 = 仅显示剩余余额）'],
    ['ยังไม่ได้ใส่ API Key', 'No API key entered yet', '尚未填写 API Key'], ['กด ⚙ แล้วใส่ DeepSeek API Key', 'Press ⚙ and enter your DeepSeek API key', '点 ⚙ 并填写 DeepSeek API Key'],
    ['API Key ใช้ไม่ได้', 'API key not valid', 'API Key 无效'], ['ตรวจ DeepSeek API Key ใน ⚙', 'Check the DeepSeek API key in ⚙', '请在 ⚙ 中检查 DeepSeek API Key'],
    ['ไม่พบข้อมูลยอดคงเหลือ', 'Balance data not found', '未找到余额数据'], ['เครดิตที่ใช้ไป', 'Credit used', '已用额度'], ['ยอดคงเหลือ', 'Remaining balance', '剩余余额'],
    ['เครดิตหมด (ใช้งานไม่ได้)', 'Out of credit (unusable)', '额度已用完（无法使用）'],
    ['ดึงโควตา Gemini จาก Antigravity CLI ไม่ได้', "Couldn't get Gemini quota from Antigravity CLI", '无法从 Antigravity CLI 获取 Gemini 额度'],
    ['เปิด agy ใน Terminal แล้วตรวจว่า /usage แสดงโควตา จากนั้นกดรีเฟรชใน CapyU', 'Open agy in a terminal, check that /usage shows the quota, then refresh in CapyU', '在终端打开 agy，确认 /usage 能显示额度，然后在 CapyU 中刷新'],
    ['โควตาจาก /usage · แถบแสดงเปอร์เซ็นต์ที่ใช้ไป', 'Quota from /usage · bar shows % used', '额度来自 /usage · 进度条显示已用百分比'],
    ['รัน "gemini" หนึ่งครั้งให้มันล็อกอินใหม่', 'Run "gemini" once to log in again', '运行一次 "gemini" 重新登录'], ['ต่ออายุ token ไม่สำเร็จ', 'Token renewal failed', '令牌续期失败'],
    ['รัน "gemini" หนึ่งครั้งเพื่อล็อกอินใหม่', 'Run "gemini" once to log in again', '运行一次 "gemini" 重新登录'],
    ['Google ปิดสิทธิ์ Free Tier ของ Gemini CLI OAuth แล้ว', 'Google has ended the Gemini CLI OAuth free tier', 'Google 已终止 Gemini CLI OAuth 免费额度'],
    ['บัญชีส่วนตัวต้องย้ายไปใช้ Antigravity หรือถ้ามี Google Cloud Project ที่มีสิทธิ์ Gemini Code Assist (Standard/Enterprise) ให้ใส่ Project ID ใน ⚙', 'Personal accounts must move to Antigravity; or, if you have a Google Cloud project licensed for Gemini Code Assist (Standard/Enterprise), enter its Project ID in ⚙', '个人账号需改用 Antigravity；若有已获 Gemini Code Assist（Standard/Enterprise）授权的 Google Cloud 项目，请在 ⚙ 中填写 Project ID'],
    ['ใส่ Google Cloud Project ID ที่มีสิทธิ์ Gemini Code Assist ใน ⚙', 'Enter a Google Cloud Project ID licensed for Gemini Code Assist in ⚙', '请在 ⚙ 中填写已获 Gemini Code Assist 授权的 Google Cloud Project ID'],
    ['Gemini API วันนี้ (PT)', 'Gemini API today (PT)', 'Gemini API 今日 (PT)'], ['Gemini API 7 วัน', 'Gemini API 7 days', 'Gemini API 7 天'], ['Gemini API 30 วัน', 'Gemini API 30 days', 'Gemini API 30 天'],
    ['โควตา Gemini จาก Antigravity CLI (5 ชม. / สัปดาห์), Gemini Code Assist หรือ Gemini API', 'Gemini quota from Antigravity CLI (5 h / weekly), Gemini Code Assist or the Gemini API', '来自 Antigravity CLI（5 小时 / 每周）、Gemini Code Assist 或 Gemini API 的 Gemini 额度'],
    ['แหล่งข้อมูล (auto / cli / api)', 'Data source (auto / cli / api)', '数据来源（auto / cli / api）'], ['auto (ใช้โควตาจาก agy ก่อน)', 'auto (use agy quota first)', 'auto（优先使用 agy 额度）'],
    ['ไฟล์ oauth_creds.json (เว้นว่าง = ค่าเริ่มต้น)', 'oauth_creds.json file (blank = default)', 'oauth_creds.json 文件（留空 = 默认）'],
    ['Google Cloud project ID (เว้นว่าง = หาอัตโนมัติ)', 'Google Cloud project ID (blank = auto-detect)', 'Google Cloud project ID（留空 = 自动查找）'],
    ['เช่น gen-lang-client-xxx (ไม่ใช่ตัวเลข project number)', 'e.g. gen-lang-client-xxx (not the numeric project number)', '例如 gen-lang-client-xxx（不是数字形式的 project number）'],
    ['โควตา Gemini API รายวัน (req/วัน · เว้นว่าง = อัตโนมัติ)', 'Daily Gemini API quota (req/day · blank = automatic)', 'Gemini API 每日额度（req/天 · 留空 = 自动）'],
    ['สถิติจาก log ในเครื่อง · เปิด agy เพื่อดูโควตาจริงด้วย /usage', 'Stats from local logs · open agy and use /usage for the real quota', '统计来自本机日志 · 打开 agy 并使用 /usage 查看真实额度'],
    ['Project ID ต้องเป็นชื่อโปรเจกต์ ไม่ใช่ตัวเลข', 'Project ID must be the project name, not a number', 'Project ID 必须是项目名称，而不是数字'],
    ['ใช้ Project ID (เช่น my-project-123) แทน Project Number ใน ⚙', 'Use the Project ID (e.g. my-project-123) instead of the Project Number in ⚙', '请在 ⚙ 中使用 Project ID（如 my-project-123），而不是 Project Number'],
    ['ไม่พบ log ของ Antigravity CLI', 'Antigravity CLI logs not found', '未找到 Antigravity CLI 日志'], ['ใช้งาน agy อย่างน้อย 1 ครั้ง แล้วกดรีเฟรช', 'Use agy at least once, then refresh', '请至少使用一次 agy，然后刷新'],
    ['ไม่พบ token ของ Gemini CLI', 'Gemini CLI token not found', '未找到 Gemini CLI 令牌'], ['ติดตั้ง Gemini CLI แล้วรัน "gemini" เลือก Login with Google', 'Install Gemini CLI, run "gemini" and choose Login with Google', '安装 Gemini CLI，运行 "gemini" 并选择 Login with Google'],
    ['ยังไม่มี Google Cloud project สำหรับ Gemini CLI', 'No Google Cloud project for Gemini CLI yet', 'Gemini CLI 还没有 Google Cloud 项目'], ['ใส่ Google Cloud Project ID ใน ⚙', 'Enter a Google Cloud Project ID in ⚙', '请在 ⚙ 中填写 Google Cloud Project ID'],
    ['บัญชี Google นี้ยังไม่มีสิทธิ์ Gemini Code Assist', 'This Google account has no Gemini Code Assist entitlement', '此 Google 账号没有 Gemini Code Assist 权限'], ['ใส่ Google Cloud project ID ใน ⚙', 'Enter a Google Cloud project ID in ⚙', '请在 ⚙ 中填写 Google Cloud project ID'],
    ['ยังไม่มีข้อมูลโควตา', 'No quota data yet', '暂无额度数据'], ['ลองใช้ Gemini CLI สักครั้งแล้วกดรีเฟรช', 'Try using Gemini CLI once, then refresh', '请先使用一次 Gemini CLI，然后刷新'],
    ['ไม่มีสิทธิ์ดูโควตา Code Assist ของโปรเจกต์นี้', "No permission to view this project's Code Assist quota", '无权查看此项目的 Code Assist 额度'], ['ตรวจไลเซนส์ Gemini Code Assist ใน Google Cloud Console', 'Check the Gemini Code Assist license in Google Cloud Console', '请在 Google Cloud Console 中检查 Gemini Code Assist 许可'],
    ['ดึงข้อมูลโควตา Gemini ไม่ได้', "Couldn't get Gemini quota data", '无法获取 Gemini 额度数据'], ['รัน "gemini" หรือใส่ Google Cloud Project ID ใน ⚙', 'Run "gemini" or enter a Google Cloud Project ID in ⚙', '运行 "gemini" 或在 ⚙ 中填写 Google Cloud Project ID'],
    ['Actions (ประมาณ)', 'Actions (estimated)', 'Actions（估算）'],
    ['Actions minutes และ Copilot premium requests เดือนนี้ — อ่านจาก gh CLI อัตโนมัติ หรือใส่ PAT เองได้', 'This month’s Actions minutes and Copilot premium requests — read from gh CLI automatically, or enter a PAT yourself', '本月 Actions 分钟数与 Copilot premium 请求数 — 自动从 gh CLI 读取，或自行填写 PAT'],
    ['GitHub username (เว้นว่าง = อ่านจาก gh CLI)', 'GitHub username (blank = read from gh CLI)', 'GitHub 用户名（留空 = 从 gh CLI 读取）'], ['เช่น pwatkaphat', 'e.g. octocat', '例如 octocat'],
    ['Personal access token (เว้นว่าง = อ่านจาก gh CLI)', 'Personal access token (blank = read from gh CLI)', 'Personal access token（留空 = 从 gh CLI 读取）'],
    ['อ่านจาก gh CLI อัตโนมัติ (เพิ่ม Copilot ด้วย "gh auth refresh -s user") หรือใส่ classic PAT จาก github.com/settings/tokens', 'Read from gh CLI automatically (add Copilot with "gh auth refresh -s user") or enter a classic PAT from github.com/settings/tokens', '自动从 gh CLI 读取（用 "gh auth refresh -s user" 添加 Copilot），或填写来自 github.com/settings/tokens 的 classic PAT'],
    ['โควตา Actions (นาที/เดือน)', 'Actions quota (min/month)', 'Actions 额度（分钟/月）'], ['โควตา Copilot premium requests/เดือน', 'Copilot premium requests quota/month', 'Copilot premium 请求额度/月'],
    ['ยังไม่ได้ใส่ username / token', 'No username / token yet', '尚未填写用户名 / 令牌'], ['ล็อกอิน "gh auth login" หรือกด ⚙ ใส่ username + classic PAT (scope user)', 'Log in with "gh auth login", or press ⚙ and enter a username + classic PAT (user scope)', '运行 "gh auth login" 登录，或点 ⚙ 填写用户名 + classic PAT（user 权限）'],
    ['token ใช้ไม่ได้', 'Token not valid', '令牌无效'], ['ยังไม่ได้ใส่ GitHub username', 'No GitHub username yet', '尚未填写 GitHub 用户名'], ['กด ⚙ แล้วกรอก GitHub username', 'Press ⚙ and enter your GitHub username', '点 ⚙ 并填写 GitHub 用户名'],
    ['ดู billing ไม่ได้', "Can't view billing", '无法查看账单'], ['ต้องเป็น token แบบ classic ที่ติ๊ก scope "user" และ username ต้องตรงกับเจ้าของ token', 'Needs a classic token with the "user" scope, and the username must match the token owner', '需要勾选 "user" 权限的 classic 令牌，且用户名必须与令牌所有者一致'],
    ['ยอดใช้จ่ายและเครดิตคงเหลือของ OpenRouter API key (รายวัน / รายเดือน / ลิมิตของคีย์)', 'Spend and remaining credit of an OpenRouter API key (daily / monthly / key limit)', 'OpenRouter API key 的消费与剩余额度（每日 / 每月 / 密钥限额）'],
    ['สร้างที่ openrouter.ai/settings/keys', 'Create one at openrouter.ai/settings/keys', '在 openrouter.ai/settings/keys 创建'],
    ['งบเทียบรายเดือน (USD — ใช้เมื่อคีย์ไม่ได้ตั้ง limit)', 'Monthly budget to compare (USD — used when the key has no limit)', '每月预算对比（USD — 密钥未设限额时使用）'],
    ['เช่น 20 (เว้นว่าง = ใช้ limit จากคีย์/เครดิต)', 'e.g. 20 (blank = use the key limit / credits)', '例如 20（留空 = 使用密钥限额/额度）'],
    ['กด ⚙ แล้วใส่ OpenRouter API Key', 'Press ⚙ and enter your OpenRouter API key', '点 ⚙ 并填写 OpenRouter API Key'], ['ตรวจ OpenRouter API Key ใน ⚙', 'Check the OpenRouter API key in ⚙', '请在 ⚙ 中检查 OpenRouter API Key'],
    ['ลิมิตคีย์ (รายวัน)', 'Key limit (daily)', '密钥限额（每日）'], ['ลิมิตคีย์ (รายสัปดาห์)', 'Key limit (weekly)', '密钥限额（每周）'], ['ลิมิตคีย์ (รายเดือน)', 'Key limit (monthly)', '密钥限额（每月）'], ['ลิมิตของคีย์', 'Key limit', '密钥限额'],
    ['เครดิตบัญชี', 'Account credit', '账户额度'], ['ใช้เดือนนี้', 'Used this month', '本月已用'], ['ยอดใช้รวมของคีย์', 'Total used by key', '密钥总用量'], ['ใช้ไปวันนี้', 'Used today', '今日已用'], ['ใช้ไปเดือนนี้', 'Used this month', '本月已用'],
    ['ขนาดฐานข้อมูลของแต่ละโปรเจกต์ + พื้นที่ไฟล์ + MAU — อ่าน token จาก Supabase CLI ในเครื่องอัตโนมัติ หรือใส่เองได้', 'Database size per project + file storage + MAU — reads the token from the local Supabase CLI automatically, or enter your own', '各项目的数据库大小 + 文件存储 + MAU — 自动从本机 Supabase CLI 读取令牌，或自行填写'],
    ['Personal access token (เว้นว่าง = อ่านจาก Supabase CLI)', 'Personal access token (blank = read from Supabase CLI)', 'Personal access token（留空 = 从 Supabase CLI 读取）'],
    ['ล็อกอินด้วย supabase login หรือสร้าง token ที่ supabase.com/dashboard/account/tokens', 'Log in with supabase login, or create a token at supabase.com/dashboard/account/tokens', '用 supabase login 登录，或在 supabase.com/dashboard/account/tokens 创建令牌'],
    ['project ref ที่จะดู (คั่นด้วย , — เว้นว่าง = ทุกโปรเจกต์ที่เปิดอยู่)', 'Project refs to watch (comma-separated — blank = all active projects)', '要查看的 project ref（逗号分隔 — 留空 = 所有活跃项目）'],
    ['โควตาขนาด DB ต่อโปรเจกต์ (MB)', 'DB size quota per project (MB)', '每个项目的数据库大小额度（MB）'], ['โควตาพื้นที่ไฟล์ (MB)', 'File storage quota (MB)', '文件存储额度（MB）'], ['โควตา MAU', 'MAU quota', 'MAU 额度'],
    ['ยังไม่ได้ใส่ token', 'No token entered yet', '尚未填写令牌'], ['รัน "supabase login" หรือกด ⚙ ใส่ access token จาก supabase.com/dashboard/account/tokens', 'Run "supabase login", or press ⚙ and enter an access token from supabase.com/dashboard/account/tokens', '运行 "supabase login"，或点 ⚙ 填入来自 supabase.com/dashboard/account/tokens 的 access token'],
    ['รัน "supabase login" ใหม่ หรือตรวจ access token ใน ⚙', 'Run "supabase login" again, or check the access token in ⚙', '重新运行 "supabase login"，或在 ⚙ 中检查 access token'],
    ['อ่านรายการโปรเจกต์ไม่ได้', "Couldn't read the project list", '无法读取项目列表'], ['ตรวจ Personal access token อีกครั้ง', 'Check the Personal access token again', '请再次检查 Personal access token'],
    ['ไม่พบโปรเจกต์ที่เปิดใช้งาน', 'No active projects found', '未找到活跃项目'], ['โปรเจกต์ที่ถูก pause จะถูกข้าม', 'Paused projects are skipped', '已暂停的项目会被跳过'],
    ['พื้นที่ไฟล์ (รวม)', 'File storage (total)', '文件存储（合计）'], ['MAU 30 วัน (รวม)', 'MAU 30 days (total)', 'MAU 30 天（合计）'],
    ['อ่านขนาดฐานข้อมูลไม่ได้', "Couldn't read the database size", '无法读取数据库大小'], ['ตรวจว่า token เป็นของบัญชีเจ้าของโปรเจกต์', "Check that the token belongs to the project owner's account", '请确认令牌属于项目所有者的账号'],
    ['วันนี้', 'Today', '今天'], ['เดือน', 'Month', '月'], ['สัปดาห์', 'Weekly', '每周'], ['รายสัปดาห์', 'Weekly', '每周'], ['รอบสั้น', 'Short window', '短周期'], ['รอบยาว', 'Long window', '长周期'],
    ['ปริมาณการใช้และค่าใช้จ่ายเดือนนี้ (Data Transfer, Edge Requests, Functions ฯลฯ) — อ่านและต่ออายุจาก Vercel CLI อัตโนมัติ หรือใส่ Access Token', 'This month’s usage and cost (Data Transfer, Edge Requests, Functions, etc.) — read and renewed from Vercel CLI automatically, or enter an Access Token', '本月用量与费用（Data Transfer、Edge Requests、Functions 等）— 自动从 Vercel CLI 读取并续期，或填写 Access Token'],
    ['Access Token (เว้นว่าง = อ่านจาก Vercel CLI)', 'Access Token (blank = read from Vercel CLI)', 'Access Token（留空 = 从 Vercel CLI 读取）'],
    ['อ่านและต่ออายุจาก Vercel CLI อัตโนมัติ หรือสร้าง token ถาวรที่ vercel.com/account/settings/tokens', 'Read and renewed from Vercel CLI automatically, or create a permanent token at vercel.com/account/settings/tokens', '自动从 Vercel CLI 读取并续期，或在 vercel.com/account/settings/tokens 创建永久令牌'],
    ['Team ID (เว้นว่าง = ใช้จาก Vercel CLI / บัญชีส่วนตัว)', 'Team ID (blank = from Vercel CLI / personal account)', 'Team ID（留空 = 取自 Vercel CLI / 个人账号）'],
    ['โควตาที่จะเทียบ (ชื่อบริการ=จำนวน ต่อบรรทัด)', 'Quotas to compare against (service name=amount, one per line)', '用于对比的额度（服务名=数量，每行一项）'],
    ['กด ⚙ แล้วใส่ Vercel Access Token จาก vercel.com/account/settings/tokens', 'Press ⚙ and enter a Vercel Access Token from vercel.com/account/settings/tokens', '点 ⚙ 并填入来自 vercel.com/account/settings/tokens 的 Vercel Access Token'],
    ['token ของ Vercel CLI หมดอายุ', 'Vercel CLI token expired', 'Vercel CLI 令牌已过期'],
    ['รัน "npx vercel login" หรือใส่ Access Token ถาวรจาก vercel.com/account/settings/tokens ใน ⚙', 'Run "npx vercel login", or enter a permanent Access Token from vercel.com/account/settings/tokens in ⚙', '运行 "npx vercel login"，或在 ⚙ 中填入来自 vercel.com/account/settings/tokens 的永久 Access Token'],
    ['token ของ Vercel CLI หมดอายุหรือไม่มีสิทธิ์', 'Vercel CLI token expired or lacks permission', 'Vercel CLI 令牌已过期或无权限'], ['token ไม่มีสิทธิ์ดู billing', 'Token has no permission to view billing', '令牌无权查看账单'],
    ['ใช้ token ของเจ้าของบัญชี/ทีม หรือใส่ Team ID ให้ถูก', "Use the account/team owner's token, or enter the correct Team ID", '请使用账号/团队所有者的令牌，或填写正确的 Team ID'],
    ['ต้องระบุ Team ID', 'Team ID required', '需要填写 Team ID'], ['ดูได้ที่ Vercel → Settings → General → Team ID (บัญชี Hobby ก็มี)', 'Find it at Vercel → Settings → General → Team ID (Hobby accounts have one too)', '在 Vercel → Settings → General → Team ID 查看（Hobby 账号也有）'],
    ['ไม่พบข้อมูล billing ของทีมนี้', 'No billing data found for this team', '未找到此团队的账单数据'], ['ตรวจสอบ Team ID ที่ Vercel → Settings → General → Team ID', 'Check the Team ID at Vercel → Settings → General → Team ID', '请在 Vercel → Settings → General → Team ID 核对 Team ID'],
    ['ยังไม่มีการใช้งานรอบบิลนี้', 'No usage in this billing cycle yet', '本计费周期尚无用量'], ['ยังไม่มีการใช้งานเดือนนี้', 'No usage this month yet', '本月尚无用量'],
    ['โควตาจาก /usage', 'Quota from /usage', '额度来自 /usage'],
    // ---- paid API providers (OpenAI API / Anthropic API / Kimi / SiliconFlow / ElevenLabs) ----
    ['ยอดใช้จ่าย OpenAI API เดือนนี้ (จ่ายตามการใช้งาน) — ใช้ Admin key อ่านค่าใช้จ่ายอย่างเดียว ไม่เสียค่าเรียก', "This month's OpenAI API spend (pay-as-you-go) — read-only via an Admin key, calling it is free", '本月 OpenAI API 消费（按量付费）— 使用 Admin key 只读，调用免费'],
    ['ยอดใช้จ่าย Anthropic API เดือนนี้ (จ่ายตามการใช้งาน ไม่ใช่แพ็กเกจ Pro/Max) — ใช้ Admin key อ่านค่าใช้จ่ายอย่างเดียว ไม่เสียค่าเรียก', "This month's Anthropic API spend (pay-as-you-go, not the Pro/Max plan) — read-only via an Admin key, calling it is free", '本月 Anthropic API 消费（按量付费，非 Pro/Max 套餐）— 使用 Admin key 只读，调用免费'],
    ['ยอดเครดิตคงเหลือของ Kimi / Moonshot API (ใส่ยอดตั้งต้นเพื่อแสดงแถบ % ที่ใช้ไปได้)', 'Remaining Kimi / Moonshot API credit (enter a starting amount to show a used-% bar)', 'Kimi / Moonshot API 剩余额度（填写初始金额可显示已用百分比条）'],
    ['ยอดเครดิตคงเหลือของ SiliconFlow (ใส่ยอดตั้งต้นเพื่อแสดงแถบ % ที่ใช้ไปได้)', 'Remaining SiliconFlow credit (enter a starting amount to show a used-% bar)', 'SiliconFlow 剩余额度（填写初始金额可显示已用百分比条）'],
    ['โควตาตัวอักษร (เสียงพูด) ของ ElevenLabs ตามแพ็กเกจที่สมัครไว้ พร้อมวันรีเซ็ต', 'ElevenLabs character (voice) quota for your plan, with the reset date', 'ElevenLabs 套餐的字符（语音）额度，含重置日期'],
    ['Admin API Key', 'Admin API Key', 'Admin API Key'],
    ['สร้างที่ platform.openai.com/settings/organization/admin-keys (key ปกติ sk-… ใช้ไม่ได้)', 'Create one at platform.openai.com/settings/organization/admin-keys (a normal sk-… key will not work)', '在 platform.openai.com/settings/organization/admin-keys 创建（普通 sk-… 密钥不可用）'],
    ['สร้างที่ console.anthropic.com → Settings → Admin keys (ขึ้นต้น sk-ant-admin…) — ต้องเป็นบัญชี organization', 'Create one at console.anthropic.com → Settings → Admin keys (starts with sk-ant-admin…) — requires an organization account', '在 console.anthropic.com → Settings → Admin keys 创建（以 sk-ant-admin… 开头）— 需要组织账号'],
    ['งบรายเดือนที่ตั้งไว้ (USD — ไม่บังคับ)', 'Monthly budget (USD — optional)', '每月预算（USD — 可选）'],
    ['เช่น 50 (เว้นว่าง = แสดงเฉพาะยอดใช้จ่าย)', 'e.g. 50 (blank = show spend only)', '例如 50（留空 = 仅显示消费）'],
    ['กด ⚙ แล้วใส่ OpenAI Admin API Key', 'Press ⚙ and enter your OpenAI Admin API key', '点 ⚙ 并填写 OpenAI Admin API Key'],
    ['กด ⚙ แล้วใส่ Anthropic Admin API Key', 'Press ⚙ and enter your Anthropic Admin API key', '点 ⚙ 并填写 Anthropic Admin API Key'],
    ['กด ⚙ แล้วใส่ Kimi API Key', 'Press ⚙ and enter your Kimi API key', '点 ⚙ 并填写 Kimi API Key'],
    ['กด ⚙ แล้วใส่ SiliconFlow API Key', 'Press ⚙ and enter your SiliconFlow API key', '点 ⚙ 并填写 SiliconFlow API Key'],
    ['กด ⚙ แล้วใส่ ElevenLabs API Key', 'Press ⚙ and enter your ElevenLabs API key', '点 ⚙ 并填写 ElevenLabs API Key'],
    ['ต้องเป็น Admin key (ไม่ใช่ key ปกติ) ของเจ้าของ organization', 'Must be an Admin key (not a normal key) from the organization owner', '必须是组织所有者的 Admin key（不是普通密钥）'],
    ['ต้องเป็น Admin key (sk-ant-admin…) ของ organization', 'Must be an organization Admin key (sk-ant-admin…)', '必须是组织的 Admin key（sk-ant-admin…）'],
    ['ใช้จ่ายเดือนนี้', 'Spent this month', '本月消费'], ['ยังไม่มีค่าใช้จ่ายเดือนนี้', 'No spend this month yet', '本月尚无消费'],
    ['สร้างที่ platform.kimi.ai (ระดับสากล) หรือ platform.moonshot.cn (จีน) — key สองฝั่งใช้ข้ามกันไม่ได้', 'Create one at platform.kimi.ai (international) or platform.moonshot.cn (China) — keys are not interchangeable', '在 platform.kimi.ai（国际）或 platform.moonshot.cn（中国）创建 — 两边的密钥不能通用'],
    ['ภูมิภาค (intl / cn)', 'Region (intl / cn)', '地区（intl / cn）'], ['intl (เริ่มต้น) หรือ cn', 'intl (default) or cn', 'intl（默认）或 cn'],
    ['ตรวจ Key และภูมิภาค (intl = moonshot.ai, cn = moonshot.cn) ใน ⚙', 'Check the key and region (intl = moonshot.ai, cn = moonshot.cn) in ⚙', '请在 ⚙ 中检查密钥和地区（intl = moonshot.ai，cn = moonshot.cn）'],
    ['ตรวจ Key และภูมิภาค (intl = .com, cn = .cn) ใน ⚙', 'Check the key and region (intl = .com, cn = .cn) in ⚙', '请在 ⚙ 中检查密钥和地区（intl = .com，cn = .cn）'],
    ['สร้างที่ cloud.siliconflow.com/account/ak (หรือ cloud.siliconflow.cn)', 'Create one at cloud.siliconflow.com/account/ak (or cloud.siliconflow.cn)', '在 cloud.siliconflow.com/account/ak（或 cloud.siliconflow.cn）创建'],
    ['สร้างที่ elevenlabs.io → Developers → API Keys (เปิดสิทธิ์ user_read ให้ key)', 'Create one at elevenlabs.io → Developers → API Keys (enable the user_read permission)', '在 elevenlabs.io → Developers → API Keys 创建（开启 user_read 权限）'],
    ['ตรวจ Key และให้ Key มีสิทธิ์ user_read ใน ⚙', 'Check the key and make sure it has the user_read permission in ⚙', '请在 ⚙ 中检查密钥并确认其拥有 user_read 权限'],
    ['ไม่พบข้อมูลโควตา', 'Quota data not found', '未找到额度数据'], ['ตัวอักษร', 'Characters', '字符'],
  ];

  // [regex (full match), english template, chinese template]  ($1.. = groups; groups containing Thai are translated too)
  const PATTERNS = [
    [/^รีเซ็ตใน (\d+)วัน (\d+)ชม\.$/, 'Resets in $1d $2h', '$1天$2小时后重置'],
    [/^รีเซ็ตใน (\d+)ชม\. (\d+)น\.$/, 'Resets in $1h $2m', '$1小时$2分钟后重置'],
    [/^รีเซ็ตใน (\d+)น\.$/, 'Resets in $1m', '$1分钟后重置'],
    [/^ยอดลด (.+)$/, 'Drops $1', '$1 下降'],
    [/^อัปเดต (\d+) นาทีที่แล้ว$/, 'Updated $1 min ago', '$1 分钟前更新'],
    [/^อีก (\d+) วัน$/, 'In $1 days', '还有 $1 天'],
    [/^ชำระ (.+) \(อีก (\d+) วัน\)$/, 'Pay $1 (in $2 days)', '付款 $1（还有 $2 天）'],
    [/^ชำระ (.+) \(พรุ่งนี้!\)$/, 'Pay $1 (tomorrow!)', '付款 $1（明天！）'],
    [/^ชำระ (.+) \(ครบกำหนดวันนี้!\)$/, 'Pay $1 (due today!)', '付款 $1（今天到期！）'],
    [/^ชำระ (.+) \((.+)\)$/, 'Pay $1 ($2)', '付款 $1（$2）'],
    [/^ใกล้เต็มแล้ว!! (\S+) — (.+)$/, 'Almost full!! $1 — $2', '快满了！！$1 — $2'],
    [/^เริ่มเยอะแล้วนะ (\S+) — (.+)$/, 'Getting high: $1 — $2', '用量上升：$1 — $2'],
    [/^สบาย ๆ สูงสุดแค่ (\S+) — (.+)$/, 'All good, highest only $1 — $2', '很宽裕，最高仅 $1 — $2'],
    [/^รอบ (\d+) ชม\.$/, '$1h window', '$1小时周期'],
    [/^รอบ (สัปดาห์|วันนี้|เดือน)$/, '$1 window', '$1周期'],
    [/^สัปดาห์ \((.+)\)$/, 'Weekly ($1)', '每周（$1）'],
    [/^ทุกโมเดล$/, 'all models', '所有模型'], [/^แอปอื่น$/, 'other apps', '其他应用'],
    [/^Gemini · (\d+) ชม\.$/, 'Gemini · $1h', 'Gemini · $1小时'], [/^Gemini · สัปดาห์$/, 'Gemini · Weekly', 'Gemini · 每周'],
    [/^CLI (\d+) ชม\.$/, 'CLI $1h', 'CLI $1小时'], [/^CLI (\d+) วัน$/, 'CLI $1 days', 'CLI $1天'],
    [/^เหลือ (\S+)$/, '$1 left', '剩余 $1'],
    [/^คงเหลือ (.+)$/, '$1 left', '剩余 $1'],
    [/^(\S+) รอบ( · .+)?$/, '$1 turns$2', '$1 轮$2'],
    [/^โปรเจกต์: (.+)$/, 'Project: $1', '项目：$1'],
    [/^30วัน: (.+)$/, '30d: $1', '30天：$1'],
    [/^API 30วัน: (.+)$/, 'API 30d: $1', 'API 30天：$1'],
    [/^(.+) นาที$/, '$1 min', '$1 分钟'],
    [/^Credits คงเหลือ: (.+)$/, 'Credits left: $1', '剩余 Credits：$1'],
    [/^AI Credits คงเหลือ: (.+)$/, 'AI Credits left: $1', '剩余 AI Credits：$1'],
    [/^เติมเอง (.+)$/, 'Top-up $1', '充值 $1'], [/^โบนัส (.+)$/, 'Bonus $1', '赠送 $1'],
    [/^ค่าใช้จ่ายส่วนเกิน (.+)$/, 'Overage cost $1', '超额费用 $1'],
    [/^ค่าใช้จ่ายรอบบิลนี้ (.+)$/, 'This billing cycle’s cost $1', '本计费周期费用 $1'], [/^ค่าใช้จ่ายเดือนนี้ (.+)$/, 'This month’s cost $1', '本月费用 $1'],
    [/^(\d+) runs \((\d+) repo\) · เพิ่ม Copilot: รัน (.+)$/, '$1 runs ($2 repos) · to add Copilot run $3', '$1 次运行（$2 个仓库）· 添加 Copilot：运行 $3'],
    [/^อ่านไม่ได้ (\d+) โปรเจกต์$/, "Couldn't read $1 projects", '有 $1 个项目无法读取'], [/^(\d+) โปรเจกต์$/, '$1 projects', '$1 个项目'],
    [/^บัญชีไม่มีสิทธิ์ใช้งาน \((.+)\)$/, 'Account not eligible ($1)', '账号无使用权限（$1）'],
    [/^เชื่อมต่อไม่ได้: (.*)$/, 'Cannot connect: $1', '无法连接：$1'],
    [/^🚨 CapyU · (.+) เหลือน้อยมาก!$/, '🚨 CapyU · $1 is almost out!', '🚨 CapyU · $1 额度所剩无几！'],
    [/^⚠ CapyU · (.+) ใกล้หมดแล้ว!$/, '⚠ CapyU · $1 is running low!', '⚠ CapyU · $1 即将用完！'],
    [/^CapyU · (.+) เหลือ ≤ (\d+)%$/, 'CapyU · $1 has ≤ $2% left', 'CapyU · $1 剩余 ≤ $2%'],
    [/^(.+): เหลือ (\d+)% \(ใช้ไป (\d+)%\)(.*)$/, '$1: $2% left ($3% used)$4', '$1：剩余 $2%（已用 $3%）$4'],
    [/^🚨 CapyU · (.+) ครบกำหนดชำระวันนี้!$/, '🚨 CapyU · $1 payment is due today!', '🚨 CapyU · $1 今天到期付款！'],
    [/^🚨 CapyU · (.+) พรุ่งนี้ครบกำหนดชำระเงิน!$/, '🚨 CapyU · $1 payment is due tomorrow!', '🚨 CapyU · $1 明天到期付款！'],
    [/^⏳ CapyU · (.+) จะหมดก่อนรีเซ็ต!$/, '⏳ CapyU · $1 will run out before it resets!', '⏳ CapyU · $1 将在重置前用完！'],
    [/^💳 CapyU · (.+) ใกล้ถึงวันชำระเงิน$/, '💳 CapyU · $1 payment date is near', '💳 CapyU · $1 付款日临近'],
    [/^ครบกำหนดชำระวันนี้ \((.+?)\)(.*)$/, 'Payment due today ($1)$2', '今天到期付款（$1）$2'],
    [/^เหลือ 1 วัน \((.+?)\)(.*)$/, '1 day left ($1)$2', '还剩 1 天（$1）$2'],
    [/^อีก (\d+) วันครบกำหนดชำระ \((.+?)\)(.*)$/, '$1 days until payment due ($2)$3', '距付款到期还有 $1 天（$2）$3'],
    [/^โควตาเหลือ (.+)$/, 'quota left $1', '剩余额度 $1'],
    [/^ก่อนวันชำระ (.+) วัน$/, '$1 days before the due date', '付款日前 $1 天'],
    [/^แจ้งเตือนเมื่อ: (.+)$/, 'Alerts when: $1', '提醒条件：$1'],
  ];

  // last resort for composite strings
  const GLOSSARY = [   // only unit-like tokens: Thai has no word spaces, so anything wordier would garble longer words
    ['รายสัปดาห์', 'weekly', '每周'], ['สัปดาห์', 'weekly', '每周'], ['เดือนนี้', 'this month', '本月'],
    ['ชม.', 'h', '小时'], ['นาที', 'min', '分钟'],
  ];

  const T = new Map(); for (const [th, en, zh] of EXACT) T.set(th.trim(), { en, zh });
  const hasThai = s => /[\u0E00-\u0E7F]/.test(s);
  const idx = lang => (lang === 'zh' ? 'zh' : 'en');

  function glossary(s, l) {
    let out = s;
    out = out.replace(new RegExp('(\\d{1,2}) (' + MONTHS.map(m => m.replace(/\./g, '\\.')).join('|') + ')', 'g'), (_, d, m) => {
      const i = MONTHS.indexOf(m);
      return l === 'zh' ? `${i + 1}月${d}日` : `${d} ${EN_M[i]}`;
    });
    for (const g of GLOSSARY) if (out.includes(g[0])) out = out.split(g[0]).join(l === 'zh' ? g[2] : ' ' + g[1] + ' ').replace(/ {2,}/g, ' ');
    return out.trim();
  }

  function translate(str, lang) {
    if (!lang || lang === 'th' || typeof str !== 'string' || !hasThai(str)) return str;
    const l = idx(lang);
    const lead = str.match(/^\s*/)[0], trail = str.match(/\s*$/)[0];
    const s = str.trim();
    const hit = T.get(s);
    if (hit) return lead + hit[l] + trail;
    const sym = s.match(/^([✓⚠✔✖🚨💳⏳\s]+)(\S[\s\S]*)$/);          // "⚠ message" status prefixes
    if (sym && hasThai(sym[2])) {
      const symTrim = sym[1].trim();
      for (const [re, en, zh] of PATTERNS) {                   // only patterns that themselves start with the symbol (notification titles) see the whole string
        if (!symTrim || !re.source.startsWith('^' + symTrim)) continue;
        const m = re.exec(s); if (!m) continue;
        const tpl = l === 'zh' ? zh : en;
        return lead + tpl.replace(/\$(\d)/g, (_, n) => { const g = m[Number(n)] || ''; return hasThai(g) ? translate(g, lang) : g; }) + trail;
      }
      return lead + sym[1] + translate(sym[2], lang) + trail;
    }
    if (s.includes('\n')) return lead + s.split('\n').map(p => translate(p, lang)).join('\n') + trail;   // multi-line tooltips
    for (const [re, en, zh] of PATTERNS) {
      const m = re.exec(s);
      if (!m) continue;
      const tpl = l === 'zh' ? zh : en;
      return lead + tpl.replace(/\$(\d)/g, (_, n) => {
        const g = m[Number(n)] || '';
        if (!hasThai(g)) return g;
        const sep = g.match(/^(\s*·\s*)([\s\S]*)$/);          // " · detail" tails keep their separator
        return sep ? sep[1] + translate(sep[2], lang) : translate(g, lang);
      }) + trail;
    }
    const pct = s.match(/^(.*\S) (\d+%)$/);                   // "label 43%" (taskbar tooltips)
    if (pct && hasThai(pct[1])) return lead + translate(pct[1], lang) + ' ' + pct[2] + trail;
    if (s.includes(' · ')) return lead + s.split(' · ').map(p => translate(p, lang)).join(' · ') + trail;
    const kv = s.match(/^([^:]+): (.+)$/);                      // "label: detail" (rows keyed "label:" in EXACT)
    if (kv && (hasThai(kv[1]) || hasThai(kv[2]))) {
      const k = T.get(kv[1] + ':');
      return lead + (k ? k[l].trim() : translate(kv[1], lang) + ':') + ' ' + translate(kv[2], lang) + trail;
    }
    return lead + glossary(s, l) + trail;
  }

  const api = { translate, hasThai, MONTHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.I18N = api;
})(typeof window !== 'undefined' ? window : globalThis);
