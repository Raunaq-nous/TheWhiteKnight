import fs from "fs";
/** The app's own settings files, in the order the app itself prefers them; what is already set wins. Never prints them. */
export function loadEnv(): void { for (const f of [".env.production.local", ".env.local", ".env.production", ".env"]) if (fs.existsSync(f)) process.loadEnvFile(f); }
