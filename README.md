# UPTMCares Backend (Express + MongoDB, MVC)

REST API for **UPTMCares: A Web and Mobile Based Centralized Complaint Management System**.
One API serves both the React web app (admin, responsible department) and the React Native mobile app (student, lecturer/staff).

## 1. Setup

You need **Node.js 20 or newer** and **MongoDB** (local install, or a free MongoDB Atlas cluster).

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
```

In `.env`, set `MONGO_URI` and change `JWT_SECRET` to a long random string:

```bash
node -p "crypto.randomBytes(48).toString('hex')"
```

Then:

```bash
npm run seed    # sample data (deletes existing UPTMCares data)
npm run dev     # starts on http://localhost:5000/api with auto-reload
```

### Sample accounts (after `npm run seed`)

| Role | Email | Password |
|---|---|---|
| Administrator | admin@uptm.edu.my | Admin@123 |
| Department | facilities@uptm.edu.my (also itcentre@, academic@, studentaffairs@, finance@) | Dept@1234 |
| Student | nuraisyah@student.uptm.edu.my | Student@123 |
| Lecturer/Staff | farah@uptm.edu.my | Staff@123 |
| Inactive staff (for testing) | kamarul@uptm.edu.my | Staff@123 |

The seed creates 5 departments, 6 categories (1 inactive), 14 users and 40 complaints from June to October 2026, matching the web wireframes.

## 2. Testing in Postman

1. Import `postman/UPTMCares.postman_collection.json`.
2. Open **01 Auth** and send the four **Login as ...** requests. Each one saves its token into the collection variables automatically.
3. Send the other requests in order, or click **Run collection** to run all 68 requests (100 checks).

IDs such as `complaintId`, `categoryId` and `departmentId` are saved automatically by earlier requests (see each request's **Tests** tab).
For **Submit complaint (with photo)**, if Postman cannot find `sample-evidence.png`, choose any JPG/PNG/PDF in the `evidence` row of the Body tab.

Command line (optional): `npx newman run postman/UPTMCares.postman_collection.json --working-dir postman`

## 3. Evidence file storage (local or Cloudinary)

Complainants can attach up to 3 photos or PDFs to a complaint. Where the files go depends on `.env`:

| `.env` | Files saved in | Use it for |
|---|---|---|
| Cloudinary keys empty (default) | `uploads/evidence/` on the server, served at `/uploads/evidence/...` | Development and Postman testing |
| Cloudinary keys filled in | Your Cloudinary account, folder `uptmcares/evidence` | Deployment (Render, Railway and similar hosts wipe local files on every redeploy) |

`GET /api/health` shows which one is active in `data.evidenceStorage`.

**Switching to Cloudinary**

1. Create a free account at [cloudinary.com](https://cloudinary.com).
2. On the dashboard, copy the **API environment variable** (it starts with `cloudinary://`) into `CLOUDINARY_URL` in `.env`.
   Or fill in `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` instead.
3. Restart the server. `GET /api/health` should now say `"evidenceStorage": "cloudinary"`.
4. Submit a complaint with a photo. Its `evidence[0].url` is now a full `https://res.cloudinary.com/...` link.

How it works:

- Uploads are held in memory first and are saved only after validation passes, so rejected requests never leave files behind.
- If saving the complaint fails, the files that were just saved are deleted again.
- Photos are stored as Cloudinary "image" files. PDFs are stored as "raw" files, so free accounts can still download them.
- Each evidence item records `storage` (`local` or `cloudinary`). In the apps, always display files from `evidence[].url`:
  if it starts with `/uploads`, put the API's address in front of it (for example `http://localhost:5000`); otherwise use it as it is.

## 4. MVC structure

This project uses **ES modules** (`import` / `export`, `"type": "module"` in package.json). Relative imports must end in `.js`, e.g. `import User from '../models/User.js'`. `src/config/env.js` loads `.env` and must stay the first import in `server.js` and `seed.js`.

If your Atlas link is `mongodb+srv://` and you get `querySrv ECONNREFUSED`, the code already asks Google/Cloudflare DNS (`DNS_SERVERS` in `.env`).


