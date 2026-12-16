# STEM CRUSERS API

This is a separate Node.js backend for Supabase Auth, participant profiles, admin invitations, and shared community chat. It does not expose the Supabase service-role key to the browser.

## Requirements

- Node.js 20 or newer
- A Supabase project

## Setup

1. In Supabase, open **SQL Editor** and run [`schema.sql`](./schema.sql). Learner accounts are created by the server as email-confirmed so users can sign in immediately; this does not verify ownership of the supplied email address.
   Add the website origin to the Supabase redirect URL allowlist so invited administrators can return to the site.
2. Copy `.env.example` to `.env`. Set `SUPABASE_URL`, the project's publishable/anon key, its service-role key, and the exact hosted website origin in `WEB_ORIGIN`. Keep `.env` private.
3. Install and start the website and API together from this directory:

   ```powershell
   npm.cmd install
   npm.cmd run check
   npm.cmd start
   ```

   The website is available at `http://localhost:5500/`.

4. For Render, create a web service from the repository using the included `render.yaml`. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `WEB_ORIGIN` in the service environment. Set `WEB_ORIGIN` to the exact HTTPS URL Render assigns to the service, and add that URL to Supabase's allowed redirect URLs. Keep the service-role key private. Render supplies the public `PORT`; the website server uses it and proxies `/api/*` to the backend. The API trusts only this loopback proxy so authentication rate limits apply per visitor IP.

   Use HTTPS in production; the session cookies are `HttpOnly`, `SameSite=Lax`, and secure in production.

## Admin access

There is deliberately no public admin signup endpoint. First, create and confirm the owner's account in Supabase Auth. Then, in Supabase SQL Editor, assign the first admin role to that account:

```sql
insert into public.user_roles (user_id, role)
select id, 'admin'
from auth.users
where lower(email) = lower('owner@example.com')
on conflict (user_id) do update set role = excluded.role;
```

Replace the example email with the verified owner's email. The website's **Admin** sign-in uses that account. Signed-in admins can invite additional admins from **Admin tools**; invitees follow the email link and choose a password on the site.

The service-role key bypasses Row Level Security and must remain only in the backend environment. Never put it in HTML, JavaScript sent to browsers, or source control.

## API routes

- `POST /api/auth/signup` — create a learner account; body: `name`, `school`, `level`, `grade`, `email`, `password`
- `POST /api/auth/signin` — sign in; body: `email`, `password`
- `POST /api/auth/signout` — end the current session
- `GET /api/auth/me` — get the signed-in user, profile, and `isAdmin` status
- `GET /api/members?level=Junior%20Secondary` — list members in a school level
- `GET /api/chat?level=Junior%20Secondary` — read the latest 100 channel messages
- `POST /api/chat` — post to the signed-in user's school-level channel; body: `level`, `text`
- `POST /api/admin/invitations` — invite an administrator; body: `email`; requires an existing admin session
- `POST /api/admin/complete-invitation` — verify an invitation and set its password; body: `accessToken`, `refreshToken`, `password`
- `GET /api/health` — health check

The **Admin** tab in [`Index.html`](../Index.html) uses the server for admin sign-in and invitation-based admin setup. Learner sign-up/sign-in, participant lists, and chat on that page still use browser-local storage; connect those separately before treating them as shared or server-backed. Do not treat the localStorage learner sign-in as administrator authentication.
# STEM CRUSERS API

This is a separate Node.js backend for Supabase Auth, participant profiles, admin invitations, and shared community chat. It does not expose the Supabase service-role key to the browser.

## Requirements

- Node.js 20 or newer
- A Supabase project

## Setup

1. In Supabase, open **SQL Editor**, run [`schema.sql`](./schema.sql), and enable email confirmation under **Authentication → Providers → Email**.
   Add the website origin to the Supabase redirect URL allowlist so invited administrators can return to the site.
2. Copy `.env.example` to `.env`. Set `SUPABASE_URL`, the project's publishable/anon key, its service-role key, and the exact hosted website origin in `WEB_ORIGIN`. Keep `.env` private.
3. Install and start the website and API together from this directory:

   ```powershell
   npm.cmd install
   npm.cmd run check
   npm.cmd start
   ```

   The website is available at `http://localhost:5500/`.

4. For Render, create a web service from the repository using the included `render.yaml`. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `WEB_ORIGIN` in the service environment. Set `WEB_ORIGIN` to the exact HTTPS URL Render assigns to the service, and add that URL to Supabase's allowed redirect URLs. Keep the service-role key private. Render supplies the public `PORT`; the website server uses it and proxies `/api/*` to the backend.

   Use HTTPS in production; the session cookies are `HttpOnly`, `SameSite=Lax`, and secure in production.

## Admin access

There is deliberately no public admin signup endpoint. First, create and confirm the owner's account in Supabase Auth. Then, in Supabase SQL Editor, assign the first admin role to that account:

```sql
insert into public.user_roles (user_id, role)
select id, 'admin'
from auth.users
where lower(email) = lower('owner@example.com')
on conflict (user_id) do update set role = excluded.role;
```

Replace the example email with the verified owner's email. The website's **Admin** sign-in uses that account. Signed-in admins can invite additional admins from **Admin tools**; invitees follow the email link and choose a password on the site.

The service-role key bypasses Row Level Security and must remain only in the backend environment. Never put it in HTML, JavaScript sent to browsers, or source control.

## API routes

- `POST /api/auth/signup` — create a learner account; body: `name`, `school`, `level`, `grade`, `email`, `password`
- `POST /api/auth/signin` — sign in; body: `email`, `password`
- `POST /api/auth/signout` — end the current session
- `GET /api/auth/me` — get the signed-in user, profile, and `isAdmin` status
- `GET /api/members?level=Junior%20Secondary` — list members in a school level
- `GET /api/chat?level=Junior%20Secondary` — read the latest 100 channel messages
- `POST /api/chat` — post to the signed-in user's school-level channel; body: `level`, `text`
- `POST /api/admin/invitations` — invite an administrator; body: `email`; requires an existing admin session
- `POST /api/admin/complete-invitation` — verify an invitation and set its password; body: `accessToken`, `refreshToken`, `password`
- `GET /api/health` — health check

The **Admin** tab in [`Index.html`](../Index.html) uses the server for admin sign-in and invitation-based admin setup. Learner sign-up/sign-in, participant lists, and chat on that page still use browser-local storage; connect those separately before treating them as shared or server-backed. Do not treat the localStorage learner sign-in as administrator authentication.
