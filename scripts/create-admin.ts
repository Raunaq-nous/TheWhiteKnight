// Creates the admin account, or resets its password, in the app's own
// database. Run on the server, from the app directory:
//   npm run create-admin -- <email>
// Asks for the password without showing it (typed twice). ADMIN_EMAIL is the
// admin: when it is set, only that address is accepted. Resetting also signs
// the account out everywhere.
import { createOrResetAdmin, MIN_PASSWORD_LENGTH, normaliseEmail } from "../lib/server/auth";

const pipedState = new WeakMap<object, { buf: string; ended: boolean }>();

/** Reads one line from the terminal without echoing it. Falls back to a plain line read when input is piped. */
export function readHidden(prompt: string, input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stderr): Promise<string> {
  return new Promise((resolve, reject) => {
    output.write(prompt);
    if (!input.isTTY) {
      // Piped input (not a terminal): read one line; nothing to hide. Text
      // after the newline is kept for the next prompt.
      const state = pipedState.get(input) ?? { buf: "", ended: false };
      pipedState.set(input, state);
      const take = (): boolean => {
        const nl = state.buf.indexOf("\n");
        if (nl < 0 && !state.ended) return false;
        const line = nl >= 0 ? state.buf.slice(0, nl) : state.buf;
        state.buf = nl >= 0 ? state.buf.slice(nl + 1) : "";
        output.write("\n");
        resolve(line.replace(/\r$/, ""));
        return true;
      };
      if (take()) return;
      const onData = (d: Buffer) => { state.buf += d.toString("utf8"); if (take()) cleanup(); };
      const onEnd = () => { state.ended = true; if (take()) cleanup(); };
      const cleanup = () => { input.off("data", onData); input.off("end", onEnd); input.pause(); };
      input.on("data", onData);
      input.once("end", onEnd);
      input.resume();
      return;
    }
    let value = "";
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const finish = (err?: Error) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
      output.write("\n");
      err ? reject(err) : resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") return finish();
        if (ch === "\u0003") return finish(new Error("Cancelled"));
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    input.on("data", onData);
  });
}

async function main() {
  const email = normaliseEmail(process.argv[2] ?? "");
  if (!email || !email.includes("@")) {
    console.error("Usage: npm run create-admin -- <email>");
    process.exit(1);
  }
  const adminEmail = normaliseEmail(process.env.ADMIN_EMAIL ?? "");
  if (adminEmail && email !== adminEmail) {
    console.error(`ADMIN_EMAIL is ${adminEmail}; this server's admin must be that address. Use it, or change ADMIN_EMAIL first.`);
    process.exit(1);
  }

  const password = await readHidden(`Password for ${email} (not shown, at least ${MIN_PASSWORD_LENGTH} characters): `);
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters. Nothing was changed.`);
    process.exit(1);
  }
  const again = await readHidden("Type it again: ");
  if (again !== password) {
    console.error("The two passwords did not match. Nothing was changed.");
    process.exit(1);
  }

  const r = await createOrResetAdmin(email, password);
  console.log(r.created ? `Created admin account ${r.email}.` : `Reset the password for ${r.email} (now admin). Existing sessions were signed out.`);
  console.log("Sign in at /login.");
}

// Only run when executed, so the prompt helper can be imported by tests.
if (process.argv[1] && /create-admin\.[tj]s$/.test(process.argv[1])) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
