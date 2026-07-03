## BeeSafe

The purpose of BeeSafe is to reduce missed appointments and administrative burden in rehabilitation facilities by replacing fragmented coordination methods with a centralized, digital scheduling and tracking system. BeeSafe improves patient care by ensuring that transportation, caregiver coordination, and accessibility needs are planned and communicated in advance.

### Repo structure

- **backend/** – Express API (TypeScript)
- **frontend/** – Next.js app (React, Tailwind)
- **database/** – PostgreSQL schema

## Environment Configuration Overview

BeeSafe runs as a two-service web app with a PostgreSQL database:

- **Frontend** runs on `http://localhost:3000` (Next.js)
- **Backend** runs on `http://localhost:4000` (Express API)
- **Database** runs in PostgreSQL (default local DB name: `beesafe`)

Configuration is managed through environment variables in `backend/.env`.
The backend reads JWT, SMTP, SMS gateway, and PostgreSQL connection values from that file.

## Environment Variables

Before running the backend, create a `.env` file inside the `backend` folder.

You can copy the example below and replace the placeholder values with your own:

```env
PORT=4000
JWT_ACCESS_SECRET=your_jwt_secret_here
NODE_ENV=development

# SMTP (required for caregiver invite emails)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_FROM=BeeSafe <your_email@gmail.com>
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_gmail_app_password

# SMS text reminders (required for text notifications)
SMS_FALLBACK_DOMAIN=tmomail.net

FRONTEND_BASE_URL=http://localhost:3000

PGHOST=localhost
PGPORT=5432
PGUSER=postgres
PGPASSWORD=your_postgres_password
PGDATABASE=beesafe
```

## Required Packages, Libraries, and Tools

### System tools

- Node.js (LTS recommended)
- npm
- PostgreSQL
- Git

### Backend runtime libraries (`backend/package.json`)

- `express`
- `pg`
- `dotenv`
- `cors`
- `cookie-parser`
- `jsonwebtoken`
- `bcrypt`
- `nodemailer`

### Backend dev/test libraries

- `typescript`
- `ts-node`
- `ts-node-dev`
- `jest`
- `ts-jest`
- `supertest`

### Frontend runtime libraries (`frontend/package.json`)

- `next`
- `react`
- `react-dom`
- `recharts`
- `lucide-react`
- `@huggingface/transformers`
- `devextreme`
- `devextreme-react`
- `libphonenumber-js`

### Frontend dev/test libraries

- `typescript`
- `eslint`
- `eslint-config-next`
- `jest`
- `ts-jest`
- `jest-environment-jsdom`
- `@testing-library/react`
- `@testing-library/jest-dom`

## Project Credentials (Demo/Test)

These credentials are for local development/testing only.

- Seeded admin account (`npm run seed:admin`):
  - **Email:** `beesafeadmin@gmail.com`
  - **Password:** `Test123*`

- Seeded caregiver/nurse test accounts (`npm run seed:testdata`):
  - **Emails:** `care1@example.com` to `care5@example.com`
  - **Password:** `Test123*`

Notes:
- The repository does **not** include production credentials.
- Update these test credentials before any real deployment.

### SMTP app password setup (Gmail)

If you use Gmail for `SMTP_USER`, set `SMTP_PASS` to a Google App Password (not your normal Gmail password).

1. Turn on 2-Step Verification for the Gmail account.
2. Generate an App Password for Mail.
3. Copy that generated value into `SMTP_PASS`.

Reference docs:
- [Google Account Help: Sign in with app passwords](https://support.google.com/accounts/answer/185833)

### Text Notifications (SMS)

BeeSafe sends SMS reminders through your SMTP provider using an email-to-text gateway.

Required config:
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` (already listed above)
- `SMTP_USER`, `SMTP_PASS` (if your SMTP server requires auth)
- `SMS_FALLBACK_DOMAIN` (carrier email-to-SMS domain)

How it works:
1. Caregiver phone numbers are stored in E.164 format (US numbers supported by this gateway flow).
2. BeeSafe converts a number like `+1XXXXXXXXXX` to `XXXXXXXXXX@<SMS_FALLBACK_DOMAIN>`.
3. BeeSafe sends the reminder text through SMTP to that gateway address.

Common `SMS_FALLBACK_DOMAIN` examples:
- T-Mobile: `tmomail.net`
- AT&T: `txt.att.net`
- Verizon: `vtext.com`

### Getting started

1. Clone the repository
2. Create `backend/.env` using the example above

- **Backend setup:**  
  Go to the `backend` folder and create a `.env` file with the required environment variables for the server, SMTP email service, frontend URL, and PostgreSQL database connection.

- **Backend run:**  
  `cd backend && npm install && npm run dev`

- **Frontend run:**  
  `cd frontend && npm install && npm run dev`

- **Database setup:**  
  Create a PostgreSQL database named `beesafe`, then run `database/schema.sql` and optionally `database/example.sql`.
