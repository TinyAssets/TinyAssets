/**
 * Keys for tests that need a live one: minted full, as the app mints every key, then given
 * what any connected app is given, the same way: its agent (the card it files, which the owner
 * applies on Home's route) and a narrowed grant (`grants/set`).
 */
import { apiKeyOrigin } from "../../contract/src/binding";
import { appPost, call, signInApp, url } from "./support";

interface App {
  readonly access_token: string;
  readonly session: string;
}

/** An answer's JSON, or the test fails naming the step that was refused. */
async function ok<T>(step: string, response: Response): Promise<T> {
  if (response.status !== 200) {
    throw new Error(`${step}: ${response.status} ${await response.text()}`);
  }
  return response.json<T>();
}

/**
 * A key `app`'s owner mints, named `name`, its agent registered (`pull`) and its grant
 * narrowed to reading the owner's collections as `main`.
 */
export async function narrowedKey(app: App, name: string):
    Promise<{ key: string; key_id: string }> {
  const { key, key_id } = await ok<{ key: string; key_id: string }>("mint",
    await appPost("keys", app.access_token, app.session, { name }));
  const card = await ok<{ card_id: string; digest: string }>("card", await call(new Request(
    url("/api/tools/agent_register"), {
      method: "POST", body: JSON.stringify({ display_name: name, delivery_method: "pull" }),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" } })));
  await ok("apply", await appPost("registrations/apply", app.access_token, app.session,
                                  { card_id: card.card_id, digest: card.digest }));
  const client = apiKeyOrigin(key_id).client;
  const { clients } = await ok<{ clients: { client: string; revision: number }[] }>("grants",
    await appPost("grants", app.access_token, null, {}));
  await ok("narrow", await appPost("grants/set", app.access_token, app.session, {
    client, source: "api_key", mode: "scoped", name,
    expected_revision: clients.find((each) => each.client === client)!.revision,
    scopes: [{ agent: "main", capability: "read_collections" }] }));
  return { key, key_id };
}

/** An owner signed in to its app with one narrowed key (`narrowedKey`). */
export async function mintKeyFor(owner: string):
    Promise<{ key: string; key_id: string; token: string; session: string }> {
  const app = await signInApp({ owner });
  return { ...await narrowedKey(app, "test"), token: app.access_token, session: app.session };
}