```
server.js                 starts the server and connects to MongoDB
src/
  app.js                  Express app: security, CORS, JSON, routes, errors
  config/                 database connection, roles, statuses, status flow
  models/        (M)      Mongoose schemas: User, Department, Category, Complaint, Notification, Counter
  controllers/   (C)      business logic for each module
  routes/                 URL -> middleware -> controller
  middleware/             auth (JWT + roles), file upload, validation, error handler
  validators/             request validation rules (express-validator)
  utils/                  responses, tokens, email, notifications, complaint numbers
  seed/                   sample data
uploads/evidence/         uploaded photos and PDFs when Cloudinary is not configured
postman/                  Postman collection
```

**View (V):** in a MERN project the views are the React web app and the React Native mobile app. The backend returns JSON, and each app renders it.

Request flow: `route -> protect (JWT) -> authorize (role) -> validate -> controller -> model -> JSON response`.

## 5. Roles

| Role | Signs up | Can do |
|---|---|---|
| `student`, `staff` | Themselves (`POST /auth/register`) | Submit complaints, track their own, give feedback |
| `admin` | Created by an admin or the seed | Everything: categorize, assign, reject, manage users, categories, departments, reports |
| `department` | Created by an admin | See complaints assigned to their department, update status, respond |

## 6. Complaint status flow

```
Submitted --assign--> Assigned --> In Progress --> Resolved --feedback--> Closed
    |                    |                                  (or admin closes)
    +------reject--------+--> Rejected
```

- Assign: admin, `PATCH /complaints/:id/assign` (also reassigns).
- Status: admin or department, `PATCH /complaints/:id/status`. Steps can't be skipped. A remark is required for **Resolved**.
- Feedback: the complainant rates 1 to 5 on a **Resolved** complaint, which closes it.
- Reject: admin, only while **Submitted** or **Assigned**, with a reason and a note.

## 7. Response format

```json
{ "success": true, "message": "OK", "data": { }, "meta": { "page": 1, "limit": 10, "total": 40, "totalPages": 4 } }
{ "success": false, "message": "Please correct the highlighted fields", "errors": [{ "field": "title", "message": "Title is required" }] }
```

| Code | Meaning |
|---|---|
| 200 / 201 | OK / created |
| 400 | Not allowed in the current state (e.g. skipping a status) |
| 401 | Not signed in, wrong password, or token expired |
| 403 | Signed in, but the role is not allowed |
| 404 | Not found, or not visible to this user |
| 409 | Duplicate (e.g. email already used) |
| 422 | Validation failed (see `errors`) |

Send the token as `Authorization: Bearer <token>` for every endpoint except register, login, forgot and reset password.

## 8. API reference

Base URL: `http://localhost:5000/api`

### Auth
| Method | Endpoint | Who | Body / notes |
|---|---|---|---|
| POST | `/auth/register` | Public | `name, email, password, role (student/staff), idNumber, phone?` |
| POST | `/auth/login` | Public | `email, password` -> `token, user, mustChangePassword` |
| GET | `/auth/me` | Signed in | Current user |
| PUT | `/auth/me` | Signed in | `name?, phone?, notificationPrefs.email?` |
| PUT | `/auth/change-password` | Signed in | `currentPassword, newPassword` |
| POST | `/auth/forgot-password` | Public | `email`. In development, returns `resetToken` |
| POST | `/auth/reset-password/:token` | Public | `password` |

Passwords need 8+ characters with an uppercase letter, a lowercase letter, a number and a symbol.

### Users (admin)
| Method | Endpoint | Body / notes |
|---|---|---|
| GET | `/users` | `?role=&search=&isActive=&page=&limit=` |
| POST | `/users` | `name, email, role, department (if role=department), password?`. Without a password, a temporary one is emailed |
| GET | `/users/:id` | |
| PUT | `/users/:id` | `name?, email?, role?, department?, idNumber?, phone?` |
| PATCH | `/users/:id/status` | `isActive` |

