# Prompt: แก้บั๊ก — คำแปล entity ใน Data Center ถูกบันทึกแล้วแต่ไม่แสดงในแอป

## บริบท / โปรเจกต์
เว็บแอป vanilla JS (ไม่ใช้ framework) ใช้ Firebase Realtime Database สองโปรเจกต์:
- **Users DB** (`firebase-init.js` -> `db`)
- **Data Center DB** (`firebase-init.js` -> `dataCenterDb`) — เก็บ `beachLocations`, `beachSchedule`, `events`, `groups`, `roles`, และข้อมูลระบบแปลภาษาทั้งหมด (`translationMeta`, `translations`, `translationHistory`, `translationMemory`)

ระบบ i18n อยู่ในโฟลเดอร์ `i18n/`:
- `i18n/staticLoader.js` โหลดข้อความ UI คงที่จาก `i18n/static/{en,th,jp,cn}.json`
- `i18n/dynamicLoader.js` โหลด **คำแปลของข้อมูล entity** (ชื่อกลุ่ม, ชื่อ role, ฯลฯ) จาก Data Center node `translations/{lang}` แล้ว unwrap เป็น `{ category: { entityId: { field: "text" } } }`
- `i18n/cache.js` เก็บ cache ทั้งสองแบบ (`staticCache`, `dynamicCache`)
- `i18n/fallback.js` -> `getWithFallback(key, lang)` ไล่หาตามลำดับ static(lang) -> dynamic(lang) -> static(en) -> dynamic(en) โดย `key` เป็น dot-path เช่น `"groups.-Oxxxxx.name"`
- `i18n/languageService.js` -> singleton `languageService` มีเมธอด `t(key)` เรียก `getWithFallback` และ `getCurrentLanguage()`

หน้าแอดมิน `js/translation-center.js` + `services/translation-service.js` ใช้บันทึกคำแปลลง `translations/{lang}/{category}__{entityId}__{field}` เป็น record รูปแบบ `{ value, status: "approved", updatedAt, updatedBy }` — **ส่วนนี้ทำงานถูกต้องแล้ว ยืนยันจาก database export จริงว่าบันทึกสำเร็จ**

## บั๊กที่พบ
`services/data-center-service.js` (ฟังก์ชัน `listenGroups`, `listenRoles`, `listenRole`, `listenEvents`, `listenBeachLocations`) ดึงข้อมูลจาก node ต้นทาง (`groups`, `roles`, `events`, `beachLocations`) โดยตรง แล้วส่งค่า field ภาษาต้นฉบับ (อังกฤษ) ให้หน้าต่าง ๆ แสดงผลตรง ๆ — **ไม่เคยไป merge กับคำแปลใน `translations/{lang}`เลย**

หน้าที่ใช้ข้อมูลนี้ (`pages/home.js`, `pages/events.js`, `pages/daily-cleanups.js`) render ค่าอย่าง `g.name`, `role.name`, `role.description`, `event.title` ตรง ๆ จาก object ที่ได้ ไม่มีจุดไหนเรียก `languageService.t()` หรือ `translationCache.getDynamic()` กับ dynamic key ของ entity เหล่านี้เลย

ผลคือ: ต่อให้ admin แปล field ไหนแล้ว บันทึกลง DB สำเร็จ (เห็นใน `translations/th`, `translations/zh`) หน้าแอปก็ยังโชว์ข้อความภาษาต้นฉบับเหมือนเดิม เพราะไม่มีโค้ดจุดไหนไปดึงคำแปลมาใช้แทนเลย

