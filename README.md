# PlanWeave

PlanWeave — визуальный конструктор планов, схем и идей.

## Release target

Product release label: **1.0.0.0**. The npm package version is **1.0.0** because npm package versions follow three-part SemVer.

## Stack

- React 18 + Vite
- React Flow (@xyflow/react)
- Cloudflare Pages Functions
- Cloudflare D1

## Local development

Requires Node.js 18+.

```bash
npm install
npm run dev
```

## Implemented

- Visual canvas with node movement, zoom, minimap and connecting edges.
- Block types: task, condition, note, deadline and image placeholder.
- Editing block title, description and type.
- Light and dark themes.
- Browser-local draft persistence.
- Email/password registration and login API.
- Password hashing with PBKDF2-SHA-256 and per-user random salt.
- HttpOnly, Secure, SameSite session cookie; only a SHA-256 hash of the session token is stored.
- Private cloud projects stored in D1, with create/list/read/update/delete API.
- Per-owner project authorization and request-size limits.

## API

- `GET /api/health`
- `POST /api/register`
- `POST /api/login`
- `POST /api/logout`
- `GET /api/me`
- `GET|POST /api/projects`
- `GET|PUT|DELETE /api/projects/:id`

The Pages project requires a D1 binding named `DB`.

## Current limitations before public 1.0 launch

- Email verification, password reset and stronger abuse/rate-limit controls are not implemented.
- Public/unlisted share links and permission management are not implemented.
- Real-time collaboration and Durable Objects are not implemented.
- Image uploads and R2 storage are not implemented.
- Automated browser and API test suites are not yet configured.
- A deployment and smoke-test pass is still required.

Do not store sensitive information in projects until the remaining security and privacy work is completed.


## Deployment

Cloudflare Pages watches the GitHub main branch and builds this project on repository changes.
