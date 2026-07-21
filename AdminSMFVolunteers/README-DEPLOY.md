# SMF Volunteer Admin — Deploy Guide

## 1. ตั้งค่า org domain ที่ได้รับสิทธิ์ admin (สำคัญมาก)

ระบบอนุญาต **เฉพาะผู้ใช้ที่มีอีเมลอยู่ใน org domain ที่กำหนด** เท่านั้น
ที่จะล็อกอินเข้า admin ได้ และเมื่อล็อกอินสำเร็จ ระบบจะเขียน
`users/{uid}/isAdmin = true` ให้ user นั้นในโปรเจกต์อาสาสมัคร (client DB)
เพื่อให้สอดคล้องกับแอป SMFVolunteers

รายการ domain เก็บใน **Realtime Database (admin / data-center project)**
ที่ path:

```
adminConfig/allowedEmailDomains = ["sustainablemaikhaofoundation.com"]
```

ตั้งค่าได้โดย:
- เข้า Firebase Console → Realtime Database → เพิ่ม node `adminConfig`
  พร้อม `allowedEmailDomains` (array ของ domain)
- หรือแก้ค่าเริ่มต้นใน `public/function/appConfig.js`
  (`DEFAULT_ALLOWED_EMAIL_DOMAINS`)

ฟังก์ชัน `isAllowedEmail(email)` จะดึง domain จาก Database มาตรวจสอบ
รองรับหลาย domain (เพิ่ม string ใน array)

นอกจากนี้ `database.rules.json` ยังล็อกสิทธิ์เขียนทุก path ไว้ที่
`root.child('users').child(auth.uid).child('isAdmin').val() === true`
ดังนั้น user ที่ล็อกอินผ่านหน้า admin จะมีสิทธิ์แก้ไขข้อมูลได้ทันที
(Super admin ที่จัดการ `allowedEmailDomains` เอง ให้เพิ่ม uid ลงใน
`adminConfig/superAdmins/{uid}: true`)

## 2. เปิดใช้ Firebase Authentication

ใน Firebase Console → Authentication → Sign-in method → เปิดใช้ **Email/Password**
(ค่า config อื่น ๆ (apiKey, databaseURL ฯลฯ) มีอยู่ในโปรเจกต์แล้ว ไม่ต้องแก้)

## 3. ตั้งค่า Cloudinary (สำหรับอัปโหลดรูปภาพ event, tutorial, quiz)

โปรเจกต์นี้อัปโหลดรูปภาพไปที่ Cloudinary ผ่าน **unsigned upload preset**
(อัปโหลดตรงจาก browser โดยไม่ต้องมี backend server)

ขั้นตอนตั้งค่า:
1. สมัคร/ล็อกอิน https://cloudinary.com แล้วดู **Cloud name** จากหน้า Dashboard
2. ไปที่ Settings → Upload → Upload presets → **Add upload preset**
   - Signing Mode: ตั้งเป็น **Unsigned**
   - (ไม่บังคับ) ตั้ง Folder เป็น `event-images` เพื่อจัดระเบียบไฟล์
   - บันทึกแล้วคัดลอกชื่อ preset
3. เปิดไฟล์ `function/appConfig.js` แล้วแก้ 2 บรรทัดนี้:
   ```js
   export const CLOUDINARY_CLOUD_NAME = "your-cloud-name";
   export const CLOUDINARY_UPLOAD_PRESET = "your-unsigned-preset-name";
   ```

**ข้อควรรู้:** unsigned upload preset ใช้อัปโหลดได้อย่างเดียว แต่ **ลบไฟล์จริง
บน Cloudinary จากฝั่ง client ไม่ได้** (การลบต้องเซ็น signature ด้วย API secret
ซึ่งห้ามฝังในโค้ดฝั่ง client เพราะจะรั่วไหล) เวลาโค้ดลบรูป/แก้ไขรูปในแอปนี้
จะเป็นแค่การเอา reference ออกจากฐานข้อมูล Firebase เท่านั้น ตัวไฟล์จริงจะยังค้าง
อยู่ใน Cloudinary media library — ถ้าต้องการลบไฟล์จริงอัตโนมัติ ต้องเพิ่ม backend
เล็ก ๆ (เช่น Firebase Cloud Function) ที่ถือ API secret ไว้เซ็น signature แล้วเรียก
Admin API `/image/destroy` แทน

## 4. ติดตั้ง Firebase CLI และ deploy

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only hosting,database
```

`.firebaserc` ตั้งค่า project เป็น `admin-smf-volunteers` ไว้แล้ว — ถ้าใช้ project อื่นให้แก้ไฟล์นี้
หรือรัน `firebase use --add` เพื่อเลือกโปรเจกต์ใหม่

## 5. โครงสร้างข้อมูลใน Realtime Database

```
roles/{roleId}
  name, description, createdAt, updatedAt
  tutorials/{id}: { name, description, imageUrl, imagePath, createdAt }
  quizzes/{id}:   { question, answer ("yes"|"no"), imageUrl, imagePath, createdAt }
  todos/{id}:     { text, createdAt }
  # role จะขึ้นสถานะ "Ready" อัตโนมัติเมื่อมีอย่างน้อย 1 รายการในทั้ง 3 ส่วน

beachLocations/{id}: { name, createdAt }
beachSchedule/{day}/{session}: [locationId, ...]   # day: mon..sun, session: am|pm

events/{id}: { title, eventDate, eventTime, location, description, imageUrl, imagePath, ... }
groups/{id}: (unchanged from the previous version)
```

## What changed in this update

- **Daily beach clean-ups**: new page with a 7-day × (morning/afternoon) drag-and-drop
  weekly schedule. Locations live in a reusable bank (search, add) and can be dragged
  into any slot any number of times, reordered, or removed.
- **Firebase Authentication**: real sign-in/sign-up wired up, restricted to your company
  email domain both in the UI and via Realtime Database security rules. Logout now
  actually signs the user out.
- **Manage Role**: roles are now shown as long rows instead of a card grid. A role's
  "Ready" status is now computed automatically (at least 1 tutorial + 1 quiz question +
  1 to-do item) instead of a manual checkbox. Clicking **Content** opens a 3-session
  editor (Tutorial → Quiz → To-do list), each with unlimited numbered items. Tutorials
  and quiz items are added through a short step-by-step form with a drag-and-drop image
  uploader (stored in Cloudinary).
- **Manage Event**: the create/edit form is now a 3-step wizard (Details → Description →
  Picture) with a drag-and-drop image dropzone, and the event list is shown as long rows
  instead of a card grid.
- **Manage Group**: list switched to the same long-row style.
- Fixed several pre-existing bugs: the "Daily beach clean-ups" nav link previously pointed
  to a dead logout route; "Logout" and "User" pointed to pages from an unrelated project;
  the home page was an empty leftover template; the page content area was forcing
  `height:100%` + centering that broke scrolling on long lists; an unused/unrelated
  leftover file (`addRole.html`, a "seller stock" template) was removed.
