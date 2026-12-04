export async function setFollowupOwner(endpoint, bot, owner, allowMissing = false) {
  const answer = await endpoint.call("POST", "/api/cloud-send/followups/owner", { bot, owner });
  if (allowMissing && answer.status === 404) return;
  if (!answer.ok || answer.body?.owner !== owner) throw new Error("The server could not switch ownership of private follow-ups.");
}

/** Called after the source is held and the destination has its chats. A failed transfer is retried in the switch phase. */
export async function movePrivateFollowups(local, destination, botIds) {
  for (const bot of botIds) {
    const route = "/api/cloud-send/followups?bot=" + encodeURIComponent(bot);
    const listed = await local.call("GET", route);
    if (listed.status === 404) continue;
    if (!listed.ok || !Array.isArray(listed.body?.keys)) throw new Error("The source could not list its private follow-ups.");
    if (listed.body.owner !== undefined) await setFollowupOwner(local, bot, false);
    if (!listed.body.keys.length) {
      await setFollowupOwner(destination, bot, true, true);
      continue;
    }
    await setFollowupOwner(destination, bot, false);
    for (const key of listed.body.keys) {
      const query = new URLSearchParams({ kind: key.kind, id: key.id });
      const source = await local.call("GET", route + "&" + query);
      if (!source.ok || !source.body?.snapshot) throw new Error("The source could not read a private follow-up.");
      const saved = await destination.call("POST", "/api/cloud-send/followups", { bot, key, snapshot: source.body.snapshot });
      if (!saved.ok || saved.body?.accepted !== key.id) throw new Error("The destination could not save a private follow-up.");
    }
    await setFollowupOwner(destination, bot, true);
  }
}
