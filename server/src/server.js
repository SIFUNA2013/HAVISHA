import "dotenv/config";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { createClient } from "@supabase/supabase-js";

const requiredEnvironment = [
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "WEB_ORIGIN"
];
const missingEnvironment = requiredEnvironment.filter((key) => !process.env[key]);

if (missingEnvironment.length > 0) {
    throw new Error(`Missing required environment values: ${missingEnvironment.join(", ")}`);
}

const app = express();
const port = Number(process.env.PORT || 3001);
// The website relays API traffic over loopback and forwards Render's client IP header.
app.set("trust proxy", "loopback");
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api"
};
const schoolGrades = {
    "Junior Secondary": ["JSS 1", "JSS 2", "JSS 3"],
    "Senior Secondary": ["SS 1", "SS 2", "SS 3"]
};
function createUserClient() {
    return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
        auth: {
            autoRefreshToken: false,
            detectSessionInUrl: false,
            persistSession: false
        }
    });
}

const adminSupabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
        auth: {
            autoRefreshToken: false,
            detectSessionInUrl: false,
            persistSession: false
        }
    }
);

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
    origin: process.env.WEB_ORIGIN,
    credentials: true
}));
app.use("/api", (request, response, next) => {
    const mutatingMethod = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method);
    if (mutatingMethod && request.get("origin") !== process.env.WEB_ORIGIN) {
        response.status(403).json({ error: "Request origin is not allowed." });
        return;
    }
    next();
});
app.use(express.json({ limit: "16kb" }));
app.use(cookieParser());

const authRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: (request) => request.method === "GET" || request.path === "/signout",
    handler: (_request, response) => {
        response.status(429).json({
            error: "Too many requests. Wait a few minutes before trying again."
        });
    }
});
app.use("/api/auth", authRateLimit);
app.use("/api/admin", authRateLimit);

function setSessionCookies(response, session) {
    response.cookie("stem_access_token", session.access_token, cookieOptions);
    response.cookie("stem_refresh_token", session.refresh_token, cookieOptions);
}

function clearSessionCookies(response) {
    response.clearCookie("stem_access_token", cookieOptions);
    response.clearCookie("stem_refresh_token", cookieOptions);
}

function getUserProfileInput(body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const school = typeof body.school === "string" ? body.school.trim() : "";
    const level = typeof body.level === "string" ? body.level : "";
    const grade = typeof body.grade === "string" ? body.grade : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (name.length < 2 || name.length > 100) {
        return { error: "Name must be between 2 and 100 characters." };
    }
    if (school.length < 2 || school.length > 150) {
        return { error: "School must be between 2 and 150 characters." };
    }
    if (!schoolGrades[level] || !schoolGrades[level].includes(grade)) {
        return { error: "Choose a valid school level and grade." };
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { error: "Enter a valid email address." };
    }
    if (password.length < 8 || password.length > 128) {
        return { error: "Password must be between 8 and 128 characters." };
    }

    return { name, school, level, grade, email, password };
}

async function requireUser(request, response, next) {
    const accessToken = request.cookies.stem_access_token;
    const refreshToken = request.cookies.stem_refresh_token;

    if (!accessToken || !refreshToken) {
        clearSessionCookies(response);
        response.status(401).json({ error: "Sign in is required." });
        return;
    }

    const userClient = createUserClient();
    const { data, error } = await userClient.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken
    });

    if (error || !data.session || !data.user) {
        clearSessionCookies(response);
        response.status(401).json({ error: "Your session has expired. Please sign in again." });
        return;
    }

    setSessionCookies(response, data.session);
    request.user = data.user;
    request.userClient = userClient;
    next();
}

async function requireAdmin(request, response, next) {
    const { data, error } = await adminSupabase
        .from("user_roles")
        .select("role")
        .eq("user_id", request.user.id)
        .maybeSingle();

    if (error) {
        next(error);
        return;
    }
    if (data?.role !== "admin") {
        response.status(403).json({ error: "Administrator access is required." });
        return;
    }

    next();
}

app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
});

