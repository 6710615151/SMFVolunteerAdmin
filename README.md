# SMF Volunteer App — ระบบจัดการอาสาสมัคร มูลนิธิไม้ขาวยั่งยืน

**Production:** https://smfvolunteers-th.web.app/

โปรเจกต์ประกอบด้วย 2 ส่วน:

- **AdminSMFVolunteers** — แดชบอร์ดสำหรับผู้ดูแลระบบ (จัดการกิจกรรม, กลุ่ม, บทบาท, การแปลภาษา, อาสาสมัคร, beach cleanup)
- **SMFVolunteers** — แอปพลิเคชันสำหรับอาสาสมัคร (เข้าสู่ระบบ, โปรไฟล์, ภารกิจ, กิจกรรม)

![SMF Volunteers Homepage](smfVolunteers-homepage.png) ![SMF Volunteers Profile](smfVolunteers-Profilepage.png)

![Admin Dashboard](adminhome.png) ![Admin Translate](admintranslate.png)

## เทคโนโลยีที่ใช้

- **Firebase** — Authentication, Realtime Database, Hosting
- **Cloudinary** — อัปโหลดรูปภาพ
- **EmailJS** — ส่ง OTP ทางอีเมล
- **Groq AI / Gemini AI** — แปลภาษาอัตโนมัติ

## โครงสร้างโปรเจกต์

```
SMFVolunteer/
├── AdminSMFVolunteers/       # แดชบอร์ดผู้ดูแลระบบ
│   ├── public/               # ไฟล์ frontend (HTML, CSS, JS)
│   │   ├── env.js            # ตัวแปรสภาพแวดล้อม (เฉพาะที่)
│   │   ├── function/         # ฟังก์ชันหลักของแอป
│   │   └── css/              # สไตล์ชีต
│   ├── scripts/              # สคริปต์ deploy และ bump version
│   ├── env.example.js        # ตัวอย่างไฟล์ตัวแปรสภาพแวดล้อม
│   ├── firebase.json         # คอนฟิก Firebase
│   ├── database.rules.json   # กฎความปลอดภัยฐานข้อมูล
│   └── server.js             # เซิร์ฟเวอร์สำหรับ development
│
├── SMFVolunteers/            # แอปสำหรับอาสาสมัคร
│   ├── public/               # ไฟล์ frontend (HTML, CSS, JS)
│   │   ├── firebase/         # คอนฟิก Firebase
│   │   ├── components/       # คอมโพเนนต์ UI
│   │   ├── services/         # บริการ (OTP, Storage, ฯลฯ)
│   │   ├── pages/            # หน้าแอปพลิเคชัน
│   │   ├── i18n/             # ไฟล์ภาษา (TH, EN, JP, KO, CN, RU)
│   │   └── assets/           # รูปภาพและทรัพยากรอื่น ๆ
│   ├── scripts/              # สคริปต์ deploy และ bump version
│   ├── firebase.json         # คอนฟิก Firebase
│   ├── database.rules.json   # กฎความปลอดภัยฐานข้อมูล
│   └── server.js             # เซิร์ฟเวอร์สำหรับ development
│
└── README.md                 # ไฟล์นี้
```

## การตั้งค่าโครงการในเครื่อง

### ขั้นตอน

1. **ติดตั้ง Firebase CLI**
   ```bash
   npm install -g firebase-tools
   ```

2. **ตั้งค่าตัวแปรสภาพแวดล้อม**
   ```bash
   # สำหรับ AdminSMFVolunteers
   cp AdminSMFVolunteers/env.example.js AdminSMFVolunteers/public/env.js
   # จากนั้นแก้ไข env.js ใส่ค่าจริงของคุณ (Firebase, Cloudinary, EmailJS, ฯลฯ)

   # สำหรับ SMFVolunteers
   # แก้ไขไฟล์ SMFVolunteers/public/firebase/firebase-config.js
   # ใส่ Firebase, Cloudinary, EmailJS config ของคุณ
   ```

