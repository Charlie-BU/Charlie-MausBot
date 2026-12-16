// JSON.stringify escapes lone UTF-16 units but emits valid pairs as literal Unicode.
// Foundation rejects the former. Consume escaped backslashes first so text like
// "\\ud83d" (including code and nested JSON) survives unchanged.
export function clientJSON(body: unknown): string {
  const json = JSON.stringify(body);
  if (!json?.includes("\\ud")) return json;
  return json.replace(/\\\\|\\ud[89a-f][0-9a-f]{2}/g, part => part.length === 2 ? part : "\uFFFD");
}