app.post("/api/auth/signup", async (request, response) => {
    const profile = getUserProfileInput(request.body || {});
    if (profile.error) {
        response.status(400).json({ error: profile.error });
        return;
    }

    const { data, error } = await adminSupabase.auth.admin.createUser({
        email: profile.email,
        password: profile.password,
        email_confirm: true,
        user_metadata: {
            name: profile.name,
            school: profile.school,
            level: profile.level,
            grade: profile.grade
        }
    });

    if (error || !data.user) {
        response.status(400).json({ error: error?.message || "Unable to create your account." });
        return;
    }

    const { data: sessionData, error: sessionError } = await createUserClient().auth.signInWithPassword({
        email: profile.email,
        password: profile.password
    });

    if (sessionError || !sessionData.session) {
        console.error("Account created but automatic sign-in failed.", sessionError);
        response.status(500).json({
            error: "Your account was created, but automatic sign-in failed. Please sign in with your email and password."
        });
        return;
    }

    setSessionCookies(response, sessionData.session);
    response.status(201).json({
        message: "Account created.",
        requiresEmailConfirmation: false
    });
});

app.post("/api/auth/signin", async (request, response) => {
    const email = typeof request.body?.email === "string"
        ? request.body.email.trim().toLowerCase()
        : "";
    const password = typeof request.body?.password === "string"
        ? request.body.password
        : "";

    if (!email || !password) {
        response.status(400).json({ error: "Email and password are required." });
        return;
    }

    const { data, error } = await createUserClient().auth.signInWithPassword({ email, password });
    if (error?.code === "email_not_confirmed") { response.status(403).json({ error: "Please confirm your email address before signing in." }); return; } if (error || !data.session) {
        response.status(401).json({ error: "Email or password is incorrect." });
        return;
    }

    setSessionCookies(response, data.session);
    response.json({
        user: {
            id: data.user.id,
            email: data.user.email
        }
    });
});

app.post("/api/auth/signout", requireUser, async (request, response) => {
    const { error } = await request.userClient.auth.signOut({ scope: "local" });
    clearSessionCookies(response);

    if (error) {
        response.status(500).json({ error: "Unable to end the current session." });
        return;
    }

    response.status(204).end();
});

app.get("/api/auth/me", requireUser, async (request, response, next) => {
    const { data: role, error: roleError } = await adminSupabase
        .from("user_roles")
        .select("role")
        .eq("user_id", request.user.id)
        .maybeSingle();

    if (roleError) {
        next(roleError);
        return;
    }

    const { data: profile, error: profileError } = await request.userClient
        .from("profiles")
        .select("id, name, school, level, grade")
        .eq("id", request.user.id)
        .maybeSingle();

    if (profileError) {
        next(profileError);
        return;
    }
    if (!profile && role?.role !== "admin") {
        response.status(403).json({ error: "No participant profile is associated with this account." });
        return;
    }

    response.json({
        user: {
            id: request.user.id,
            email: request.user.email,
            isAdmin: role?.role === "admin",
            profile
        }
    });
});

app.get("/api/members", requireUser, async (request, response, next) => {
    const level = request.query.level;
    if (!schoolGrades[level]) {
        response.status(400).json({ error: "Choose a valid school level." });
        return;
    }

    const { data, error } = await request.userClient
        .from("profiles")
        .select("id, name, school, level, grade")
        .eq("level", level)
        .order("name", { ascending: true });

    if (error) {
        next(error);
        return;
    }

    response.json({ members: data });
});

app.get("/api/chat", requireUser, async (request, response, next) => {
    const level = request.query.level;
    if (!schoolGrades[level]) {
        response.status(400).json({ error: "Choose a valid school level." });
        return;
    }

    const { data, error } = await request.userClient
        .from("community_messages")
        .select("id, user_id, level, text, created_at, profiles(name)")
        .eq("level", level)
        .order("created_at", { ascending: false })
        .limit(100);

    if (error) {
        next(error);
        return;
    }

    response.json({ messages: data.reverse() });
});