### Departments
| Method | Endpoint | Who | Body / notes |
|---|---|---|---|
| GET | `/departments` | Signed in | Active only. Admin: `?includeInactive=true`, includes `openComplaints` |
| GET | `/departments/:id` | Signed in | |
| POST | `/departments` | Admin | `name, email?, personInCharge?, phone?` |
| PUT | `/departments/:id` | Admin | Same fields |
| PATCH | `/departments/:id/status` | Admin | `isActive`. Blocked while it has open complaints |

### Categories
| Method | Endpoint | Who | Body / notes |
|---|---|---|---|
| GET | `/categories` | Signed in | Active only. Admin: `?includeInactive=true`, includes `complaintCount` |
| GET | `/categories/:id` | Signed in | |
| POST | `/categories` | Admin | `name, description?, defaultDepartment?` |
| PUT | `/categories/:id` | Admin | Same fields |
| PATCH | `/categories/:id/status` | Admin | `isActive` |

### Complaints
| Method | Endpoint | Who | Body / notes |
|---|---|---|---|
| POST | `/complaints` | Student, staff | `multipart/form-data` or JSON: `title, description, category, location?, evidence[]` (up to 3 JPG/PNG/WEBP/PDF, 5 MB each; saved locally or on Cloudinary, see section 3) |
| GET | `/complaints` | All | Admin: all. Department: assigned to them. Student/staff: their own. `?status=&category=&department=(id or unassigned)&search=&from=&to=&sort=oldest&page=&limit=` |
| GET | `/complaints/:id` | All (if visible) | Full detail: timeline, responses, evidence, rejection, feedback |
| PATCH | `/complaints/:id/categorize` | Admin | `category` -> also returns `suggestedDepartment` |
| PATCH | `/complaints/:id/assign` | Admin | `department, remark?` |
| PATCH | `/complaints/:id/status` | Admin, department | `status (In Progress / Resolved / Closed), remark` (remark required for Resolved; Closed is admin only) |
| POST | `/complaints/:id/responses` | Admin, department | `message` |
| PATCH | `/complaints/:id/reject` | Admin | `reason, note`. Reasons: Duplicate complaint, Not enough information, Outside the university's scope, Other |
| POST | `/complaints/:id/feedback` | Owner | `rating (1-5), comment?`. Closes the complaint |

### Notifications
| Method | Endpoint | Notes |
|---|---|---|
| GET | `/notifications` | `?unread=true&page=&limit=`. `meta.unreadCount` for the bell badge |
| PATCH | `/notifications/:id/read` | |
| PATCH | `/notifications/read-all` | |

Notifications are created automatically: new complaint (admins), assigned (department and complainant), status change and response (complainant), rejected (complainant), feedback (admins and department).

### Dashboard
| Method | Endpoint | Who | Returns |
|---|---|---|---|
| GET | `/dashboard/admin` | Admin | Total, pending assignment, counts by status and category, recent 5 |
| GET | `/dashboard/department` | Department | Not started, in progress, overdue, resolved this month, needs-action list |
| GET | `/dashboard/me` | Student, staff | Counts by status, active, awaiting feedback, recent 5 |

"Overdue" means open for longer than `OVERDUE_DAYS` (default 7) since assignment.

### Reports (admin)
| Method | Endpoint | Notes |
|---|---|---|
| GET | `/reports/summary` | `?from=&to=&category=&department=` -> summary, byMonth, byCategory, byDepartment |
| GET | `/reports/export` | Same filters plus `format=pdf` or `format=xlsx` (file download) |

Resolution rate excludes rejected complaints. Average days to resolve counts from submission to Resolved.

## 9. Notes for production

- Set `NODE_ENV=production` so reset tokens and temporary passwords are only emailed, never returned in responses.
- Fill in the `SMTP_*` settings to send real emails. Without them, emails are printed in the server console.
- Fill in the Cloudinary settings (section 3) before deploying, so evidence files survive redeploys.
- Add rate limiting on `/auth/login` and `/auth/forgot-password` (for example with `express-rate-limit`) before going live.