3. **รันเซิร์ฟเวอร์สำหรับพัฒนา**
   ```bash
   # แดชบอร์ดผู้ดูแลระบบ
   cd AdminSMFVolunteers
   node server.js

   # แอปอาสาสมัคร
   cd SMFVolunteers
   node server.js
   ```

## การ Deploy

### เตรียมตัวแปรสภาพแวดล้อมสำหรับ GitHub Actions

เพิ่ม Secret ต่อไปนี้ใน GitHub Repository → Settings → Secrets and variables → Actions:

| Secret | รายละเอียด |
|--------|-----------|
| `FIREBASE_API_KEY` | Firebase Web API Key (Admin project) |
| `FIREBASE_AUTH_DOMAIN` | Firebase Auth Domain (Admin) |
| `FIREBASE_PROJECT_ID` | Firebase Project ID (Admin) |
| `FIREBASE_STORAGE_BUCKET` | Firebase Storage Bucket (Admin) |
| `FIREBASE_MESSAGING_SENDER_ID` | Firebase Sender ID (Admin) |
| `FIREBASE_APP_ID` | Firebase App ID (Admin) |
| `FIREBASE_MEASUREMENT_ID` | Firebase Measurement ID (Admin) |
| `FIREBASE_DATABASE_URL` | Firebase Database URL (Admin) |
| `CLIENT_FIREBASE_API_KEY` | Firebase Web API Key (Volunteer project) |
| `CLIENT_FIREBASE_AUTH_DOMAIN` | Firebase Auth Domain (Volunteer) |
| `CLIENT_FIREBASE_DATABASE_URL` | Firebase Database URL (Volunteer) |
| `CLIENT_FIREBASE_PROJECT_ID` | Firebase Project ID (Volunteer) |
| `CLIENT_FIREBASE_STORAGE_BUCKET` | Firebase Storage Bucket (Volunteer) |
| `CLIENT_FIREBASE_MESSAGING_SENDER_ID` | Firebase Sender ID (Volunteer) |
| `CLIENT_FIREBASE_APP_ID` | Firebase App ID (Volunteer) |
| `CLIENT_FIREBASE_MEASUREMENT_ID` | Firebase Measurement ID (Volunteer) |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary Cloud Name |
| `CLOUDINARY_UPLOAD_PRESET` | Cloudinary Upload Preset |
| `EMAILJS_SERVICE_ID` | EmailJS Service ID |
| `EMAILJS_TEMPLATE_ID` | EmailJS Template ID |
| `EMAILJS_PUBLIC_KEY` | EmailJS Public Key |
| `NOTIFICATION_EMAIL` | อีเมลรับการแจ้งเตือน |
| `GEMINI_API_KEYS` | Gemini API Keys (JSON array) |
| `GROQ_API_KEYS` | Groq API Keys (JSON array) |

### Deploy ด้วย Firebase CLI

```bash
cd AdminSMFVolunteers
firebase deploy

cd SMFVolunteers
firebase deploy
```

## การอัปเดตเวอร์ชัน

ใช้สคริปต์ PowerShell:

```bash
# สำหรับ AdminSMFVolunteers
powershell -ExecutionPolicy Bypass -File AdminSMFVolunteers/scripts/bump-version.ps1

# สำหรับ SMFVolunteers
powershell -ExecutionPolicy Bypass -File SMFVolunteers/scripts/bump-sw-version.ps1
```

## หมายเหตุด้านความปลอดภัย

- ไฟล์ `public/env.js` อยู่ใน `.gitignore` แล้ว — ห้าม commit ไฟล์นี้
- ค่าตัวอย่างใน `env.example.js` และ `firebase-config.js` ถูกแทนที่ด้วย `YOUR_...` แล้ว
- ก่อนใช้งานจริง ต้องตั้งค่า GitHub Secrets ทั้งหมดก่อน deploy