app.post("/api/chat", requireUser, async (request, response, next) => {
    const level = typeof request.body?.level === "string" ? request.body.level : "";
    const text = typeof request.body?.text === "string" ? request.body.text.trim() : "";

    if (!schoolGrades[level] || text.length < 1 || text.length > 500) {
        response.status(400).json({ error: "Choose a valid channel and enter a message of 1–500 characters." });
        return;
    }

    const { data: role, error: roleError } = await adminSupabase
        .from("user_roles")
        .select("role")
        .eq("user_id", request.user.id)
        .maybeSingle();

    if (roleError) {
        next(roleError);
        return;
    }

    const isAdmin = role?.role === "admin";
    let chatClient = request.userClient;

    if (isAdmin) {
        const { data: profile, error: profileError } = await adminSupabase
            .from("profiles")
            .select("id")
            .eq("id", request.user.id)
            .maybeSingle();

        if (profileError) {
            next(profileError);
            return;
        }

        if (!profile) {
            const { error: insertProfileError } = await adminSupabase
                .from("profiles")
                .insert({
                    id: request.user.id,
                    name: "Administrator",
                    school: "STEM CRUSERS",
                    level: "Junior Secondary",
                    grade: "JSS 1"
                });

            if (insertProfileError) {
                next(insertProfileError);
                return;
            }
        }

        chatClient = adminSupabase;
    } else {
        const { data: profile, error: profileError } = await request.userClient
            .from("profiles")
            .select("level")
            .eq("id", request.user.id)
            .single();

        if (profileError) {
            next(profileError);
            return;
        }
        if (profile.level !== level) {
            response.status(403).json({ error: "You can post only in the channel for your school level." });
            return;
        }
    }

    const { data, error } = await chatClient
        .from("community_messages")
        .insert({ user_id: request.user.id, level, text })
        .select("id, user_id, level, text, created_at, profiles(name)")
        .single();

    if (error) {
        next(error);
        return;
    }

    response.status(201).json({ message: data });
});

app.post("/api/admin/invitations", requireUser, requireAdmin, async (request, response) => {
    const email = typeof request.body?.email === "string"
        ? request.body.email.trim().toLowerCase()
        : "";

    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        response.status(400).json({ error: "Enter a valid email address." });
        return;
    }

    const { data, error } = await adminSupabase.auth.admin.inviteUserByEmail(email, {
        redirectTo: process.env.WEB_ORIGIN
    });

    if (error || !data.user) {
        response.status(400).json({ error: error?.message || "Unable to invite this administrator." });
        return;
    }

    const { error: roleError } = await adminSupabase
        .from("user_roles")
        .insert({ user_id: data.user.id, role: "admin" });

    if (roleError) {
        console.error("Admin invitation succeeded but role assignment failed.", roleError);
        response.status(500).json({
            error: "The invitation was sent, but administrator access could not be assigned. Check server logs."
        });
        return;
    }

    response.status(201).json({ message: "Administrator invitation sent." });
});

app.post("/api/admin/complete-invitation", async (request, response, next) => {
    const accessToken = typeof request.body?.accessToken === "string"
        ? request.body.accessToken
        : "";
    const refreshToken = typeof request.body?.refreshToken === "string"
        ? request.body.refreshToken
        : "";
    const password = typeof request.body?.password === "string"
        ? request.body.password
        : "";

    if (!accessToken || accessToken.length > 4096 ||
        !refreshToken || refreshToken.length > 4096 ||
        password.length < 8 || password.length > 128) {
        response.status(400).json({ error: "A valid invitation and password are required." });
        return;
    }

    const userClient = createUserClient();
    const { data: sessionData, error: sessionError } = await userClient.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken
    });

    if (sessionError || !sessionData.user || !sessionData.session) {
        response.status(401).json({ error: "This administrator invitation is invalid or has expired." });
        return;
    }

    const { data: role, error: roleError } = await adminSupabase
        .from("user_roles")
        .select("role")
        .eq("user_id", sessionData.user.id)
        .maybeSingle();

    if (roleError) {
        next(roleError);
        return;
    }
    if (role?.role !== "admin") {
        response.status(403).json({ error: "This invitation does not grant administrator access." });
        return;
    }

    const { error: passwordError } = await userClient.auth.updateUser({ password });
    if (passwordError) {
        response.status(400).json({ error: passwordError.message });
        return;
    }

    setSessionCookies(response, sessionData.session);
    response.json({ message: "Administrator account set up successfully." });
});

app.use("/api", (_request, response) => {
    response.status(404).json({ error: "API route not found." });
});

app.use((error, _request, response, _next) => {
    console.error("API request failed.", error);
    response.status(500).json({ error: "An unexpected server error occurred." });
});

app.listen(port, () => {
    console.log(`STEM CRUSERS API listening on port ${port}.`);
});
