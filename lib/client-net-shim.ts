// Imported for its side effect by the client data provider: a failed request
// in the browser ("Failed to fetch") becomes a plain-English error wherever
// a page shows error.message.
import { installFetchDiagnostics } from "./net-error";

if (typeof window !== "undefined") installFetchDiagnostics("client");