## สิ่งที่ต้องแก้
1. ใน `services/data-center-service.js` ให้ `listenGroups`, `listenRoles`, `listenRole`, `listenEvents`, `listenBeachLocations` (และ `listenWeeklyCleanupSchedule`/`listenBeachSchedule` ถ้าเกี่ยวข้อง) รับคำแปลปัจจุบันมา merge เข้ากับข้อมูลต้นฉบับก่อนส่งให้ callback โดย:
   - อ่าน `translations/{lang}` จาก Data Center DB (ใช้ pattern เดียวกับ `i18n/dynamicLoader.js` — flatKey คือ `{category}__{entityId}__{field}`, เอาเฉพาะ record ที่ `status === "approved"` และ `value` เป็น string)
   - `category` ที่ต้องรองรับ: `groups`, `roles`, `events`, `beachLocations`
   - field ที่ควร merge ต่อ category ให้ดูจาก schema จริงในคอมเมนต์บนของไฟล์ (เช่น groups: `name`; roles: `name`, `description`; events: `title`, `description`; beachLocations: `name`)
   - ถ้าไม่มีคำแปล (หรือ record ยังไม่ approved) ให้ fallback เป็นค่าต้นฉบับเหมือนเดิม (ห้ามทำให้ field หายหรือ error)
   - ภาษาปัจจุบันควรอ่านจาก `languageService.getCurrentLanguage()` (import จาก `i18n/languageService.js`) และควร subscribe คำแปลของภาษานั้นแบบ live (`onValue`) เหมือนที่ทำกับ `groups`/`roles`/`events`/`beachLocations` อยู่แล้ว เพื่อให้ callback ยิงใหม่เมื่อ admin แก้คำแปลแบบ real-time เช่นกัน
2. ทำให้หน้าเหล่านี้ **re-render เมื่อเปลี่ยนภาษา**: ตอนนี้ `languageService.addListener(callback)` มีอยู่แล้วแต่ `pages/home.js`, `pages/events.js`, `pages/daily-cleanups.js` ไม่ได้ใช้เพื่อ re-subscribe ข้อมูล entity ใหม่เมื่อผู้ใช้เปลี่ยนภาษา (ตอนนี้แค่ re-render static `t()` strings) — ต้องเพิ่ม listener ที่ทำให้ groups/roles/events/beachLocations reload ด้วยภาษาที่เปลี่ยนไป
3. **อย่าแก้ schema หรือ field name ของ `translations/{lang}` หรือ `translationMeta/registry`** — ของเดิมถูกต้องแล้ว ห้ามเปลี่ยน flatKey format (`{category}__{entityId}__{field}`) หรือ path เด็ดขาด เพราะจะทำให้ข้อมูลที่แปลไว้แล้ว 14+1 รายการใน DB ตอนนี้ใช้ไม่ได้
4. อย่าไปแตะ `js/translation-center.js` และ `services/translation-service.js` (หน้าแอดมินทำงานถูกต้องอยู่แล้ว) นอกจากจำเป็นจริง ๆ
5. เขียน merge logic เป็นฟังก์ชัน reusable ตัวเดียว (เช่น `mergeTranslations(rawData, category, dynamicTranslationsForCategory)`) แล้วเรียกใช้ซ้ำในทุกฟังก์ชัน `listen*` แทนที่จะก็อปโค้ดซ้ำ

## ไฟล์ที่เกี่ยวข้อง (แนบให้ AI ที่จะแก้)
- `services/data-center-service.js` (จุดแก้หลัก)
- `i18n/dynamicLoader.js` (ตัวอย่าง unwrap logic ที่มีอยู่แล้ว ใช้เป็น reference)
- `i18n/languageService.js` (`getCurrentLanguage()`, `addListener()`)
- `pages/home.js`, `pages/events.js`, `pages/daily-cleanups.js` (จุดที่ต้อง re-subscribe เมื่อเปลี่ยนภาษา)
- `services/translation-service.js` (ดูเป็น reference schema เท่านั้น ห้ามแก้ path)

## วิธีตรวจว่าที่แก้ถูกต้อง
เปลี่ยนภาษาเป็น "ไทย" ในแอป แล้วเปิดหน้า Group list — ชื่อกลุ่มที่มีคำแปล `th` ใน `translations/th` (เช่น `beachLocations__-OxYbY0lgTUZi87f-SjS__name`) ต้องเปลี่ยนจาก "Anantara North" เป็น "โรงแรมอนันตรา" (ตามที่ admin บันทึกไว้จริงใน export) โดยไม่ต้อง reload หน้าเว็บ
